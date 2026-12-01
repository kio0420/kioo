"""Derived research tables built from the raw lake with DuckDB SQL."""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from datetime import date
from pathlib import Path

import duckdb

from tbp.config import Settings
from tbp.derive.arrivals import build_stop_arrivals
from tbp.derive.eta_accuracy import build_eta_accuracy
from tbp.derive.headways import build_headways
from tbp.derive.segments import build_segment_speeds, build_segment_speeds_hourly
from tbp.storage import db

log = logging.getLogger(__name__)

Builder = Callable[[duckdb.DuckDBPyConnection, date, Path], int]

# step name -> builders, in dependency order
STEPS: dict[str, tuple[tuple[str, Builder], ...]] = {
    "arrivals": (("stop_arrivals", build_stop_arrivals),),
    "headways": (("headways", build_headways),),
    "eta_accuracy": (("eta_accuracy", build_eta_accuracy),),
    "segments": (
        ("segment_speeds", build_segment_speeds),
        ("segment_speeds_hourly", build_segment_speeds_hourly),
    ),
}


def run_steps(
    con: duckdb.DuckDBPyConnection,
    lake_dir: Path,
    day: date,
    steps: Sequence[str] | None = None,
) -> dict[str, int]:
    names = list(STEPS) if not steps else list(steps)
    unknown = [s for s in names if s not in STEPS]
    if unknown:
        raise ValueError(f"unknown derive step(s): {', '.join(unknown)}; choose from {list(STEPS)}")
    counts: dict[str, int] = {}
    for step in STEPS:  # keep dependency order regardless of the order given
        if step not in names:
            continue
        for table, build in STEPS[step]:
            db.register_lake_views(con, lake_dir)  # pick up files written by earlier steps
            counts[table] = build(con, day, lake_dir)
            log.info("%s %s: %d rows", table, day, counts[table])
    return counts


def run_all(settings: Settings, day: date, steps: Sequence[str] | None = None) -> dict[str, int]:
    """Run derive steps for one day.

    Uses an in-memory DuckDB with views over the lake (static data from the latest lake
    snapshot written by ``sync-static``), so the ``tbp.duckdb`` file is never locked.
    """
    if db.latest_static_snapshot(settings.lake_dir, "routes") is None:
        raise ValueError("no static route data in the lake; run `tbp sync-static` first")
    con = db.memory_connect()
    try:
        return run_steps(con, settings.lake_dir, day, steps)
    finally:
        con.close()
