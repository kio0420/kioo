from __future__ import annotations

from typing import Any

import httpx
import pytest
import respx

from tbp import static_sync
from tbp.config import Settings
from tbp.feeds.client import parse_feed
from tbp.feeds.models import City, FeedName
from tbp.storage import db
from tests.conftest import feed_url, fixture_bytes, fixture_json, make_payload


def mock_static(city: City, status: int = 200) -> None:
    for feed in (FeedName.ROUTE, FeedName.STOP):
        respx.get(feed_url(city, feed)).mock(
            return_value=httpx.Response(
                status, content=fixture_bytes(city, feed) if status == 200 else b""
            )
        )


def query(settings: Settings, sql: str, params: list[Any] | None = None) -> list[tuple[Any, ...]]:
    con = db.connect(settings, read_only=True)
    try:
        return con.execute(sql, params or []).fetchall()
    finally:
        con.close()


def distinct_ids(city: City) -> int:
    return len({r["Id"] for r in fixture_json(city, FeedName.ROUTE)["BusInfo"]})


def route_row(**kw: Any) -> dict[str, Any]:
    base = dict(fixture_json(City.TPE, FeedName.ROUTE)["BusInfo"][0])
    base.update(kw)
    return base


@respx.mock
async def test_sync_both_cities(settings: Settings) -> None:
    mock_static(City.TPE)
    mock_static(City.NTPC)
    results = await static_sync.run(settings)
    assert [r.city for r in results] == [City.TPE, City.NTPC]
    counts = dict(query(settings, "SELECT city, count(*) FROM stops GROUP BY city"))
    assert counts == {"TPE": 30, "NTPC": 30}
    for name in ("routes", "sub_routes", "stops"):
        for city in City:
            assert (settings.lake_dir / "static" / name / f"city={city.value}").is_dir()


@respx.mock
async def test_one_city_failing_keeps_the_other(settings: Settings) -> None:
    mock_static(City.TPE)
    mock_static(City.NTPC, status=404)
    results = await static_sync.run(settings)
    assert [r.city for r in results] == [City.TPE]
    assert query(settings, "SELECT DISTINCT city FROM routes") == [("TPE",)]


@respx.mock
async def test_all_cities_failing_raises(settings: Settings) -> None:
    mock_static(City.TPE, status=404)
    mock_static(City.NTPC, status=404)
    with pytest.raises(RuntimeError, match="every city"):
        await static_sync.run(settings)


@respx.mock
async def test_sync_is_idempotent_and_per_city(settings: Settings) -> None:
    mock_static(City.TPE)
    mock_static(City.NTPC)
    await static_sync.run(settings)
    await static_sync.run(settings)
    await static_sync.run(settings, [City.NTPC])  # re-syncing one city keeps the other
    rows = dict(query(settings, "SELECT city, count(*) FROM routes GROUP BY city"))
    assert rows == {"TPE": distinct_ids(City.TPE), "NTPC": distinct_ids(City.NTPC)}
    assert query(
        settings, "SELECT count(*), count(DISTINCT (city, sub_route_id)) FROM sub_route_map"
    ) == [(query(settings, "SELECT count(*) FROM sub_routes")[0][0],) * 2]


def test_duplicate_sub_route_rows_collapse(settings: Settings) -> None:
    """GetRoute repeats a sub route once per operator (some rows fully identical)."""
    rows = [
        route_row(
            Id=500, pathAttributeId=5001, nameZh="聯營1", providerId=1, providerName="甲客運"
        ),
        route_row(
            Id=500, pathAttributeId=5001, nameZh="聯營1", providerId=2, providerName="乙客運"
        ),
        route_row(
            Id=500, pathAttributeId=5001, nameZh="聯營1", providerId=2, providerName="乙客運"
        ),
        route_row(
            Id=500, pathAttributeId=5002, nameZh="聯營1", providerId=1, providerName="甲客運"
        ),
        route_row(Id=600, pathAttributeId=6001, nameZh="單營", providerId=3, providerName="丙客運"),
    ]
    routes = parse_feed(City.TPE, FeedName.ROUTE, make_payload("2026/12/01 09:00:00", rows))
    stops = parse_feed(City.TPE, FeedName.STOP, fixture_bytes(City.TPE, FeedName.STOP))
    result = static_sync.store(settings, routes, stops)
    assert (result.route_rows, result.routes, result.sub_routes) == (5, 2, 3)
    assert query(settings, "SELECT count(*) FROM sub_routes WHERE path_attribute_id = 5001") == [
        (1,)
    ]
    assert query(settings, "SELECT providers, sub_route_count FROM routes WHERE id = 500") == [
        (["甲客運", "乙客運"], 2)
    ]
    assert query(settings, "SELECT providers FROM sub_routes WHERE path_attribute_id = 5001") == [
        (["甲客運", "乙客運"],)
    ]
    # joins through the static tables no longer fan out
    assert query(settings, "SELECT count(*) FROM sub_route_map") == [(3,)]


def test_sub_route_pointing_at_two_routes_is_rejected() -> None:
    rows = [route_row(Id=1, pathAttributeId=10), route_row(Id=2, pathAttributeId=10)]
    routes = parse_feed(City.TPE, FeedName.ROUTE, make_payload("2026/12/01 09:00:00", rows))
    with pytest.raises(static_sync.StaticDataError):
        static_sync.collapse_routes(City.TPE, routes.records)


def test_same_ids_in_both_cities_stay_apart(settings: Settings) -> None:
    rows = [route_row(Id=777, pathAttributeId=7770, nameZh="X")]
    stop = dict(fixture_json(City.TPE, FeedName.STOP)["BusInfo"][0], Id=1, routeId=777)
    for city, name in ((City.TPE, "臺北線"), (City.NTPC, "新北線")):
        rows[0]["nameZh"] = name
        static_sync.store(
            settings,
            parse_feed(city, FeedName.ROUTE, make_payload("2026/12/01 09:00:00", rows)),
            parse_feed(city, FeedName.STOP, make_payload("2026/12/01 09:00:00", [stop])),
        )
    assert query(settings, "SELECT city, route_id, name_zh FROM sub_route_map ORDER BY city") == [
        ("NTPC", 777, "新北線"),
        ("TPE", 777, "臺北線"),
    ]
    assert query(settings, "SELECT count(*) FROM route_stops") == [(2,)]


def test_sub_route_map_translates_bus_data(settings: Settings) -> None:
    bus = fixture_json(City.NTPC, FeedName.BUS_DATA)["BusInfo"][0]
    rows = [route_row(Id=999, pathAttributeId=int(bus["RouteID"]), nameZh="測試")]
    static_sync.store(
        settings,
        parse_feed(City.NTPC, FeedName.ROUTE, make_payload("2026/12/01 09:00:00", rows, bom=False)),
        parse_feed(City.NTPC, FeedName.STOP, fixture_bytes(City.NTPC, FeedName.STOP)),
    )
    snap = parse_feed(City.NTPC, FeedName.BUS_DATA, fixture_bytes(City.NTPC, FeedName.BUS_DATA))
    got = query(
        settings,
        "SELECT route_id, name_zh FROM sub_route_map WHERE city = 'NTPC' AND sub_route_id = ?",
        [snap.records[0].sub_route_id],
    )
    assert got == [(999, "測試")]


def test_route_stops_distance(settings: Settings) -> None:
    stop = fixture_json(City.TPE, FeedName.STOP)["BusInfo"][0]
    stops = [
        {
            **stop,
            "Id": 1,
            "routeId": 10422,
            "goBack": "0",
            "seqNo": 1,
            "longitude": "121.5",
            "latitude": "25.00",
        },
        {
            **stop,
            "Id": 2,
            "routeId": 10422,
            "goBack": "0",
            "seqNo": 2,
            "longitude": "121.5",
            "latitude": "25.01",
        },
        {
            **stop,
            "Id": 3,
            "routeId": 10422,
            "goBack": "1",
            "seqNo": 1,
            "longitude": "121.5",
            "latitude": "25.01",
        },
    ]
    static_sync.store(
        settings,
        parse_feed(City.TPE, FeedName.ROUTE, fixture_bytes(City.TPE, FeedName.ROUTE)),
        parse_feed(City.TPE, FeedName.STOP, make_payload("2026/12/01 09:00:00", stops)),
    )
    rows = query(
        settings,
        "SELECT stop_id, dist_from_prev_m, route_name FROM route_stops ORDER BY go_back, seq_no",
    )
    assert rows[0][1] is None and rows[2][1] is None  # first stop of each direction
    assert 1100 < rows[1][1] < 1125  # 0.01° latitude ≈ 1112 m
    assert rows[0][2] == "617"


def test_old_layout_tables_are_recreated(settings: Settings) -> None:
    con = db.connect(settings)
    con.execute("CREATE TABLE routes AS SELECT 1 AS id, 2 AS path_attribute_id")  # pre-T12
    con.close()
    static_sync.store(
        settings,
        parse_feed(City.TPE, FeedName.ROUTE, fixture_bytes(City.TPE, FeedName.ROUTE)),
        parse_feed(City.TPE, FeedName.STOP, fixture_bytes(City.TPE, FeedName.STOP)),
    )
    assert query(settings, "SELECT count(*), min(city) FROM routes") == [
        (distinct_ids(City.TPE), "TPE")
    ]


def _snap(feed: FeedName, rows: list[dict[str, Any]]) -> Any:
    return parse_feed(City.TPE, feed, make_payload("2026/12/02 09:00:00", rows))


def test_empty_or_shrunken_snapshot_is_rejected(settings: Settings) -> None:
    routes = parse_feed(City.TPE, FeedName.ROUTE, fixture_bytes(City.TPE, FeedName.ROUTE))
    stops = parse_feed(City.TPE, FeedName.STOP, fixture_bytes(City.TPE, FeedName.STOP))
    static_sync.store(settings, routes, stops)
    n_routes = query(settings, "SELECT count(*) FROM routes")[0][0]
    assert n_routes > 2

    # GetRoute with an empty BusInfo: rejected, nothing replaced
    with pytest.raises(static_sync.StaticDataError, match="no rows"):
        static_sync.store(settings, _snap(FeedName.ROUTE, []), stops)
    # a GetRoute with only one route left: rejected as a suspicious shrink
    one = [route_row(Id=1, pathAttributeId=10)]
    with pytest.raises(static_sync.StaticDataError, match="previous snapshot"):
        static_sync.store(settings, _snap(FeedName.ROUTE, one), stops)
    assert query(settings, "SELECT count(*) FROM routes")[0][0] == n_routes

    # --force accepts it
    static_sync.store(settings, _snap(FeedName.ROUTE, one), stops, force=True)
    assert query(settings, "SELECT count(*) FROM routes")[0][0] == 1


def test_mostly_invalid_snapshot_is_rejected(settings: Settings) -> None:
    rows = [route_row(Id=1, pathAttributeId=10)] + [{"Id": "x"} for _ in range(5)]
    stops = parse_feed(City.TPE, FeedName.STOP, fixture_bytes(City.TPE, FeedName.STOP))
    with pytest.raises(static_sync.StaticDataError, match="invalid"):
        static_sync.store(settings, _snap(FeedName.ROUTE, rows), stops)
