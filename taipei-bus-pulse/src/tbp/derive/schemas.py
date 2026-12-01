"""Arrow schemas of derived tables.

Files hold a ``city`` column (also the first hive level) and no ``date`` column (the second
hive level).
"""

from __future__ import annotations

import pyarrow as pa

TS = pa.timestamp("us", tz="UTC")

DERIVED_SCHEMAS: dict[str, pa.Schema] = {
    "stop_arrivals": pa.schema(
        [
            ("city", pa.string()),
            ("route_id", pa.int32()),
            ("sub_route_id", pa.int32()),
            ("go_back", pa.int8()),
            ("stop_id", pa.int32()),
            ("seq_no", pa.int16()),
            ("car_id", pa.int64()),
            ("bus_id", pa.string()),
            ("arrive_time", TS),
            ("depart_time", TS),
            ("dwell_seconds", pa.int32()),
        ]
    ),
    "headways": pa.schema(
        [
            ("city", pa.string()),
            ("route_id", pa.int32()),
            ("go_back", pa.int8()),
            ("stop_id", pa.int32()),
            ("seq_no", pa.int16()),
            ("car_id", pa.int64()),
            ("prev_car_id", pa.int64()),
            ("arrive_time", TS),
            ("prev_arrive_time", TS),
            ("headway_s", pa.int32()),
            ("hour", pa.int8()),
            ("is_peak", pa.bool_()),
            ("scheduled_headway_s", pa.int32()),
            ("is_bunching", pa.bool_()),
            ("is_gap", pa.bool_()),
        ]
    ),
    "eta_accuracy": pa.schema(
        [
            ("city", pa.string()),
            ("route_id", pa.int32()),
            ("stop_id", pa.int32()),
            ("go_back", pa.int8()),
            ("arrive_time", TS),
            ("horizon_min", pa.int8()),
            ("snapshot_time", TS),
            ("eta_seconds", pa.int32()),
            ("predicted_arrival", TS),
            ("error_s", pa.int32()),
        ]
    ),
    "segment_speeds": pa.schema(
        [
            ("city", pa.string()),
            ("route_id", pa.int32()),
            ("go_back", pa.int8()),
            ("car_id", pa.int64()),
            ("from_stop_id", pa.int32()),
            ("to_stop_id", pa.int32()),
            ("from_seq_no", pa.int16()),
            ("depart_time", TS),
            ("arrive_time", TS),
            ("hour", pa.int8()),
            ("travel_s", pa.int32()),
            ("dist_m", pa.float64()),
            ("speed_kmh", pa.float64()),
        ]
    ),
    "segment_speeds_hourly": pa.schema(
        [
            ("city", pa.string()),
            ("route_id", pa.int32()),
            ("go_back", pa.int8()),
            ("from_stop_id", pa.int32()),
            ("to_stop_id", pa.int32()),
            ("hour", pa.int8()),
            ("n", pa.int32()),
            ("median_speed_kmh", pa.float64()),
            ("median_travel_s", pa.float64()),
        ]
    ),
}
