"""DuckDB connection, static tables and SQL views over the Parquet lake.

Static tables (all keyed by city):

- ``routes``      one row per (city, id)                 main routes; ``providers`` is a list
- ``sub_routes``  one row per (city, path_attribute_id)  sub routes -> main route
- ``stops``       one row per (city, id)

GetRoute has one row per *sub route × operator*: jointly operated routes appear several
times (some rows are exact duplicates). ``static_sync`` collapses them into the tables above.
"""

from __future__ import annotations

import logging
from pathlib import Path

import duckdb
import pyarrow as pa

from tbp.config import Settings
from tbp.feeds.models import City
from tbp.storage.lake import CITY_FIELD, SCHEMAS, empty_select_sql

log = logging.getLogger(__name__)

ROUTES_SCHEMA = pa.schema(
    [
        CITY_FIELD,
        ("id", pa.int32()),
        ("name_zh", pa.string()),
        ("name_en", pa.string()),
        ("departure_zh", pa.string()),
        ("destination_zh", pa.string()),
        ("providers", pa.list_(pa.string())),
        ("go_first_bus_time", pa.string()),
        ("go_last_bus_time", pa.string()),
        ("back_first_bus_time", pa.string()),
        ("back_last_bus_time", pa.string()),
        ("peak_headway", pa.int16()),
        ("off_peak_headway", pa.int16()),
        ("distance_km", pa.float32()),
        ("route_type", pa.int16()),
        ("sub_route_count", pa.int16()),
    ]
)

SUB_ROUTES_SCHEMA = pa.schema(
    [
        CITY_FIELD,
        ("path_attribute_id", pa.int32()),
        ("route_id", pa.int32()),
        ("name_zh", pa.string()),
        ("path_attribute_name", pa.string()),
        ("departure_zh", pa.string()),
        ("destination_zh", pa.string()),
        ("providers", pa.list_(pa.string())),
        ("peak_headway", pa.int16()),
        ("off_peak_headway", pa.int16()),
    ]
)

STOPS_SCHEMA = pa.schema(
    [
        CITY_FIELD,
        ("id", pa.int32()),
        ("route_id", pa.int32()),
        ("go_back", pa.int8()),
        ("seq_no", pa.int16()),
        ("name_zh", pa.string()),
        ("name_en", pa.string()),
        ("lon", pa.float64()),
        ("lat", pa.float64()),
        ("stop_location_id", pa.int32()),
        ("pgp", pa.int8()),
        ("address", pa.string()),
    ]
)

STATIC_SCHEMAS: dict[str, pa.Schema] = {
    "routes": ROUTES_SCHEMA,
    "sub_routes": SUB_ROUTES_SCHEMA,
    "stops": STOPS_SCHEMA,
}

STATIC_VIEWS_SQL = """
CREATE OR REPLACE VIEW sub_route_map AS
SELECT city, path_attribute_id AS sub_route_id, route_id, name_zh FROM sub_routes;

CREATE OR REPLACE VIEW route_names AS
SELECT city, id AS route_id, name_zh, departure_zh, destination_zh, providers,
       peak_headway, off_peak_headway
FROM routes;

CREATE OR REPLACE VIEW route_stops AS
WITH s AS (
    SELECT st.city, st.id AS stop_id, st.route_id, rn.name_zh AS route_name, st.go_back,
           st.seq_no, st.name_zh AS stop_name, st.lon, st.lat, st.pgp,
           lag(st.lon) OVER w AS prev_lon, lag(st.lat) OVER w AS prev_lat
    FROM stops st
    LEFT JOIN route_names rn ON rn.city = st.city AND rn.route_id = st.route_id
    WINDOW w AS (PARTITION BY st.city, st.route_id, st.go_back ORDER BY st.seq_no, st.id)
)
SELECT city, stop_id, route_id, route_name, go_back, seq_no, stop_name, lon, lat, pgp,
       CASE WHEN prev_lat IS NULL THEN NULL ELSE
         2 * 6371008.8 * asin(sqrt(
           pow(sin(radians(lat - prev_lat) / 2), 2) +
           cos(radians(prev_lat)) * cos(radians(lat)) * pow(sin(radians(lon - prev_lon) / 2), 2)
         ))
       END AS dist_from_prev_m
FROM s
ORDER BY city, route_id, go_back, seq_no;
"""


def _init(con: duckdb.DuckDBPyConnection) -> duckdb.DuckDBPyConnection:
    con.execute("SET TimeZone = 'Asia/Taipei'")
    return con


def connect(settings: Settings, *, read_only: bool = False) -> duckdb.DuckDBPyConnection:
    """Open ``<data_dir>/tbp.duckdb``."""
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    return _init(duckdb.connect(str(settings.db_path), read_only=read_only))


def memory_connect(temp_dir: Path | None = None) -> duckdb.DuckDBPyConnection:
    """In-memory connection. Pass ``settings.duckdb_temp_dir`` for heavy queries.

    An in-memory DuckDB spills to the relative path ``.tmp`` by default, which is not writable
    in the Docker image (WORKDIR /app) or under systemd (ProtectSystem=strict), so queries
    that exceed memory would fail with "Failed to create directory".
    """
    con = _init(duckdb.connect())
    if temp_dir is not None:
        set_temp_dir(con, temp_dir)
    return con


def set_temp_dir(con: duckdb.DuckDBPyConnection, temp_dir: Path) -> None:
    temp_dir.mkdir(parents=True, exist_ok=True)
    con.execute(f"SET temp_directory = {_q(temp_dir)}")


def _q(p: Path | str) -> str:
    return "'" + str(p).replace("'", "''") + "'"


def _columns(con: duckdb.DuckDBPyConnection, table: str) -> list[str] | None:
    rows = con.execute(
        "SELECT column_name FROM duckdb_columns() WHERE table_name = ? AND NOT internal "
        "ORDER BY column_index",
        [table],
    ).fetchall()
    return [r[0] for r in rows] or None


def ensure_static_tables(con: duckdb.DuckDBPyConnection) -> None:
    """Create the static tables; drop pre-T12 tables whose columns differ (no city)."""
    for name, schema in STATIC_SCHEMAS.items():
        cols = _columns(con, name)
        if cols is not None and cols != schema.names:
            log.warning("static table %s has an old layout %s; recreating it", name, cols)
            con.execute(f"DROP TABLE {name}")
            cols = None
        if cols is None:
            con.execute(f"CREATE TABLE {name} AS {empty_select_sql(schema, with_date=False)}")


def replace_static_city(
    con: duckdb.DuckDBPyConnection,
    city: City,
    routes: pa.Table,
    sub_routes: pa.Table,
    stops: pa.Table,
) -> None:
    """Replace one city's rows in routes / sub_routes / stops in a single transaction."""
    con.execute("BEGIN TRANSACTION")
    try:
        ensure_static_tables(con)
        for name, tbl in (("routes", routes), ("sub_routes", sub_routes), ("stops", stops)):
            src = f"_{name}_src"
            con.register(src, tbl)
            try:
                con.execute(f"DELETE FROM {name} WHERE city = ?", [city.value])
                con.execute(f"INSERT INTO {name} SELECT * FROM {src}")
            finally:
                con.unregister(src)
        con.execute(STATIC_VIEWS_SQL)
        con.execute("COMMIT")
    except BaseException:
        con.execute("ROLLBACK")
        raise


def latest_static_snapshot(lake_dir: Path, name: str, city: City | str) -> Path | None:
    root = lake_dir / "static" / name / f"city={City(city).value}"
    files = sorted(root.glob("date=*/data.parquet"))
    return files[-1] if files else None


def latest_static_snapshots(lake_dir: Path, name: str) -> list[Path]:
    """The newest snapshot file of each city."""
    return [p for c in City if (p := latest_static_snapshot(lake_dir, name, c)) is not None]


def register_static_from_lake(con: duckdb.DuckDBPyConnection, lake_dir: Path) -> bool:
    """Create routes / sub_routes / stops views from each city's latest lake snapshot.

    Returns False when some table has no snapshot at all (its view is then empty).
    """
    ok = True
    for name, schema in STATIC_SCHEMAS.items():
        files = latest_static_snapshots(lake_dir, name)
        if not files:
            ok = False
            sql = empty_select_sql(schema, with_date=False)
        else:
            lst = "[" + ", ".join(_q(f) for f in files) + "]"
            cols = ", ".join(schema.names)
            sql = f"SELECT {cols} FROM read_parquet({lst}, hive_partitioning = false)"
        con.execute(f"CREATE OR REPLACE VIEW {name} AS {sql}")
    con.execute(STATIC_VIEWS_SQL)
    return ok


def _has_static_tables(con: duckdb.DuckDBPyConnection) -> bool:
    return all(_columns(con, n) == s.names for n, s in STATIC_SCHEMAS.items())


def register_lake_views(con: duckdb.DuckDBPyConnection, lake_dir: Path) -> None:
    """Create views over the raw and derived lake tables, plus ``bus_positions_enriched``.

    If the (current-layout) static tables are not in this database, they are taken from
    the latest lake snapshot of each city (or are empty).
    """
    lake_dir = lake_dir.resolve()
    if not _has_static_tables(con):
        register_static_from_lake(con, lake_dir)
    for table, schema in SCHEMAS.items():
        _create_parquet_view(con, table, lake_dir / table, schema)
    from tbp.derive.schemas import DERIVED_SCHEMAS  # local import: derive depends on db

    for table, schema in DERIVED_SCHEMAS.items():
        _create_parquet_view(con, table, lake_dir / "derived" / table, schema)
    con.execute(
        """
        CREATE OR REPLACE VIEW bus_positions_enriched AS
        SELECT p.*, m.route_id, m.name_zh AS route_name
        FROM bus_positions p
        LEFT JOIN sub_route_map m ON m.city = p.city AND m.sub_route_id = p.sub_route_id
        """
    )


def _create_parquet_view(
    con: duckdb.DuckDBPyConnection, name: str, root: Path, schema: pa.Schema
) -> None:
    if any(root.glob("city=*/date=*/*.parquet")):
        glob = root / "city=*" / "date=*" / "*.parquet"
        sql = (
            f"SELECT * FROM read_parquet({_q(glob)}, hive_partitioning = true, "
            "hive_types = {'date': DATE, 'city': VARCHAR}, union_by_name = true)"
        )
    else:
        sql = empty_select_sql(schema, with_date="date" not in schema.names)
    if any(root.glob("date=*")):
        log.warning(
            "%s has pre-T12 partitions without city=; run scripts/migrate_add_city.py", root
        )
    con.execute(f"CREATE OR REPLACE VIEW {name} AS {sql}")
