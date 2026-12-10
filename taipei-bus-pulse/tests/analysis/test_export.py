from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

from tbp.analysis.export import export_stats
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
        "routes-NTPC.json",
        "routes-TPE.json",
        "segments-NTPC.json",
        "segments-TPE.json",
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
