"""Migrate a pre-T12 lake (single city, no ``city=`` level) to the multi-city layout.

    data/lake/<table>/date=YYYY-MM-DD/*.parquet
 -> data/lake/<table>/city=TPE/date=YYYY-MM-DD/*.parquet   (+ a city='TPE' column)

Covers the raw tables (bus_positions, bus_events, eta_snapshots), fetch_log, the derived
tables and the static snapshots. Old static route snapshots (one row per sub route ×
operator, no city) are converted into the new ``routes`` + ``sub_routes`` snapshots.

Usage (from the project root):

    uv run python scripts/migrate_add_city.py            # dry run: list files and row counts
    uv run python scripts/migrate_add_city.py --apply    # migrate, then sync-static + derive

The data directory comes from TBP_DATA_DIR (default ./data) or --data-dir.
Refuses to run while the collector is writing (a part file modified < 60 s ago).
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import sys
import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

from tbp.config import Settings
from tbp.derive.schemas import DERIVED_SCHEMAS
from tbp.feeds.models import TAIPEI, City, RouteInfo
from tbp.static_sync import collapse_routes
from tbp.storage import db
from tbp.storage.lake import SCHEMAS, legacy_partitions, partition_dir

log = logging.getLogger("migrate")

LEGACY_CITY = City.TPE
ACTIVE_WRITE_S = 60


@dataclass
class Job:
    """One legacy partition directory to migrate."""

    group: str  # "raw" | "derived" | "static"
    table: str
    src_dir: Path
    day: date
    files: list[Path]
    rows: int
    # target table name(s) -> rows expected after migration
    targets: dict[str, int] = field(default_factory=dict)


def _rows(path: Path) -> int:
    return int(pq.ParquetFile(path).metadata.num_rows)


def find_jobs(lake: Path) -> list[Job]:
    jobs: list[Job] = []
    groups: list[tuple[str, Path, list[str]]] = [
        ("raw", lake, list(SCHEMAS)),
        ("derived", lake / "derived", list(DERIVED_SCHEMAS)),
        ("static", lake / "static", ["routes", "stops"]),
    ]
    for group, root, tables in groups:
        for table in tables:
            for pdir in legacy_partitions(root, table):
                files = sorted(pdir.glob("*.parquet"))
                day = date.fromisoformat(pdir.name.removeprefix("date="))
                n = sum(_rows(f) for f in files)
                job = Job(group, table, pdir, day, files, n)
                if group == "static" and table == "routes":
                    old = _read_all(files)
                    routes, subs = _convert_routes(old)
                    job.targets = {"routes": len(routes), "sub_routes": len(subs)}
                else:
                    job.targets = {table: n}
                jobs.append(job)
    return jobs


def _read_all(files: list[Path]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for f in files:
        rows.extend(pq.read_table(f).to_pylist())
    return rows


def _convert_routes(old: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Old routes snapshot rows (sub route × operator) -> new (routes, sub_routes) rows."""
    infos = [RouteInfo.model_validate(r) for r in old]  # snake_case names via populate_by_name
    return collapse_routes(LEGACY_CITY, infos)


def latest_write_age(lake: Path) -> float | None:
    newest = max((p.stat().st_mtime for p in lake.rglob("part-*.parquet")), default=None)
    return None if newest is None else time.time() - newest


def _add_city(tbl: pa.Table, schema: pa.Schema) -> pa.Table:
    if "city" in tbl.column_names:
        tbl = tbl.drop_columns(["city"])
    tbl = tbl.append_column("city", pa.array([LEGACY_CITY.value] * tbl.num_rows, pa.string()))
    for f in schema:  # tolerate older files that lack a column: fill it with nulls
        if f.name not in tbl.column_names:
            log.warning("column %s missing; filled with nulls", f.name)
            tbl = tbl.append_column(f.name, pa.nulls(tbl.num_rows, f.type))
    return tbl.select(schema.names).cast(schema)


def _write_atomic(tbl: pa.Table, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        raise FileExistsError(f"target already exists: {path}")
    tmp = path.with_name(f".{path.name}.migrating")
    pq.write_table(tbl, tmp, compression="zstd")
    tmp.rename(path)


def apply_job(lake: Path, job: Job) -> dict[str, int]:
    """Migrate one partition. Returns rows written per target table."""
    written: dict[str, int] = defaultdict(int)
    if job.group == "static" and job.table == "routes":
        routes, subs = _convert_routes(_read_all(job.files))
        root = lake / "static"
        for name, rows, schema in (
            ("routes", routes, db.ROUTES_SCHEMA),
            ("sub_routes", subs, db.SUB_ROUTES_SCHEMA),
        ):
            tbl = pa.Table.from_pylist([{c: r.get(c) for c in schema.names} for r in rows], schema)
            _write_atomic(tbl, partition_dir(root, name, LEGACY_CITY, job.day) / "data.parquet")
            written[name] += tbl.num_rows
    else:
        if job.group == "raw":
            root, schema = lake, SCHEMAS[job.table]
        elif job.group == "derived":
            root, schema = lake / "derived", DERIVED_SCHEMAS[job.table]
        else:
            root, schema = lake / "static", db.STOPS_SCHEMA
        target_dir = partition_dir(root, job.table, LEGACY_CITY, job.day)
        for f in job.files:
            tbl = _add_city(pq.read_table(f), schema)
            _write_atomic(tbl, target_dir / f.name)
            written[job.table] += tbl.num_rows
    if dict(written) != job.targets:
        raise RuntimeError(
            f"row count mismatch for {job.src_dir}: {dict(written)} != {job.targets}"
        )
    for f in job.files:
        f.unlink()
    try:
        job.src_dir.rmdir()
    except OSError:
        log.warning("left %s in place: it still contains other files", job.src_dir)
    return dict(written)


def count_new_layout(lake: Path) -> dict[str, int]:
    """Rows per table in the city= layout (for the before/after comparison)."""
    out: dict[str, int] = {}
    for root, names in (
        (lake, list(SCHEMAS)),
        (lake / "derived", list(DERIVED_SCHEMAS)),
        (lake / "static", ["routes", "sub_routes", "stops"]),
    ):
        for name in names:
            files = list((root / name).glob("city=*/date=*/*.parquet"))
            prefix = "" if root == lake else f"{root.name}/"
            out[prefix + name] = sum(_rows(f) for f in files)
    return out


def print_plan(jobs: list[Job]) -> None:
    by_table: dict[str, list[Job]] = defaultdict(list)
    for j in jobs:
        key = j.table if j.group == "raw" else f"{j.group}/{j.table}"
        by_table[key].append(j)
    print(f"{'table':<32} {'partitions':>10} {'files':>7} {'rows':>12}  dates")
    for key, js in sorted(by_table.items()):
        days = sorted(j.day for j in js)
        span = f"{days[0]} ~ {days[-1]}" if len(days) > 1 else str(days[0])
        print(
            f"{key:<32} {len(js):>10} {sum(len(j.files) for j in js):>7} "
            f"{sum(j.rows for j in js):>12}  {span}"
        )
    conv = [j for j in jobs if j.group == "static" and j.table == "routes"]
    for j in conv:
        print(
            f"  static/routes {j.day}: {j.rows} GetRoute rows -> "
            f"{j.targets['routes']} routes + {j.targets['sub_routes']} sub_routes"
        )
    print("\nfiles:")
    for j in jobs:
        rel = j.src_dir
        target = "city=TPE/" + j.src_dir.name
        for f in j.files:
            print(f"  {rel / f.name}  ->  {rel.parent / target / f.name}  ({_rows(f)} rows)")


def rebuild(settings: Settings, derived_days: list[date]) -> None:
    from tbp import static_sync
    from tbp.derive import run_all

    log.info("re-running sync-static for %s", ", ".join(c.value for c in settings.cities))
    asyncio.run(static_sync.run(settings))
    for day in derived_days:
        log.info("re-running derive for TPE %s", day)
        run_all(settings, day, cities=[LEGACY_CITY])


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument(
        "--data-dir", type=Path, help="data directory (default: TBP_DATA_DIR or ./data)"
    )
    parser.add_argument("--apply", action="store_true", help="actually migrate (default: dry run)")
    parser.add_argument(
        "--no-rebuild",
        action="store_true",
        help="after --apply, skip re-running sync-static and derive",
    )
    args = parser.parse_args()
    settings = Settings(data_dir=args.data_dir) if args.data_dir else Settings()
    lake = settings.lake_dir
    if not lake.is_dir():
        print(f"no lake at {lake}; nothing to migrate")
        return 0

    jobs = find_jobs(lake)
    print(f"lake: {lake.resolve()}")
    if not jobs:
        print("no legacy (pre-T12) partitions found; nothing to migrate")
        return 0
    print_plan(jobs)
    before_new = count_new_layout(lake)
    legacy_rows = defaultdict(int)
    for j in jobs:
        for name, n in j.targets.items():
            legacy_rows[(f"{j.group}/" if j.group != "raw" else "") + name] += n

    if not args.apply:
        print("\ndry run only; re-run with --apply to migrate.")
        return 0

    age = latest_write_age(lake)
    if age is not None and age < ACTIVE_WRITE_S:
        print(f"\nABORT: a part file was written {age:.0f}s ago; stop the collector first.")
        return 2

    derived_days = sorted({j.day for j in jobs if j.group == "derived"})
    for j in jobs:
        apply_job(lake, j)
    after_new = count_new_layout(lake)

    print("\nrow counts (legacy -> city=TPE layout):")
    ok = True
    for key in sorted(
        set(legacy_rows) | {k for k in after_new if after_new[k] != before_new.get(k, 0)}
    ):
        expected = before_new.get(key, 0) + legacy_rows.get(key, 0)
        got = after_new.get(key, 0)
        flag = "ok" if expected == got else "MISMATCH"
        ok &= expected == got
        print(
            f"  {key:<32} {legacy_rows.get(key, 0):>12} -> "
            f"{got - before_new.get(key, 0):>12}  {flag}"
        )
    if not ok:
        print("row counts differ; not rebuilding. Inspect the lake before continuing.")
        return 1
    remaining = find_jobs(lake)
    if remaining:
        print(f"{len(remaining)} legacy partitions remain (see warnings)")
        return 1
    print(f"\nmigrated {len(jobs)} partitions at {datetime.now(TAIPEI):%Y-%m-%d %H:%M}")
    if not args.no_rebuild:
        rebuild(settings, derived_days)
    else:
        print("next: uv run tbp sync-static, then uv run tbp derive --city TPE --date <day>")
    return 0


if __name__ == "__main__":
    sys.exit(main())
