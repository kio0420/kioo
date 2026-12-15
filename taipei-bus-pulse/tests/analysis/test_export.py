from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pytest

from tbp.analysis.export import export_stats, trace_shape
from tbp.config import Settings
from tbp.feeds.models import City

from .test_reports import D, report_settings  # noqa: F401 - pytest fixture

__all__ = ["report_settings"]


def rows(block: dict[str, Any]) -> list[dict[str, Any]]:
    return [dict(zip(block["columns"], r, strict=True)) for r in block["rows"]]


def test_export_files_and_numbers(report_settings: Settings, tmp_path: Path) -> None:  # noqa: F811
    out = tmp_path / "stats"
    res = export_stats(report_settings, D, D, out, sample_note="測試資料")
    assert res.has_data
    names = sorted(p.name for p in res.files)
    assert names == [
        "density-NTPC.json",
        "density-TPE.json",
        "routes-NTPC.json",
        "routes-TPE.json",
        "segments-NTPC.json",
        "segments-TPE.json",
        "shapes-NTPC.json",
        "shapes-TPE.json",
        "stats.json",
    ]
    s = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert s["version"] == 1 and s["from"] == s["to"] == D.isoformat()
    assert s["sample_note"] == "測試資料"
    tpe = s["cities"]["TPE"]
    assert tpe["overview"]["arrivals"] == 10
    eta5 = next(r for r in rows(tpe["eta_by_horizon"]) if r["horizon_min"] == 5)
    assert eta5["n"] == 40 and eta5["mae_s"] == 20  # half 10 s, half 30 s
    assert tpe["headway"]["n"] == 40
    assert tpe["headway"]["bunching"] == 0.25 and tpe["headway"]["gap"] == 0.1
    assert rows(tpe["speed_by_hour"]) == [{"hour": 8, "n": 30, "median_kmh": 12.0}]
    feeds = rows(tpe["quality"]["feeds"])
    assert feeds[0]["fetches"] == 5 and feeds[0]["errors"] == 1
    gaps = rows(tpe["quality"]["gaps"])
    assert len(gaps) == 1 and gaps[0]["seconds"] > 120

    # The two cities never mix: route 8 (小8) only appears under NTPC.
    routes = rows(s["routes"])
    assert {(r["city"], r["name"]) for r in routes} == {("TPE", "307"), ("NTPC", "小8")}
    r307 = next(r for r in routes if r["name"] == "307")
    assert r307["eta_n"] == 40 and r307["hw_n"] == 40 and r307["speed_kmh"] == 12.0

    detail = json.loads((out / "routes-TPE.json").read_text(encoding="utf-8"))
    d307 = detail["routes"]["7"]
    assert d307["eta"][0][:3] == [5, 40, 20]
    assert d307["slow"][0][1:3] == ["站1", "站2"]

    segs = json.loads((out / "segments-TPE.json").read_text(encoding="utf-8"))
    assert len(segs["segs"]) == 1 and segs["segs"][0][3:5] == ["站1", "站2"]
    assert segs["segs"][0][9] == "1-2"  # key into shapes-<CITY>.json
    assert segs["hours"]["8"] == [[0, 12.0, 30]]
    # NTPC's segment has no stop coordinates in the fixture, so it is left off the map.
    assert json.loads((out / "segments-NTPC.json").read_text(encoding="utf-8"))["segs"] == []


def test_export_one_city_and_no_data(report_settings: Settings, tmp_path: Path) -> None:  # noqa: F811
    res = export_stats(report_settings, D, D, tmp_path / "a", cities=[City.NTPC])
    assert res.has_data
    s = json.loads((tmp_path / "a" / "stats.json").read_text(encoding="utf-8"))
    assert list(s["cities"]) == ["NTPC"]
    empty = export_stats(report_settings, date(2020, 1, 1), date(2020, 1, 2), tmp_path / "b")
    assert not empty.has_data and not (tmp_path / "b").exists()


A = (121.5000, 25.0400)
B = (121.5100, 25.0400)  # ~1 km east of A


def test_trace_shape_keeps_a_road_like_path() -> None:
    pts = [(121.5000, 25.0400), (121.5030, 25.0410), (121.5030, 25.0410), (121.5070, 25.0410)]
    # the first fix sits on the stop and the repeated fix (standing still) is dropped
    assert trace_shape(A, B, pts) == [(121.5030, 25.0410), (121.5070, 25.0410)]
    assert trace_shape(A, B, []) == []


def test_trace_shape_rejects_strays_and_detours() -> None:
    far = [(121.5050, 25.0600)]  # ~2 km north of the line
    assert trace_shape(A, B, far) is None
    zigzag = [(121.5020 + 0.001 * (i % 2), 25.0400 + 0.0045 * (i % 2)) for i in range(12)]
    assert trace_shape(A, B, zigzag) is None


def test_density_and_buses_by_hour(report_settings: Settings, tmp_path: Path) -> None:  # noqa: F811
    from datetime import UTC, datetime

    import pyarrow as pa

    from tbp.storage import lake

    schema = lake.SCHEMAS["bus_positions"]
    t = datetime(2026, 11, 30, 1, 0, tzinfo=UTC)  # 09:00 in Taipei
    rows = [
        {c: None for c in schema.names}
        | {"city": "TPE", "car_id": car, "lon": 121.5, "lat": 25.04, "data_time": t,
           "duty_status": 0, "speed_kmh": 20.0}
        for car in (1, 2, 2)
    ]  # fmt: skip
    lake.write_partition(
        report_settings.lake_dir, "bus_positions", City.TPE, D, pa.Table.from_pylist(rows, schema)
    )
    export_stats(report_settings, D, D, tmp_path)
    dens = json.loads((tmp_path / "density-TPE.json").read_text(encoding="utf-8"))
    assert dens["hours"]["9"] == [[121.5, 25.04, 2]]
    s = json.loads((tmp_path / "stats.json").read_text(encoding="utf-8"))
    assert rows_of(s["cities"]["TPE"]["buses_by_hour"]) == [
        {"hour": 9, "days": 1, "buses": 2, "sub_routes": 1, "median_gps_speed_kmh": 20.0}
    ]


rows_of = rows


def test_export_by_day_type(report_settings: Settings, tmp_path: Path) -> None:  # noqa: F811
    same, other = ("weekday", "weekend") if D.weekday() < 5 else ("weekend", "weekday")
    res = export_stats(report_settings, D, D, tmp_path / "a", days=same)
    assert res.has_data
    assert json.loads((tmp_path / "a" / "stats.json").read_text())["days"] == same
    # The label covers only days with data: widening the range does not stretch it.
    wide = export_stats(
        report_settings, D - timedelta(days=3), D + timedelta(days=3), tmp_path / "w", days=same
    )
    assert wide.has_data
    meta = json.loads((tmp_path / "w" / "stats.json").read_text())
    assert (meta["from"], meta["to"]) == (D.isoformat(), D.isoformat())
    assert not export_stats(report_settings, D, D, tmp_path / "b", days=other).has_data
    with pytest.raises(ValueError):
        export_stats(report_settings, D, D, tmp_path / "c", days="holiday")
