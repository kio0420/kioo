"""stop_arrivals: pair arrive (CarOnStop=1) and depart (0) events per city, car and stop."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import duckdb

from tbp.derive.common import city_literal, date_literal, day_bounds, ts_literal, write_derived
from tbp.feeds.models import City

PAIR_WINDOW = "INTERVAL 10 MINUTE"
REPEAT_WINDOW = "INTERVAL 2 MINUTE"


def arrivals_sql(city: City, day: date) -> str:
    start, end = day_bounds(day)
    lo = start - timedelta(hours=2)  # cross-midnight trips: read the previous day from 22:00
    hi = end + timedelta(minutes=10)  # departures just after midnight
    d0, d2 = date_literal(day - timedelta(days=1)), date_literal(day + timedelta(days=1))
    return f"""
WITH ev AS (
    SELECT DISTINCT city, car_id, bus_id, sub_route_id, go_back, stop_id, car_on_stop, data_time
    FROM bus_events
    WHERE city = {city_literal(city)}
      AND date BETWEEN {d0} AND {d2}
      AND data_time >= {ts_literal(lo)} AND data_time < {ts_literal(hi)}
      AND car_on_stop IN (0, 1)
),
arr_all AS (
    SELECT *, lag(data_time) OVER (PARTITION BY city, car_id, stop_id ORDER BY data_time)
              AS prev_arr
    FROM ev WHERE car_on_stop = 1
),
arr AS (  -- repeated arrivals of the same car at the same stop within 2 min count once
    SELECT *, lead(data_time) OVER (PARTITION BY city, car_id, stop_id ORDER BY data_time)
              AS next_arr
    FROM arr_all
    WHERE prev_arr IS NULL OR data_time - prev_arr >= {REPEAT_WINDOW}
),
dep AS (SELECT city, car_id, stop_id, data_time FROM ev WHERE car_on_stop = 0),
paired AS (
    SELECT a.city, a.car_id, a.bus_id, a.sub_route_id, a.go_back, a.stop_id,
           a.data_time AS arrive_time, min(d.data_time) AS depart_time
    FROM arr a
    LEFT JOIN dep d
      ON d.city = a.city AND d.car_id = a.car_id AND d.stop_id = a.stop_id
     AND d.data_time >= a.data_time
     AND d.data_time <= a.data_time + {PAIR_WINDOW}
     AND (a.next_arr IS NULL OR d.data_time < a.next_arr)
    GROUP BY ALL
),
dep_only AS (  -- departures with no arrival in the preceding 10 minutes
    SELECT e.city, e.car_id, e.bus_id, e.sub_route_id, e.go_back, e.stop_id,
           CAST(NULL AS TIMESTAMPTZ) AS arrive_time, e.data_time AS depart_time
    FROM ev e
    WHERE e.car_on_stop = 0 AND NOT EXISTS (
        SELECT 1 FROM ev a
        WHERE a.car_on_stop = 1 AND a.city = e.city AND a.car_id = e.car_id
          AND a.stop_id = e.stop_id
          AND a.data_time <= e.data_time AND a.data_time >= e.data_time - {PAIR_WINDOW}
    )
),
dep_only_first AS (  -- repeated orphan departures within 2 min count once
    SELECT * FROM (
        SELECT *, lag(depart_time) OVER (PARTITION BY city, car_id, stop_id
                                         ORDER BY depart_time) AS p
        FROM dep_only
    ) WHERE p IS NULL OR depart_time - p >= {REPEAT_WINDOW}
),
allr AS (
    SELECT * FROM paired
    UNION ALL
    SELECT city, car_id, bus_id, sub_route_id, go_back, stop_id, arrive_time, depart_time
    FROM dep_only_first
)
SELECT r.city, m.route_id, r.sub_route_id, r.go_back, r.stop_id, s.seq_no, r.car_id, r.bus_id,
       r.arrive_time, r.depart_time,
       CAST(epoch(r.depart_time - r.arrive_time) AS INTEGER) AS dwell_seconds
FROM allr r
LEFT JOIN sub_route_map m ON m.city = r.city AND m.sub_route_id = r.sub_route_id
LEFT JOIN (SELECT city, id, min(seq_no) AS seq_no FROM stops GROUP BY city, id) s
       ON s.city = r.city AND s.id = r.stop_id
WHERE coalesce(r.arrive_time, r.depart_time) >= {ts_literal(start)}
  AND coalesce(r.arrive_time, r.depart_time) < {ts_literal(end)}
ORDER BY r.car_id, coalesce(r.arrive_time, r.depart_time), r.stop_id
"""


def build_stop_arrivals(
    con: duckdb.DuckDBPyConnection, city: City, day: date, lake_dir: Path
) -> int:
    return write_derived(con, lake_dir, "stop_arrivals", city, day, arrivals_sql(city, day))
