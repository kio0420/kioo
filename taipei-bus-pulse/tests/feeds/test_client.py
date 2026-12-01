from __future__ import annotations

import gzip

import httpx
import pytest
import respx

from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedFetchError, FeedFormatError, parse_feed
from tbp.feeds.models import FeedName
from tests.conftest import BASE_URL, fixture_bytes

URL = f"{BASE_URL}GetBusData.gz"
LM = "Tue, 01 Dec 2026 01:04:00 GMT"


def client(settings: Settings) -> FeedClient:
    return FeedClient(settings, retry_delays=(0, 0, 0))


@respx.mock
async def test_304_returns_none_and_sends_if_modified_since(settings: Settings) -> None:
    route = respx.get(URL).mock(
        side_effect=[
            httpx.Response(
                200, content=fixture_bytes(FeedName.BUS_DATA), headers={"Last-Modified": LM}
            ),
            httpx.Response(304),
        ]
    )
    async with client(settings) as c:
        first = await c.fetch(FeedName.BUS_DATA)
        second = await c.fetch(FeedName.BUS_DATA)
    assert first is not None and len(first.records) == 30
    assert second is None
    assert "If-Modified-Since" not in route.calls[0].request.headers
    assert route.calls[1].request.headers["If-Modified-Since"] == LM
    assert route.calls[0].request.headers["User-Agent"] == settings.user_agent


@respx.mock
async def test_5xx_is_retried(settings: Settings) -> None:
    route = respx.get(URL).mock(
        side_effect=[
            httpx.Response(503),
            httpx.ConnectError("boom"),
            httpx.Response(200, content=fixture_bytes(FeedName.BUS_DATA)),
        ]
    )
    async with client(settings) as c:
        snap = await c.fetch(FeedName.BUS_DATA)
    assert snap is not None
    assert route.call_count == 3


@respx.mock
async def test_persistent_5xx_raises(settings: Settings) -> None:
    route = respx.get(URL).mock(return_value=httpx.Response(500))
    async with client(settings) as c:
        with pytest.raises(FeedFetchError):
            await c.fetch(FeedName.BUS_DATA)
    assert route.call_count == 4  # 1 + 3 retries


@respx.mock
async def test_404_is_not_retried(settings: Settings) -> None:
    route = respx.get(URL).mock(return_value=httpx.Response(404))
    async with client(settings) as c:
        with pytest.raises(FeedFetchError):
            await c.fetch(FeedName.BUS_DATA)
    assert route.call_count == 1


@respx.mock
async def test_broken_json_goes_to_quarantine(settings: Settings) -> None:
    respx.get(URL).mock(return_value=httpx.Response(200, content=gzip.compress(b"{not json")))
    async with client(settings) as c:
        with pytest.raises(FeedFormatError):
            await c.fetch(FeedName.BUS_DATA)
    files = list(settings.quarantine_dir.glob("GetBusData-*.gz"))
    assert len(files) == 1
    assert gzip.decompress(files[0].read_bytes()) == b"{not json"


@respx.mock
async def test_missing_businfo_goes_to_quarantine(settings: Settings) -> None:
    body = gzip.compress('{"EssentialInfo": {}}'.encode("utf-8-sig"))
    respx.get(URL).mock(return_value=httpx.Response(200, content=body))
    async with client(settings) as c:
        with pytest.raises(FeedFormatError):
            await c.fetch(FeedName.BUS_DATA)
    assert len(list(settings.quarantine_dir.iterdir())) == 1


def test_invalid_records_are_counted(payload) -> None:  # type: ignore[no-untyped-def]
    raw = payload(
        "2026/12/01 09:04:00",
        [{"RouteID": 1, "StopID": 2, "EstimateTime": "60", "GoBack": "0"}, {"RouteID": "x"}],
    )
    snap = parse_feed(FeedName.ESTIMATE_TIME, raw)
    assert len(snap.records) == 1 and snap.invalid_count == 1


def test_plain_json_without_gzip_is_accepted(payload) -> None:  # type: ignore[no-untyped-def]
    raw = gzip.decompress(payload("2026/12/01 09:04:00", []))
    assert parse_feed(FeedName.BUS_DATA, raw).records == []
