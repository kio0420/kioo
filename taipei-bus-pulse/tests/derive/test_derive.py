from __future__ import annotations

from datetime import timedelta
from pathlib import Path
from typing import Any

import duckdb
import pyarrow.parquet as pq
import pytest

from tbp.derive import run_steps
from tbp.storage import db
from tests.derive.conftest import D1, D, at


def derive(
    lake_dir: Path, day: Any = D, steps: list[str] | None = None
) -> duckdb.DuckDBPyConnection:
    con = db.memory_connect()
    run_steps(con, lake_dir, day, steps)
    db.register_lake_views(con, lake_dir)
    return con


def rows(con: duckdb.DuckDBPyConnection, sql: str) -> list[dict[str, Any]]:
    rel = con.execute(sql)
    cols = [d[0] for d in rel.description]
    return [dict(zip(cols, r, strict=True)) for r in rel.fetchall()]


def arrivals(con: duckdb.DuckDBPyConnection, day: Any = D) -> list[dict[str, Any]]:
    return rows(
        con,
        f"SELECT * FROM stop_arrivals WHERE date = DATE '{day}' "
        "ORDER BY car_id, coalesce(arrive_time, depart_time)",
    )


def test_arrivals_pairing(lake_dir: Path) -> None:
    con = derive(lake_dir, steps=["arrivals"])
    a = arrivals(con)
    car1 = [r for r in a if r["car_id"] == 1]
    assert len(car1) == 3  # repeated arrival at 1001 counted once
    assert car1[0]["stop_id"] == 1001 and car1[0]["dwell_seconds"] == 30
    assert car1[0]["route_id"] == 7 and car1[0]["seq_no"] == 1
    assert car1[1]["dwell_seconds"] == 30
    assert car1[2]["stop_id"] == 1003 and car1[2]["depart_time"] is None
    assert car1[2]["dwell_seconds"] is None


def test_departure_only(lake_dir: Path) -> None:
    con = derive(lake_dir, steps=["arrivals"])
    (r,) = [r for r in arrivals(con) if r["car_id"] == 6]
    assert r["arrive_time"] is None and r["depart_time"] == at(14)


def test_cross_midnight(lake_dir: Path) -> None:
    con = derive(lake_dir, steps=["arrivals"])
    (r,) = [r for r in arrivals(con) if r["car_id"] == 5]
    assert r["arrive_time"] == at(23, 58) and r["depart_time"] == at(0, 1, day=D1)
    assert r["dwell_seconds"] == 180
    con = derive(lake_dir, day=D1, steps=["arrivals"])
    nxt = arrivals(con, D1)
    # the next day reads the previous evening: the 00:01 departure is not an orphan
    assert [(r["stop_id"], r["arrive_time"] is None) for r in nxt] == [(1001, False)]


def test_headways(lake_dir: Path) -> None:
    con = derive(lake_dir, steps=["arrivals", "headways"])
    h = rows(con, "SELECT * FROM headways WHERE stop_id = 1001 ORDER BY arrive_time")
    assert [r["car_id"] for r in h] == [2, 3, 4]  # car 9 is a duplicate device
    assert [r["headway_s"] for r in h] == [720, 60, 4620]
    assert all(r["scheduled_headway_s"] == 1200 and not r["is_peak"] for r in h)
    assert [r["is_bunching"] for r in h] == [False, True, False]
    assert [r["is_gap"] for r in h] == [False, False, True]


def test_eta_accuracy(lake_dir: Path) -> None:
    con = derive(lake_dir, steps=["arrivals", "eta_accuracy"])
    e = rows(
        con,
        f"SELECT * FROM eta_accuracy WHERE arrive_time = TIMESTAMPTZ '{at(10, 12).isoformat()}' "
        "ORDER BY horizon_min",
    )
    got = {r["horizon_min"]: (r["snapshot_time"], r["error_s"]) for r in e}
    assert got == {
        1: (at(10, 10, 50), 50),  # positive: bus arrived earlier than predicted
        3: (at(10, 6, 30), -30),  # negative: bus later than predicted
        5: (at(10, 6, 30), -30),
    }
    # 10 min before, the latest snapshot had code -1 -> excluded
    first = rows(
        con, f"SELECT * FROM eta_accuracy WHERE arrive_time = TIMESTAMPTZ '{at(10).isoformat()}'"
    )
    assert first == []


def test_segment_speeds(lake_dir: Path) -> None:
    con = derive(lake_dir, steps=["arrivals", "segments"])
    s = rows(con, "SELECT * FROM segment_speeds ORDER BY depart_time")
    assert len(s) == 1  # 1002 -> 1003 at ~400 km/h is filtered out
    (seg,) = s
    assert (seg["from_stop_id"], seg["to_stop_id"], seg["travel_s"]) == (1001, 1002, 120)
    assert seg["speed_kmh"] == pytest.approx(1112 / 120 * 3.6, rel=0.01)
    hourly = rows(con, "SELECT * FROM segment_speeds_hourly")
    assert hourly[0]["n"] == 1 and hourly[0]["hour"] == 10


def test_rerun_is_identical(lake_dir: Path) -> None:
    derive(lake_dir)
    tables = [
        "stop_arrivals",
        "headways",
        "eta_accuracy",
        "segment_speeds",
        "segment_speeds_hourly",
    ]
    paths = {t: lake_dir / "derived" / t / f"date={D}" / "data.parquet" for t in tables}
    before = {t: pq.read_table(p) for t, p in paths.items()}
    derive(lake_dir)
    for t, p in paths.items():
        assert pq.read_table(p).equals(before[t]), t


def test_timestamps_are_utc(lake_dir: Path) -> None:
    derive(lake_dir, steps=["arrivals"])
    t = pq.read_table(lake_dir / "derived/stop_arrivals" / f"date={D}" / "data.parquet")
    assert t.schema.field("arrive_time").type.tz == "UTC"
    assert t.column("arrive_time").to_pylist()[0].utcoffset() == timedelta(0)


def test_unknown_step(lake_dir: Path) -> None:
    with pytest.raises(ValueError, match="unknown derive step"):
        run_steps(db.memory_connect(), lake_dir, D, ["nope"])
