from __future__ import annotations

import asyncio
import logging
import os
import signal

import duckdb
import httpx
import pytest
import respx

from tbp.collector.runner import Collector
from tbp.config import Settings
from tbp.feeds.client import FeedClient, parse_feed
from tbp.feeds.models import DYNAMIC_FEEDS, City, FeedName
from tests.conftest import feed_url, fixture_bytes

TPE, NTPC = City.TPE, City.NTPC


def ok(city: City, feed: FeedName) -> httpx.Response:
    return httpx.Response(200, content=fixture_bytes(city, feed), headers={"Last-Modified": "x"})


def mock_all(cities: tuple[City, ...] = (TPE, NTPC)) -> None:
    for city in cities:
        for feed in DYNAMIC_FEEDS:
            respx.get(feed_url(city, feed)).mock(return_value=ok(city, feed))


def count(settings: Settings, table: str, where: str = "true") -> int:
    files = list((settings.lake_dir / table).glob("city=*/date=*/*.parquet"))
    if not files:
        return 0
    lst = "[" + ",".join(f"'{f}'" for f in files) + "]"
    row = (
        duckdb.connect()
        .execute(
            f"SELECT count(*) FROM read_parquet({lst}, hive_partitioning = true) WHERE {where}"
        )
        .fetchone()
    )
    return int(row[0]) if row else 0


def make_collector(settings: Settings, **kw: object) -> Collector:
    return Collector(settings, client=FeedClient(settings, retry_delays=(0, 0, 0)), **kw)  # type: ignore[arg-type]


@respx.mock
async def test_three_rounds_dedupe_and_304(settings: Settings) -> None:
    for city in (TPE, NTPC):
        for feed in DYNAMIC_FEEDS:
            respx.get(feed_url(city, feed)).mock(
                side_effect=[ok(city, feed), ok(city, feed), httpx.Response(304)]
            )
    c = make_collector(settings)
    async with c.client:
        for _ in range(3):
            await c.poll_once()
    c.flush()
    for city in (TPE, NTPC):
        recs = parse_feed(city, FeedName.BUS_DATA, fixture_bytes(city, FeedName.BUS_DATA)).records
        expected = len({(r.car_id, r.data_time) for r in recs})
        assert count(settings, "bus_positions", f"city = '{city}'") == expected
        assert count(settings, "eta_snapshots", f"city = '{city}'") == 50
    assert count(settings, "fetch_log") == 18  # 2 cities × 3 feeds × 3 rounds
    assert count(settings, "fetch_log", "status = 'not_modified'") == 6
    assert c.stats[(NTPC, FeedName.BUS_DATA)].not_modified == 1


@respx.mock
async def test_partition_paths_have_city(settings: Settings) -> None:
    mock_all()
    c = make_collector(settings)
    async with c.client:
        await c.poll_once()
    c.flush()
    for table in ("bus_positions", "bus_events", "eta_snapshots", "fetch_log"):
        dirs = {p.name for p in (settings.lake_dir / table).iterdir()}
        assert dirs == {"city=TPE", "city=NTPC"}, table
        # every file's city column matches its city= directory
        for city in (TPE, NTPC):
            assert count(settings, table, f"city = '{city}'") > 0
    assert not list(settings.lake_dir.glob("*/date=*"))  # no legacy single-level dirs


@respx.mock
async def test_ntpc_down_tpe_keeps_writing(settings: Settings) -> None:
    mock_all((TPE,))
    for feed in DYNAMIC_FEEDS:
        respx.get(feed_url(NTPC, feed)).mock(return_value=httpx.Response(500))
    c = make_collector(settings)
    async with c.client:
        await c.poll_once()
        c._skip_until.clear()  # ignore backoff for the test
        await c.poll_once()
    c.flush()
    assert count(settings, "bus_positions", "city = 'TPE'") > 0
    assert count(settings, "bus_events", "city = 'TPE'") == 30
    assert count(settings, "eta_snapshots", "city = 'TPE'") == 50
    assert count(settings, "bus_positions", "city = 'NTPC'") == 0
    assert count(settings, "fetch_log", "city = 'NTPC' AND status = 'error'") == 6
    assert count(settings, "fetch_log", "city = 'TPE' AND status = 'error'") == 0


@respx.mock
async def test_same_car_id_in_both_cities_is_kept_twice(settings: Settings, payload) -> None:  # type: ignore[no-untyped-def]
    bus = parse_feed(TPE, FeedName.BUS_DATA, fixture_bytes(TPE, FeedName.BUS_DATA)).records[0]
    raw = {
        "ProviderID": 1,
        "StationID": 1,
        "BusID": "SAME-1",
        "CarType": "1",
        "CarID": bus.car_id,
        "DutyStatus": "1",
        "BusStatus": "0",
        "RouteID": "100",
        "GoBack": "0",
        "Longitude": "121.5",
        "Latitude": "25.0",
        "Speed": "10",
        "Azimuth": "90",
        "DataTime": "2026-12-01 09:03:41",
    }
    for city, bom in ((TPE, True), (NTPC, False)):
        respx.get(feed_url(city, FeedName.BUS_DATA)).mock(
            return_value=httpx.Response(200, content=payload("2026/12/01 09:04:00", [raw], bom=bom))
        )
    c = make_collector(settings, feeds=[FeedName.BUS_DATA])
    async with c.client:
        await c.poll_once()
        await c.poll_once()
    c.flush()
    assert count(settings, "bus_positions", f"car_id = {bus.car_id}") == 2


@respx.mock
async def test_failing_feed_backs_off(settings: Settings) -> None:
    route = respx.get(feed_url(NTPC, FeedName.BUS_DATA)).mock(return_value=httpx.Response(500))
    c = Collector(
        settings,
        client=FeedClient(settings, retry_delays=()),
        cities=[NTPC],
        feeds=[FeedName.BUS_DATA],
    )
    async with c.client:
        await c.poll_once()
        await c.poll_once()  # skipped: within backoff window
    assert route.call_count == 1


@respx.mock
async def test_sigint_flushes_buffer(settings: Settings) -> None:
    mock_all()
    c = make_collector(settings)
    task = asyncio.create_task(c.run())
    for _ in range(100):
        await asyncio.sleep(0.02)
        if c.rounds >= 1:
            break
    assert c.rounds >= 1
    assert count(settings, "bus_events") == 0
    os.kill(os.getpid(), signal.SIGINT)
    await asyncio.wait_for(task, timeout=5)
    assert count(settings, "bus_events") == 60
    assert count(settings, "eta_snapshots") == 100


@respx.mock
async def test_health_log_per_city(settings: Settings, caplog: pytest.LogCaptureFixture) -> None:
    mock_all()
    c = make_collector(settings)
    async with c.client:
        await c.poll_once()
    with caplog.at_level(logging.INFO, logger="tbp.collector.runner"):
        c.flush()
        c._log_health()
    lines = [r.message for r in caplog.records if r.message.startswith("health")]
    assert any(m.startswith("health TPE") for m in lines)
    assert any(m.startswith("health NTPC") for m in lines)
    assert c.stats[(NTPC, FeedName.BUS_EVENT)].written == 30


@respx.mock
async def test_duration_stops_loop(settings: Settings) -> None:
    mock_all()
    c = make_collector(settings)
    await asyncio.wait_for(c.run(0.2, handle_signals=False), timeout=5)
    assert c.rounds == 1
    assert count(settings, "bus_positions") > 0


def test_buffer_limit_triggers_flush(settings: Settings) -> None:
    s = settings.model_copy(update={"max_buffer_records": 1})
    c = make_collector(s)
    snap = parse_feed(NTPC, FeedName.BUS_EVENT, fixture_bytes(NTPC, FeedName.BUS_EVENT))
    c.buffer["bus_events"].extend(c._dedupe(snap))
    c._maybe_flush()
    assert c.buffered == 0
    assert count(s, "bus_events", "city = 'NTPC'") == 30


def _bus_payload_with_bad_route(city: City) -> bytes:
    import gzip
    import json

    obj = json.loads(gzip.decompress(fixture_bytes(city, FeedName.BUS_DATA)).decode("utf-8-sig"))
    obj["BusInfo"][0]["RouteID"] = "99999999999"  # does not fit the int32 sub_route_id column
    return gzip.compress(json.dumps(obj, ensure_ascii=False).encode())


@respx.mock
async def test_one_out_of_range_value_does_not_block_or_duplicate(settings: Settings) -> None:
    """One bad row used to fail the whole table, rewrite the other city's partition on every
    retry, and finally drop everything while counting it as written."""
    for city in (TPE, NTPC):
        for feed in DYNAMIC_FEEDS:
            content = (
                _bus_payload_with_bad_route(city)
                if (city, feed) == (TPE, FeedName.BUS_DATA)
                else fixture_bytes(city, feed)
            )
            respx.get(feed_url(city, feed)).mock(
                return_value=httpx.Response(200, content=content, headers={"Last-Modified": "x"})
            )
    c = make_collector(settings)
    async with c.client:
        await c.poll_once()
    for _ in range(3):
        c.flush()

    ntpc_parts = list((settings.lake_dir / "bus_positions").glob("city=NTPC/date=*/part-*"))
    assert len(ntpc_parts) == 1  # written once, not once per retry
    tpe_rows = count(settings, "bus_positions", "city = 'TPE'")
    tpe_stats = c.stats[(TPE, FeedName.BUS_DATA)]
    assert tpe_rows > 0 and tpe_stats.dropped == 1
    assert tpe_stats.written == tpe_rows  # dropped rows are not counted as written
    assert c.buffered == 0
    assert not list(settings.lake_dir.rglob("*.tmp"))


def test_append_records_is_all_or_nothing(settings: Settings) -> None:
    from datetime import UTC, datetime

    import pyarrow as pa

    from tbp.storage import lake

    good = parse_feed(NTPC, FeedName.BUS_DATA, fixture_bytes(NTPC, FeedName.BUS_DATA))
    rows = lake.snapshot_rows(good, good.records)
    bad = dict(rows[0], city="TPE", sub_route_id=99999999999)
    with pytest.raises((pa.ArrowInvalid, OverflowError)):
        lake.append_records(settings.lake_dir, "bus_positions", [*rows, bad], datetime.now(UTC))
    assert not list(settings.lake_dir.rglob("*.parquet*"))  # nothing written, nothing staged
