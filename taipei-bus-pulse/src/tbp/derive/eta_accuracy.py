"""eta_accuracy: compare the ETA shown h minutes before arrival with the actual arrival.

ETA snapshots are stored change-only (DESIGN §5.2), so "the ETA shown at time T" is the
latest stored record for that (city, route_id, stop_id) at or before T. It is used only if
it is at most ``MAX_SNAPSHOT_AGE`` old (the collector re-stores every record at least every
5 minutes, so an older one means a collection gap) and its ``eta_code`` is 0.

Matching uses (city, route_id, stop_id) only: stop ids are direction specific already, and
EstimateTime's GoBack uses a different code table (2 = not departed, 3 = last bus passed).
"""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import duckdb

from tbp.derive.common import city_literal, date_literal, day_bounds, ts_literal, write_derived
from tbp.feeds.models import City

HORIZONS_MIN = (1, 3, 5, 10)
MAX_SNAPSHOT_AGE = "INTERVAL 330 SECOND"  # 5 min forced re-store + 30 s slack


def eta_accuracy_sql(city: City, day: date) -> str:
    start, end = day_bounds(day)
    horizons = ", ".join(str(h) for h in HORIZONS_MIN)
    lo = start - timedelta(minutes=max(HORIZONS_MIN) + 6)
    c = city_literal(city)
    return f"""
WITH a AS (
    SELECT city, route_id, stop_id, go_back, arrive_time
    FROM stop_arrivals
    WHERE city = {c} AND date = {date_literal(day)}
      AND arrive_time IS NOT NULL AND route_id IS NOT NULL
),
t AS (
    SELECT a.*, CAST(hz AS TINYINT) AS horizon_min, a.arrive_time - to_minutes(hz) AS target
    FROM a CROSS JOIN (SELECT unnest([{horizons}]) AS hz)
),
e AS (
    SELECT city, route_id, stop_id, feed_update_time, eta_seconds, eta_code
    FROM eta_snapshots
    WHERE city = {c}
      AND date BETWEEN {date_literal(day - timedelta(days=1))} AND {date_literal(day)}
      AND feed_update_time >= {ts_literal(lo)} AND feed_update_time < {ts_literal(end)}
),
j AS (
    SELECT t.*, e.feed_update_time AS snapshot_time, e.eta_seconds, e.eta_code
    FROM t ASOF LEFT JOIN e
      ON t.city = e.city AND t.route_id = e.route_id AND t.stop_id = e.stop_id
     AND t.target >= e.feed_update_time
)
SELECT city, route_id, stop_id, go_back, arrive_time, horizon_min, snapshot_time, eta_seconds,
       snapshot_time + to_seconds(eta_seconds) AS predicted_arrival,
       CAST(epoch(snapshot_time + to_seconds(eta_seconds) - arrive_time) AS INTEGER) AS error_s
FROM j
WHERE eta_code = 0 AND eta_seconds IS NOT NULL
  AND target - snapshot_time <= {MAX_SNAPSHOT_AGE}
ORDER BY route_id, stop_id, arrive_time, horizon_min
"""


def build_eta_accuracy(
    con: duckdb.DuckDBPyConnection, city: City, day: date, lake_dir: Path
) -> int:
    return write_derived(con, lake_dir, "eta_accuracy", city, day, eta_accuracy_sql(city, day))
