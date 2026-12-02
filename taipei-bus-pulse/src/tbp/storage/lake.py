"""Parquet "lake": append small part files, compact them daily, prune old partitions.

Layout (two hive levels)::

    <lake_dir>/<table>/city=<TPE|NTPC>/date=YYYY-MM-DD/part-HHMMSS-<uuid8>.parquet  (collector)
    <lake_dir>/<table>/city=<TPE|NTPC>/date=YYYY-MM-DD/data.parquet                  (compacted)

``city`` is stored both in the path and as a column inside every file (DuckDB merges the two
when reading with ``hive_partitioning = true``). ``date`` is the Asia/Taipei calendar date and
lives only in the path. All timestamps inside files are UTC.

Every unique key, de-duplication key and PARTITION BY includes ``city``: car, route and stop
ids are not guaranteed to be unique across cities.
"""

from __future__ import annotations

import logging
import shutil
import uuid
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from enum import Enum, IntEnum
from pathlib import Path
from typing import Any

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq
from pydantic import BaseModel

from tbp.feeds.models import TAIPEI, City, FeedName, FeedSnapshot

log = logging.getLogger(__name__)

TS = pa.timestamp("us", tz="UTC")
CITY_FIELD = ("city", pa.string())

_META = [("fetched_at", TS), ("feed_update_time", TS)]

SCHEMAS: dict[str, pa.Schema] = {
    "bus_positions": pa.schema(
        [
            CITY_FIELD,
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
            CITY_FIELD,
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
            CITY_FIELD,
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
            CITY_FIELD,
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

# Unique keys (DESIGN §5.2), always starting with city. ``None`` = distinct over all columns.
UNIQUE_KEYS: dict[str, tuple[str, ...] | None] = {
    "bus_positions": ("city", "car_id", "data_time"),
    "bus_events": ("city", "car_id", "stop_id", "car_on_stop", "data_time"),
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
    "list<item: string>": "VARCHAR[]",
}


def taipei_date(ts: datetime) -> date:
    return ts.astimezone(TAIPEI).date()


def _plain(v: Any) -> Any:
    if isinstance(v, IntEnum):
        return int(v)
    if isinstance(v, Enum):
        return v.value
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
    """Convert (already filtered) records of a snapshot into lake rows, tagged with the city."""
    return [
        record_to_row(
            r,
            city=snapshot.city,
            fetched_at=snapshot.fetched_at,
            feed_update_time=snapshot.update_time,
        )
        for r in records
    ]


def city_dir(root: Path, table: str, city: City | str) -> Path:
    return root / table / f"city={City(city).value}"


def partition_dir(root: Path, table: str, city: City | str, day: date) -> Path:
    return city_dir(root, table, city) / f"date={day.isoformat()}"


def append_records(
    lake_dir: Path,
    table: str,
    rows: Sequence[Mapping[str, Any]],
    written_at: datetime | None = None,
    *,
    rejected: list[Mapping[str, Any]] | None = None,
) -> list[Path]:
    """Write rows as new part files, one per (city, Taipei date). Rows must carry ``city``.

    All-or-nothing: every part file is written to a temporary name first and only renamed
    into place when all of them succeeded, so a failure never leaves some partitions written
    (which a retry would then duplicate).

    Rows that cannot be stored (a value out of range for the column type, a missing city or
    timestamp) raise, unless ``rejected`` is given: then they are appended to it and the
    remaining rows are written.
    """
    if not rows:
        return []
    schema = SCHEMAS[table]
    pcol = PARTITION_COLUMN[table]
    written_at = (written_at or datetime.now(UTC)).astimezone(TAIPEI)
    groups: dict[tuple[City, date], list[Mapping[str, Any]]] = defaultdict(list)
    for row in rows:
        try:
            key = (City(row["city"]), taipei_date(row[pcol]))
        except (KeyError, ValueError, TypeError, AttributeError):
            if rejected is None:
                raise
            rejected.append(row)
            continue
        groups[key].append(row)

    tables: list[tuple[City, date, pa.Table]] = []
    for (city, day), group in sorted(groups.items()):
        tbl = _to_table(group, schema, rejected)
        if tbl is not None:
            tables.append((city, day, tbl))

    staged: list[tuple[Path, Path]] = []
    try:
        for city, day, tbl in tables:
            pdir = partition_dir(lake_dir, table, city, day)
            pdir.mkdir(parents=True, exist_ok=True)
            path = pdir / f"part-{written_at:%H%M%S}-{uuid.uuid4().hex[:8]}.parquet"
            tmp = path.with_suffix(".parquet.tmp")
            staged.append((tmp, path))
            pq.write_table(tbl, tmp, compression="zstd")
    except BaseException:
        for tmp, _ in staged:
            tmp.unlink(missing_ok=True)
        raise
    for tmp, path in staged:
        tmp.rename(path)
    return [path for _, path in staged]


_CONVERSION_ERRORS = (pa.ArrowInvalid, pa.ArrowTypeError, OverflowError, TypeError, ValueError)


def _to_table(
    group: Sequence[Mapping[str, Any]],
    schema: pa.Schema,
    rejected: list[Mapping[str, Any]] | None,
) -> pa.Table | None:
    """Convert rows to an Arrow table; with ``rejected``, isolate rows that do not convert."""
    data = [{c: _plain(r.get(c)) for c in schema.names} for r in group]
    try:
        return pa.Table.from_pylist(data, schema)
    except _CONVERSION_ERRORS:
        if rejected is None:
            raise
    good: list[dict[str, Any]] = []
    for row, plain in zip(group, data, strict=True):
        try:
            pa.Table.from_pylist([plain], schema)
        except _CONVERSION_ERRORS:
            rejected.append(row)
            continue
        good.append(plain)
    return pa.Table.from_pylist(good, schema) if good else None


def write_partition(root: Path, table: str, city: City | str, day: date, tbl: pa.Table) -> Path:
    """Atomically (re)write ``<root>/<table>/city=<city>/date=<day>/data.parquet``."""
    pdir = partition_dir(root, table, city, day)
    pdir.mkdir(parents=True, exist_ok=True)
    path = pdir / "data.parquet"
    tmp = pdir / f".data-{uuid.uuid4().hex[:8]}.parquet.tmp"
    pq.write_table(tbl, tmp, compression="zstd")
    tmp.replace(path)
    return path


# ---------------------------------------------------------------- partitions


def _parse_dir(name: str, key: str) -> str | None:
    prefix = f"{key}="
    return name.removeprefix(prefix) if name.startswith(prefix) else None


def partitions(root: Path, table: str, city: City | str | None = None) -> list[tuple[City, date]]:
    """All (city, date) partitions of a table, sorted. Ignores legacy ``date=`` dirs."""
    base = root / table
    if not base.is_dir():
        return []
    out: list[tuple[City, date]] = []
    for cdir in base.iterdir():
        cval = _parse_dir(cdir.name, "city") if cdir.is_dir() else None
        if cval is None:
            continue
        try:
            c = City(cval)
        except ValueError:
            continue
        if city is not None and c != City(city):
            continue
        for ddir in cdir.iterdir():
            dval = _parse_dir(ddir.name, "date") if ddir.is_dir() else None
            if dval is None:
                continue
            try:
                out.append((c, date.fromisoformat(dval)))
            except ValueError:
                continue
    return sorted(out)


def partition_dates(root: Path, table: str, city: City | str | None = None) -> list[date]:
    """Distinct dates with data (for one city, or any city)."""
    return sorted({d for _, d in partitions(root, table, city)})


def legacy_partitions(root: Path, table: str) -> list[Path]:
    """Old single-level ``<table>/date=YYYY-MM-DD`` dirs (before T12); see migrate_add_city."""
    base = root / table
    if not base.is_dir():
        return []
    return sorted(p for p in base.iterdir() if p.is_dir() and p.name.startswith("date="))


def _sql_str(p: Path) -> str:
    return "'" + str(p).replace("'", "''") + "'"


# ---------------------------------------------------------------- compaction (T05)


def compact(
    lake_dir: Path, table: str, city: City | str, day: date, *, today: date | None = None
) -> int | None:
    """Merge part files of one (city, date) partition into ``data.parquet``.

    Returns the row count, or ``None`` if there was nothing to do. Refuses today's
    partition (the collector is still writing to it). Part files are deleted only after the
    merged file has been atomically renamed into place.
    """
    today = today or datetime.now(TAIPEI).date()
    if day >= today:
        raise ValueError(f"refusing to compact {table} {city} {day}: not before today ({today})")
    pdir = partition_dir(lake_dir, table, city, day)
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
    # hive_partitioning off: the city column comes from inside the files
    src = f"read_parquet({files}, union_by_name = true, hive_partitioning = false)"
    if key:
        select = (
            f"SELECT {cols} FROM {src} "
            f"QUALIFY row_number() OVER (PARTITION BY {', '.join(key)} "
            f"ORDER BY fetched_at, feed_update_time) = 1 "
            f"ORDER BY {order}, {', '.join(key)}"
        )
    else:
        select = f"SELECT DISTINCT {cols} FROM {src} ORDER BY ALL"
    tmp = pdir / f".compact-{uuid.uuid4().hex[:8]}.parquet.tmp"
    con = duckdb.connect()
    try:
        con.execute("SET TimeZone = 'UTC'")
        # Spill to <data_dir>/.duckdb_tmp (the lake lives in <data_dir>/lake): the default
        # relative ".tmp" is not writable in the Docker image or under systemd.
        spill = lake_dir.parent / ".duckdb_tmp"
        spill.mkdir(parents=True, exist_ok=True)
        con.execute(f"SET temp_directory = {_sql_str(spill)}")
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
    log.info("compacted %s %s %s: %d parts -> %d rows", table, City(city).value, day, len(parts), n)
    return n


def compact_pending(
    lake_dir: Path,
    tables: Sequence[str] = RAW_TABLES,
    *,
    cities: Sequence[City] | None = None,
    today: date | None = None,
) -> dict[tuple[str, City, date], int]:
    """Compact every partition before today that still has part files."""
    today = today or datetime.now(TAIPEI).date()
    done: dict[tuple[str, City, date], int] = {}
    for table in tables:
        for city, day in partitions(lake_dir, table):
            if day >= today or (cities is not None and city not in cities):
                continue
            n = compact(lake_dir, table, city, day, today=today)
            if n is not None:
                done[(table, city, day)] = n
    return done


def prune(
    lake_dir: Path,
    retention_days: int,
    *,
    tables: Sequence[str] = RAW_TABLES,
    cities: Sequence[City] | None = None,
    today: date | None = None,
) -> list[Path]:
    """Delete raw partitions older than ``retention_days``. Static snapshots are kept.

    Whatever the setting, today's and yesterday's partitions are never deleted: the collector
    may still be writing to them, and a mistyped retention must not wipe the live data.
    """
    if retention_days < 1:
        raise ValueError(f"retention_days must be >= 1 (got {retention_days})")
    today = today or datetime.now(TAIPEI).date()
    cutoff = min(today - timedelta(days=retention_days), today - timedelta(days=1))
    removed: list[Path] = []
    for table in tables:
        for city, day in partitions(lake_dir, table):
            if day < cutoff and (cities is None or city in cities):
                pdir = partition_dir(lake_dir, table, city, day)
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
