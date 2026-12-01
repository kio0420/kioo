from __future__ import annotations

import csv
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import pyarrow as pa
import pytest

from tbp.analysis.reports import INSUFFICIENT, build_report
from tbp.config import Settings
from tbp.derive.schemas import DERIVED_SCHEMAS
from tbp.feeds.models import TAIPEI, City
from tbp.storage import db, lake

D = date(2026, 11, 30)


def t(h: int, m: int = 0) -> datetime:
    return datetime(2026, 11, 30, h, m, tzinfo=TAIPEI)


NTPC_ROUTE = 8  # 小8 is a New Taipei route in this fixture


def city_of(r: dict[str, Any]) -> str:
    return "NTPC" if r.get("route_id") == NTPC_ROUTE or r.get("id") == NTPC_ROUTE else "TPE"


def put(lake_dir: Path, table: str, rows: list[dict[str, Any]]) -> None:
    schema = DERIVED_SCHEMAS[table]
    for city in City:
        full = [
            {c: r.get(c) for c in schema.names} | {"city": city.value}
            for r in rows
            if city_of(r) == city.value
        ]
        if full:
            lake.write_partition(
                lake_dir / "derived", table, city, D, pa.Table.from_pylist(full, schema)
            )


def put_static(lake_dir: Path, name: str, schema: pa.Schema, rows: list[dict[str, Any]]) -> None:
    for city in City:
        full = [
            {c: r.get(c) for c in schema.names} | {"city": city.value}
            for r in rows
            if city_of(r) == city.value
        ]
        lake.write_partition(lake_dir / "static", name, city, D, pa.Table.from_pylist(full, schema))


@pytest.fixture
def report_settings(settings: Settings) -> Settings:
    d = settings.lake_dir
    routes = [
        {c: None for c in db.ROUTES_SCHEMA.names} | {"id": 7, "name_zh": "307"},
        {c: None for c in db.ROUTES_SCHEMA.names} | {"id": 8, "name_zh": "小8"},
    ]
    stops = [
        {c: None for c in db.STOPS_SCHEMA.names}
        | {
            "id": i,
            "route_id": 7,
            "go_back": 0,
            "seq_no": i,
            "name_zh": f"站{i}",
            "lon": 121.5,
            "lat": 25.0,
        }
        for i in (1, 2)
    ]
    put_static(d, "routes", db.ROUTES_SCHEMA, routes)
    put_static(d, "sub_routes", db.SUB_ROUTES_SCHEMA, [])
    put_static(d, "stops", db.STOPS_SCHEMA, stops)
    put(
        d,
        "stop_arrivals",
        [{"route_id": 7, "stop_id": 1, "car_id": c, "arrive_time": t(8, c)} for c in range(10)],
    )
    eta = [
        {
            "route_id": 7,
            "stop_id": 1,
            "arrive_time": t(8, i % 60),
            "horizon_min": 5,
            "error_s": 10 if i % 2 else -30,
        }
        for i in range(40)
    ]
    eta += [
        {"route_id": 8, "stop_id": 9, "arrive_time": t(9), "horizon_min": 5, "error_s": 900}
        for _ in range(5)
    ]
    put(d, "eta_accuracy", eta)
    hw = [
        {
            "route_id": 7,
            "stop_id": 1,
            "arrive_time": t(10, i),
            "hour": 10,
            "headway_s": 600,
            "scheduled_headway_s": 600,
            "is_bunching": i < 10,
            "is_gap": 10 <= i < 14,
        }
        for i in range(40)
    ]
    hw += [
        {
            "route_id": 8,
            "stop_id": 9,
            "arrive_time": t(10, i),
            "hour": 10,
            "headway_s": 60,
            "scheduled_headway_s": 600,
            "is_bunching": True,
            "is_gap": False,
        }
        for i in range(3)
    ]
    put(d, "headways", hw)
    seg = [
        {
            "route_id": 7,
            "go_back": 0,
            "from_stop_id": 1,
            "to_stop_id": 2,
            "hour": 8,
            "travel_s": 300,
            "dist_m": 1000.0,
            "speed_kmh": 12.0,
        }
        for _ in range(30)
    ]
    seg += [
        {
            "route_id": 8,
            "go_back": 0,
            "from_stop_id": 5,
            "to_stop_id": 6,
            "hour": 8,
            "travel_s": 720,
            "dist_m": 1000.0,
            "speed_kmh": 5.0,
        }
        for _ in range(2)
    ]
    put(d, "segment_speeds", seg)
    ft = t(8)
    lake.append_records(
        d,
        "fetch_log",
        [
            {
                "fetched_at": ft + timedelta(seconds=20 * i),
                "city": "TPE",
                "feed": "GetBusData",
                "status": "error" if i == 3 else "ok",
                "records_in": 1,
                "records_kept": 1,
                "latency_ms": 5,
                "feed_update_time": ft,
            }
            for i in range(4)
        ]
        + [
            {
                "fetched_at": ft + timedelta(minutes=10),
                "city": "TPE",
                "feed": "GetBusData",
                "status": "ok",
                "records_in": 1,
                "records_kept": 1,
                "latency_ms": 5,
                "feed_update_time": ft,
            }
        ],
    )
    return settings


def read_csv(p: Path) -> list[dict[str, str]]:
    with p.open(encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def test_report_files_and_numbers(report_settings: Settings, tmp_path: Path) -> None:
    out = tmp_path / "reports"
    res = build_report(report_settings, D, D, out)
    assert res.has_data
    for name in (
        "summary.md",
        "eta_accuracy.csv",
        "reliability.csv",
        "slow_segments.csv",
        "eta_error_by_horizon.png",
        "bunching_by_hour.png",
    ):
        assert (out / name).stat().st_size > 0, name

    eta = read_csv(out / "eta_accuracy.csv")
    h5 = {r["city"]: r for r in eta if r["breakdown"] == "horizon" and r["horizon_min"] == "5"}
    assert (h5["TPE"]["n"], h5["NTPC"]["n"]) == ("40", "5")
    r7 = next(r for r in eta if r["breakdown"] == "route" and r["key"] == "307")
    assert (r7["n"], float(r7["mae_s"]), float(r7["median_error_s"])) == ("40", 20.0, -10.0)
    assert r7["city"] == "TPE"
    r8 = next(r for r in eta if r["breakdown"] == "route" and r["key"] == "小8")
    assert r8["note"] == INSUFFICIENT and r8["city"] == "NTPC"

    rel = {r["route_name"]: r for r in read_csv(out / "reliability.csv")}
    assert rel["小8"]["city"] == "NTPC" and rel["307"]["city"] == "TPE"
    assert float(rel["307"]["bunching_rate"]) == 0.25
    assert float(rel["307"]["gap_rate"]) == 0.1
    assert rel["小8"]["note"] == INSUFFICIENT

    slow = read_csv(out / "slow_segments.csv")
    assert [r["route_name"] for r in slow] == ["307"]  # route 8 has too few samples
    assert slow[0]["from_stop"] == "站1" and slow[0]["to_stop"] == "站2"

    md = (out / "summary.md").read_text(encoding="utf-8")
    assert "| 307 | 40 | 20.0 |" in md
    assert "小8" not in md.split("## 班距穩定度")[1]  # not ranked
    assert "80.0%" in md  # fetch success: 4 of 5
    assert (
        "| GetBusData |" in md and "| 560 |" in md
    )  # gap from the last ok fetch (+40 s) to +600 s


def test_route_filter(report_settings: Settings, tmp_path: Path) -> None:
    res = build_report(report_settings, D, D, tmp_path / "r", route="307")
    assert res.has_data
    keys = {
        r["key"] for r in read_csv(tmp_path / "r" / "eta_accuracy.csv") if r["breakdown"] == "route"
    }
    assert keys == {"307"}


def test_no_data_is_reported_cleanly(report_settings: Settings, tmp_path: Path) -> None:
    res = build_report(report_settings, date(2025, 1, 1), date(2025, 1, 2), tmp_path / "x")
    assert not res.has_data and "沒有衍生資料" in res.message
    assert not (tmp_path / "x").exists()


def test_empty_lake(settings: Settings, tmp_path: Path) -> None:
    assert not build_report(settings, D, D, tmp_path / "y").has_data


def test_city_filter(report_settings: Settings, tmp_path: Path) -> None:
    out = tmp_path / "ntpc"
    res = build_report(report_settings, D, D, out, cities=[City.NTPC])
    assert res.has_data is False  # NTPC has no stop_arrivals in this fixture
    out = tmp_path / "tpe"
    assert build_report(report_settings, D, D, out, cities=[City.TPE]).has_data
    eta = read_csv(out / "eta_accuracy.csv")
    assert {r["city"] for r in eta} == {"TPE"}
    md = (out / "summary.md").read_text(encoding="utf-8")
    assert "城市：臺北市" in md and "| 城市 |" in md


def test_route_name_searched_in_both_cities(report_settings: Settings, tmp_path: Path) -> None:
    from tbp.analysis.reports import resolve_routes
    from tbp.storage import db as dbm

    con = dbm.memory_connect()
    dbm.register_lake_views(con, report_settings.lake_dir)
    assert resolve_routes(con, "小8") == [("NTPC", 8)]
    assert resolve_routes(con, "307", [City.NTPC]) == []
