from __future__ import annotations

import time
from datetime import date, datetime
from pathlib import Path

import httpx
import pyarrow as pa
import pytest
import respx
from fastapi.testclient import TestClient

from tbp.api.app import create_app
from tbp.api.live import LiveState, StaticData
from tbp.config import Settings
from tbp.feeds.client import FeedClient, parse_feed
from tbp.feeds.models import TAIPEI, FeedName
from tbp.storage import lake
from tests.conftest import BASE_URL, fixture_bytes, fixture_json

NOW = datetime(2026, 12, 1, 9, 5, tzinfo=TAIPEI)


def static() -> StaticData:
    bus = fixture_json(FeedName.BUS_DATA)["BusInfo"][0]
    routes = [
        {
            "id": 1,
            "path_attribute_id": int(bus["RouteID"]),
            "name_zh": "測試線",
            "departure_zh": "甲",
            "destination_zh": "乙",
            "provider_name": "X",
            "peak_headway": 10,
            "off_peak_headway": 15,
        },
        {"id": 10471, "path_attribute_id": 104710, "name_zh": "ETA線"},
    ]
    stops = [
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
    ]
    return StaticData.from_rows(routes, stops, "test")


def make_client(settings: Settings, now: datetime = NOW, with_data: bool = True) -> TestClient:
    s = settings.model_copy(update={"api_live_poll": False})
    live = LiveState(s, now=lambda: now)
    if with_data:
        live.static = static()
        live.set_snapshot(parse_feed(FeedName.BUS_DATA, fixture_bytes(FeedName.BUS_DATA)))
        live.set_snapshot(parse_feed(FeedName.ESTIMATE_TIME, fixture_bytes(FeedName.ESTIMATE_TIME)))
    return TestClient(create_app(s, live=live))


def test_buses_geojson(settings: Settings) -> None:
    r = make_client(settings).get("/live/buses.geojson")
    assert r.status_code == 200
    assert r.headers["cache-control"] == "public, max-age=10"
    fc = r.json()
    assert fc["type"] == "FeatureCollection"
    raw = fixture_json(FeedName.BUS_DATA)["BusInfo"]
    on_duty = [b for b in raw if b["DutyStatus"] != "2"]
    assert len(fc["features"]) == len(on_duty)
    f = next(x for x in fc["features"] if x["properties"]["bus_id"] == raw[0]["BusID"])
    assert f["geometry"]["coordinates"] == [float(raw[0]["Longitude"]), float(raw[0]["Latitude"])]
    p = f["properties"]
    assert p["route_id"] == 1 and p["route_name"] == "測試線"
    assert p["sub_route_id"] == int(raw[0]["RouteID"])
    assert p["age_s"] == 79  # 09:03:41 -> 09:05:00
    assert set(p) >= {
        "bus_id",
        "route_id",
        "route_name",
        "sub_route_id",
        "go_back",
        "speed_kmh",
        "azimuth",
        "bus_status",
        "data_time",
        "age_s",
    }
    for x in fc["features"]:
        lon, lat = x["geometry"]["coordinates"]
        assert 120 < lon < 123 and 24 < lat < 26  # [lon, lat] order


def test_route_filter(settings: Settings) -> None:
    fc = make_client(settings).get("/live/buses.geojson?route=1").json()
    assert fc["features"] and all(f["properties"]["route_id"] == 1 for f in fc["features"])
    assert make_client(settings).get("/live/buses.geojson?route=999").json()["features"] == []


def test_old_positions_are_dropped(settings: Settings) -> None:
    late = datetime(2026, 12, 1, 9, 9, 30, tzinfo=TAIPEI)
    fc = make_client(settings, now=late).get("/live/buses.geojson").json()
    raw = fixture_json(FeedName.BUS_DATA)["BusInfo"]
    fresh = [b for b in raw if b["DutyStatus"] != "2" and b["DataTime"] >= "2026-12-01 09:04:30"]
    assert len(fc["features"]) == len(fresh)
    assert all(f["properties"]["age_s"] <= 300 for f in fc["features"])


def test_routes_and_stops(settings: Settings) -> None:
    c = make_client(settings)
    r = c.get("/routes")
    assert r.status_code == 200 and r.headers["cache-control"] == "public, max-age=3600"
    assert {x["name_zh"] for x in r.json()} == {"測試線", "ETA線"}
    s = c.get("/routes/10471/stops").json()
    assert [x["name_zh"] for x in s["back"]] == ["A站", "B站"]
    assert [x["name_zh"] for x in s["go"]] == ["C站"]
    assert c.get("/routes/424242/stops").status_code == 404


def test_eta_text(settings: Settings) -> None:
    data = make_client(settings).get("/routes/10471/eta").json()
    by_stop = {x["stop_id"]: x for x in data["stops"]}
    assert by_stop[187095]["eta_seconds"] == 1086 and by_stop[187095]["text"] == "18 分"
    assert by_stop[187094]["eta_code"] == -1 and by_stop[187094]["text"] == "尚未發車"


def test_503_before_data(settings: Settings) -> None:
    c = make_client(settings, with_data=False)
    assert c.get("/live/buses.geojson").status_code == 503
    assert c.get("/routes").status_code == 503
    h = c.get("/health")
    assert h.status_code == 200 and h.json()["buses"] == 0


def test_health(settings: Settings) -> None:
    h = make_client(settings).get("/health").json()
    assert h["status"] == "ok" and h["buses"] == 30 and h["routes"] == 2


def test_cors(settings: Settings) -> None:
    r = make_client(settings).get("/health", headers={"Origin": "https://example.github.io"})
    assert r.headers["access-control-allow-origin"] == "*"


def test_openapi_docs(settings: Settings) -> None:
    c = make_client(settings)
    assert c.get("/docs").status_code == 200
    assert "/live/buses.geojson" in c.get("/openapi.json").json()["paths"]


def test_headway_stats(settings: Settings) -> None:
    c = make_client(settings)
    assert c.get("/stats/headways?route_id=1").status_code == 503
    from tbp.derive.schemas import DERIVED_SCHEMAS

    schema = DERIVED_SCHEMAS["headways"]
    rows = [
        {n: None for n in schema.names}
        | {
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
        date(2026, 11, 30),
        pa.Table.from_pylist(rows, schema),
    )
    data = c.get("/stats/headways?route_id=1").json()
    assert data["date"] == "2026-11-30"
    (row,) = data["by_hour"]
    assert row["n"] == 3 and row["median_headway_s"] == 600
    assert row["bunching_rate"] == pytest.approx(1 / 3)
    assert c.get("/stats/headways?route_id=1&date=2026-01-01").status_code == 404


def test_serves_web(settings: Settings, tmp_path: Path) -> None:
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<h1>map</h1>", encoding="utf-8")
    s = settings.model_copy(update={"web_dir": web, "api_live_poll": False})
    c = TestClient(create_app(s, live=LiveState(s)))
    assert "map" in c.get("/").text
    assert c.get("/health").status_code == 200


@respx.mock
def test_live_poller(settings: Settings) -> None:
    for feed in FeedName:
        respx.get(f"{BASE_URL}{feed.value}.gz").mock(
            return_value=httpx.Response(200, content=fixture_bytes(feed))
        )
    s = settings.model_copy(update={"api_live_poll": True})
    live = LiveState(s, client_factory=lambda: FeedClient(s, retry_delays=()), now=lambda: NOW)
    with TestClient(create_app(s, live=live)) as c:
        for _ in range(100):
            if c.get("/health").json()["buses"]:
                break
            time.sleep(0.02)
        assert c.get("/health").json()["buses"] == 30
        assert c.get("/routes").status_code == 200  # static fetched by the poller (no lake)
        assert c.get("/routes/10471/eta").status_code in (200, 404)
