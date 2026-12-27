from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import pyarrow as pa
import pytest

from tbp.analysis import gamma
from tbp.analysis.gamma import analyze
from tbp.config import Settings
from tbp.derive.schemas import DERIVED_SCHEMAS
from tbp.feeds.models import TAIPEI, City
from tbp.storage import db, lake

DAYS = (date(2026, 12, 14), date(2026, 12, 15), date(2026, 12, 16))
ROUTE = 7
N_STOPS = 12
RUN_S = 120  # every segment takes this long
DWELL_S = 20
HEADWAY_S = 300
OFFICIAL_ERR = 90


def put(lake_dir: Path, table: str, day: date, rows: list[dict[str, Any]]) -> None:
    schema = DERIVED_SCHEMAS[table]
    full = [{c: r.get(c) for c in schema.names} | {"city": "TPE"} for r in rows]
    tbl = pa.Table.from_pylist(full, schema)
    lake.write_partition(lake_dir / "derived", table, City.TPE, day, tbl)


def put_static(lake_dir: Path, name: str, schema: pa.Schema, rows: list[dict[str, Any]]) -> None:
    full = [{c: r.get(c) for c in schema.names} | {"city": "TPE"} for r in rows]
    tbl = pa.Table.from_pylist(full, schema)
    lake.write_partition(lake_dir / "static", name, City.TPE, DAYS[0], tbl)


def simulate(day: date) -> dict[str, list[dict[str, Any]]]:
    """Eight buses 5 minutes apart; bus 4 runs late from stop 6 on, so bus 5 catches it."""
    arrivals: list[dict[str, Any]] = []
    for car in range(8):
        t = datetime(day.year, day.month, day.day, 7, 30, tzinfo=TAIPEI) + timedelta(
            seconds=car * HEADWAY_S
        )
        for seq in range(1, N_STOPS + 1):
            dep = t + timedelta(seconds=DWELL_S)
            arrivals.append(
                {"route_id": ROUTE, "go_back": 0, "stop_id": 100 + seq, "seq_no": seq,
                 "car_id": car, "arrive_time": t, "depart_time": dep,
                 "dwell_seconds": DWELL_S}
            )  # fmt: skip
            late = 50 if car == 4 and seq >= 6 else 0
            t = dep + timedelta(seconds=RUN_S + late)
    segs = []
    by_car: dict[int, list[dict[str, Any]]] = {}
    for a in arrivals:
        by_car.setdefault(a["car_id"], []).append(a)
    for rows in by_car.values():
        for a, b in zip(rows, rows[1:], strict=False):
            travel = int((b["arrive_time"] - a["depart_time"]).total_seconds())
            segs.append(
                {"route_id": ROUTE, "go_back": 0, "car_id": a["car_id"],
                 "from_stop_id": a["stop_id"], "to_stop_id": b["stop_id"],
                 "from_seq_no": a["seq_no"], "depart_time": a["depart_time"],
                 "arrive_time": b["arrive_time"], "hour": 7, "travel_s": travel,
                 "dist_m": 1000.0, "speed_kmh": 3600.0 / travel}
            )  # fmt: skip
    hws = []
    by_stop: dict[int, list[dict[str, Any]]] = {}
    for a in arrivals:
        by_stop.setdefault(a["stop_id"], []).append(a)
    for rows in by_stop.values():
        rows.sort(key=lambda r: r["arrive_time"])
        for p, c in zip(rows, rows[1:], strict=False):
            hws.append(
                {"route_id": ROUTE, "go_back": 0, "stop_id": c["stop_id"],
                 "seq_no": c["seq_no"], "car_id": c["car_id"], "arrive_time": c["arrive_time"],
                 "prev_arrive_time": p["arrive_time"],
                 "headway_s": int((c["arrive_time"] - p["arrive_time"]).total_seconds()),
                 "scheduled_headway_s": HEADWAY_S}
            )  # fmt: skip
    eta = [
        {"route_id": ROUTE, "go_back": 0, "stop_id": a["stop_id"],
         "arrive_time": a["arrive_time"], "horizon_min": h, "error_s": OFFICIAL_ERR}
        for a in arrivals if a["seq_no"] >= 4 for h in (1, 3, 5)
    ]  # fmt: skip
    return {"stop_arrivals": arrivals, "segment_speeds": segs, "headways": hws, "eta_accuracy": eta}


def build_lake(settings: Settings) -> None:
    d = settings.lake_dir
    put_static(
        d, "routes", db.ROUTES_SCHEMA,
        [{c: None for c in db.ROUTES_SCHEMA.names} | {"id": ROUTE, "name_zh": "307"}],
    )  # fmt: skip
    put_static(d, "sub_routes", db.SUB_ROUTES_SCHEMA, [])
    stops = [
        {c: None for c in db.STOPS_SCHEMA.names}
        | {"id": 100 + s, "route_id": ROUTE, "go_back": 0, "seq_no": s, "name_zh": f"站{s}",
           "lon": 121.5 + 0.0099 * s, "lat": 25.05}
        for s in range(1, N_STOPS + 1)
    ]  # fmt: skip
    put_static(d, "stops", db.STOPS_SCHEMA, stops)
    for day in DAYS:
        for table, rows in simulate(day).items():
            put(d, table, day, rows)


def rows_of(block: list[list[Any]], cols: list[str]) -> list[dict[str, Any]]:
    return [dict(zip(cols, r, strict=True)) for r in block]


def test_gamma_analyses(
    settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gamma, "PROFILE_MIN_N", 50)
    build_lake(settings)
    out = tmp_path / "analysis"
    files = analyze(settings, out, note="測試")
    assert sorted(f.name for f in files) == [
        "bunching.json", "eta-error.json", "headway.json", "own-eta.json", "trip-range.json",
    ]  # fmt: skip

    err = json.loads((out / "eta-error.json").read_text("utf-8"))
    assert err["days"] == [d.isoformat() for d in DAYS]
    total = rows_of(err["total"], err["columns"]["total"])
    assert [r["h"] for r in total] == [1, 3, 5]
    assert all(r["mae_s"] == OFFICIAL_ERR and r["bias_s"] == OFFICIAL_ERR for r in total)
    by_period = rows_of(err["by_period"], err["columns"]["group"])
    assert {r["group"] for r in by_period} == {"am"}
    # The route is about 11 km long; its stops lie 0-11 km from the first stop.
    by_length = rows_of(err["by_length"], err["columns"]["group"])
    assert {r["group"] for r in by_length} == {"10–20 公里"}

    own = json.loads((out / "own-eta.json").read_text("utf-8"))
    assert own["held_out_days"] == [d.isoformat() for d in DAYS]
    tot = rows_of(own["total"], own["columns"]["total"])
    h5 = next(r for r in tot if r["h"] == 5)
    assert h5["off_mae_s"] == OFFICIAL_ERR
    # The travel times repeat every day, so the segment model is close (only bus 4 is late).
    assert h5["own_mae_s"] < 20
    assert h5["own_better_pct"] > 80
    # Every route is listed for the 路線健檢 card (here the one route).
    routes = rows_of(own["routes"], own["columns"]["routes"])
    assert own["routes_count"] == len(routes) == 1
    assert routes[0]["route"] == "307" and routes[0]["off_mae_s"] == OFFICIAL_ERR

    bun = json.loads((out / "bunching.json").read_text("utf-8"))
    assert bun["routes"] == 1
    prof = dict(zip(bun["columns"]["profiles"], bun["profiles"][0], strict=True))
    assert prof["route"] == "307"
    # Bus 5 closes in on bus 4 after stop 6: bunching starts somewhere after it.
    assert prof["start_seq"] is not None and prof["start_seq"] > 6
    assert prof["peak_pct"] > prof["base_pct"]

    hw = json.loads((out / "headway.json").read_text("utf-8"))
    assert hw["directions_posted"] == hw["directions_observed"] == 1
    tot = rows_of(hw["total"], hw["columns"]["total"])
    assert [r["period"] for r in tot] == ["am", "all"]
    am = tot[0]
    # 7 gaps at each of the 12 stops on each of the 3 days, less the one each day where
    # bus 5 reaches the last stop together with bus 4 (a zero gap is not a headway).
    assert am["n"] == (7 * N_STOPS - 1) * len(DAYS)
    assert am["posted_min"] == HEADWAY_S / 60
    # Bus 4 running late only moves time between gaps: the mean stays near the posted one.
    assert 0.95 <= am["ratio"] <= 1.05
    assert 50 < am["close_pct"] < 100
    # Average wait for someone reaching a stop at a random moment: E[h²] / (2·E[h]).
    gaps = [h["headway_s"] for d in DAYS for h in simulate(d)["headways"] if h["headway_s"] > 0]
    assert am["wait_min"] == round(sum(h * h for h in gaps) / (2 * sum(gaps)) / 60, 1)
    assert am["even_wait_min"] == round(sum(gaps) / len(gaps) / 2 / 60, 1)
    assert am["posted_wait_min"] == HEADWAY_S / 2 / 60
    # Uneven gaps (bus 4 late, bus 5 close behind) make the wait longer than even spacing.
    assert am["wait_min"] > am["even_wait_min"]
    bins = {r["bin"]: r["n"] for r in rows_of(hw["bins"], hw["columns"]["bins"])
            if r["period"] == "all"}  # fmt: skip
    assert sum(bins.values()) == am["n"]
    assert bins["0.8–1.2 倍"] == round(am["n"] * am["close_pct"] / 100)
    routes = rows_of(hw["routes"], hw["columns"]["routes"])
    assert [(r["route"], r["period"], r["days"]) for r in routes] == [("307", "am", 3)]

    tr = json.loads((out / "trip-range.json").read_text("utf-8"))
    ride = rows_of(tr["ride"], tr["columns"]["ride"])
    # One stretch per bus and day; only bus 4 is slower than the segment medians
    # (6 of its 11 segments take 50 s more), so the slowest tenth is above 1.
    assert [(r["route_id"], r["period"], r["n"]) for r in ride] == [(ROUTE, "am", 8 * len(DAYS))]
    late = (11 * RUN_S + 6 * 50) / (11 * RUN_S)
    assert ride[0]["p50"] == 1.0
    assert ride[0]["slow"] == round(1 + 0.7 * (late - 1), 2)  # quantile_cont at 0.9 of 24
    city = rows_of(tr["ride_city"], tr["columns"]["ride_city"])
    assert {r["period"] for r in city} == {"am", "all"}
    wait = rows_of(tr["wait"], tr["columns"]["wait"])
    assert [(r["route_id"], r["period"], r["n"]) for r in wait] == [(ROUTE, "am", am["n"])]
    assert wait[0]["mean_s"] / 60 == pytest.approx(am["wait_min"], abs=0.06)
    assert wait[0]["slow_s"] > wait[0]["mean_s"]
    # Every bus stands DWELL_S at every stop; the first and last stop are left out. The test
    # days are weekdays, so there are rows for "weekday" and for both day types ("all").
    dwell = rows_of(tr["dwell"], tr["columns"]["dwell"])
    assert [(r["route_id"], r["kind"], r["period"], r["stops"], r["dwell_s"]) for r in dwell] == [
        (ROUTE, "all", "am", N_STOPS - 2, DWELL_S), (ROUTE, "weekday", "am", N_STOPS - 2, DWELL_S)
    ]  # fmt: skip
    dcity = {
        (r["kind"], r["period"]): r for r in rows_of(tr["dwell_city"], tr["columns"]["dwell_city"])
    }
    assert set(dcity) == {("all", "am"), ("all", "all"), ("weekday", "am"), ("weekday", "all")}
    assert dcity[("weekday", "all")]["dwell_s"] == DWELL_S
    # A whole trip is 11 segments at the median plus 10 dwells of 20 s: both models match
    # for the punctual buses (the median stretch), the late one only adds to the spread.
    calib = {r["segs"]: r for r in rows_of(tr["calib"], tr["columns"]["calib"])}
    assert set(calib) == {"10–19 段", "all"}
    allc = calib["all"]
    assert allc["kind"] == "weekday" and allc["n"] == 8 * len(DAYS)
    assert allc["actual_s"] == 11 * RUN_S + 10 * DWELL_S
    assert allc["fixed_ratio"] == allc["dwell_ratio"] == 1.0
    assert allc["fixed_extra_s"] == allc["dwell_extra_s"] == 0


def test_headway_skips_gaps_between_windows(settings: Settings, tmp_path: Path) -> None:
    """A gap whose earlier bus came in another window (or another day) is not a headway."""
    build_lake(settings)
    day = DAYS[0]
    noon = datetime(day.year, day.month, day.day, 12, 10, tzinfo=TAIPEI)
    late = [
        {"route_id": ROUTE, "go_back": 0, "stop_id": 101, "seq_no": 1, "car_id": 99,
         "arrive_time": noon, "prev_arrive_time": noon - timedelta(hours=2, minutes=40),
         "headway_s": 9600, "scheduled_headway_s": HEADWAY_S}
    ]  # fmt: skip
    put(settings.lake_dir, "headways", day, simulate(day)["headways"] + late)
    out = tmp_path / "analysis"
    analyze(settings, out)
    hw = json.loads((out / "headway.json").read_text("utf-8"))
    periods = [r[0] for r in hw["total"]]
    assert "noon" not in periods


def test_random_wait_quantile() -> None:
    # Buses exactly 10 minutes apart: the wait is uniform on 0-10 minutes.
    assert gamma.random_wait_quantile([600.0] * 40, 0.9) == pytest.approx(540)
    # One 20-minute gap and one 0-length gap: same as 20 minutes apart.
    assert gamma.random_wait_quantile([1200.0, 0.0], 0.5) == pytest.approx(600)
    # A short and a long gap: the long one is hit 3 times as often.
    # P(W > w) = (max(300 - w, 0) + max(900 - w, 0)) / 1200; at 0.1 that is w = 780.
    assert gamma.random_wait_quantile([300.0, 900.0], 0.9) == pytest.approx(780)
    assert gamma.random_wait_quantile([], 0.9) == 0
