"""DuckDB connection, static tables and SQL views over the Parquet lake."""

from __future__ import annotations

import logging
from pathlib import Path

import duckdb
import pyarrow as pa

from tbp.config import Settings
from tbp.storage.lake import SCHEMAS, empty_select_sql

log = logging.getLogger(__name__)

ROUTES_SCHEMA = pa.schema(
    [
        ("id", pa.int32()),
        ("path_attribute_id", pa.int32()),
        ("name_zh", pa.string()),
        ("name_en", pa.string()),
        ("provider_id", pa.int32()),
        ("provider_name", pa.string()),
        ("departure_zh", pa.string()),
        ("destination_zh", pa.string()),
        ("go_first_bus_time", pa.string()),
        ("go_last_bus_time", pa.string()),
        ("back_first_bus_time", pa.string()),
        ("back_last_bus_time", pa.string()),
        ("peak_headway", pa.int16()),
        ("off_peak_headway", pa.int16()),
        ("distance_km", pa.float32()),
        ("route_type", pa.int16()),
    ]
)

STOPS_SCHEMA = pa.schema(
    [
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

STATIC_SCHEMAS: dict[str, pa.Schema] = {"routes": ROUTES_SCHEMA, "stops": STOPS_SCHEMA}

STATIC_VIEWS_SQL = """
CREATE OR REPLACE VIEW sub_route_map AS
SELECT DISTINCT path_attribute_id AS sub_route_id, id AS route_id, name_zh FROM routes;

CREATE OR REPLACE VIEW route_names AS
SELECT id AS route_id,
       min(name_zh) AS name_zh,
       min(departure_zh) AS departure_zh,
       min(destination_zh) AS destination_zh,
       min(provider_name) AS provider_name,
       min(peak_headway) AS peak_headway,
       min(off_peak_headway) AS off_peak_headway
FROM routes GROUP BY id;

CREATE OR REPLACE VIEW route_stops AS
WITH s AS (
    SELECT st.id AS stop_id, st.route_id, rn.name_zh AS route_name, st.go_back, st.seq_no,
           st.name_zh AS stop_name, st.lon, st.lat, st.pgp,
           lag(st.lon) OVER w AS prev_lon, lag(st.lat) OVER w AS prev_lat
    FROM stops st LEFT JOIN route_names rn ON rn.route_id = st.route_id
    WINDOW w AS (PARTITION BY st.route_id, st.go_back ORDER BY st.seq_no, st.id)
)
SELECT stop_id, route_id, route_name, go_back, seq_no, stop_name, lon, lat, pgp,
       CASE WHEN prev_lat IS NULL THEN NULL ELSE
         2 * 6371008.8 * asin(sqrt(
           pow(sin(radians(lat - prev_lat) / 2), 2) +
           cos(radians(prev_lat)) * cos(radians(lat)) * pow(sin(radians(lon - prev_lon) / 2), 2)
         ))
       END AS dist_from_prev_m
FROM s
ORDER BY route_id, go_back, seq_no;
"""


def _init(con: duckdb.DuckDBPyConnection) -> duckdb.DuckDBPyConnection:
    con.execute("SET TimeZone = 'Asia/Taipei'")
    return con


def connect(settings: Settings, *, read_only: bool = False) -> duckdb.DuckDBPyConnection:
    """Open ``<data_dir>/tbp.duckdb``."""
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    return _init(duckdb.connect(str(settings.db_path), read_only=read_only))


def memory_connect() -> duckdb.DuckDBPyConnection:
    return _init(duckdb.connect())


def replace_static_tables(
    con: duckdb.DuckDBPyConnection, routes: pa.Table, stops: pa.Table
) -> None:
    """Overwrite ``routes`` and ``stops`` in one transaction and (re)create static views."""
    con.execute("BEGIN TRANSACTION")
    try:
        con.register("_routes_src", routes)
        con.register("_stops_src", stops)
        con.execute("CREATE OR REPLACE TABLE routes AS SELECT * FROM _routes_src")
        con.execute("CREATE OR REPLACE TABLE stops AS SELECT * FROM _stops_src")
        con.execute(STATIC_VIEWS_SQL)
        con.execute("COMMIT")
    except BaseException:
        con.execute("ROLLBACK")
        raise
    finally:
        con.unregister("_routes_src")
        con.unregister("_stops_src")


def _q(p: Path | str) -> str:
    return "'" + str(p).replace("'", "''") + "'"


def latest_static_snapshot(lake_dir: Path, name: str) -> Path | None:
    root = lake_dir / "static" / name
    files = sorted(root.glob("date=*/data.parquet"))
    return files[-1] if files else None


def register_static_from_lake(con: duckdb.DuckDBPyConnection, lake_dir: Path) -> bool:
    """Create ``routes``/``stops`` views from the latest lake snapshot (no DB file needed).

    Returns False when no snapshot exists (views are then empty).
    """
    ok = True
    for name, schema in STATIC_SCHEMAS.items():
        path = latest_static_snapshot(lake_dir, name)
        if path is None:
            ok = False
            con.execute(
                f"CREATE OR REPLACE VIEW {name} AS {empty_select_sql(schema, with_date=False)}"
            )
        else:
            con.execute(f"CREATE OR REPLACE VIEW {name} AS SELECT * FROM read_parquet({_q(path)})")
    con.execute(STATIC_VIEWS_SQL)
    return ok


def _has_static_tables(con: duckdb.DuckDBPyConnection) -> bool:
    row = con.execute(
        "SELECT count(*) FROM duckdb_tables() WHERE table_name IN ('routes', 'stops')"
    ).fetchone()
    return bool(row and row[0] == 2)


def register_lake_views(con: duckdb.DuckDBPyConnection, lake_dir: Path) -> None:
    """Create views over the raw and derived lake tables, plus ``bus_positions_enriched``.

    If the static tables are not in this database yet, they are taken from the latest lake
    snapshot (or are empty).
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
        FROM bus_positions p LEFT JOIN sub_route_map m ON m.sub_route_id = p.sub_route_id
        """
    )


def _create_parquet_view(
    con: duckdb.DuckDBPyConnection, name: str, root: Path, schema: pa.Schema
) -> None:
    if any(root.glob("date=*/*.parquet")):
        glob = root / "*" / "*.parquet"
        sql = (
            f"SELECT * FROM read_parquet({_q(glob)}, hive_partitioning = true, "
            "hive_types = {'date': DATE}, union_by_name = true)"
        )
    else:
        with_date = "date" not in schema.names
        sql = empty_select_sql(schema, with_date=with_date)
    con.execute(f"CREATE OR REPLACE VIEW {name} AS {sql}")
