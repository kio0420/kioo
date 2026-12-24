"""Daily summaries kept long term (``tbp daily-summary``).

    uv run tbp daily-summary --out daily-archive

The rolling history of GitHub Actions keeps only the last 10 weekdays and 4 weekend days
(scripts/actions_stats.py), so a day's derived tables are gone two weeks later. This module
writes a small summary of every day in the lake into its own folder, which
scripts/daily_archive.py carries forward from artifact to artifact, so trends, holidays and
recurring slow segments can be studied over months:

- ``<date>/summary.json``: the day as a whole, per city and sampling window (07:00-09:30,
  12:00-13:00, 17:00-19:30): how much data there is (``coverage``, which also shows a window
  that failed), headways and the average wait, bunching, the error of the official arrival
  estimates per horizon and the travel speed.
- ``<date>/routes.parquet``: the same per route direction and window.
- ``<date>/segments.parquet``: travel time per stop-to-stop segment and window (segments
  seen at least ``SEGMENT_MIN_N`` times), for finding the segments that are slow every day.
- ``<date>/dwell.parquet``: how long buses stand at each stop, per route direction and window
  (stops with at least ``DWELL_MIN_N`` timed stays). Added on 2026-12-23: days that had
  already left the history by then do not have it.
- ``index.json``: the days in the folder.

Only aggregates are written; nothing here keeps raw data. Days that already have a
``summary.json`` are left as they are (a day in the history never changes once it is there);
only a missing ``dwell.parquet`` is added to them.
Headways only count when both buses arrive in the same window of the same day, as on the
analysis page (headway.json); a headway is "bunched" when it is shorter than
max(60 s, a quarter of the posted headway, or of the day's median headway in that window
when the route has no posted one), as for bunching.json.
"""

from __future__ import annotations

import json
import logging
import shutil
from collections.abc import Iterable
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import duckdb

from tbp.analysis import gamma
from tbp.config import Settings
from tbp.storage import db

log = logging.getLogger(__name__)

SCHEMA_VERSION = 1
HORIZONS = gamma.HORIZONS
SEGMENT_MIN_N = 2  # passes of a segment in a window before it is written
DWELL_MIN_N = 2  # timed stays at a stop in a window before it is written
DWELL_MAX_S = 600  # as derive: a departure is looked for within 10 minutes
FILES = ("summary.json", "routes.parquet", "segments.parquet")
DWELL = "dwell.parquet"  # not in FILES: a day without it is still complete

COVERAGE_COLUMNS = ["city", "period", "arrivals", "buses", "route_dirs", "first", "last"]
HEADWAY_COLUMNS = ["city", "period", "n", "mean_min", "wait_min", "bunched_pct",
                   "posted_n", "posted_ratio", "close_pct", "gap_pct"]  # fmt: skip
ETA_COLUMNS = ["city", "period", "h", *gamma.METRIC_COLUMNS]
SPEED_COLUMNS = ["city", "period", "n", "p50_kmh", "p10_kmh"]


def _tables(con: duckdb.DuckDBPyConnection) -> None:
    """Temp tables over every day in the lake; the per-day files filter them by date."""
    lo, hi = gamma.ON_TIME
    # As in headway.json, a posted headway only counts when the window is at least three
    # times as long (else the window cannot show whether it is kept).
    limit = " ".join(f"WHEN '{p}' THEN {m * 60 // 3}" for p, m in gamma.PERIOD_MINUTES.items())
    con.execute(
        f"""CREATE OR REPLACE TEMP TABLE dh AS
        WITH h AS (
            SELECT city, route_id, go_back, headway_s, scheduled_headway_s AS sched, date,
                   period_of(arrive_time) AS period
            FROM headways
            WHERE route_id IS NOT NULL AND headway_s > 0 AND prev_arrive_time IS NOT NULL
              AND period_of(arrive_time) <> 'other'
              AND period_of(prev_arrive_time) = period_of(arrive_time)
              AND CAST(prev_arrive_time AS DATE) = CAST(arrive_time AS DATE)
        ), t AS (
            SELECT *, coalesce(sched, median(headway_s) OVER (
                       PARTITION BY city, route_id, go_back, date, period)) AS typical,
                   CASE WHEN sched > 0 AND sched <= CASE period {limit} END THEN sched END
                       AS sched_ok
            FROM h
        )
        SELECT *,
               CASE WHEN headway_s < greatest({gamma.BUNCH_MIN_S}, {gamma.BUNCH_SHARE} * typical)
                    THEN 1 ELSE 0 END AS bunched,
               headway_s / sched_ok AS ratio,
               CASE WHEN sched_ok IS NOT NULL THEN
                   CASE WHEN headway_s / sched_ok BETWEEN {lo} AND {hi} THEN 1 ELSE 0 END END
                   AS close,
               CASE WHEN sched_ok IS NOT NULL THEN
                   CASE WHEN headway_s / sched_ok > {gamma.GAP_SHARE} THEN 1 ELSE 0 END END
                   AS gap
        FROM t"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE dseg AS
        SELECT city, route_id, go_back, from_seq_no, from_stop_id, to_stop_id, travel_s,
               dist_m, speed_kmh, date, period_of(depart_time) AS period
        FROM segment_speeds
        WHERE route_id IS NOT NULL AND period_of(depart_time) <> 'other'"""
    )
    con.execute(
        """CREATE OR REPLACE TEMP TABLE deta AS
        SELECT city, route_id, stop_id, horizon_min AS h, error_s AS err, date,
               period_of(arrive_time) AS period
        FROM eta_accuracy
        WHERE error_s IS NOT NULL AND route_id IS NOT NULL
          AND period_of(arrive_time) <> 'other'"""
    )


# Mean wait of someone who reaches the stop at a random moment: E[h²] / (2·E[h]).
WAIT_SQL = "sum(headway_s * headway_s) / (2 * sum(headway_s))"


def _summary(con: duckdb.DuckDBPyConnection, day: date, note: str) -> dict[str, Any]:
    d = f"DATE '{day.isoformat()}'"
    coverage = gamma._rows(
        con,
        f"""SELECT city, period_of(arrive_time) AS period, count(*),
                   count(DISTINCT car_id), count(DISTINCT (route_id, go_back)),
                   strftime(min(arrive_time), '%H:%M'), strftime(max(arrive_time), '%H:%M')
            FROM stop_arrivals WHERE date = {d} AND arrive_time IS NOT NULL
            GROUP BY ALL ORDER BY ALL""",
    )
    headway = gamma._rows(
        con,
        f"""SELECT city, period, count(*), round(avg(headway_s) / 60, 1),
                   round({WAIT_SQL} / 60, 1), round(100.0 * avg(bunched), 1),
                   count(ratio), round(sum(headway_s) FILTER (WHERE sched_ok IS NOT NULL)
                                       / nullif(sum(sched_ok), 0), 2),
                   round(100.0 * avg(close), 1), round(100.0 * avg(gap), 1)
            FROM dh WHERE date = {d} GROUP BY ALL ORDER BY ALL""",
    )
    eta = gamma._rows(
        con,
        f"""SELECT city, period, h, {gamma._metrics_sql("err")}
            FROM deta WHERE date = {d} GROUP BY ALL ORDER BY ALL""",
    )
    speed = gamma._rows(
        con,
        f"""SELECT city, period, count(*), round(median(speed_kmh), 1),
                   round(quantile_cont(speed_kmh, 0.1), 1)
            FROM dseg WHERE date = {d} GROUP BY ALL ORDER BY ALL""",
    )
    return {
        "version": SCHEMA_VERSION,
        "date": day.isoformat(),
        "kind": "weekend" if day.weekday() >= 5 else "weekday",
        "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        "note": note,
        "periods": gamma.PERIOD_NAMES,
        "rule": {
            "bunch_share": gamma.BUNCH_SHARE,
            "bunch_min_s": gamma.BUNCH_MIN_S,
            "close": list(gamma.ON_TIME),
            "gap": gamma.GAP_SHARE,
            "segment_min_n": SEGMENT_MIN_N,
        },  # fmt: skip
        "columns": {
            "coverage": COVERAGE_COLUMNS,
            "headway": HEADWAY_COLUMNS,
            "eta": ETA_COLUMNS,
            "speed": SPEED_COLUMNS,
        },  # fmt: skip
        "coverage": coverage,
        "headway": headway,
        "eta": eta,
        "speed": speed,
    }


def _copy(con: duckdb.DuckDBPyConnection, sql: str, path: Path) -> None:
    target = str(path).replace("'", "''")
    con.execute(f"COPY ({sql}) TO '{target}' (FORMAT parquet, COMPRESSION zstd)")


def _routes_sql(day: date) -> str:
    d = f"DATE '{day.isoformat()}'"
    return f"""
        WITH a AS (
            SELECT city, route_id, go_back, period_of(arrive_time) AS period,
                   count(*) AS arrivals, count(DISTINCT car_id) AS buses
            FROM stop_arrivals
            WHERE date = {d} AND route_id IS NOT NULL AND arrive_time IS NOT NULL
              AND period_of(arrive_time) <> 'other'
            GROUP BY ALL
        ), h AS (
            SELECT city, route_id, go_back, period, count(*) AS hw_n,
                   CAST(round(avg(headway_s)) AS INTEGER) AS hw_mean_s,
                   CAST(round({WAIT_SQL}) AS INTEGER) AS wait_s,
                   CAST(round(100.0 * avg(bunched), 1) AS DOUBLE) AS bunched_pct,
                   CAST(round(avg(sched)) AS INTEGER) AS posted_s
            FROM dh WHERE date = {d} GROUP BY ALL
        ), s AS (
            SELECT city, route_id, go_back, period, count(*) AS seg_n,
                   round(median(speed_kmh), 1) AS speed_p50_kmh,
                   round(quantile_cont(speed_kmh, 0.1), 1) AS speed_p10_kmh
            FROM dseg WHERE date = {d} GROUP BY ALL
        ), e AS (
            SELECT e.city, e.route_id, rs.go_back, e.period, count(*) AS eta3_n,
                   CAST(round(avg(abs(e.err))) AS INTEGER) AS eta3_mae_s
            FROM deta e JOIN rs ON rs.city = e.city AND rs.route_id = e.route_id
                               AND rs.stop_id = e.stop_id
            WHERE e.date = {d} AND e.h = 3 GROUP BY ALL
        )
        SELECT a.city, a.route_id, a.go_back, rl.route_name, a.period, a.arrivals, a.buses,
               coalesce(h.hw_n, 0) AS hw_n, h.hw_mean_s, h.wait_s, h.bunched_pct, h.posted_s,
               coalesce(s.seg_n, 0) AS seg_n, s.speed_p50_kmh, s.speed_p10_kmh,
               coalesce(e.eta3_n, 0) AS eta3_n, e.eta3_mae_s
        FROM a
        LEFT JOIN h USING (city, route_id, go_back, period)
        LEFT JOIN s USING (city, route_id, go_back, period)
        LEFT JOIN e USING (city, route_id, go_back, period)
        LEFT JOIN rlen rl USING (city, route_id, go_back)
        ORDER BY a.city, a.route_id, a.go_back, a.period"""


def _segments_sql(day: date) -> str:
    d = f"DATE '{day.isoformat()}'"
    return f"""
        SELECT city, route_id, go_back, from_seq_no, from_stop_id, to_stop_id, period,
               count(*) AS n, round(any_value(dist_m)) AS dist_m,
               CAST(round(median(travel_s)) AS INTEGER) AS travel_p50_s,
               CAST(round(quantile_cont(travel_s, 0.9)) AS INTEGER) AS travel_p90_s
        FROM dseg WHERE date = {d}
        GROUP BY ALL HAVING count(*) >= {SEGMENT_MIN_N}
        ORDER BY city, route_id, go_back, from_seq_no, period"""


def _dwell_sql(day: date) -> str:
    # The first and last stop of a direction are included; there it is mostly layover.
    d = f"DATE '{day.isoformat()}'"
    return f"""
        SELECT city, route_id, go_back, seq_no, stop_id, period_of(arrive_time) AS period,
               count(*) AS n,
               CAST(round(median(dwell_seconds)) AS INTEGER) AS dwell_p50_s,
               CAST(round(quantile_cont(dwell_seconds, 0.9)) AS INTEGER) AS dwell_p90_s,
               round(avg(dwell_seconds), 1) AS dwell_mean_s
        FROM stop_arrivals
        WHERE date = {d} AND route_id IS NOT NULL AND seq_no IS NOT NULL
          AND dwell_seconds BETWEEN 0 AND {DWELL_MAX_S} AND period_of(arrive_time) <> 'other'
        GROUP BY ALL HAVING count(*) >= {DWELL_MIN_N}
        ORDER BY city, route_id, go_back, seq_no, period"""


def done_days(out: Path) -> set[date]:
    """Days in `out` whose files are all there."""
    days: set[date] = set()
    for p in out.glob("*/summary.json"):
        try:
            day = date.fromisoformat(p.parent.name)
        except ValueError:
            continue
        if all((p.parent / f).is_file() for f in FILES):
            days.add(day)
    return days


def write_index(out: Path) -> Path:
    days = []
    for day in sorted(done_days(out)):
        s = json.loads((out / day.isoformat() / "summary.json").read_text("utf-8"))
        days.append([day.isoformat(), s.get("kind"), s.get("note", "")])
    index = {
        "version": SCHEMA_VERSION,
        "updated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        "columns": ["date", "kind", "note"],
        "files": list(FILES),
        "days": days,
    }
    return gamma._write(out / "index.json", index)


def summarize(
    settings: Settings, out: Path, *, note: str = "", redo: Iterable[date] = ()
) -> list[date]:
    """Write the folders of the lake's days that `out` does not have yet (and of `redo`).
    Returns the days written."""
    con = db.memory_connect(settings.duckdb_temp_dir)
    db.register_lake_views(con, settings.lake_dir)
    gamma._setup(con)
    days = gamma._days(con)
    if not days:
        raise ValueError("no stop_arrivals in the lake")
    skip = done_days(out) - set(redo)
    todo = [d for d in days if d not in skip]
    out.mkdir(parents=True, exist_ok=True)
    if todo:
        _tables(con)
    for day in todo:
        tmp = out / f".{day.isoformat()}.tmp"
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir()
        gamma._write(tmp / "summary.json", _summary(con, day, note))
        _copy(con, _routes_sql(day), tmp / "routes.parquet")
        _copy(con, _segments_sql(day), tmp / "segments.parquet")
        final = out / day.isoformat()
        shutil.rmtree(final, ignore_errors=True)
        tmp.rename(final)
        log.info("summarised %s", day)
    for day in days:
        target = out / day.isoformat() / DWELL
        if not target.is_file():
            part = target.with_suffix(".tmp")
            _copy(con, _dwell_sql(day), part)
            part.replace(target)
    write_index(out)
    return todo
