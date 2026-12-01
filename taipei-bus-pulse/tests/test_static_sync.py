from __future__ import annotations

import httpx
import respx

from tbp import static_sync
from tbp.config import Settings
from tbp.feeds.client import parse_feed
from tbp.feeds.models import FeedName
from tbp.storage import db
from tests.conftest import BASE_URL, fixture_bytes, fixture_json, make_payload


def mock_static() -> None:
    for feed in (FeedName.ROUTE, FeedName.STOP):
        respx.get(f"{BASE_URL}{feed.value}.gz").mock(
            return_value=httpx.Response(200, content=fixture_bytes(feed))
        )


@respx.mock
async def test_sync_static_loads_tables(settings: Settings) -> None:
    mock_static()
    result = await static_sync.run(settings)
    assert result.routes == 5 and result.stops == 30
    con = db.connect(settings, read_only=True)
    try:
        assert con.execute("SELECT count(*) FROM routes").fetchone() == (5,)
        assert con.execute("SELECT count(*) FROM stops").fetchone() == (30,)
    finally:
        con.close()
    assert (settings.lake_dir / "static/routes/date=2026-12-01/data.parquet").exists()
    assert (settings.lake_dir / "static/stops/date=2026-12-01/data.parquet").exists()


@respx.mock
async def test_sync_is_idempotent(settings: Settings) -> None:
    mock_static()
    await static_sync.run(settings)
    await static_sync.run(settings)
    con = db.connect(settings, read_only=True)
    try:
        assert con.execute("SELECT count(*) FROM routes").fetchone() == (5,)
        assert con.execute("SELECT count(*) FROM stops").fetchone() == (30,)
        assert con.execute("SELECT count(*) FROM sub_route_map").fetchone() == (5,)
    finally:
        con.close()


@respx.mock
async def test_sub_route_map_translates_bus_data(settings: Settings) -> None:
    # The fixture excerpts don't share ids, so build a route whose pathAttributeId matches
    # the first BusData record's RouteID.
    bus = fixture_json(FeedName.BUS_DATA)["BusInfo"][0]
    route = dict(fixture_json(FeedName.ROUTE)["BusInfo"][0])
    route.update(Id=999, pathAttributeId=int(bus["RouteID"]), nameZh="測試")
    routes = parse_feed(FeedName.ROUTE, make_payload("2026/12/01 09:00:00", [route]))
    stops = parse_feed(FeedName.STOP, fixture_bytes(FeedName.STOP))
    static_sync.store(settings, routes, stops)
    snap = parse_feed(FeedName.BUS_DATA, fixture_bytes(FeedName.BUS_DATA))
    con = db.connect(settings, read_only=True)
    try:
        row = con.execute(
            "SELECT route_id, name_zh FROM sub_route_map WHERE sub_route_id = ?",
            [snap.records[0].sub_route_id],
        ).fetchone()
    finally:
        con.close()
    assert row == (999, "測試")


@respx.mock
async def test_route_stops_distance(settings: Settings) -> None:
    stop = fixture_json(FeedName.STOP)["BusInfo"][0]
    stops = [
        {
            **stop,
            "Id": 1,
            "routeId": 10422,
            "goBack": "0",
            "seqNo": 1,
            "longitude": "121.5000",
            "latitude": "25.0000",
        },
        {
            **stop,
            "Id": 2,
            "routeId": 10422,
            "goBack": "0",
            "seqNo": 2,
            "longitude": "121.5000",
            "latitude": "25.0100",
        },
        {
            **stop,
            "Id": 3,
            "routeId": 10422,
            "goBack": "1",
            "seqNo": 1,
            "longitude": "121.5000",
            "latitude": "25.0100",
        },
    ]
    static_sync.store(
        settings,
        parse_feed(FeedName.ROUTE, fixture_bytes(FeedName.ROUTE)),
        parse_feed(FeedName.STOP, make_payload("2026/12/01 09:00:00", stops)),
    )
    con = db.connect(settings, read_only=True)
    try:
        rows = con.execute(
            "SELECT stop_id, dist_from_prev_m, route_name FROM route_stops ORDER BY go_back, seq_no"
        ).fetchall()
    finally:
        con.close()
    assert rows[0][1] is None and rows[2][1] is None  # first stop of each direction
    assert 1100 < rows[1][1] < 1125  # 0.01° latitude ≈ 1112 m
    assert rows[0][2] == "617"
