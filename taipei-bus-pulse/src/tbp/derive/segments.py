"""segment_speeds: travel time and speed between consecutive stops of the same trip."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import duckdb

from tbp.derive.common import city_literal, date_literal, write_derived
from tbp.feeds.models import City

MAX_SPEED_KMH = 80
MAX_TRAVEL = "INTERVAL 30 MINUTE"


def segments_sql(city: City, day: date) -> str:
    return f"""
WITH a AS (
    SELECT city, route_id, go_back, car_id, stop_id, seq_no, arrive_time, depart_time,
           lead(stop_id) OVER w AS next_stop_id,
           lead(seq_no) OVER w AS next_seq_no,
           lead(arrive_time) OVER w AS next_arrive_time
    FROM stop_arrivals
    WHERE city = {city_literal(city)} AND date = {date_literal(day)}
      AND route_id IS NOT NULL AND seq_no IS NOT NULL
    WINDOW w AS (PARTITION BY city, car_id, route_id, go_back
                 ORDER BY coalesce(arrive_time, depart_time), seq_no)
),
s AS (
    SELECT a.city, a.route_id, a.go_back, a.car_id, a.stop_id AS from_stop_id,
           a.next_stop_id AS to_stop_id, a.seq_no AS from_seq_no,
           a.depart_time, a.next_arrive_time AS arrive_time,
           CAST(hour(timezone('Asia/Taipei', a.depart_time)) AS TINYINT) AS hour,
           CAST(epoch(a.next_arrive_time - a.depart_time) AS INTEGER) AS travel_s,
           rs.dist_from_prev_m AS dist_m
    FROM a
    JOIN route_stops rs
      ON rs.city = a.city AND rs.stop_id = a.next_stop_id AND rs.route_id = a.route_id
    WHERE a.next_seq_no = a.seq_no + 1
      AND a.depart_time IS NOT NULL AND a.next_arrive_time IS NOT NULL
      AND a.next_arrive_time - a.depart_time <= {MAX_TRAVEL}
)
SELECT *, dist_m / travel_s * 3.6 AS speed_kmh
FROM s
WHERE travel_s > 0 AND dist_m IS NOT NULL AND dist_m / travel_s * 3.6 <= {MAX_SPEED_KMH}
ORDER BY route_id, go_back, car_id, depart_time
"""


def hourly_sql(city: City, day: date) -> str:
    return f"""
SELECT city, route_id, go_back, from_stop_id, to_stop_id, hour,
       CAST(count(*) AS INTEGER) AS n,
       median(speed_kmh) AS median_speed_kmh,
       median(travel_s) AS median_travel_s
FROM segment_speeds
WHERE city = {city_literal(city)} AND date = {date_literal(day)}
GROUP BY ALL
ORDER BY ALL
"""


def build_segment_speeds(
    con: duckdb.DuckDBPyConnection, city: City, day: date, lake_dir: Path
) -> int:
    return write_derived(con, lake_dir, "segment_speeds", city, day, segments_sql(city, day))


def build_segment_speeds_hourly(
    con: duckdb.DuckDBPyConnection, city: City, day: date, lake_dir: Path
) -> int:
    return write_derived(con, lake_dir, "segment_speeds_hourly", city, day, hourly_sql(city, day))
