"""Helpers shared by derive jobs."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from pathlib import Path

import duckdb
import pyarrow as pa

from tbp.derive.schemas import DERIVED_SCHEMAS
from tbp.feeds.models import TAIPEI, City
from tbp.storage.lake import write_partition


def taipei_midnight(day: date) -> datetime:
    return datetime.combine(day, time(0), tzinfo=TAIPEI)


def ts_literal(dt: datetime) -> str:
    return f"TIMESTAMPTZ '{dt.isoformat(sep=' ')}'"


def date_literal(day: date) -> str:
    return f"DATE '{day.isoformat()}'"


def day_bounds(day: date) -> tuple[datetime, datetime]:
    start = taipei_midnight(day)
    return start, start + timedelta(days=1)


def city_literal(city: City) -> str:
    return f"'{City(city).value}'"


def write_derived(
    con: duckdb.DuckDBPyConnection,
    lake_dir: Path,
    table: str,
    city: City,
    day: date,
    sql: str,
) -> int:
    """Run ``sql`` and write it as ``derived/<table>/city=<city>/date=<day>/data.parquet``."""
    schema = DERIVED_SCHEMAS[table]
    result: pa.Table = con.sql(sql).to_arrow_table()
    result = result.select(schema.names).cast(schema)
    bad = set(result.column("city").to_pylist()) - {city.value}
    if bad:
        raise RuntimeError(f"{table}: rows of other cities {bad} in the {city.value} output")
    write_partition(lake_dir / "derived", table, city, day, result)
    return int(result.num_rows)
