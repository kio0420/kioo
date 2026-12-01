"""Parquet "lake": append small part files, compact them daily, prune old partitions.

Layout: ``<lake_dir>/<table>/date=YYYY-MM-DD/part-HHMMSS-<uuid8>.parquet`` (collector) and
``.../data.parquet`` (after compaction). ``date`` is the Asia/Taipei calendar date and lives
only in the hive path, not inside the files. All timestamps inside files are UTC.
"""

from __future__ import annotations

import logging
import shutil
import uuid
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from enum import IntEnum
from pathlib import Path
from typing import Any

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq
from pydantic import BaseModel

from tbp.feeds.models import TAIPEI, FeedName, FeedSnapshot

log = logging.getLogger(__name__)

TS = pa.timestamp("us", tz="UTC")

_META = [("fetched_at", TS), ("feed_update_time", TS)]

SCHEMAS: dict[str, pa.Schema] = {
    "bus_positions": pa.schema(
        [
            ("car_id", pa.int64()),
            ("bus_id", pa.string()),
            ("provider_id", pa.int32()),
            ("station_id", pa.int32()),
            ("sub_route_id", pa.int32()),
            ("go_back", pa.int8()),
            ("duty_status", pa.int8()),
            ("bus_status", pa.int8()),
            ("car_type", pa.int8()),
            ("lon", pa.float64()),
            ("lat", pa.float64()),
            ("speed_kmh", pa.float32()),
            ("azimuth", pa.int16()),
            ("data_time", TS),
            *_META,
        ]
    ),
    "bus_events": pa.schema(
        [
            ("car_id", pa.int64()),
            ("bus_id", pa.string()),
            ("provider_id", pa.int32()),
            ("station_id", pa.int32()),
            ("sub_route_id", pa.int32()),
            ("go_back", pa.int8()),
            ("stop_id", pa.int32()),
            ("car_on_stop", pa.int8()),
            ("duty_status", pa.int8()),
            ("bus_status", pa.int8()),
            ("car_type", pa.int8()),
            ("data_time", TS),
            *_META,
        ]
    ),
    "eta_snapshots": pa.schema(
        [
            ("route_id", pa.int32()),
            ("stop_id", pa.int32()),
            ("go_back", pa.int8()),
            ("eta_seconds", pa.int32()),
            ("eta_code", pa.int8()),
            *_META,
        ]
    ),
    "fetch_log": pa.schema(
        [
            ("fetched_at", TS),
            ("feed", pa.string()),
            ("status", pa.string()),
            ("records_in", pa.int32()),
            ("records_kept", pa.int32()),
            ("latency_ms", pa.int32()),
            ("feed_update_time", TS),
        ]
    ),
}

# Column whose Taipei date decides the partition, and ordering column for compaction.
PARTITION_COLUMN: dict[str, str] = {
    "bus_positions": "data_time",
    "bus_events": "data_time",
    "eta_snapshots": "feed_update_time",
    "fetch_log": "fetched_at",
}

# Unique keys (DESIGN §5.2). ``None`` = distinct over all columns.
UNIQUE_KEYS: dict[str, tuple[str, ...] | None] = {
    "bus_positions": ("car_id", "data_time"),
    "bus_events": ("car_id", "stop_id", "car_on_stop", "data_time"),
    "eta_snapshots": None,
    "fetch_log": None,
}

FEED_TABLE: dict[FeedName, str] = {
    FeedName.BUS_DATA: "bus_positions",
    FeedName.BUS_EVENT: "bus_events",
    FeedName.ESTIMATE_TIME: "eta_snapshots",
}

RAW_TABLES: tuple[str, ...] = ("bus_positions", "bus_events", "eta_snapshots", "fetch_log")

DUCKDB_TYPES: dict[str, str] = {
    "int8": "TINYINT",
    "int16": "SMALLINT",
    "int32": "INTEGER",
    "int64": "BIGINT",
    "float": "FLOAT",
    "double": "DOUBLE",
    "string": "VARCHAR",
    "timestamp[us, tz=UTC]": "TIMESTAMPTZ",
    "date32[day]": "DATE",
    "bool": "BOOLEAN",
}


def taipei_date(ts: datetime) -> date:
    return ts.astimezone(TAIPEI).date()


def _plain(v: Any) -> Any:
    if isinstance(v, IntEnum):
        return int(v)
    if isinstance(v, datetime):
        return v.astimezone(UTC)
    return v


def record_to_row(record: BaseModel, **extra: Any) -> dict[str, Any]:
    row = {k: _plain(v) for k, v in record.model_dump().items()}
    row.update({k: _plain(v) for k, v in extra.items()})
    return row


def snapshot_rows(
    snapshot: FeedSnapshot[Any], records: Iterable[BaseModel]
) -> list[dict[str, Any]]:
    """Convert (already filtered) records of a snapshot into lake rows."""
    return [
        record_to_row(r, fetched_at=snapshot.fetched_at, feed_update_time=snapshot.update_time)
        for r in records
    ]


def partition_dir(lake_dir: Path, table: str, day: date) -> Path:
    return lake_dir / table / f"date={day.isoformat()}"


def append_records(
    lake_dir: Path,
    table: str,
    rows: Sequence[Mapping[str, Any]],
    written_at: datetime | None = None,
) -> list[Path]:
    """Write rows as new part files, one per Taipei date. Returns written paths."""
    if not rows:
        return []
    schema = SCHEMAS[table]
    pcol = PARTITION_COLUMN[table]
    written_at = (written_at or datetime.now(UTC)).astimezone(TAIPEI)
    by_day: dict[date, list[Mapping[str, Any]]] = defaultdict(list)
    for row in rows:
        by_day[taipei_date(row[pcol])].append(row)

    paths: list[Path] = []
    for day, day_rows in sorted(by_day.items()):
        pdir = partition_dir(lake_dir, table, day)
        pdir.mkdir(parents=True, exist_ok=True)
        path = pdir / f"part-{written_at:%H%M%S}-{uuid.uuid4().hex[:8]}.parquet"
        tbl = pa.Table.from_pylist([{c: r.get(c) for c in schema.names} for r in day_rows], schema)
        tmp = path.with_suffix(".parquet.tmp")
        pq.write_table(tbl, tmp, compression="zstd")
        tmp.rename(path)
        paths.append(path)
    return paths


def write_partition(lake_dir: Path, table: str, day: date, tbl: pa.Table) -> Path:
    """Atomically (re)write ``<table>/date=<day>/data.parquet``."""
    pdir = partition_dir(lake_dir, table, day)
    pdir.mkdir(parents=True, exist_ok=True)
    path = pdir / "data.parquet"
    tmp = pdir / f".data-{uuid.uuid4().hex[:8]}.parquet.tmp"
    pq.write_table(tbl, tmp, compression="zstd")
    tmp.replace(path)
    return path


# ---------------------------------------------------------------- compaction (T05)


def partition_dates(lake_dir: Path, table: str) -> list[date]:
    root = lake_dir / table
    if not root.is_dir():
        return []
    out: list[date] = []
    for p in root.iterdir():
        if p.is_dir() and p.name.startswith("date="):
            try:
                out.append(date.fromisoformat(p.name.removeprefix("date=")))
            except ValueError:
                continue
    return sorted(out)


def _sql_str(p: Path) -> str:
    return "'" + str(p).replace("'", "''") + "'"


def compact(lake_dir: Path, table: str, day: date, *, today: date | None = None) -> int | None:
    """Merge part files of one partition into ``data.parquet``.

    Returns the row count, or ``None`` if there was nothing to do. Refuses today's
    partition (the collector is still writing to it). Part files are deleted only after the
    merged file has been atomically renamed into place.
    """
    today = today or datetime.now(TAIPEI).date()
    if day >= today:
        raise ValueError(f"refusing to compact {table} {day}: not before today ({today})")
    pdir = partition_dir(lake_dir, table, day)
    parts = sorted(pdir.glob("part-*.parquet"))
    if not parts:
        return None
    sources = list(parts)
    existing = pdir / "data.parquet"
    if existing.exists():
        sources.insert(0, existing)

    files = "[" + ", ".join(_sql_str(p) for p in sources) + "]"
    key = UNIQUE_KEYS[table]
    order = PARTITION_COLUMN[table]
    cols = ", ".join(SCHEMAS[table].names)
    if key:
        select = (
            f"SELECT {cols} FROM read_parquet({files}, union_by_name = true) "
            f"QUALIFY row_number() OVER (PARTITION BY {', '.join(key)} "
            f"ORDER BY fetched_at, feed_update_time) = 1 "
            f"ORDER BY {order}, {', '.join(key)}"
        )
    else:
        select = (
            f"SELECT DISTINCT {cols} FROM read_parquet({files}, union_by_name = true) ORDER BY ALL"
        )
    tmp = pdir / f".compact-{uuid.uuid4().hex[:8]}.parquet.tmp"
    con = duckdb.connect()
    try:
        con.execute("SET TimeZone = 'UTC'")
        con.execute(
            f"COPY ({select}) TO {_sql_str(tmp)} "
            "(FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE_BYTES '128MB')"
        )
        row = con.execute(f"SELECT count(*) FROM read_parquet({_sql_str(tmp)})").fetchone()
        n = int(row[0]) if row else 0
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    finally:
        con.close()
    tmp.replace(existing)
    for p in parts:
        p.unlink(missing_ok=True)
    log.info("compacted %s %s: %d parts -> %d rows", table, day, len(parts), n)
    return n


def compact_pending(
    lake_dir: Path,
    tables: Sequence[str] = RAW_TABLES,
    *,
    today: date | None = None,
) -> dict[tuple[str, date], int]:
    """Compact every partition before today that still has part files."""
    today = today or datetime.now(TAIPEI).date()
    done: dict[tuple[str, date], int] = {}
    for table in tables:
        for day in partition_dates(lake_dir, table):
            if day >= today:
                continue
            n = compact(lake_dir, table, day, today=today)
            if n is not None:
                done[(table, day)] = n
    return done


def prune(
    lake_dir: Path,
    retention_days: int,
    *,
    tables: Sequence[str] = RAW_TABLES,
    today: date | None = None,
) -> list[Path]:
    """Delete raw partitions older than ``retention_days``. Static snapshots are kept."""
    today = today or datetime.now(TAIPEI).date()
    cutoff = today - timedelta(days=retention_days)
    removed: list[Path] = []
    for table in tables:
        for day in partition_dates(lake_dir, table):
            if day < cutoff:
                pdir = partition_dir(lake_dir, table, day)
                shutil.rmtree(pdir)
                removed.append(pdir)
    if removed:
        log.info("pruned %d partitions older than %s", len(removed), cutoff)
    return removed


def empty_select_sql(schema: pa.Schema, *, with_date: bool = True) -> str:
    """A typed, zero-row SELECT for a schema (used when no files exist yet)."""
    cols = [f"CAST(NULL AS {DUCKDB_TYPES[str(f.type)]}) AS {f.name}" for f in schema]
    if with_date:
        cols.append("CAST(NULL AS DATE) AS date")
    return "SELECT " + ", ".join(cols) + " WHERE false"
