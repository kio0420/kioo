from __future__ import annotations

import time
from datetime import date, datetime
from pathlib import Path
from typing import Any

import httpx
import pyarrow as pa
import pytest
import respx
from fastapi.testclient import TestClient

from tbp.api.app import create_app
from tbp.api.live import LiveState
from tbp.catalog import RouteCatalog
from tbp.config import Settings
from tbp.derive.schemas import DERIVED_SCHEMAS
from tbp.feeds.client import FeedClient, parse_feed
from tbp.feeds.models import TAIPEI, City, FeedName
from tbp.storage import lake
from tests.conftest import feed_url, fixture_bytes, fixture_json

NOW = datetime(2026, 12, 1, 9, 5, tzinfo=TAIPEI)
NTPC_NOW = datetime(2026, 12, 1, 10, 24, tzinfo=TAIPEI)


def catalog() -> RouteCatalog:
    cat = RouteCatalog()
    tpe_bus = fixture_json(City.TPE, FeedName.BUS_DATA)["BusInfo"][0]
    cat.add_city(
        City.TPE,
        [
            {
                "id": 1,
                "name_zh": "測試線",
                "departure_zh": "甲",
                "destination_zh": "乙",
                "providers": ["X客運"],
                "peak_headway": 10,
                "off_peak_headway": 15,
            },
            {"id": 10471, "name_zh": "ETA線", "providers": []},
        ],
        [
            {"path_attribute_id": int(tpe_bus["RouteID"]), "route_id": 1},
            {"path_attribute_id": 104710, "route_id": 10471},
        ],
        [
            {
                "id": 187095,
                "route_id": 10471,
                "go_back": 1,
                "seq_no": 2,
                "name_zh": "B站",
                "lon": 121.5,
                "lat": 25.01,
            },
            {
                "id": 187094,
                "route_id": 10471,
                "go_back": 1,
                "seq_no": 1,
                "name_zh": "A站",
                "lon": 121.5,
                "lat": 25.0,
            },
            {
                "id": 187090,
                "route_id": 10471,
                "go_back": 0,
                "seq_no": 1,
                "name_zh": "C站",
                "lon": 121.5,
                "lat": 25.0,
            },
        ],
        "test",
    )
    ntpc_bus = fixture_json(City.NTPC, FeedName.BUS_DATA)["BusInfo"][0]
    cat.add_city(
        City.NTPC,
        [{"id": 1, "name_zh": "臺北新北線", "providers": ["Y客運", "Z客運"]}],  # same id as TPE
        [{"path_attribute_id": int(ntpc_bus["RouteID"]), "route_id": 1}],
        [],
        "test",
    )
    return cat


def make_client(
    settings: Settings,
    now: datetime = NOW,
    with_data: bool = True,
    cities: list[City] | None = None,
) -> TestClient:
    s = settings.model_copy(
        update={"api_live_poll": False, "cities": cities or [City.TPE, City.NTPC]}
    )
    live = LiveState(s, now=lambda: now)
    if with_data:
        live.catalog = catalog()
        for city in s.cities:
            for feed in (FeedName.BUS_DATA, FeedName.ESTIMATE_TIME, FeedName.BUS_EVENT):
                live.set_snapshot(parse_feed(city, feed, fixture_bytes(city, feed)))
    return TestClient(create_app(s, live=live))


def features(c: TestClient, query: str = "") -> list[dict[str, Any]]:
    r = c.get(f"/live/buses.geojson{query}")
    assert r.status_code == 200, r.text
    return list(r.json()["features"])


def test_buses_geojson(settings: Settings) -> None:
    c = make_client(settings)
    r = c.get("/live/buses.geojson?city=TPE")
    assert r.headers["cache-control"] == "public, max-age=10"
    fc = r.json()
    assert fc["type"] == "FeatureCollection"
    raw = fixture_json(City.TPE, FeedName.BUS_DATA)["BusInfo"]
    assert len(fc["features"]) == len([b for b in raw if b["DutyStatus"] != "2"])
    f = next(x for x in fc["features"] if x["properties"]["bus_id"] == raw[0]["BusID"])
    assert f["geometry"]["coordinates"] == [float(raw[0]["Longitude"]), float(raw[0]["Latitude"])]
    p = f["properties"]
    assert (p["city"], p["city_zh"]) == ("TPE", "臺北市")
    assert p["route_id"] == 1 and p["route_name"] == "測試線"
    assert p["age_s"] == 79  # 09:03:41 -> 09:05:00
    for x in fc["features"]:
        lon, lat = x["geometry"]["coordinates"]
        assert 120 < lon < 123 and 24 < lat < 26  # [lon, lat] order


def test_both_cities_on_the_map(settings: Settings) -> None:
    c = make_client(settings, now=NTPC_NOW)
    cities = {f["properties"]["city"] for f in features(c)}
    assert "NTPC" in cities  # TPE fixture data is > 5 min old at NTPC_NOW
    ntpc = features(c, "?city=NTPC")
    assert ntpc and all(f["properties"]["city"] == "NTPC" for f in ntpc)
    assert all(f["properties"]["city"] == "TPE" for f in features(c, "?city=TPE"))


def test_route_filter_is_per_city(settings: Settings) -> None:
    c = make_client(settings, now=NTPC_NOW)
    ntpc = features(c, "?city=NTPC&route=1")
    assert ntpc and all(f["properties"]["route_name"] == "臺北新北線" for f in ntpc)
    tpe = features(make_client(settings), "?city=TPE&route=1")
    assert tpe and all(f["properties"]["route_name"] == "測試線" for f in tpe)


def test_old_positions_are_dropped(settings: Settings) -> None:
    late = datetime(2026, 12, 1, 9, 9, 30, tzinfo=TAIPEI)
    fc = features(make_client(settings, now=late), "?city=TPE")
    raw = fixture_json(City.TPE, FeedName.BUS_DATA)["BusInfo"]
    fresh = [b for b in raw if b["DutyStatus"] != "2" and b["DataTime"] >= "2026-12-01 09:04:30"]
    assert len(fc) == len(fresh)


def test_routes_search(settings: Settings) -> None:
    c = make_client(settings)
    r = c.get("/routes")
    assert r.status_code == 200 and r.headers["cache-control"] == "public, max-age=3600"
    assert {(x["city"], x["name_zh"]) for x in r.json()} == {
        ("TPE", "測試線"),
        ("TPE", "ETA線"),
        ("NTPC", "臺北新北線"),
    }
    hits = c.get("/routes", params={"q": "台北"}).json()  # 台 == 臺
    assert [(h["city"], h["name_zh"], h["city_zh"]) for h in hits] == [
        ("NTPC", "臺北新北線", "新北市")
    ]
    assert hits[0]["providers"] == ["Y客運", "Z客運"]
    assert c.get("/routes", params={"q": "線", "city": "TPE"}).json()[0]["city"] == "TPE"


def test_stops_by_city(settings: Settings) -> None:
    c = make_client(settings)
    s = c.get("/routes/TPE/10471/stops").json()
    assert s["city"] == "TPE"
    assert [x["name_zh"] for x in s["back"]] == ["A站", "B站"]
    assert [x["name_zh"] for x in s["go"]] == ["C站"]
    assert c.get("/routes/NTPC/10471/stops").status_code == 404
    assert c.get("/routes/tpe/10471/stops").status_code == 200  # case-insensitive city


def test_old_paths_explain_new_ones(settings: Settings) -> None:
    c = make_client(settings)
    for what in ("stops", "eta"):
        r = c.get(f"/routes/10471/{what}")
        assert r.status_code == 404
        assert f"/routes/{{city}}/10471/{what}" in r.json()["detail"]
        assert "TPE" in r.json()["detail"] and "NTPC" in r.json()["detail"]


def test_eta(settings: Settings) -> None:
    data = make_client(settings).get("/routes/TPE/10471/eta").json()
    by_stop = {x["stop_id"]: x for x in data["stops"]}
    assert by_stop[187095]["eta_seconds"] == 1086 and by_stop[187095]["text"] == "18 分"
    assert by_stop[187094]["eta_code"] == -1 and by_stop[187094]["text"] == "尚未發車"
    assert [x["seq_no"] for x in data["stops"]] == [1, 1, 2]  # go first, then back by seq
    assert data["city"] == "TPE"


def test_unknown_city(settings: Settings) -> None:
    c = make_client(settings)
    assert c.get("/routes/KHH/1/eta").status_code == 404
    assert c.get("/live/buses.geojson?city=KHH").status_code == 422


def test_city_not_served(settings: Settings) -> None:
    c = make_client(settings, cities=[City.TPE])
    assert c.get("/routes/NTPC/1/stops").status_code == 404


def test_503_before_data(settings: Settings) -> None:
    c = make_client(settings, with_data=False)
    assert c.get("/live/buses.geojson").status_code == 503
    assert c.get("/routes").status_code == 503
    h = c.get("/health")
    assert h.status_code == 200 and h.json()["buses"] == 0


def test_health_per_city(settings: Settings) -> None:
    h = make_client(settings).get("/health").json()
    assert h["status"] == "ok" and h["buses"] == 60 and h["routes"] == 3
    assert h["cities"]["NTPC"]["buses"] == 30 and h["cities"]["TPE"]["name_zh"] == "臺北市"


def test_cors(settings: Settings) -> None:
    r = make_client(settings).get("/health", headers={"Origin": "https://example.github.io"})
    assert r.headers["access-control-allow-origin"] == "*"


def test_openapi_docs(settings: Settings) -> None:
    c = make_client(settings)
    assert c.get("/docs").status_code == 200
    paths = c.get("/openapi.json").json()["paths"]
    assert "/routes/{city}/{route_id}/eta" in paths and "/routes/{route_id}/eta" not in paths


def test_headway_stats(settings: Settings) -> None:
    c = make_client(settings)
    assert c.get("/stats/headways?city=TPE&route_id=1").status_code == 503
    schema = DERIVED_SCHEMAS["headways"]
    rows = [
        {n: None for n in schema.names}
        | {
            "city": "TPE",
            "route_id": 1,
            "go_back": 0,
            "hour": 8,
            "headway_s": h,
            "scheduled_headway_s": 600,
            "is_bunching": h < 150,
            "is_gap": False,
        }
        for h in (100, 600, 700)
    ]
    lake.write_partition(
        settings.lake_dir / "derived",
        "headways",
        City.TPE,
        date(2026, 11, 30),
        pa.Table.from_pylist(rows, schema),
    )
    data = c.get("/stats/headways?city=TPE&route_id=1").json()
    assert data["date"] == "2026-11-30" and data["city"] == "TPE"
    (row,) = data["by_hour"]
    assert row["n"] == 3 and row["median_headway_s"] == 600
    assert row["bunching_rate"] == pytest.approx(1 / 3)
    assert c.get("/stats/headways?city=TPE&route_id=1&date=2026-01-01").status_code == 404
    # route id 1 exists in both cities -> city is required
    assert c.get("/stats/headways?route_id=1").status_code == 422
    assert c.get("/stats/headways?city=NTPC&route_id=1").status_code == 503


def test_serves_web(settings: Settings, tmp_path: Path) -> None:
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<h1>map</h1>", encoding="utf-8")
    s = settings.model_copy(update={"web_dir": web, "api_live_poll": False})
    c = TestClient(create_app(s, live=LiveState(s)))
    assert "map" in c.get("/").text
    assert c.get("/health").status_code == 200


@respx.mock
def test_live_poller_both_cities(settings: Settings) -> None:
    for city in City:
        for feed in (
            FeedName.BUS_DATA,
            FeedName.ESTIMATE_TIME,
            FeedName.BUS_EVENT,
            FeedName.ROUTE,
            FeedName.STOP,
        ):
            respx.get(feed_url(city, feed)).mock(
                return_value=httpx.Response(200, content=fixture_bytes(city, feed))
            )
    s = settings.model_copy(update={"api_live_poll": True})
    live = LiveState(s, client_factory=lambda: FeedClient(s, retry_delays=()), now=lambda: NOW)
    with TestClient(create_app(s, live=live)) as c:
        for _ in range(150):
            h = c.get("/health").json()
            if h["cities"]["TPE"]["buses"] and h["cities"]["NTPC"]["buses"]:
                break
            time.sleep(0.02)
        assert h["cities"]["TPE"]["buses"] == 30 and h["cities"]["NTPC"]["buses"] == 30
        assert h["cities"]["NTPC"]["static_source"] == "feed"  # no lake: fetched by the poller
        assert {x["city"] for x in c.get("/routes").json()} == {"TPE", "NTPC"}


@respx.mock
def test_live_poller_one_city_down(settings: Settings) -> None:
    for feed in (
        FeedName.BUS_DATA,
        FeedName.ESTIMATE_TIME,
        FeedName.BUS_EVENT,
        FeedName.ROUTE,
        FeedName.STOP,
    ):
        respx.get(feed_url(City.TPE, feed)).mock(
            return_value=httpx.Response(200, content=fixture_bytes(City.TPE, feed))
        )
        respx.get(feed_url(City.NTPC, feed)).mock(return_value=httpx.Response(500))
    s = settings.model_copy(update={"api_live_poll": True})
    live = LiveState(s, client_factory=lambda: FeedClient(s, retry_delays=()), now=lambda: NOW)
    with TestClient(create_app(s, live=live)) as c:
        for _ in range(150):
            h = c.get("/health").json()
            if h["cities"]["TPE"]["buses"] and h["cities"]["NTPC"]["last_error"]:
                break
            time.sleep(0.02)
        assert h["cities"]["TPE"]["buses"] == 30
        assert h["cities"]["NTPC"]["buses"] == 0 and h["cities"]["NTPC"]["last_error"]
        assert h["status"] == "degraded"


@respx.mock
def test_health_does_not_leak_error_details(
    settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    """/health is public: report the failing step and error type, not hosts or paths."""
    secret_host = "10.9.8.7:3128"
    secret_path = "/var/lib/tbp/lake/static/routes"
    for feed in (FeedName.BUS_DATA, FeedName.ESTIMATE_TIME, FeedName.BUS_EVENT):
        respx.get(feed_url(City.TPE, feed)).mock(
            side_effect=httpx.ConnectError(f"proxy {secret_host} refused the connection")
        )
        respx.get(feed_url(City.NTPC, feed)).mock(
            return_value=httpx.Response(200, content=fixture_bytes(City.NTPC, feed))
        )

    class BrokenStatic(LiveState):
        async def refresh_static(self, client: FeedClient, cities: Any) -> None:
            if City.NTPC in cities:
                raise OSError(f"permission denied: {secret_path}")

    s = settings.model_copy(update={"api_live_poll": True})
    live = BrokenStatic(s, client_factory=lambda: FeedClient(s, retry_delays=()), now=lambda: NOW)
    with TestClient(create_app(s, live=live)) as c:
        for _ in range(150):
            h = c.get("/health").json()
            tpe, ntpc = h["cities"]["TPE"]["last_error"], h["cities"]["NTPC"]["last_error"]
            if tpe and ntpc and "route/stop" in ntpc:
                break
            time.sleep(0.02)
        body = c.get("/health").text
    assert secret_host not in body and secret_path not in body
    assert tpe.endswith("FeedFetchError") and "GetBusEvent" in tpe
    assert ntpc.endswith("route/stop refresh: OSError")
    # operators still get the full details in the log
    assert secret_host in caplog.text and secret_path in caplog.text


def test_duplicate_city_does_not_multiply_features(settings: Settings) -> None:
    c = make_client(settings)
    once = features(c, "?city=TPE")
    assert len(features(c, "?city=" + ",".join(["TPE", "tpe", "臺北市"]))) == len(once)
    assert c.get("/live/buses.geojson?city=" + ",".join(["TPE"] * 1000)).status_code == 422
    both = features(c, "?city=TPE,NTPC,TPE")
    assert len(both) == len(once) + len(features(c, "?city=NTPC"))


def test_city_not_served_is_rejected(settings: Settings) -> None:
    c = make_client(settings, cities=[City.TPE])
    r = c.get("/live/buses.geojson?city=TPE,NTPC")
    assert r.status_code == 422 and "NTPC" in r.json()["detail"]
