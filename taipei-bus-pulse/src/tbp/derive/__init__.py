"""Derived research tables built from the raw lake with DuckDB SQL, one city at a time."""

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
from tbp.feeds.models import City
from tbp.storage import db

log = logging.getLogger(__name__)

Builder = Callable[[duckdb.DuckDBPyConnection, City, date, Path], int]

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
    cities: Sequence[City] = (City.TPE, City.NTPC),
) -> dict[tuple[City, str], int]:
    """Run the steps for each city. Returns rows written per (city, table)."""
    names = list(STEPS) if not steps else list(steps)
    unknown = [s for s in names if s not in STEPS]
    if unknown:
        raise ValueError(f"unknown derive step(s): {', '.join(unknown)}; choose from {list(STEPS)}")
    counts: dict[tuple[City, str], int] = {}
    for city in cities:
        for step in STEPS:  # keep dependency order regardless of the order given
            if step not in names:
                continue
            for table, build in STEPS[step]:
                db.register_lake_views(con, lake_dir)  # pick up files written by earlier steps
                counts[(city, table)] = build(con, city, day, lake_dir)
                log.info("%s %s %s: %d rows", table, city.value, day, counts[(city, table)])
    return counts


def run_all(
    settings: Settings,
    day: date,
    steps: Sequence[str] | None = None,
    cities: Sequence[City] | None = None,
) -> dict[tuple[City, str], int]:
    """Run derive steps for one day and the given cities (default: settings.cities).

    Uses an in-memory DuckDB with views over the lake (static data from each city's latest
    lake snapshot written by ``sync-static``), so the ``tbp.duckdb`` file is never locked.
    Cities without a static snapshot are skipped with a warning.
    """
    wanted = list(cities or settings.cities)
    ready = [c for c in wanted if db.latest_static_snapshot(settings.lake_dir, "routes", c)]
    for c in wanted:
        if c not in ready:
            log.warning("%s has no static route data; run `tbp sync-static` first", c.value)
    if not ready:
        raise ValueError("no static route data in the lake; run `tbp sync-static` first")
    con = db.memory_connect(settings.duckdb_temp_dir)
    try:
        return run_steps(con, settings.lake_dir, day, steps, ready)
    finally:
        con.close()
