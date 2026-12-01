"""headways: time between consecutive arrivals at the same (city, route, direction, stop)."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import duckdb

from tbp.derive.common import city_literal, date_literal, day_bounds, ts_literal, write_derived
from tbp.feeds.models import City

PEAK_HOURS = (7, 8, 17, 18)  # 07–09 and 17–19
MAX_HEADWAY = "INTERVAL 3 HOUR"  # longer gaps (e.g. overnight) are not headways
# Some vehicles report under two car ids a few seconds apart (duplicate on-board units).
# Arrivals of a different car less than this after the previous one are treated as the same
# physical bus and skipped (the earlier arrival is kept).
DUPLICATE_WINDOW_S = 20

_KEY = "city, route_id, go_back, stop_id"


def headways_sql(city: City, day: date) -> str:
    start, end = day_bounds(day)
    peak = ", ".join(str(h) for h in PEAK_HOURS)
    return f"""
WITH raw AS (
    SELECT city, route_id, go_back, stop_id, seq_no, car_id, arrive_time,
           lag(arrive_time) OVER (PARTITION BY {_KEY} ORDER BY arrive_time, car_id) AS p
    FROM stop_arrivals
    WHERE city = {city_literal(city)}
      AND date BETWEEN {date_literal(day - timedelta(days=1))} AND {date_literal(day)}
      AND arrive_time IS NOT NULL AND route_id IS NOT NULL
),
dedup AS (
    SELECT * FROM raw
    WHERE p IS NULL OR epoch(arrive_time - p) >= {DUPLICATE_WINDOW_S}
),
a AS (
    SELECT city, route_id, go_back, stop_id, seq_no, car_id, arrive_time,
           lag(arrive_time) OVER w AS prev_arrive_time,
           lag(car_id) OVER w AS prev_car_id
    FROM dedup
    WINDOW w AS (PARTITION BY {_KEY} ORDER BY arrive_time, car_id)
),
h AS (
    SELECT a.*,
           CAST(epoch(arrive_time - prev_arrive_time) AS INTEGER) AS headway_s,
           CAST(hour(timezone('Asia/Taipei', arrive_time)) AS TINYINT) AS hour
    FROM a
    WHERE prev_arrive_time IS NOT NULL
      AND arrive_time - prev_arrive_time <= {MAX_HEADWAY}
      AND arrive_time >= {ts_literal(start)} AND arrive_time < {ts_literal(end)}
)
SELECT h.city, h.route_id, h.go_back, h.stop_id, h.seq_no, h.car_id, h.prev_car_id,
       h.arrive_time, h.prev_arrive_time, h.headway_s, h.hour,
       h.hour IN ({peak}) AS is_peak,
       CAST(60 * CASE WHEN h.hour IN ({peak}) THEN rn.peak_headway
                      ELSE rn.off_peak_headway END AS INTEGER) AS scheduled_headway_s,
       h.headway_s < 0.25 * scheduled_headway_s AS is_bunching,
       h.headway_s > 2.0 * scheduled_headway_s AS is_gap
FROM h LEFT JOIN route_names rn ON rn.city = h.city AND rn.route_id = h.route_id
ORDER BY h.route_id, h.go_back, h.stop_id, h.arrive_time
"""


def build_headways(con: duckdb.DuckDBPyConnection, city: City, day: date, lake_dir: Path) -> int:
    return write_derived(con, lake_dir, "headways", city, day, headways_sql(city, day))
