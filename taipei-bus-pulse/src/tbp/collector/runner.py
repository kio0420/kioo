"""The collector main loop: poll dynamic feeds, de-duplicate, buffer, flush to Parquet."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal
import time
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from tbp.collector.dedupe import EtaChangeFilter, EventDeduper, PositionDeduper
from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedError
from tbp.feeds.models import DYNAMIC_FEEDS, FeedName, FeedSnapshot
from tbp.storage.lake import FEED_TABLE, append_records, snapshot_rows

log = logging.getLogger(__name__)

MAX_BACKOFF_S = 60.0


@dataclass
class FeedStats:
    ok: int = 0
    not_modified: int = 0
    error: int = 0
    written: int = 0


class Collector:
    def __init__(
        self,
        settings: Settings,
        *,
        client: FeedClient | None = None,
        feeds: Sequence[FeedName] = DYNAMIC_FEEDS,
    ) -> None:
        self.settings = settings
        self.client = client or FeedClient(settings)
        self.feeds = tuple(feeds)
        self.positions = PositionDeduper()
        self.events = EventDeduper()
        self.etas = EtaChangeFilter()
        self.buffer: dict[str, list[dict[str, Any]]] = {t: [] for t in FEED_TABLE.values()}
        self.buffer["fetch_log"] = []
        self.stats: dict[FeedName, FeedStats] = {f: FeedStats() for f in self.feeds}
        self.rounds = 0
        self._stop = asyncio.Event()
        self._failures: Counter[FeedName] = Counter()
        self._skip_until: dict[FeedName, float] = {}
        self._last_flush = time.monotonic()
        self._last_health = time.monotonic()

    # -------------------------------------------------------------- control

    def request_stop(self) -> None:
        if not self._stop.is_set():
            log.info("stop requested; finishing current round and flushing")
        self._stop.set()

    @property
    def buffered(self) -> int:
        return sum(len(v) for t, v in self.buffer.items() if t != "fetch_log")

    async def run(self, duration_s: float | None = None, *, handle_signals: bool = True) -> None:
        loop = asyncio.get_running_loop()
        installed: list[signal.Signals] = []
        if handle_signals:
            for sig in (signal.SIGINT, signal.SIGTERM):
                with contextlib.suppress(NotImplementedError, RuntimeError):
                    loop.add_signal_handler(sig, self.request_stop)
                    installed.append(sig)
        deadline = None if duration_s is None else time.monotonic() + duration_s
        interval = self.settings.poll_interval_s
        log.info("collector started: every %ss, feeds=%s", interval, [f.value for f in self.feeds])
        try:
            async with self.client:
                next_tick = time.monotonic()
                while not self._stop.is_set():
                    await self.poll_once()
                    self._maybe_flush()
                    self._maybe_log_health()
                    # Schedule from the planned time (no drift); skip ticks we overran.
                    next_tick += interval
                    now = time.monotonic()
                    if next_tick < now:
                        next_tick += ((now - next_tick) // interval + 1) * interval
                    wake = next_tick if deadline is None else min(next_tick, deadline)
                    with contextlib.suppress(TimeoutError):
                        await asyncio.wait_for(self._stop.wait(), timeout=max(0.0, wake - now))
                    if deadline is not None and time.monotonic() >= deadline:
                        break
        finally:
            self.flush()
            self._log_health()
            for sig in installed:
                loop.remove_signal_handler(sig)
            log.info("collector stopped after %d rounds", self.rounds)

    # -------------------------------------------------------------- polling

    async def poll_once(self) -> None:
        await asyncio.gather(*(self._poll_feed(f) for f in self.feeds))
        self.rounds += 1

    async def _poll_feed(self, feed: FeedName) -> None:
        if time.monotonic() < self._skip_until.get(feed, 0.0):
            return
        started = time.monotonic()
        fetched_at = datetime.now(UTC)
        status, records_in, kept = "ok", 0, 0
        update_time: datetime | None = None
        try:
            snap = await self.client.fetch(feed)
            if snap is None:
                status = "not_modified"
                self.stats[feed].not_modified += 1
            else:
                fetched_at, update_time = snap.fetched_at, snap.update_time
                records_in = len(snap.records)
                rows = self._dedupe(snap)
                kept = len(rows)
                self.buffer[FEED_TABLE[feed]].extend(rows)
                self.stats[feed].ok += 1
            self._failures[feed] = 0
        except FeedError as e:
            status = "error"
            self._on_failure(feed, str(e))
        except Exception as e:  # never let one feed kill the loop
            status = "error"
            log.exception("%s: unexpected error", feed.value)
            self._on_failure(feed, repr(e))
        self.buffer["fetch_log"].append(
            {
                "fetched_at": fetched_at,
                "feed": feed.value,
                "status": status,
                "records_in": records_in,
                "records_kept": kept,
                "latency_ms": int((time.monotonic() - started) * 1000),
                "feed_update_time": update_time,
            }
        )

    def _on_failure(self, feed: FeedName, msg: str) -> None:
        self.stats[feed].error += 1
        self._failures[feed] += 1
        backoff = min(MAX_BACKOFF_S, 2.0 ** (self._failures[feed] - 1))
        self._skip_until[feed] = time.monotonic() + backoff
        log.warning(
            "%s failed (%d in a row): %s; backing off %.0fs",
            feed.value,
            self._failures[feed],
            msg,
            backoff,
        )

    def _dedupe(self, snap: FeedSnapshot[Any]) -> list[dict[str, Any]]:
        if snap.feed is FeedName.BUS_DATA:
            kept: list[Any] = self.positions.filter(snap.records)
        elif snap.feed is FeedName.BUS_EVENT:
            kept = self.events.filter(snap.records)
        elif snap.feed is FeedName.ESTIMATE_TIME:
            kept = self.etas.filter(snap.records, snap.update_time)
        else:  # pragma: no cover - static feeds are not collected here
            raise ValueError(f"not a dynamic feed: {snap.feed}")
        return snapshot_rows(snap, kept)

    # -------------------------------------------------------------- flushing

    def _maybe_flush(self) -> None:
        due = time.monotonic() - self._last_flush >= self.settings.flush_interval_s
        if due or self.buffered >= self.settings.max_buffer_records:
            self.flush()

    def flush(self) -> int:
        """Write all buffered rows to the lake. Returns the number of data rows written."""
        now = datetime.now(UTC)
        total = 0
        for table, rows in self.buffer.items():
            if not rows:
                continue
            try:
                append_records(self.settings.lake_dir, table, rows, now)
            except Exception:
                log.exception("flush of %s (%d rows) failed", table, len(rows))
                if len(rows) <= 2 * self.settings.max_buffer_records:
                    continue  # keep buffered and retry at the next flush
                log.error("dropping %d buffered %s rows to bound memory", len(rows), table)
            if table != "fetch_log":
                total += len(rows)
                for feed, t in FEED_TABLE.items():
                    if t == table and feed in self.stats:
                        self.stats[feed].written += len(rows)
            self.buffer[table] = []
        self._last_flush = time.monotonic()
        log.info("flushed %d rows", total)
        return total

    def _maybe_log_health(self) -> None:
        if time.monotonic() - self._last_health >= self.settings.health_log_interval_s:
            self._log_health()

    def _log_health(self) -> None:
        self._last_health = time.monotonic()
        parts = [
            f"{f.value}: ok={s.ok} 304={s.not_modified} err={s.error} written={s.written}"
            for f, s in self.stats.items()
        ]
        log.info(
            "health: rounds=%d buffered=%d | %s", self.rounds, self.buffered, " | ".join(parts)
        )


async def collect(settings: Settings, duration_s: float | None = None) -> Collector:
    collector = Collector(settings)
    await collector.run(duration_s)
    return collector
