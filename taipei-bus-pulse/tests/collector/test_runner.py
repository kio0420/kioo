from __future__ import annotations

import asyncio
import os
import signal

import duckdb
import httpx
import pytest
import respx

from tbp.collector.runner import Collector
from tbp.config import Settings
from tbp.feeds.client import FeedClient, parse_feed
from tbp.feeds.models import FeedName
from tests.conftest import BASE_URL, fixture_bytes


def ok(feed: FeedName) -> httpx.Response:
    return httpx.Response(200, content=fixture_bytes(feed), headers={"Last-Modified": "x"})


def count(settings: Settings, table: str, where: str = "true") -> int:
    files = list((settings.lake_dir / table).glob("date=*/*.parquet"))
    if not files:
        return 0
    lst = "[" + ",".join(f"'{f}'" for f in files) + "]"
    row = (
        duckdb.connect()
        .execute(f"SELECT count(*) FROM read_parquet({lst}) WHERE {where}")
        .fetchone()
    )
    return int(row[0]) if row else 0


def make_collector(settings: Settings) -> Collector:
    return Collector(settings, client=FeedClient(settings, retry_delays=(0, 0, 0)))


@respx.mock
async def test_three_rounds_dedupe_and_304(settings: Settings) -> None:
    for feed in (FeedName.BUS_DATA, FeedName.BUS_EVENT, FeedName.ESTIMATE_TIME):
        respx.get(f"{BASE_URL}{feed.value}.gz").mock(
            side_effect=[ok(feed), ok(feed), httpx.Response(304)]
        )
    c = make_collector(settings)
    async with c.client:
        for _ in range(3):
            await c.poll_once()
    c.flush()
    recs = parse_feed(FeedName.BUS_DATA, fixture_bytes(FeedName.BUS_DATA)).records
    assert count(settings, "bus_positions") == len({(r.car_id, r.data_time) for r in recs})
    assert count(settings, "bus_events") == 30
    assert count(settings, "eta_snapshots") == 50
    assert count(settings, "fetch_log") == 9
    assert count(settings, "fetch_log", "status = 'not_modified'") == 3
    assert count(settings, "fetch_log", "status = 'ok' AND records_kept = 0") == 3
    assert c.stats[FeedName.BUS_DATA].not_modified == 1


@respx.mock
async def test_one_feed_failing_does_not_stop_others(settings: Settings) -> None:
    respx.get(f"{BASE_URL}GetBusData.gz").mock(return_value=httpx.Response(500))
    respx.get(f"{BASE_URL}GetBusEvent.gz").mock(return_value=ok(FeedName.BUS_EVENT))
    respx.get(f"{BASE_URL}GetEstimateTime.gz").mock(return_value=ok(FeedName.ESTIMATE_TIME))
    c = make_collector(settings)
    async with c.client:
        await c.poll_once()
        c._skip_until.clear()  # ignore backoff for the test
        await c.poll_once()
    c.flush()
    assert count(settings, "bus_positions") == 0
    assert count(settings, "bus_events") == 30
    assert count(settings, "eta_snapshots") == 50
    assert count(settings, "fetch_log", "feed = 'GetBusData' AND status = 'error'") == 2


@respx.mock
async def test_failing_feed_backs_off(settings: Settings) -> None:
    route = respx.get(f"{BASE_URL}GetBusData.gz").mock(return_value=httpx.Response(500))
    c = Collector(settings, client=FeedClient(settings, retry_delays=()), feeds=[FeedName.BUS_DATA])
    async with c.client:
        await c.poll_once()
        await c.poll_once()  # skipped: within backoff window
    assert route.call_count == 1


@respx.mock
async def test_sigint_flushes_buffer(settings: Settings) -> None:
    for feed in (FeedName.BUS_DATA, FeedName.BUS_EVENT, FeedName.ESTIMATE_TIME):
        respx.get(f"{BASE_URL}{feed.value}.gz").mock(return_value=ok(feed))
    c = make_collector(settings)
    task = asyncio.create_task(c.run())
    for _ in range(100):
        await asyncio.sleep(0.02)
        if c.rounds >= 1:
            break
    assert c.rounds >= 1
    assert count(settings, "bus_events") == 0  # flush interval is an hour: nothing written yet
    os.kill(os.getpid(), signal.SIGINT)
    await asyncio.wait_for(task, timeout=5)
    assert count(settings, "bus_events") == 30
    assert count(settings, "eta_snapshots") == 50


@respx.mock
async def test_duration_stops_loop(settings: Settings) -> None:
    for feed in (FeedName.BUS_DATA, FeedName.BUS_EVENT, FeedName.ESTIMATE_TIME):
        respx.get(f"{BASE_URL}{feed.value}.gz").mock(return_value=ok(feed))
    c = make_collector(settings)
    await asyncio.wait_for(c.run(0.2, handle_signals=False), timeout=5)
    assert c.rounds == 1
    assert count(settings, "bus_positions") > 0


@pytest.mark.parametrize("n", [1])
def test_buffer_limit_triggers_flush(settings: Settings, n: int) -> None:
    s = settings.model_copy(update={"max_buffer_records": n})
    c = make_collector(s)
    snap = parse_feed(FeedName.BUS_EVENT, fixture_bytes(FeedName.BUS_EVENT))
    c.buffer["bus_events"].extend(c._dedupe(snap))
    c._maybe_flush()
    assert c.buffered == 0
    assert count(s, "bus_events") == 30
