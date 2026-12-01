"""Download, decompress, decode and validate the open-data feeds."""

from __future__ import annotations

import asyncio
import gzip
import json
import logging
import zlib
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from types import TracebackType
from typing import Any

import httpx
from pydantic import ValidationError

from tbp.config import Settings
from tbp.feeds.models import (
    FEED_MODELS,
    UPDATE_TIME_FORMAT,
    City,
    FeedName,
    FeedSnapshot,
    parse_taipei_time,
)

log = logging.getLogger(__name__)

DEFAULT_RETRY_DELAYS: tuple[float, ...] = (1.0, 2.0, 4.0)


class FeedError(Exception):
    """Base class for feed errors."""


class FeedFormatError(FeedError):
    """The payload could not be decoded or does not have the expected structure."""


class FeedFetchError(FeedError):
    """The feed could not be downloaded after retries."""


def decode_payload(raw: bytes) -> dict[str, Any]:
    """gunzip (when compressed) + utf-8-sig + json.loads; raises FeedFormatError."""
    try:
        data = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
        obj = json.loads(data.decode("utf-8-sig"))
    except (OSError, EOFError, zlib.error, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise FeedFormatError(f"cannot decode payload: {e}") from e
    if not isinstance(obj, dict) or not isinstance(obj.get("BusInfo"), list):
        raise FeedFormatError("payload has no BusInfo list")
    return obj


def parse_feed(
    city: City, feed: FeedName, raw: bytes, fetched_at: datetime | None = None
) -> FeedSnapshot[Any]:
    """Parse raw feed bytes into a snapshot without any network access.

    ``city`` must come from where the bytes were downloaded: the payload itself cannot tell
    (both cities say ``Location.name = "台北市"``). Decoding uses ``utf-8-sig`` so files with
    a BOM (Taipei) and without one (New Taipei) both work.
    """
    fetched_at = fetched_at or datetime.now(UTC)
    obj = decode_payload(raw)
    essential = obj.get("EssentialInfo") or {}
    try:
        update_time = parse_taipei_time(str(essential["UpdateTime"]), UPDATE_TIME_FORMAT)
    except (KeyError, ValueError) as e:
        raise FeedFormatError(f"bad EssentialInfo.UpdateTime: {e}") from e

    model = FEED_MODELS[feed]
    records: list[Any] = []
    invalid = 0
    for item in obj["BusInfo"]:
        try:
            records.append(model.model_validate(item))
        except ValidationError as e:
            invalid += 1
            if invalid <= 3:
                log.debug("invalid %s %s record %r: %s", city.value, feed.value, item, e)
    if invalid:
        log.warning("%s %s: %d invalid records skipped", city.value, feed.value, invalid)
    return FeedSnapshot(
        city=city,
        feed=feed,
        update_time=update_time,
        fetched_at=fetched_at.astimezone(UTC),
        records=records,
        invalid_count=invalid,
    )


class FeedClient:
    """Async feed downloader with conditional GET and retries, for any configured city.

    Use as ``async with FeedClient(settings) as client: snap = await client.fetch(city, feed)``.
    """

    def __init__(
        self,
        settings: Settings,
        *,
        retry_delays: Sequence[float] = DEFAULT_RETRY_DELAYS,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self.retry_delays = tuple(retry_delays)
        self._transport = transport
        self._client: httpx.AsyncClient | None = None
        self._last_modified: dict[tuple[City, FeedName], str] = {}

    async def __aenter__(self) -> FeedClient:
        self._client = httpx.AsyncClient(
            headers={"User-Agent": self.settings.user_agent},
            timeout=self.settings.http_timeout_s,
            transport=self._transport,
            follow_redirects=True,
        )
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    def url_for(self, city: City, feed: FeedName) -> str:
        return f"{self.settings.url_for(city)}{feed.value}.gz"

    async def _get(self, city: City, feed: FeedName, conditional: bool) -> httpx.Response | None:
        if self._client is None:
            raise RuntimeError("FeedClient must be used as an async context manager")
        key = (city, feed)
        headers: dict[str, str] = {}
        if conditional and key in self._last_modified:
            headers["If-Modified-Since"] = self._last_modified[key]

        label = f"{city.value} {feed.value}"
        attempts = len(self.retry_delays) + 1
        last_error: Exception | None = None
        for attempt in range(attempts):
            try:
                resp = await self._client.get(self.url_for(city, feed), headers=headers)
                if resp.status_code == 304:
                    return None
                if resp.status_code >= 500:
                    raise httpx.HTTPStatusError(
                        f"server error {resp.status_code}", request=resp.request, response=resp
                    )
                resp.raise_for_status()
                return resp
            except (httpx.TransportError, httpx.HTTPStatusError) as e:
                is_client_error = (
                    isinstance(e, httpx.HTTPStatusError) and e.response.status_code < 500
                )
                last_error = e
                if is_client_error or attempt == attempts - 1:
                    break
                delay = self.retry_delays[attempt]
                log.info("%s: %s; retry in %.0fs", label, e, delay)
                await asyncio.sleep(delay)
        raise FeedFetchError(f"{label}: {last_error}") from last_error

    async def fetch(
        self, city: City, feed: FeedName, *, conditional: bool = True
    ) -> FeedSnapshot[Any] | None:
        """Fetch and parse one city's feed. Returns ``None`` on 304 Not Modified."""
        resp = await self._get(city, feed, conditional)
        if resp is None:
            return None
        fetched_at = datetime.now(UTC)
        raw = resp.content
        try:
            snap = parse_feed(city, feed, raw, fetched_at)
        except FeedFormatError:
            path = self._quarantine(city, feed, raw, fetched_at)
            log.error("%s %s: malformed payload saved to %s", city.value, feed.value, path)
            raise
        if lm := resp.headers.get("Last-Modified"):
            self._last_modified[(city, feed)] = lm
        return snap

    def _quarantine(self, city: City, feed: FeedName, raw: bytes, fetched_at: datetime) -> Path:
        qdir = self.settings.quarantine_dir
        qdir.mkdir(parents=True, exist_ok=True)
        path = qdir / f"{city.value}-{feed.value}-{fetched_at:%Y%m%dT%H%M%S%fZ}.gz"
        path.write_bytes(raw if raw[:2] == b"\x1f\x8b" else gzip.compress(raw))
        return path
