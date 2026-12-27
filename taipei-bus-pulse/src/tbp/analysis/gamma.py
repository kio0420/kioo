"""Analyses for the gamma site's analysis page (web-gamma/analysis.html).

    uv run tbp analyze-gamma --out web-gamma/analysis

Reads the derived tables of every day in the lake and writes small JSON files:

- ``eta-error.json``: why the official arrival estimates miss. The error of
  ``eta_accuracy`` split by route length, the stop's distance from the first stop, the
  three sampling windows (07:00-09:30, 12:00-13:00, 17:00-19:30), weekday / weekend and
  city, for each horizon (1, 3, 5, 10 minutes before arrival).
- ``bunching.json``: where bunching starts. The share of bunched arrivals at each stop
  along each route direction, the stop where it rises, and the overall pattern by distance
  from the first stop.
- ``own-eta.json``: an own arrival estimate from per-segment travel times, compared with
  the official estimate and with a citywide average speed on the same arrivals.
- ``headway.json``: posted versus actual headways. For the routes with a posted headway
  (``peak_headway`` / ``off_peak_headway`` of GetRoute), how long the gap between two buses
  at a stop really is, compared with the posted one, by window, day type, city and route,
  and the average wait of someone who reaches the stop at a random moment.
- ``trip-range.json``: for the trip planner, how much longer a ride and the wait for it are
  when they are slow (the slowest tenth), per route direction and window.

Only aggregates are written; nothing here keeps raw data. Every number carries its sample
size, and groups with fewer than ``MIN_N`` samples are left out.

Own estimate (leave one day out): for an arrival of bus B at stop j and a horizon h, look
at where B was h minutes earlier (its last stop k on the same trip, from ``stop_arrivals``).
The estimate is B's departure from k (or, if it was still at k, its arrival plus the usual
dwell) plus the median travel time of each segment k..j and the median dwell at each stop
in between, all measured on the other days (same window and day type when there is enough
data, else any window, else the route's or the city's median speed over the straight
distance). The citywide baseline does the same with the city's median speed for that window
and a fixed 20 s dwell, which is what the trip planner did before it used segment speeds.
"""

from __future__ import annotations

import json
import logging
import math
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import duckdb

from tbp.config import Settings
from tbp.storage import db

log = logging.getLogger(__name__)

SCHEMA_VERSION = 1
MIN_N = 30
HORIZONS = (1, 3, 5, 10)
PERIODS = ("am", "noon", "pm")
PERIOD_NAMES = {"am": "早上 07:00–09:30", "noon": "中午 12:00–13:00", "pm": "傍晚 17:00–19:30"}
# (label, lower bound in km); a value belongs to the last bin whose bound it reaches.
LENGTH_BINS = (
    ("10 公里以下", 0.0),
    ("10–20 公里", 10.0),
    ("20–30 公里", 20.0),
    ("30 公里以上", 30.0),
)
FROM_BINS = (
    ("0–2 公里", 0.0),
    ("2–5 公里", 2.0),
    ("5–10 公里", 5.0),
    ("10–20 公里", 10.0),
    ("20 公里以上", 20.0),
)
AHEAD_BINS = (("1–2 站", 1), ("3–5 站", 3), ("6–10 站", 6), ("11 站以上", 11))
# Bunching: a headway shorter than this share of the scheduled headway (or, for the ~70%
# of routes without one, of the median headway of that route direction in that window).
BUNCH_SHARE = 0.25
BUNCH_MIN_S = 60
PROFILE_MIN_N = 300  # headways of a route direction before its profile is listed
PROFILE_MIN_STOPS = 10
ROLL = 2  # rolling window: this many stops on each side
BASELINE_DWELL_S = 20
MAX_LOOKBACK_MIN = 90


def _bin_sql(col: str, bins: tuple[tuple[str, float], ...]) -> str:
    parts = " ".join(f"WHEN {col} >= {lo} THEN '{label}'" for label, lo in reversed(bins) if lo > 0)
    return f"CASE {parts} ELSE '{bins[0][0]}' END"


MACROS = """
CREATE OR REPLACE MACRO tod(ts) AS hour(ts) * 60 + minute(ts);
CREATE OR REPLACE MACRO period_of(ts) AS CASE
    WHEN tod(ts) >= 390 AND tod(ts) < 600 THEN 'am'
    WHEN tod(ts) >= 690 AND tod(ts) < 810 THEN 'noon'
    WHEN tod(ts) >= 990 AND tod(ts) < 1200 THEN 'pm'
    ELSE 'other' END;
CREATE OR REPLACE MACRO kind_of(d) AS CASE WHEN dayofweek(d) IN (0, 6) THEN 'weekend'
    ELSE 'weekday' END;
"""


def _metrics_sql(err: str) -> str:
    return (
        f"count(*) AS n, round(avg(abs({err}))) AS mae, round(median({err})) AS bias, "
        f"round(quantile_cont(abs({err}), 0.9)) AS p90, "
        f"round(100.0 * avg(CASE WHEN abs({err}) <= 60 THEN 1 ELSE 0 END), 1) AS within60"
    )


METRIC_COLUMNS = ["n", "mae_s", "bias_s", "p90_abs_s", "within60_pct"]


def _num(v: Any) -> Any:
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return None
        return int(v) if v.is_integer() else round(v, 3)
    return v


def _rows(con: duckdb.DuckDBPyConnection, sql: str) -> list[list[Any]]:
    return [[_num(v) for v in r] for r in con.execute(sql).fetchall()]


def _write(path: Path, obj: Any) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path


def _setup(con: duckdb.DuckDBPyConnection) -> None:
    con.execute(MACROS)
    # Every stop of every route direction with its distance from the first stop.
    con.execute(
        """CREATE OR REPLACE TEMP TABLE rs AS
        SELECT city, route_id, go_back, stop_id, seq_no, stop_name, route_name,
               coalesce(dist_from_prev_m, 0) AS d_prev,
               sum(coalesce(dist_from_prev_m, 0)) OVER (
                   PARTITION BY city, route_id, go_back ORDER BY seq_no, stop_id
               ) AS from_m,
               lead(dist_from_prev_m) OVER (
                   PARTITION BY city, route_id, go_back ORDER BY seq_no, stop_id
               ) AS d_next
        FROM route_stops WHERE route_id IS NOT NULL AND seq_no IS NOT NULL"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE rlen AS
        SELECT city, route_id, go_back, max(from_m) AS len_m, count(*) AS n_stops,
               any_value(route_name) AS route_name
        FROM rs GROUP BY ALL"""
    )


def _days(con: duckdb.DuckDBPyConnection) -> list[date]:
    rows = con.execute("SELECT DISTINCT date FROM stop_arrivals ORDER BY 1").fetchall()
    return [r[0] for r in rows]


# --- 1. why the official estimates miss ----------------------------------------------------


def eta_error(con: duckdb.DuckDBPyConnection) -> dict[str, Any]:
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE ea AS
        SELECT e.city, e.route_id, rs.go_back, e.horizon_min AS h, e.error_s AS err,
               period_of(e.arrive_time) AS period, kind_of(e.date) AS kind,
               {_bin_sql("rl.len_m / 1000", LENGTH_BINS)} AS len_bin,
               {_bin_sql("rs.from_m / 1000", FROM_BINS)} AS from_bin
        FROM eta_accuracy e
        JOIN rs ON rs.city = e.city AND rs.route_id = e.route_id AND rs.stop_id = e.stop_id
        JOIN rlen rl ON rl.city = rs.city AND rl.route_id = rs.route_id
             AND rl.go_back = rs.go_back
        WHERE e.error_s IS NOT NULL AND period_of(e.arrive_time) <> 'other'"""
    )
    m = _metrics_sql("err")

    def by(col: str) -> list[list[Any]]:
        return _rows(
            con,
            f"SELECT h, {col} AS g, {m} FROM ea GROUP BY ALL HAVING count(*) >= {MIN_N} "
            "ORDER BY h, g",
        )

    def cross(a: str, b: str) -> list[list[Any]]:
        return _rows(
            con,
            f"SELECT h, {a}, {b}, {m} FROM ea GROUP BY ALL HAVING count(*) >= {MIN_N} ORDER BY ALL",
        )

    total = _rows(con, f"SELECT h, {m} FROM ea GROUP BY ALL ORDER BY h")
    return {
        "columns": {"group": ["h", "group", *METRIC_COLUMNS],
                    "cross": ["h", "a", "b", *METRIC_COLUMNS],
                    "total": ["h", *METRIC_COLUMNS]},
        "bins": {
            "length": [b[0] for b in LENGTH_BINS],
            "from": [b[0] for b in FROM_BINS],
            "period": list(PERIODS),
        },
        "total": total,
        "by_length": by("len_bin"),
        "by_from": by("from_bin"),
        "by_period": by("period"),
        "by_kind": by("kind"),
        "by_city": by("city"),
        "length_x_from": cross("len_bin", "from_bin"),
        "period_x_from": cross("period", "from_bin"),
    }  # fmt: skip


# --- 2. where bunching starts --------------------------------------------------------------


def bunching(con: duckdb.DuckDBPyConnection) -> dict[str, Any]:
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE hb AS
        WITH h AS (
            SELECT city, route_id, go_back, stop_id, headway_s, scheduled_headway_s, date,
                   period_of(arrive_time) AS period
            FROM headways
            WHERE route_id IS NOT NULL AND headway_s > 0
        ), t AS (
            SELECT *, coalesce(scheduled_headway_s, median(headway_s) OVER (
                       PARTITION BY city, route_id, go_back, date, period)) AS typical
            FROM h WHERE period <> 'other'
        )
        SELECT t.city, t.route_id, t.go_back, rs.seq_no, rs.stop_id, rs.stop_name,
               rs.from_m, t.period,
               CASE WHEN t.headway_s < greatest({BUNCH_MIN_S}, {BUNCH_SHARE} * t.typical)
                    THEN 1 ELSE 0 END AS b
        FROM t JOIN rs ON rs.city = t.city AND rs.route_id = t.route_id
                       AND rs.stop_id = t.stop_id"""
    )
    overall = _rows(
        con,
        f"""SELECT period, {_bin_sql("from_m / 1000", FROM_BINS)} AS g, count(*),
                   round(100.0 * avg(b), 1)
            FROM hb GROUP BY ALL HAVING count(*) >= {MIN_N} ORDER BY ALL""",
    )
    overall += _rows(
        con,
        f"""SELECT 'all', {_bin_sql("from_m / 1000", FROM_BINS)} AS g, count(*),
                   round(100.0 * avg(b), 1)
            FROM hb GROUP BY ALL HAVING count(*) >= {MIN_N} ORDER BY ALL""",
    )
    # Position along the route in tenths, so long and short routes can be compared.
    by_tenth = _rows(
        con,
        f"""SELECT least(9, floor(10 * hb.from_m / nullif(rl.len_m, 0)))::INT AS tenth,
                   count(*), round(100.0 * avg(b), 1)
            FROM hb JOIN rlen rl USING (city, route_id, go_back)
            GROUP BY ALL HAVING count(*) >= {MIN_N} ORDER BY 1""",
    )
    stops = con.execute(
        f"""SELECT hb.city, hb.route_id, hb.go_back, rl.route_name, rl.len_m, hb.seq_no,
                   any_value(hb.stop_name), any_value(hb.from_m), count(*), sum(b)
            FROM hb JOIN rlen rl USING (city, route_id, go_back)
            SEMI JOIN (
                SELECT city, route_id, go_back FROM hb GROUP BY ALL
                HAVING count(*) >= {PROFILE_MIN_N}
                   AND count(DISTINCT seq_no) >= {PROFILE_MIN_STOPS}
            ) q ON q.city = hb.city AND q.route_id = hb.route_id AND q.go_back = hb.go_back
            GROUP BY hb.city, hb.route_id, hb.go_back, rl.route_name, rl.len_m, hb.seq_no
            ORDER BY hb.city, hb.route_id, hb.go_back, hb.seq_no"""
    ).fetchall()
    profiles: list[list[Any]] = []
    cur: list[Any] = []
    key: tuple[Any, ...] | None = None
    for r in stops:
        k = (r[0], r[1], r[2])
        if k != key:
            if cur:
                profiles.append(_profile(cur))
            cur, key = [], k
        cur.append(r)
    if cur:
        profiles.append(_profile(cur))
    starts = [p for p in profiles if p[8] is not None]
    return {
        "columns": {
            "overall": ["period", "from_bin", "n", "bunched_pct"],
            "by_tenth": ["tenth", "n", "bunched_pct"],
            "profiles": ["city", "route_id", "go_back", "route", "len_km", "n",
                         "base_pct", "peak_pct", "start_seq", "start_stop", "start_km",
                         "stops"],
            "stops": ["seq", "stop", "km", "n", "bunched_pct", "rolling_pct"],
        },
        "rule": {"share": BUNCH_SHARE, "min_s": BUNCH_MIN_S},
        "overall": overall,
        "by_tenth": by_tenth,
        "routes_with_start": len(starts),
        "routes": len(profiles),
        "profiles": profiles,
    }  # fmt: skip


def _profile(rows: list[tuple[Any, ...]]) -> list[Any]:
    """One route direction: per-stop rates, a rolling rate and the stop where it rises.

    The base is the rolling rate over the first 15% of the stops (at least three), the peak
    is the highest rolling rate; bunching "starts" at the first stop whose rolling rate is
    halfway from the base to the peak, when the peak is at least 5 points above the base.
    """
    city, route_id, go_back, name, len_m = rows[0][:5]
    n_at = [int(r[8]) for r in rows]
    b_at = [int(r[9]) for r in rows]
    rolling: list[float] = []
    for i in range(len(rows)):
        lo, hi = max(0, i - ROLL), min(len(rows), i + ROLL + 1)
        n = sum(n_at[lo:hi])
        rolling.append(100.0 * sum(b_at[lo:hi]) / n if n else 0.0)
    head = max(3, math.ceil(0.15 * len(rows)))
    hn = sum(n_at[:head])
    base = 100.0 * sum(b_at[:head]) / hn if hn else 0.0
    peak = max(rolling)
    start: tuple[Any, Any, Any] = (None, None, None)
    if peak - base >= 5:
        half = base + (peak - base) / 2
        for r, v in zip(rows, rolling, strict=True):
            if v >= half:
                start = (r[5], r[6], round(float(r[7]) / 1000, 1))
                break
    stops = [
        [r[5], r[6], round(float(r[7]) / 1000, 2), int(r[8]),
         round(100.0 * int(r[9]) / int(r[8]), 1) if r[8] else None, round(v, 1)]
        for r, v in zip(rows, rolling, strict=True)
    ]  # fmt: skip
    return [
        city, route_id, go_back, name, round(float(len_m or 0) / 1000, 1), sum(n_at),
        round(base, 1), round(peak, 1), *start, stops,
    ]  # fmt: skip


# --- 4. posted versus actual headways ------------------------------------------------------

# Length of each sampling window in minutes. A posted headway longer than a third of its
# window is left out: in a short window only the short gaps of such a route can be seen.
PERIOD_MINUTES = {"am": 150, "noon": 60, "pm": 150}
HEADWAY_ROUTE_MIN_N = 30  # headways of a route direction in a window before it is listed
# (label, lower bound of actual / posted); a ratio belongs to the last bin it reaches.
RATIO_BINS = (
    ("不到一半", 0.0),
    ("0.5–0.8 倍", 0.5),
    ("0.8–1.2 倍", 0.8),
    ("1.2–1.5 倍", 1.2),
    ("1.5–2 倍", 1.5),
    ("2 倍以上", 2.0),
)
ON_TIME = (0.8, 1.2)  # actual / posted counted as "close to the posted headway"
GAP_SHARE = 2.0  # the same rule as is_gap in derive/headways.py


def _headway_metrics_sql() -> str:
    lo, hi = ON_TIME
    return (
        "count(*) AS n, "
        "round(avg(headway_s) / 60, 1) AS actual_mean_min, "
        "round(median(headway_s) / 60, 1) AS actual_median_min, "
        "round(avg(sched) / 60, 1) AS posted_min, "
        "round(avg(headway_s) / avg(sched), 2) AS mean_ratio, "
        f"round(100.0 * avg(CASE WHEN ratio BETWEEN {lo} AND {hi} THEN 1 ELSE 0 END), 1) "
        "AS close_pct, "
        f"round(100.0 * avg(CASE WHEN ratio > {GAP_SHARE} THEN 1 ELSE 0 END), 1) AS gap_pct, "
        f"round(100.0 * avg(CASE WHEN headway_s < greatest({BUNCH_MIN_S}, {BUNCH_SHARE} * sched) "
        "THEN 1 ELSE 0 END), 1) AS bunched_pct, "
        # Someone who reaches the stop at a random moment lands in a long gap more often than
        # in a short one, so the mean wait is E[h²] / (2·E[h]), not half the mean headway.
        "round(sum(headway_s * headway_s) / (2 * sum(headway_s)) / 60, 1) AS wait_min, "
        "round(avg(headway_s) / 2 / 60, 1) AS even_wait_min, "
        "round(avg(sched) / 2 / 60, 1) AS posted_wait_min"
    )


HEADWAY_COLUMNS = ["n", "actual_mean_min", "actual_median_min", "posted_min", "ratio",
                   "close_pct", "gap_pct", "bunched_pct",
                   # average wait for someone who reaches the stop at a random moment:
                   # with the real gaps, if the same buses came evenly, if they kept the
                   # posted headway
                   "wait_min", "even_wait_min", "posted_wait_min"]  # fmt: skip


def headway(con: duckdb.DuckDBPyConnection) -> dict[str, Any]:
    """How the real gap between buses compares with the posted headway, and how long
    someone who reaches the stop at a random moment waits on average.

    Every headway at every stop counts once (a pair of buses is counted at each stop they
    both pass). Only headways whose two arrivals fall in the same sampling window of the
    same day are used, so the hours between windows never count as a gap.
    """
    limit = " ".join(f"WHEN '{p}' THEN {m * 60 // 3}" for p, m in PERIOD_MINUTES.items())
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE hw AS
        WITH h AS (
            SELECT city, route_id, go_back, headway_s, scheduled_headway_s AS sched, date,
                   period_of(arrive_time) AS period, kind_of(date) AS kind
            FROM headways
            WHERE route_id IS NOT NULL AND headway_s > 0 AND scheduled_headway_s > 0
              AND prev_arrive_time IS NOT NULL
              AND period_of(arrive_time) <> 'other'
              AND period_of(prev_arrive_time) = period_of(arrive_time)
              AND CAST(prev_arrive_time AS DATE) = CAST(arrive_time AS DATE)
        )
        SELECT *, headway_s / sched AS ratio FROM h
        WHERE sched <= CASE period {limit} END"""
    )
    m = _headway_metrics_sql()

    def by(col: str) -> list[list[Any]]:
        return _rows(
            con,
            f"SELECT period, {col} AS g, {m} FROM hw GROUP BY ALL "
            f"HAVING count(*) >= {MIN_N} ORDER BY ALL",
        )

    total = _rows(con, f"SELECT period, {m} FROM hw GROUP BY ALL ORDER BY period")
    total += _rows(con, f"SELECT 'all', {m} FROM hw HAVING count(*) > 0")
    ratio_bin = _bin_sql("ratio", RATIO_BINS)
    bins = _rows(
        con,
        f"""SELECT period, {ratio_bin} AS b, count(*) FROM hw GROUP BY ALL
            UNION ALL SELECT 'all', {ratio_bin}, count(*) FROM hw GROUP BY ALL
            ORDER BY ALL""",
    )
    routes = _rows(
        con,
        f"""SELECT hw.city, hw.route_id, hw.go_back, any_value(rl.route_name) AS route,
                   hw.period, count(DISTINCT hw.date) AS days, {m},
                   round(stddev_samp(hw.headway_s) / nullif(avg(hw.headway_s), 0), 2) AS cv
            FROM hw LEFT JOIN rlen rl USING (city, route_id, go_back)
            GROUP BY hw.city, hw.route_id, hw.go_back, hw.period
            HAVING count(*) >= {HEADWAY_ROUTE_MIN_N}
            ORDER BY hw.city, hw.route_id, hw.go_back, hw.period""",
    )
    cover = con.execute(
        """SELECT count(DISTINCT (city, route_id, go_back)) FILTER (WHERE scheduled_headway_s > 0),
                  count(DISTINCT (city, route_id, go_back))
           FROM headways WHERE route_id IS NOT NULL"""
    ).fetchone()
    posted, observed = (int(cover[0] or 0), int(cover[1] or 0)) if cover else (0, 0)
    return {
        "columns": {
            "total": ["period", *HEADWAY_COLUMNS],
            "group": ["period", "group", *HEADWAY_COLUMNS],
            "bins": ["period", "bin", "n"],
            "routes": ["city", "route_id", "go_back", "route", "period", "days",
                       *HEADWAY_COLUMNS, "cv"],
        },
        "rule": {
            "close": list(ON_TIME), "gap": GAP_SHARE, "bunch_share": BUNCH_SHARE,
            "bunch_min_s": BUNCH_MIN_S, "route_min_n": HEADWAY_ROUTE_MIN_N,
            "max_posted_min": {p: m // 3 for p, m in PERIOD_MINUTES.items()},
        },
        "ratio_bins": [b[0] for b in RATIO_BINS],
        "directions_posted": posted,
        "directions_observed": observed,
        "total": total,
        "bins": bins,
        "by_kind": by("kind"),
        "by_city": by("city"),
        "routes": routes,
    }  # fmt: skip


# --- 3. own arrival estimate ---------------------------------------------------------------


def _model_tables(con: duckdb.DuckDBPyConnection, held_out: date) -> None:
    """Segment, dwell and speed medians from every day except `held_out`."""
    d = f"DATE '{held_out.isoformat()}'"
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE seg_obs AS
        SELECT city, route_id, go_back, from_seq_no AS seq, travel_s, speed_kmh,
               period_of(depart_time) AS period, kind_of(date) AS kind
        FROM segment_speeds WHERE date <> {d} AND period_of(depart_time) <> 'other'"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE m_seg AS
        SELECT city, route_id, go_back, seq, period, kind, median(travel_s) AS t, count(*) AS n
        FROM seg_obs GROUP BY ALL"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE m_seg_any AS
        SELECT city, route_id, go_back, seq, median(travel_s) AS t, count(*) AS n
        FROM seg_obs GROUP BY ALL"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE m_route_speed AS
        SELECT city, route_id, go_back, period, median(speed_kmh) AS v, count(*) AS n
        FROM seg_obs GROUP BY ALL HAVING count(*) >= 20"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE m_city_speed AS
        SELECT city, period, median(speed_kmh) AS v FROM seg_obs GROUP BY ALL"""
    )
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE dw_obs AS
        SELECT city, route_id, go_back, seq_no AS seq, dwell_seconds AS dwell,
               period_of(arrive_time) AS period
        FROM stop_arrivals
        WHERE date <> {d} AND dwell_seconds IS NOT NULL AND dwell_seconds BETWEEN 0 AND 600
          AND route_id IS NOT NULL AND period_of(arrive_time) <> 'other'"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE m_dwell AS
        SELECT city, route_id, go_back, seq, period, median(dwell) AS w, count(*) AS n
        FROM dw_obs GROUP BY ALL"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE m_city_dwell AS
        SELECT city, period, median(dwell) AS w FROM dw_obs GROUP BY ALL"""
    )
    # Per stop: travel time to the next stop and dwell, then running sums along the route.
    con.execute(
        """CREATE OR REPLACE TEMP TABLE tl AS
        WITH p AS (SELECT unnest(['am', 'noon', 'pm']) AS period),
        k AS (SELECT unnest(['weekday', 'weekend']) AS kind),
        base AS (
            SELECT rs.city, rs.route_id, rs.go_back, rs.seq_no, rs.d_next, p.period, k.kind,
                   coalesce(
                       CASE WHEN ms.n >= 3 THEN ms.t END,
                       CASE WHEN ma.n >= 3 THEN ma.t END,
                       rs.d_next / nullif(rsp.v, 0) * 3.6,
                       rs.d_next / nullif(cs.v, 0) * 3.6,
                       0) AS seg_t,
                   coalesce(CASE WHEN md.n >= 3 THEN md.w END, cd.w, 15) AS dwell,
                   coalesce(rs.d_next / nullif(cs.v, 0) * 3.6, 0) AS city_t
            FROM rs CROSS JOIN p CROSS JOIN k
            LEFT JOIN m_seg ms ON ms.city = rs.city AND ms.route_id = rs.route_id
                 AND ms.go_back = rs.go_back AND ms.seq = rs.seq_no
                 AND ms.period = p.period AND ms.kind = k.kind
            LEFT JOIN m_seg_any ma ON ma.city = rs.city AND ma.route_id = rs.route_id
                 AND ma.go_back = rs.go_back AND ma.seq = rs.seq_no
            LEFT JOIN m_route_speed rsp ON rsp.city = rs.city AND rsp.route_id = rs.route_id
                 AND rsp.go_back = rs.go_back AND rsp.period = p.period
            LEFT JOIN m_city_speed cs ON cs.city = rs.city AND cs.period = p.period
            LEFT JOIN m_dwell md ON md.city = rs.city AND md.route_id = rs.route_id
                 AND md.go_back = rs.go_back AND md.seq = rs.seq_no AND md.period = p.period
            LEFT JOIN m_city_dwell cd ON cd.city = rs.city AND cd.period = p.period
        )
        SELECT *,
            coalesce(sum(seg_t) OVER w, 0) AS cum_t,
            coalesce(sum(dwell) OVER w, 0) AS cum_w,
            coalesce(sum(city_t) OVER w, 0) AS cum_city,
            row_number() OVER (PARTITION BY city, route_id, go_back, period, kind
                               ORDER BY seq_no) AS pos
        FROM base
        WINDOW w AS (PARTITION BY city, route_id, go_back, period, kind ORDER BY seq_no
                     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)"""
    )


def _predict_day(con: duckdb.DuckDBPyConnection, day: date) -> None:
    d = f"DATE '{day.isoformat()}'"
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE day_sa AS
        SELECT city, route_id, go_back, stop_id, seq_no, car_id, arrive_time, depart_time
        FROM stop_arrivals
        WHERE date = {d} AND route_id IS NOT NULL AND seq_no IS NOT NULL
          AND arrive_time IS NOT NULL AND car_id IS NOT NULL"""
    )
    con.execute(
        f"""INSERT INTO own_pred
        WITH tgt AS (
            SELECT e.city, e.route_id, s.go_back, s.seq_no, s.car_id, e.arrive_time,
                   e.horizon_min AS h, e.error_s AS off_err,
                   e.arrive_time - to_minutes(e.horizon_min::BIGINT) AS t0
            FROM eta_accuracy e
            JOIN day_sa s ON s.city = e.city AND s.route_id = e.route_id
                 AND s.stop_id = e.stop_id AND s.arrive_time = e.arrive_time
            WHERE e.date = {d} AND e.error_s IS NOT NULL
            -- two buses at one stop at the same second: the estimate cannot be matched
            QUALIFY count(*) OVER (PARTITION BY e.city, e.route_id, e.stop_id,
                                   e.arrive_time, e.horizon_min) = 1
        ), pos AS (
            SELECT t.*, p.seq_no AS k_seq, p.arrive_time AS k_arr, p.depart_time AS k_dep,
                   period_of(t.t0) AS period, kind_of({d}) AS kind
            FROM tgt t ASOF JOIN day_sa p
              ON p.city = t.city AND p.car_id = t.car_id AND p.route_id = t.route_id
             AND p.go_back = t.go_back AND p.arrive_time <= t.t0
        ), x AS (
            SELECT pos.*, tk.pos AS k_pos, tj.pos AS j_pos,
                   tj.cum_t - tk.cum_t AS run_t,
                   tj.cum_w - tk.cum_w - tk.dwell AS mid_w,
                   tk.dwell AS k_w,
                   tj.cum_city - tk.cum_city AS run_city,
                   tj.pos - tk.pos - 1 AS mid_n
            FROM pos
            JOIN tl tk ON tk.city = pos.city AND tk.route_id = pos.route_id
                 AND tk.go_back = pos.go_back AND tk.seq_no = pos.k_seq
                 AND tk.period = pos.period AND tk.kind = pos.kind
            JOIN tl tj ON tj.city = pos.city AND tj.route_id = pos.route_id
                 AND tj.go_back = pos.go_back AND tj.seq_no = pos.seq_no
                 AND tj.period = pos.period AND tj.kind = pos.kind
            WHERE pos.period <> 'other' AND pos.k_seq < pos.seq_no
              AND pos.arrive_time - pos.k_arr <= to_minutes({MAX_LOOKBACK_MIN})
        ), s AS (
            SELECT *,
                   epoch(t0) AS t0e,
                   CASE WHEN k_dep IS NOT NULL AND k_dep <= t0 THEN epoch(k_dep)
                        ELSE greatest(epoch(t0), epoch(k_arr) + k_w) END AS start_own,
                   CASE WHEN k_dep IS NOT NULL AND k_dep <= t0 THEN epoch(k_dep)
                        ELSE greatest(epoch(t0), epoch(k_arr) + {BASELINE_DWELL_S}) END
                       AS start_city
            FROM x
        )
        SELECT city, route_id, go_back, h, period, kind, {d} AS date, j_pos - k_pos AS ahead,
               off_err,
               round(greatest(t0e, start_own + run_t + mid_w) - epoch(arrive_time))::INT,
               round(greatest(t0e, start_city + run_city + {BASELINE_DWELL_S} * mid_n)
                     - epoch(arrive_time))::INT
        FROM s"""
    )


def own_eta(con: duckdb.DuckDBPyConnection, days: list[date]) -> dict[str, Any]:
    con.execute(
        """CREATE OR REPLACE TEMP TABLE own_pred (
            city VARCHAR, route_id INTEGER, go_back TINYINT, h TINYINT, period VARCHAR,
            kind VARCHAR, date DATE, ahead INTEGER, off_err INTEGER, own_err INTEGER,
            city_err INTEGER)"""
    )
    used: list[str] = []
    for day in days:
        others = [d for d in days if d != day]
        if not others:
            continue
        _model_tables(con, day)
        _predict_day(con, day)
        used.append(day.isoformat())
    ahead = _bin_sql("ahead", tuple((label, float(lo)) for label, lo in AHEAD_BINS))

    def three(group: str) -> list[list[Any]]:
        sel = f"{group}, " if group else ""
        return _rows(
            con,
            f"""SELECT h, {sel}{_metrics_sql("off_err")}, round(avg(abs(own_err))),
                       round(median(own_err)), round(quantile_cont(abs(own_err), 0.9)),
                       round(100.0 * avg(CASE WHEN abs(own_err) <= 60 THEN 1 ELSE 0 END), 1),
                       round(avg(abs(city_err))), round(median(city_err)),
                       round(quantile_cont(abs(city_err), 0.9)),
                       round(100.0 * avg(CASE WHEN abs(city_err) <= 60 THEN 1 ELSE 0 END), 1),
                       round(100.0 * avg(CASE WHEN abs(own_err) < abs(off_err) THEN 1
                                              ELSE 0 END), 1)
                FROM own_pred GROUP BY ALL HAVING count(*) >= {MIN_N} ORDER BY ALL""",
        )

    cols = ["n", "off_mae_s", "off_bias_s", "off_p90_s", "off_within60_pct",
            "own_mae_s", "own_bias_s", "own_p90_s", "own_within60_pct",
            "city_mae_s", "city_bias_s", "city_p90_s", "city_within60_pct",
            "own_better_pct"]  # fmt: skip
    routes = _rows(
        con,
        f"""SELECT p.city, p.route_id, any_value(rl.route_name), count(*),
                   round(avg(abs(off_err))), round(avg(abs(own_err)))
            FROM own_pred p
            LEFT JOIN rlen rl ON rl.city = p.city AND rl.route_id = p.route_id
                 AND rl.go_back = p.go_back
            WHERE h = 5 GROUP BY p.city, p.route_id HAVING count(*) >= {MIN_N * 3}
            ORDER BY round(avg(abs(own_err))) - round(avg(abs(off_err)))""",
    )
    return {
        "columns": {
            "total": ["h", *cols],
            "group": ["h", "group", *cols],
            "routes": ["city", "route_id", "route", "n", "off_mae_s", "own_mae_s"],
        },
        "held_out_days": used,
        "total": three(""),
        "by_period": three("period"),
        "by_kind": three("kind"),
        "by_city": three("city"),
        "by_ahead": three(ahead),
        "ahead_bins": [b[0] for b in AHEAD_BINS],
        "routes_best": routes[:15],
        "routes_worst": list(reversed(routes[-15:])) if len(routes) > 15 else [],
        "routes_count": len(routes),
        # Every route (5 minutes ahead), for the 路線健檢 card; best first, as above.
        "routes": routes,
    }


# --- entry point ---------------------------------------------------------------------------


# --- 5. trip time range for the planner (gamma) -------------------------------------------

TRIP_MIN_SEGS = 5  # a stretch of one bus counts when it covers at least this many segments
TRIP_MIN_N = 20  # stretches per route direction and window before it gets its own factor
WAIT_MIN_N = 30  # headways per route direction and window before it gets its own wait
SLOW_Q = 0.9  # "slow" is the slowest tenth
TRIP_BREAK_S = 20 * 60  # a pause this long (or going back along the route) starts a new stretch
DWELL_MIN_N = 3  # dwells per stop and window before the stop's median counts
DWELL_MIN_STOPS = 5  # stops with a median per route direction and window before it gets its own
CALIB_BINS = (("5–9 段", 5), ("10–19 段", 10), ("20–39 段", 20), ("40 段以上", 40))
CALIB_ROUTE_MIN_SEGS = 15  # stretches this long count for a route direction's own check
CALIB_ROUTE_MIN_N = 5


def random_wait_quantile(gaps: list[float], q: float) -> float:
    """The `q` quantile of the wait of someone who reaches the stop at a random moment.

    With gaps h_i the wait is longer than w with probability Σ max(h_i − w, 0) / Σ h_i
    (a gap is hit in proportion to its length, and inside it the wait is uniform).
    """
    hs = sorted(g for g in gaps if g > 0)
    total = sum(hs)
    if not hs:
        return 0.0
    target = (1 - q) * total  # Σ max(h − w, 0) at the answer
    above = 0.0  # sum of the gaps longer than the current w
    for k in range(len(hs) - 1, -1, -1):
        lower = hs[k - 1] if k else 0.0
        above += hs[k]
        count = len(hs) - k
        # On [lower, hs[k]] the excess is above − count·w, falling to its value at hs[k].
        if above - count * lower >= target:
            return (above - target) / count
    return 0.0


def trip_range(con: duckdb.DuckDBPyConnection) -> dict[str, Any]:
    """How much longer a bus ride and the wait for it take when they are slow.

    Ride: one bus's consecutive segments in one window form a stretch; its time is compared
    with the median time of the same segments in that window (so a typical ride is about
    1.0). The planner multiplies its estimate (from median segment speeds) by the slow
    quantile of that ratio. Wait: the slow quantile of the random-arrival wait from the real
    headways of each route direction (every route, posted headway or not).
    """
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE tr_seg AS
        WITH s AS (
            SELECT city, route_id, go_back, car_id, date, from_seq_no AS seq, travel_s,
                   depart_time, arrive_time, period_of(depart_time) AS period
            FROM segment_speeds
            WHERE route_id IS NOT NULL AND travel_s > 0 AND travel_s < 3600
              AND period_of(depart_time) <> 'other'
        ),
        b AS (
            SELECT *, CASE WHEN lag(seq) OVER w IS NULL OR seq <= lag(seq) OVER w
                             OR period <> lag(period) OVER w
                             OR epoch(depart_time - lag(arrive_time) OVER w) > {TRIP_BREAK_S}
                           THEN 1 ELSE 0 END AS brk
            FROM s
            WINDOW w AS (PARTITION BY city, route_id, go_back, car_id, date ORDER BY depart_time)
        )
        SELECT *, sum(brk) OVER (PARTITION BY city, route_id, go_back, car_id, date
                                 ORDER BY depart_time ROWS UNBOUNDED PRECEDING) AS stretch
        FROM b"""
    )
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE tr AS
        WITH m AS (
            SELECT city, route_id, go_back, seq, period, median(travel_s) AS med
            FROM tr_seg GROUP BY ALL HAVING count(*) >= 3
        )
        SELECT s.city, s.route_id, s.go_back, s.period,
               sum(s.travel_s) / sum(m.med) AS ratio
        FROM tr_seg s JOIN m USING (city, route_id, go_back, seq, period)
        GROUP BY s.city, s.route_id, s.go_back, s.car_id, s.date, s.period, s.stretch
        HAVING count(*) >= {TRIP_MIN_SEGS} AND sum(m.med) > 0"""
    )
    dwell, dwell_city, calib, calib_routes = _dwell_and_calibration(con)
    q = f"round(quantile_cont(ratio, 0.5), 2), round(quantile_cont(ratio, {SLOW_Q}), 2)"
    ride = _rows(
        con,
        f"""SELECT city, route_id, go_back, period, count(*), {q} FROM tr
            GROUP BY ALL HAVING count(*) >= {TRIP_MIN_N} ORDER BY ALL""",
    )
    ride_city = _rows(
        con,
        f"""SELECT city, period, count(*), {q} FROM tr GROUP BY ALL
            UNION ALL SELECT city, 'all', count(*), {q} FROM tr GROUP BY ALL
            ORDER BY ALL""",
    )
    gaps = con.execute(
        f"""SELECT city, route_id, go_back, period_of(arrive_time) AS period,
                   list(headway_s) AS hs
            FROM headways
            WHERE route_id IS NOT NULL AND headway_s > 0 AND prev_arrive_time IS NOT NULL
              AND period_of(arrive_time) <> 'other'
              AND period_of(prev_arrive_time) = period_of(arrive_time)
              AND CAST(prev_arrive_time AS DATE) = CAST(arrive_time AS DATE)
            GROUP BY ALL HAVING count(*) >= {WAIT_MIN_N} ORDER BY ALL"""
    ).fetchall()
    wait = [
        [city, rid, gb, period, len(hs),
         round(sum(h * h for h in hs) / (2 * sum(hs))),
         round(random_wait_quantile(hs, SLOW_Q))]
        for city, rid, gb, period, hs in gaps
    ]  # fmt: skip
    return {
        "columns": {
            "ride": ["city", "route_id", "go_back", "period", "n", "p50", "slow"],
            "ride_city": ["city", "period", "n", "p50", "slow"],
            "wait": ["city", "route_id", "go_back", "period", "n", "mean_s", "slow_s"],
            "dwell": ["city", "route_id", "go_back", "kind", "period", "stops", "dwell_s"],
            "dwell_city": ["city", "kind", "period", "stops", "dwell_s"],
            "calib": ["city", "kind", "segs", "n", "actual_s", "fixed_ratio", "dwell_ratio",
                      "fixed_extra_s", "dwell_extra_s"],
            "calib_routes": ["city", "route_id", "go_back", "kind", "n", "segs", "actual_s",
                             "fixed_ratio", "dwell_ratio"],
        },
        "rule": {
            "slow_q": SLOW_Q, "trip_min_segs": TRIP_MIN_SEGS, "trip_min_n": TRIP_MIN_N,
            "wait_min_n": WAIT_MIN_N, "dwell_min_n": DWELL_MIN_N,
            "dwell_min_stops": DWELL_MIN_STOPS, "fixed_dwell_s": BASELINE_DWELL_S,
        },
        "ride": ride,
        "ride_city": ride_city,
        "wait": wait,
        "dwell": dwell,
        "dwell_city": dwell_city,
        "calib": calib,
        "calib_routes": calib_routes,
    }  # fmt: skip


def _dwell_and_calibration(
    con: duckdb.DuckDBPyConnection,
) -> tuple[list[list[Any]], list[list[Any]], list[list[Any]], list[list[Any]]]:
    """How long a bus stands at the stops it passes, and a check of the planner's ride time.

    Dwell: the median dwell (arrival to departure, 0-600 s) of each intermediate stop (not
    the first or last of the route direction, where buses lay over) per day type (weekday,
    weekend, and both as "all") and window; the route direction's dwell is the mean of its
    stops' medians, which is what the planner adds per stop passed. Skipped stops count
    with their pass-through time. Arrival and departure come from the feed's stop events,
    so the time between them also holds the slowing down and pulling out near the stop; the
    segment travel times (departure to the next arrival) leave that time out, so the two
    add up to the actual ride.

    Calibration: for the stretches of trip_range (one bus, consecutive segments), the actual
    time from the first departure to the last arrival against the planner's model: the
    median travel time of each segment plus either a fixed 20 s per intermediate stop or
    the measured dwell medians (same day type). Ratios are actual over model; extra_s is
    the median of actual minus model per stretch.
    """
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE tr_dwell AS
        WITH e AS (
            SELECT city, route_id, go_back, min(seq_no) AS lo, max(seq_no) AS hi
            FROM stop_arrivals WHERE route_id IS NOT NULL AND seq_no IS NOT NULL GROUP BY ALL
        ),
        o AS (
            SELECT a.city, a.route_id, a.go_back, a.seq_no AS seq, a.dwell_seconds AS dwell,
                   kind_of(a.date) AS kind, period_of(a.arrive_time) AS period
            FROM stop_arrivals a JOIN e USING (city, route_id, go_back)
            WHERE a.dwell_seconds BETWEEN 0 AND 600 AND a.seq_no > e.lo AND a.seq_no < e.hi
              AND period_of(a.arrive_time) <> 'other'
        )
        SELECT city, route_id, go_back, seq, kind, period, median(dwell) AS w
        FROM o GROUP BY ALL HAVING count(*) >= {DWELL_MIN_N}
        UNION ALL
        SELECT city, route_id, go_back, seq, 'all', period, median(dwell)
        FROM o GROUP BY city, route_id, go_back, seq, period HAVING count(*) >= {DWELL_MIN_N}"""
    )
    dwell = _rows(
        con,
        f"""SELECT city, route_id, go_back, kind, period, count(*), round(avg(w), 1)
            FROM tr_dwell GROUP BY ALL HAVING count(*) >= {DWELL_MIN_STOPS} ORDER BY ALL""",
    )
    dwell_city = _rows(
        con,
        """SELECT city, kind, period, count(*), round(avg(w), 1) FROM tr_dwell GROUP BY ALL
            UNION ALL SELECT city, kind, 'all', count(*), round(avg(w), 1) FROM tr_dwell
            GROUP BY ALL ORDER BY ALL""",
    )
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE calib_x AS
        WITH m AS (
            SELECT city, route_id, go_back, seq, period, median(travel_s) AS med
            FROM tr_seg GROUP BY ALL HAVING count(*) >= 3
        ),
        cd AS (SELECT city, kind, period, avg(w) AS w FROM tr_dwell GROUP BY ALL),
        s AS (
            SELECT t.*, kind_of(t.date) AS kind, m.med,
                   CASE WHEN t.seq = min(t.seq) OVER st THEN 0
                        ELSE coalesce(d.w, cd.w, {BASELINE_DWELL_S}) END AS dw
            FROM tr_seg t
            JOIN m USING (city, route_id, go_back, seq, period)
            LEFT JOIN tr_dwell d ON d.city = t.city AND d.route_id = t.route_id
                 AND d.go_back = t.go_back AND d.seq = t.seq AND d.period = t.period
                 AND d.kind = kind_of(t.date)
            LEFT JOIN cd ON cd.city = t.city AND cd.period = t.period
                 AND cd.kind = kind_of(t.date)
            WINDOW st AS (PARTITION BY t.city, t.route_id, t.go_back, t.car_id, t.date,
                                       t.period, t.stretch)
        )
        SELECT city, route_id, go_back, any_value(kind) AS kind, count(*) AS k,
               epoch(max(arrive_time) - min(depart_time)) AS actual,
               sum(med) + {BASELINE_DWELL_S} * (count(*) - 1) AS fixed,
               sum(med) + sum(dw) AS dwelled
        FROM s GROUP BY city, route_id, go_back, car_id, date, period, stretch
        HAVING count(*) >= {TRIP_MIN_SEGS} AND count(*) = max(seq) - min(seq) + 1
           AND sum(med) > 0"""
    )
    bins = _bin_sql("k", tuple((label, float(lo)) for label, lo in CALIB_BINS))
    stats = """count(*), round(median(actual)), round(median(actual / fixed), 3),
               round(median(actual / dwelled), 3), round(median(actual - fixed)),
               round(median(actual - dwelled))"""
    calib = _rows(
        con,
        f"""SELECT city, kind, {bins}, {stats} FROM calib_x GROUP BY ALL
            UNION ALL SELECT city, kind, 'all', {stats} FROM calib_x GROUP BY ALL
            ORDER BY ALL""",
    )
    # Per route direction, the long stretches only (enough stops for the dwell to matter).
    calib_routes = _rows(
        con,
        f"""SELECT city, route_id, go_back, kind, count(*), round(median(k)),
                   round(median(actual)), round(median(actual / fixed), 3),
                   round(median(actual / dwelled), 3)
            FROM calib_x WHERE k >= {CALIB_ROUTE_MIN_SEGS}
            GROUP BY ALL HAVING count(*) >= {CALIB_ROUTE_MIN_N} ORDER BY ALL""",
    )
    return dwell, dwell_city, calib, calib_routes


def analyze(settings: Settings, out: Path, note: str = "") -> list[Path]:
    con = db.memory_connect(settings.duckdb_temp_dir)
    db.register_lake_views(con, settings.lake_dir)
    _setup(con)
    days = _days(con)
    if not days:
        raise ValueError("no stop_arrivals in the lake")
    day_list = [d.isoformat() for d in days]
    meta: dict[str, Any] = {
        "version": SCHEMA_VERSION,
        "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        "days": day_list,
        "periods": PERIOD_NAMES,
        "min_n": MIN_N,
        "note": note,
    }
    log.info("analysing %d days: %s", len(days), ", ".join(day_list))
    files = [
        _write(out / "eta-error.json", {**meta, **eta_error(con)}),
        _write(out / "bunching.json", {**meta, **bunching(con)}),
        _write(out / "own-eta.json", {**meta, **own_eta(con, days)}),
        _write(out / "headway.json", {**meta, **headway(con)}),
        _write(out / "trip-range.json", {**meta, **trip_range(con)}),
    ]
    return files
