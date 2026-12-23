from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

import duckdb
import pytest

from tbp.analysis import daily
from tbp.config import Settings

from .test_gamma import DAYS, DWELL_S, HEADWAY_S, N_STOPS, OFFICIAL_ERR, ROUTE, build_lake


def rows_of(block: list[list[Any]], cols: list[str]) -> list[dict[str, Any]]:
    return [dict(zip(cols, r, strict=True)) for r in block]


def parquet(path: Path) -> list[dict[str, Any]]:
    con = duckdb.connect()
    rel = con.execute(f"SELECT * FROM read_parquet('{path}')")
    cols = [c[0] for c in rel.description]
    return [dict(zip(cols, r, strict=True)) for r in rel.fetchall()]


def test_daily_summaries(settings: Settings, tmp_path: Path) -> None:
    build_lake(settings)
    out = tmp_path / "archive"
    assert daily.summarize(settings, out, note="測試") == list(DAYS)
    assert daily.done_days(out) == set(DAYS)

    day = DAYS[0]
    s = json.loads((out / day.isoformat() / "summary.json").read_text("utf-8"))
    assert s["date"] == "2026-12-14" and s["kind"] == "weekday" and s["note"] == "測試"
    cov = rows_of(s["coverage"], s["columns"]["coverage"])
    # Eight buses, every stop, all in the morning window.
    assert cov == [
        {"city": "TPE", "period": "am", "arrivals": 8 * N_STOPS, "buses": 8, "route_dirs": 1,
         "first": "07:30", "last": cov[0]["last"]}
    ]  # fmt: skip
    hw = rows_of(s["headway"], s["columns"]["headway"])
    assert len(hw) == 1 and hw[0]["period"] == "am"
    # Seven gaps at every stop, but at the last stop bus 5 reaches bus 4 (a zero headway).
    assert hw[0]["n"] == 7 * N_STOPS - 1 and hw[0]["posted_n"] == 7 * N_STOPS - 1
    assert hw[0]["mean_min"] == pytest.approx(HEADWAY_S / 60, abs=0.1)
    assert hw[0]["bunched_pct"] > 0  # bus 5 catches up with the late bus 4
    eta = rows_of(s["eta"], s["columns"]["eta"])
    assert [r["h"] for r in eta] == [1, 3, 5]
    assert all(r["mae_s"] == OFFICIAL_ERR for r in eta)
    sp = rows_of(s["speed"], s["columns"]["speed"])
    assert sp[0]["n"] == 8 * (N_STOPS - 1) and sp[0]["p50_kmh"] == 30.0

    routes = parquet(out / day.isoformat() / "routes.parquet")
    assert len(routes) == 1
    r = routes[0]
    assert (r["route_id"], r["route_name"], r["period"]) == (ROUTE, "307", "am")
    assert r["arrivals"] == 8 * N_STOPS and r["hw_n"] == 7 * N_STOPS - 1
    assert r["posted_s"] == HEADWAY_S and r["eta3_mae_s"] == OFFICIAL_ERR
    assert r["seg_n"] == 8 * (N_STOPS - 1) and r["speed_p50_kmh"] == 30.0

    segs = parquet(out / day.isoformat() / "segments.parquet")
    assert len(segs) == N_STOPS - 1
    assert all(sg["n"] == 8 and sg["dist_m"] == 1000 for sg in segs)
    # Bus 4 is 50 s late from stop 6 on: the slowest tenth shows it, the median does not.
    late = next(sg for sg in segs if sg["from_seq_no"] == 7)
    assert late["travel_p50_s"] == 120 and late["travel_p90_s"] > 120

    index = json.loads((out / "index.json").read_text("utf-8"))
    assert [d[0] for d in index["days"]] == [d.isoformat() for d in DAYS]


def test_days_already_kept_stay(settings: Settings, tmp_path: Path) -> None:
    build_lake(settings)
    out = tmp_path / "archive"
    daily.summarize(settings, out)
    # An older day that is no longer in the lake stays in the archive.
    old = out / "2026-12-01"
    old.mkdir()
    for name in daily.FILES:
        (old / name).write_text("{}" if name.endswith(".json") else "x", "utf-8")
    before = (out / DAYS[0].isoformat() / "summary.json").read_text("utf-8")
    assert daily.summarize(settings, out) == []
    assert (out / DAYS[0].isoformat() / "summary.json").read_text("utf-8") == before
    assert date(2026, 12, 1) in daily.done_days(out)
    index = json.loads((out / "index.json").read_text("utf-8"))
    assert index["days"][0][0] == "2026-12-01"
    # A day with a missing file is written again.
    (out / DAYS[1].isoformat() / "segments.parquet").unlink()
    assert daily.summarize(settings, out) == [DAYS[1]]


def test_dwell_added_to_days_already_kept(settings: Settings, tmp_path: Path) -> None:
    build_lake(settings)
    out = tmp_path / "archive"
    daily.summarize(settings, out)
    day = out / DAYS[0].isoformat()
    rows = parquet(day / daily.DWELL)
    assert [r["seq_no"] for r in rows] == sorted(r["seq_no"] for r in rows)
    assert {(r["route_id"], r["period"], r["n"]) for r in rows} == {(ROUTE, "am", 8)}
    assert {r["dwell_p50_s"] for r in rows} == {DWELL_S}

    # A day kept before this file existed gets it; its other files are not touched.
    (day / daily.DWELL).unlink()
    (day / "weather.json").write_text("{}", "utf-8")
    before = (day / "summary.json").read_text("utf-8")
    assert daily.summarize(settings, out) == []
    assert parquet(day / daily.DWELL) == rows
    assert (day / "summary.json").read_text("utf-8") == before
    assert (day / "weather.json").is_file()
    # Without it a day still counts as kept.
    (day / daily.DWELL).unlink()
    assert DAYS[0] in daily.done_days(out)
