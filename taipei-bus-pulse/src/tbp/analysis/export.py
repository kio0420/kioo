"""Export the derived tables as compact JSON for the static stats page (web-beta/stats.html).

    uv run tbp export-stats --from 2026-12-01 --to 2026-12-07 --out web-beta/stats-data

Writes, for a date range:

- ``stats.json``: per-city overview, ETA accuracy by horizon and hour, headways and speeds by
  hour, daily trend, collection quality (fetch success, gaps) and one summary row per route.
- ``routes-<CITY>.json``: per-route detail for the single-route report (ETA by horizon,
  headways by hour, daily trend, slowest segments).
- ``segments-<CITY>.json``: every observed stop-to-stop segment with coordinates and its
  median speed per hour, for the congestion map.

Numbers are rounded and arrays are positional to keep the files small; the column order of
every array is listed under ``"columns"`` in each file. Nothing here hides small samples:
every aggregate carries its sample size ``n`` and the page decides what to show.
"""

from __future__ import annotations

import json
import logging
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import duckdb

from tbp.analysis.reports import GAP_THRESHOLD_S, MIN_SAMPLES
from tbp.config import Settings
from tbp.derive.common import date_literal
from tbp.derive.headways import PEAK_HOURS
from tbp.feeds.models import City
from tbp.storage import db

log = logging.getLogger(__name__)

SCHEMA_VERSION = 1
HORIZONS = (1, 3, 5, 10)
DENSITY_CELL_DEG = 0.004  # about 400 m x 450 m in Taipei
# A traced segment is dropped when its points stray this far from the two stops, or when it
# is much longer than the straight line (a detour, a GPS jump or a misattributed trip).
SHAPE_MAX_OFFSET_M = 400.0
SHAPE_MAX_LENGTH_RATIO = 2.5
SLOW_SEGMENTS_PER_ROUTE = 10
MAX_GAPS_PER_DAY = 20


@dataclass
class ExportResult:
    has_data: bool
    files: list[Path] = field(default_factory=list)
    message: str = ""


def _r(v: Any, digits: int = 1) -> Any:
    """Round floats (None/NaN -> None); leave everything else as is."""
    if v is None:
        return None
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return None
        return round(v, digits) if digits else int(round(v))
    return v


def _rows(con: duckdb.DuckDBPyConnection, sql: str) -> list[tuple[Any, ...]]:
    return [tuple(r) for r in con.execute(sql).fetchall()]


def _write(path: Path, obj: Any) -> Path:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":"), default=str), encoding="utf-8"
    )
    tmp.replace(path)
    return path


# DuckDB dayofweek(): 0 = Sunday ... 6 = Saturday
DAY_FILTERS = {
    "all": "",
    "weekday": " AND dayofweek(date) BETWEEN 1 AND 5",
    "weekend": " AND dayofweek(date) IN (0, 6)",
}


def _qualified(rng: str, alias: str) -> str:
    """The date condition with its column qualified by a table alias."""
    return re.sub(r"\bdate\b(?!\s*')", f"{alias}.date", rng)


def export_stats(
    settings: Settings,
    start: date,
    end: date,
    out: Path,
    *,
    cities: Sequence[City] | None = None,
    sample_note: str = "",
    days: str = "all",
) -> ExportResult:
    """Write the JSON files for ``start``..``end`` (inclusive) into ``out``.

    ``days`` limits the range to weekdays (Mon-Fri) or weekends (Sat-Sun); ``"all"`` keeps
    every day. Public holidays are not treated specially.
    """
    if days not in DAY_FILTERS:
        raise ValueError(f"days must be one of {', '.join(DAY_FILTERS)}: {days!r}")
    con = db.memory_connect(settings.duckdb_temp_dir)
    try:
        db.register_lake_views(con, settings.lake_dir)
        return _export(con, start, end, out, list(cities or City), sample_note, days)
    finally:
        con.close()


def _export(
    con: duckdb.DuckDBPyConnection,
    start: date,
    end: date,
    out: Path,
    cities: list[City],
    sample_note: str,
    days: str = "all",
) -> ExportResult:
    rng = f"(date BETWEEN {date_literal(start)} AND {date_literal(end)}{DAY_FILTERS[days]})"

    def has_data(c: City) -> bool:
        for table in ("stop_arrivals", "headways", "eta_accuracy", "segment_speeds"):
            row = con.execute(
                f"SELECT count(*) FROM {table} WHERE {rng} AND city = ?", [c.value]
            ).fetchone()
            if row and row[0]:
                return True
        return False

    found = [c for c in cities if has_data(c)]
    if not found:
        label = {"all": "", "weekday": "（平日）", "weekend": "（週末）"}[days]
        msg = f"{start}～{end}{label} 沒有衍生資料"
        log.warning("%s", msg)
        return ExportResult(False, message=msg)

    # Label the range by the days actually included, so a weekday export that ends on a
    # Sunday is not shown as running through that Sunday.
    first, last = _data_span(con, rng, found) or (start, end)
    out.mkdir(parents=True, exist_ok=True)
    files: list[Path] = []
    stats: dict[str, Any] = {
        "version": SCHEMA_VERSION,
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "from": first.isoformat(),
        "to": last.isoformat(),
        "sample_note": sample_note,
        "days": days,
        "min_samples": MIN_SAMPLES,
        "peak_hours": list(PEAK_HOURS),
        "cities": {},
        "routes": {
            "columns": [
                "city",
                "route_id",
                "name",
                "od",
                "providers",
                "arrivals",
                "eta_n",
                "eta_mae_s",
                "eta_median_s",
                "hw_n",
                "hw_median_s",
                "sched_s",
                "bunching_pct",
                "gap_pct",
                "speed_n",
                "speed_kmh",
            ],
            "rows": [],
        },
    }
    for city in found:
        stats["cities"][city.value] = _city_stats(con, city, rng)
        stats["routes"]["rows"].extend(_route_rows(con, city, rng))
        files.append(_write(out / f"routes-{city.value}.json", _route_detail(con, city, rng)))
        files.append(_write(out / f"segments-{city.value}.json", _segments(con, city, rng)))
        files.append(_write(out / f"shapes-{city.value}.json", _shapes(con, city, rng)))
        files.append(_write(out / f"density-{city.value}.json", _density(con, city, rng)))
    files.insert(0, _write(out / "stats.json", stats))
    log.info("exported %s..%s (%s) to %s", start, end, ", ".join(c.value for c in found), out)
    return ExportResult(True, files)


def _data_span(
    con: duckdb.DuckDBPyConnection, rng: str, cities: list[City]
) -> tuple[date, date] | None:
    """Return the first and last date with derived data inside ``rng`` for ``cities``."""
    names = ", ".join(f"'{c.value}'" for c in cities)
    parts = " UNION ALL ".join(
        f"SELECT min(date) AS lo, max(date) AS hi FROM {t} WHERE {rng} AND city IN ({names})"
        for t in ("stop_arrivals", "headways", "eta_accuracy", "segment_speeds")
    )
    row = con.execute(f"SELECT min(lo), max(hi) FROM ({parts})").fetchone()
    if not row or row[0] is None:
        return None
    return row[0], row[1]


def _city_stats(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    w = f"{rng} AND city = '{city.value}'"
    eta_agg = """count(*), avg(abs(error_s)), median(error_s),
                 quantile_cont(abs(error_s), 0.9),
                 avg(CAST(error_s > 60 AS DOUBLE)), avg(CAST(error_s < -60 AS DOUBLE))"""
    overview = _rows(
        con,
        f"""SELECT
              (SELECT count(*) FROM stop_arrivals WHERE {w} AND arrive_time IS NOT NULL),
              (SELECT count(DISTINCT car_id) FROM stop_arrivals WHERE {w}),
              (SELECT count(DISTINCT route_id) FROM stop_arrivals WHERE {w}),
              (SELECT count(*) FROM headways WHERE {w}),
              (SELECT count(*) FROM eta_accuracy WHERE {w}),
              (SELECT count(*) FROM segment_speeds WHERE {w}),
              (SELECT min(arrive_time) FROM stop_arrivals WHERE {w}),
              (SELECT max(arrive_time) FROM stop_arrivals WHERE {w})""",
    )[0]
    eta_h = _rows(
        con,
        f"SELECT horizon_min, {eta_agg} FROM eta_accuracy WHERE {w} "
        "GROUP BY horizon_min ORDER BY horizon_min",
    )
    eta_hour = _rows(
        con,
        f"""SELECT horizon_min, hour(timezone('Asia/Taipei', arrive_time)) AS h,
                   count(*), avg(abs(error_s)), median(error_s)
            FROM eta_accuracy WHERE {w} GROUP BY ALL ORDER BY 1, 2""",
    )
    hw_hour = _rows(
        con,
        f"""SELECT hour, count(*), median(headway_s), median(scheduled_headway_s),
                   count(is_bunching), avg(CAST(is_bunching AS DOUBLE)),
                   avg(CAST(is_gap AS DOUBLE))
            FROM headways WHERE {w} GROUP BY hour ORDER BY hour""",
    )
    hw_all = _rows(
        con,
        f"""SELECT count(*), median(headway_s), count(is_bunching),
                   avg(CAST(is_bunching AS DOUBLE)), avg(CAST(is_gap AS DOUBLE)),
                   quantile_cont(headway_s, [0.1, 0.25, 0.5, 0.75, 0.9])
            FROM headways WHERE {w}""",
    )[0]
    hw_hist = _rows(
        con,
        f"""SELECT least(CAST(headway_s // 120 AS INTEGER), 30) AS b, count(*)
            FROM headways WHERE {w} GROUP BY b ORDER BY b""",
    )
    sp_hour = _rows(
        con,
        f"""SELECT hour, count(*), median(speed_kmh)
            FROM segment_speeds WHERE {w} GROUP BY hour ORDER BY hour""",
    )
    daily = _rows(
        con,
        f"""WITH a AS (SELECT date, count(*) FILTER (WHERE arrive_time IS NOT NULL) AS n,
                              count(DISTINCT car_id) AS buses
                       FROM stop_arrivals WHERE {w} GROUP BY date),
                 h AS (SELECT date, median(headway_s) AS med,
                              avg(CAST(is_bunching AS DOUBLE)) AS bunch,
                              avg(CAST(is_gap AS DOUBLE)) AS gap
                       FROM headways WHERE {w} GROUP BY date),
                 e AS (SELECT date, count(*) AS n, avg(abs(error_s)) AS mae
                       FROM eta_accuracy WHERE {w} AND horizon_min = 5 GROUP BY date),
                 s AS (SELECT date, median(speed_kmh) AS kmh
                       FROM segment_speeds WHERE {w} GROUP BY date)
            SELECT a.date, a.n, a.buses, h.med, h.bunch, h.gap, e.n, e.mae, s.kmh
            FROM a LEFT JOIN h USING (date) LEFT JOIN e USING (date) LEFT JOIN s USING (date)
            ORDER BY a.date""",
    )
    return {
        "overview": {
            "arrivals": overview[0],
            "buses": overview[1],
            "routes": overview[2],
            "headways": overview[3],
            "eta_pairs": overview[4],
            "segments": overview[5],
            "first_arrival": overview[6].isoformat() if overview[6] else None,
            "last_arrival": overview[7].isoformat() if overview[7] else None,
        },
        "eta_by_horizon": {
            "columns": ["horizon_min", "n", "mae_s", "median_s", "p90_abs_s", "early", "late"],
            "rows": [
                [r[0], r[1], _r(r[2], 0), _r(r[3], 0), _r(r[4], 0), _r(r[5], 3), _r(r[6], 3)]
                for r in eta_h
            ],
        },
        "eta_by_hour": {
            "columns": ["horizon_min", "hour", "n", "mae_s", "median_s"],
            "rows": [[r[0], r[1], r[2], _r(r[3], 0), _r(r[4], 0)] for r in eta_hour],
        },
        "headway": {
            "n": hw_all[0],
            "median_s": _r(hw_all[1], 0),
            "n_scheduled": hw_all[2],
            "bunching": _r(hw_all[3], 3),
            "gap": _r(hw_all[4], 3),
            "quantiles_s": [_r(q, 0) for q in (hw_all[5] or [])],
            "histogram": {
                "bin_s": 120,
                "columns": ["bin", "n"],
                "rows": [list(r) for r in hw_hist],
            },
        },
        "headway_by_hour": {
            "columns": ["hour", "n", "median_s", "sched_s", "n_scheduled", "bunching", "gap"],
            "rows": [
                [r[0], r[1], _r(r[2], 0), _r(r[3], 0), r[4], _r(r[5], 3), _r(r[6], 3)]
                for r in hw_hour
            ],
        },
        "speed_by_hour": {
            "columns": ["hour", "n", "median_kmh"],
            "rows": [[r[0], r[1], _r(r[2], 1)] for r in sp_hour],
        },
        "daily": {
            "columns": [
                "date",
                "arrivals",
                "buses",
                "hw_median_s",
                "bunching",
                "gap",
                "eta5_n",
                "eta5_mae_s",
                "speed_kmh",
            ],
            "rows": [
                [
                    r[0].isoformat(),
                    r[1],
                    r[2],
                    _r(r[3], 0),
                    _r(r[4], 3),
                    _r(r[5], 3),
                    r[6],
                    _r(r[7], 0),
                    _r(r[8], 1),
                ]
                for r in daily
            ],
        },
        "buses_by_hour": _buses_by_hour(con, city, rng),
        "quality": _quality(con, city, rng),
    }


def _quality(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    w = f"{rng} AND city = '{city.value}'"
    per_feed = _rows(
        con,
        f"""SELECT date, feed, count(*), count(*) FILTER (WHERE status = 'error'),
                   CAST(epoch(max(fetched_at) - min(fetched_at)) AS INTEGER),
                   median(latency_ms)
            FROM fetch_log WHERE {w} GROUP BY date, feed ORDER BY date, feed""",
    )
    gaps = _rows(
        con,
        f"""WITH ok AS (
                SELECT date, feed, fetched_at,
                       lag(fetched_at) OVER (PARTITION BY feed ORDER BY fetched_at) AS prev
                FROM fetch_log WHERE {w} AND status <> 'error'),
            g AS (
                SELECT date, feed, prev, fetched_at,
                       CAST(epoch(fetched_at - prev) AS INTEGER) AS s,
                       row_number() OVER (PARTITION BY date ORDER BY epoch(fetched_at - prev) DESC)
                         AS rk
                FROM ok WHERE epoch(fetched_at - prev) > {GAP_THRESHOLD_S})
            SELECT date, feed, prev, fetched_at, s FROM g WHERE rk <= {MAX_GAPS_PER_DAY}
            ORDER BY date, prev""",
    )
    return {
        "gap_threshold_s": GAP_THRESHOLD_S,
        "feeds": {
            "columns": ["date", "feed", "fetches", "errors", "span_s", "latency_ms"],
            "rows": [[r[0].isoformat(), r[1], r[2], r[3], r[4], _r(r[5], 0)] for r in per_feed],
        },
        "gaps": {
            "columns": ["date", "feed", "start", "end", "seconds"],
            "rows": [
                [r[0].isoformat(), r[1], r[2].isoformat(), r[3].isoformat(), r[4]] for r in gaps
            ],
        },
    }


def _route_rows(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> list[list[Any]]:
    w = f"{rng} AND city = '{city.value}'"
    rows = _rows(
        con,
        f"""WITH ids AS (
                     SELECT route_id FROM stop_arrivals WHERE {w}
                     UNION SELECT route_id FROM eta_accuracy WHERE {w}
                     UNION SELECT route_id FROM headways WHERE {w}
                     UNION SELECT route_id FROM segment_speeds WHERE {w}),
                 n AS (SELECT route_id, count(*) FILTER (WHERE arrive_time IS NOT NULL) AS n
                       FROM stop_arrivals WHERE {w} GROUP BY route_id),
                 a AS (SELECT ids.route_id, coalesce(n.n, 0) AS n FROM ids
                       LEFT JOIN n ON n.route_id = ids.route_id
                       WHERE ids.route_id IS NOT NULL),
                 e AS (SELECT route_id, count(*) AS n, avg(abs(error_s)) AS mae,
                              median(error_s) AS med
                       FROM eta_accuracy WHERE {w} AND horizon_min = 5 GROUP BY route_id),
                 h AS (SELECT route_id, count(*) AS n, median(headway_s) AS med,
                              median(scheduled_headway_s) AS sched,
                              avg(CAST(is_bunching AS DOUBLE)) AS bunch,
                              avg(CAST(is_gap AS DOUBLE)) AS gap
                       FROM headways WHERE {w} GROUP BY route_id),
                 s AS (SELECT route_id, count(*) AS n, median(speed_kmh) AS kmh
                       FROM segment_speeds WHERE {w} GROUP BY route_id)
            SELECT a.route_id, rn.name_zh,
                   concat_ws('－', rn.departure_zh, rn.destination_zh), rn.providers,
                   a.n, e.n, e.mae, e.med, h.n, h.med, h.sched, h.bunch, h.gap, s.n, s.kmh
            FROM a
            LEFT JOIN route_names rn ON rn.city = '{city.value}' AND rn.route_id = a.route_id
            LEFT JOIN e ON e.route_id = a.route_id LEFT JOIN h ON h.route_id = a.route_id
            LEFT JOIN s ON s.route_id = a.route_id
            ORDER BY a.route_id""",
    )
    return [
        [
            city.value,
            r[0],
            r[1] or str(r[0]),
            r[2] or "",
            list(r[3] or []),
            r[4],
            r[5] or 0,
            _r(r[6], 0),
            _r(r[7], 0),
            r[8] or 0,
            _r(r[9], 0),
            _r(r[10], 0),
            _r(r[11], 3),
            _r(r[12], 3),
            r[13] or 0,
            _r(r[14], 1),
        ]
        for r in rows
    ]


def _route_detail(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    w = f"{rng} AND city = '{city.value}'"
    detail: dict[int, dict[str, list[list[Any]]]] = {}

    def slot(route_id: int, key: str) -> list[list[Any]]:
        return detail.setdefault(route_id, {}).setdefault(key, [])

    for r in _rows(
        con,
        f"""SELECT route_id, horizon_min, count(*), avg(abs(error_s)), median(error_s),
                   quantile_cont(abs(error_s), 0.9)
            FROM eta_accuracy WHERE {w} AND route_id IS NOT NULL GROUP BY ALL ORDER BY 1, 2""",
    ):
        slot(r[0], "eta").append([r[1], r[2], _r(r[3], 0), _r(r[4], 0), _r(r[5], 0)])
    for r in _rows(
        con,
        f"""SELECT route_id, hour, count(*), median(headway_s), median(scheduled_headway_s),
                   avg(CAST(is_bunching AS DOUBLE)), avg(CAST(is_gap AS DOUBLE))
            FROM headways WHERE {w} GROUP BY ALL ORDER BY 1, 2""",
    ):
        slot(r[0], "hw_hour").append(
            [r[1], r[2], _r(r[3], 0), _r(r[4], 0), _r(r[5], 3), _r(r[6], 3)]
        )
    for r in _rows(
        con,
        f"""WITH a AS (SELECT route_id, date,
                              count(*) FILTER (WHERE arrive_time IS NOT NULL) AS n
                       FROM stop_arrivals WHERE {w} AND route_id IS NOT NULL GROUP BY ALL),
                 h AS (SELECT route_id, date, median(headway_s) AS med,
                              avg(CAST(is_bunching AS DOUBLE)) AS bunch,
                              avg(CAST(is_gap AS DOUBLE)) AS gap
                       FROM headways WHERE {w} GROUP BY ALL),
                 e AS (SELECT route_id, date, avg(abs(error_s)) AS mae
                       FROM eta_accuracy WHERE {w} AND horizon_min = 5 GROUP BY ALL)
            SELECT a.route_id, a.date, a.n, h.med, h.bunch, h.gap, e.mae
            FROM a LEFT JOIN h USING (route_id, date) LEFT JOIN e USING (route_id, date)
            ORDER BY 1, 2""",
    ):
        slot(r[0], "daily").append(
            [r[1].isoformat(), r[2], _r(r[3], 0), _r(r[4], 3), _r(r[5], 3), _r(r[6], 0)]
        )
    for r in _rows(
        con,
        f"""WITH s AS (
                SELECT s.route_id, s.go_back, fs.stop_name AS f, ts.stop_name AS t,
                       count(*) AS n, median(s.speed_kmh) AS kmh, median(s.travel_s) AS ts,
                       any_value(s.dist_m) AS dist
                FROM segment_speeds s
                LEFT JOIN route_stops fs ON fs.city = s.city AND fs.stop_id = s.from_stop_id
                     AND fs.route_id = s.route_id
                LEFT JOIN route_stops ts ON ts.city = s.city AND ts.stop_id = s.to_stop_id
                     AND ts.route_id = s.route_id
                WHERE {rng} AND s.city = '{city.value}'
                GROUP BY ALL),
            k AS (SELECT *, row_number() OVER (PARTITION BY route_id ORDER BY kmh) AS rk FROM s)
            SELECT route_id, go_back, f, t, n, kmh, ts, dist FROM k
            WHERE rk <= {SLOW_SEGMENTS_PER_ROUTE} ORDER BY route_id, kmh""",
    ):
        slot(r[0], "slow").append(
            [r[1], r[2] or "", r[3] or "", r[4], _r(r[5], 1), _r(r[6], 0), _r(r[7], 0)]
        )
    return {
        "city": city.value,
        "columns": {
            "eta": ["horizon_min", "n", "mae_s", "median_s", "p90_abs_s"],
            "hw_hour": ["hour", "n", "median_s", "sched_s", "bunching", "gap"],
            "daily": ["date", "arrivals", "hw_median_s", "bunching", "gap", "eta5_mae_s"],
            "slow": ["go_back", "from", "to", "n", "speed_kmh", "travel_s", "dist_m"],
        },
        "routes": {str(k): v for k, v in sorted(detail.items())},
    }


def _segments(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    rows = _rows(
        con,
        f"""SELECT s.route_id, coalesce(fs.route_name, CAST(s.route_id AS VARCHAR)), s.go_back,
                   s.from_stop_id, s.to_stop_id, fs.stop_name, ts.stop_name,
                   fs.lon, fs.lat, ts.lon, ts.lat, s.hour, count(*), median(s.speed_kmh)
            FROM segment_speeds s
            JOIN route_stops fs ON fs.city = s.city AND fs.stop_id = s.from_stop_id
                 AND fs.route_id = s.route_id
            JOIN route_stops ts ON ts.city = s.city AND ts.stop_id = s.to_stop_id
                 AND ts.route_id = s.route_id
            WHERE {rng} AND s.city = '{city.value}'
              AND fs.lon IS NOT NULL AND ts.lon IS NOT NULL
            GROUP BY ALL ORDER BY s.route_id, s.go_back, s.from_stop_id, s.to_stop_id, s.hour""",
    )
    index: dict[tuple[int, int, int, int], int] = {}
    segs: list[list[Any]] = []
    hours: dict[str, list[list[Any]]] = {}
    for r in rows:
        key = (r[0], r[2], r[3], r[4])
        if key not in index:
            index[key] = len(segs)
            segs.append(
                [r[0], r[1], r[2], r[5] or "", r[6] or "", _r(r[7], 5), _r(r[8], 5),
                 _r(r[9], 5), _r(r[10], 5), f"{r[3]}-{r[4]}"]
            )  # fmt: skip
        hours.setdefault(str(r[11]), []).append([index[key], _r(r[13], 1), r[12]])
    return {
        "city": city.value,
        "columns": {
            "segs": [
                "route_id",
                "route",
                "go_back",
                "from",
                "to",
                "lon1",
                "lat1",
                "lon2",
                "lat2",
                "stops",
            ],
            "hours": ["seg", "speed_kmh", "n"],
        },
        "segs": segs,
        "hours": hours,
    }


def _metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Haversine distance in metres between two (lon, lat) points."""
    lon1, lat1, lon2, lat2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def trace_shape(
    start: tuple[float, float], end: tuple[float, float], points: Sequence[tuple[float, float]]
) -> list[tuple[float, float]] | None:
    """Interior points of a road-following path from ``start`` to ``end`` (both stops).

    ``points`` are one bus's GPS fixes between leaving ``start`` and reaching ``end``, in
    time order. Repeated fixes (a bus standing still, also at the first stop) are dropped.
    Returns None when the trace is not believable, so the map falls back to a straight line.
    """
    straight = _metres(start, end)
    keep: list[tuple[float, float]] = []
    for p in points:
        if _metres(keep[-1] if keep else start, p) < 5:
            continue
        if min(_metres(start, p), _metres(end, p)) > straight + SHAPE_MAX_OFFSET_M:
            return None
        keep.append(p)
    path = [start, *keep, end]
    length = sum(_metres(a, b) for a, b in zip(path, path[1:], strict=False))
    if length > SHAPE_MAX_LENGTH_RATIO * straight + 300:
        return None
    return keep


def _shapes(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    """Road-following paths between consecutive stops, traced from collected GPS fixes.

    For each stop pair the trip with the most GPS fixes between the two stops is used.
    Keyed by "<from_stop_id>-<to_stop_id>" (stop ids are unique within a city).
    """
    c = city.value
    rows = _rows(
        con,
        f"""WITH seg AS (
                SELECT car_id, from_stop_id, to_stop_id, depart_time, arrive_time
                FROM segment_speeds WHERE {rng} AND city = '{c}'),
            pts AS (
                SELECT s.from_stop_id, s.to_stop_id, s.car_id, s.depart_time,
                       p.data_time, p.lon, p.lat
                FROM seg s JOIN bus_positions p
                  ON p.city = '{c}' AND p.car_id = s.car_id
                 AND p.data_time > s.depart_time AND p.data_time < s.arrive_time
                WHERE {_qualified(rng, "p")}),
            n AS (
                SELECT from_stop_id, to_stop_id, car_id, depart_time, count(*) AS n
                FROM pts GROUP BY ALL),
            trips AS (
                SELECT *, row_number() OVER (PARTITION BY from_stop_id, to_stop_id
                                             ORDER BY n DESC, depart_time, car_id) AS rk
                FROM n)
            SELECT p.from_stop_id, p.to_stop_id, fs.lon, fs.lat, ts.lon, ts.lat,
                   list(struct_pack(lon := p.lon, lat := p.lat) ORDER BY p.data_time)
            FROM pts p
            JOIN trips t USING (from_stop_id, to_stop_id, car_id, depart_time)
            JOIN stops fs ON fs.city = '{c}' AND fs.id = p.from_stop_id
            JOIN stops ts ON ts.city = '{c}' AND ts.id = p.to_stop_id
            WHERE t.rk = 1 AND fs.lon IS NOT NULL AND ts.lon IS NOT NULL
            GROUP BY ALL""",
    )
    shapes: dict[str, list[list[float]]] = {}
    dropped = 0
    for f, t, flon, flat, tlon, tlat, pts in rows:
        traced = trace_shape((flon, flat), (tlon, tlat), [(q["lon"], q["lat"]) for q in pts])
        if traced is None:
            dropped += 1
        elif traced:
            shapes[f"{f}-{t}"] = [[round(x, 5), round(y, 5)] for x, y in traced]
    log.info("%s: %d traced stop-to-stop shapes, %d dropped", c, len(shapes), dropped)
    return {"city": c, "shapes": shapes}


def _density(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    """Where buses are: distinct buses per grid cell and Taipei hour, averaged over days."""
    k = DENSITY_CELL_DEG
    rows = _rows(
        con,
        f"""WITH p AS (
                SELECT date, car_id, hour(timezone('Asia/Taipei', data_time)) AS h,
                       CAST(round(lon / {k}) AS INTEGER) AS x,
                       CAST(round(lat / {k}) AS INTEGER) AS y
                FROM bus_positions
                WHERE {rng} AND city = '{city.value}' AND coalesce(duty_status, 0) <> 2
                  AND lon BETWEEN 120.5 AND 122.5 AND lat BETWEEN 24.0 AND 26.0),
            days AS (SELECT h, count(DISTINCT date) AS d FROM p GROUP BY h)
            SELECT p.h, x, y, count(DISTINCT (p.date, car_id)) / any_value(days.d)
            FROM p JOIN days USING (h) GROUP BY ALL ORDER BY 1, 2, 3""",
    )
    hours: dict[str, list[list[Any]]] = {}
    for h, x, y, n in rows:
        hours.setdefault(str(h), []).append([round(x * k, 4), round(y * k, 4), _r(n, 1)])
    return {
        "city": city.value,
        "cell_deg": k,
        "columns": ["lon", "lat", "buses"],
        "hours": hours,
    }


def _buses_by_hour(con: duckdb.DuckDBPyConnection, city: City, rng: str) -> dict[str, Any]:
    """Buses reporting a position in each Taipei hour, averaged over the days with data."""
    rows = _rows(
        con,
        f"""WITH p AS (
                SELECT date, hour(timezone('Asia/Taipei', data_time)) AS h, car_id,
                       sub_route_id, speed_kmh
                FROM bus_positions
                WHERE {rng} AND city = '{city.value}' AND coalesce(duty_status, 0) <> 2)
            SELECT h, count(DISTINCT date), count(DISTINCT (date, car_id)),
                   count(DISTINCT (date, sub_route_id)), median(speed_kmh)
            FROM p GROUP BY h ORDER BY h""",
    )
    return {
        "columns": ["hour", "days", "buses", "sub_routes", "median_gps_speed_kmh"],
        "rows": [[r[0], r[1], _r(r[2] / r[1], 0), _r(r[3] / r[1], 0), _r(r[4], 1)] for r in rows],
    }
