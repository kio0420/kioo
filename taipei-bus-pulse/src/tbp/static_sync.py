"""Daily sync of routes and stops into DuckDB (+ a dated Parquet snapshot in the lake)."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

import duckdb
import pyarrow as pa

from tbp.config import Settings
from tbp.feeds.client import FeedClient
from tbp.feeds.models import FeedName, FeedSnapshot, RouteInfo, StopInfo
from tbp.storage import db
from tbp.storage.lake import record_to_row, write_partition

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class StaticSyncResult:
    routes: int
    stops: int
    unmapped_stop_routes: int
    unmapped_sub_routes: int | None  # None when no bus_positions have been collected yet
    snapshot_date: date


def routes_table(records: Sequence[RouteInfo]) -> pa.Table:
    schema = db.ROUTES_SCHEMA
    rows = [record_to_row(r) for r in records]
    return pa.Table.from_pylist([{c: r.get(c) for c in schema.names} for r in rows], schema)


def stops_table(records: Sequence[StopInfo]) -> pa.Table:
    schema = db.STOPS_SCHEMA
    rows = [record_to_row(r) for r in records]
    return pa.Table.from_pylist([{c: r.get(c) for c in schema.names} for r in rows], schema)


def store(
    settings: Settings,
    routes: FeedSnapshot[RouteInfo],
    stops: FeedSnapshot[StopInfo],
) -> StaticSyncResult:
    """Write already-fetched static snapshots to the lake and DuckDB."""
    rt, st = routes_table(routes.records), stops_table(stops.records)
    day = routes.update_time.date()  # update_time is Asia/Taipei aware
    write_partition(settings.lake_dir / "static", "routes", day, rt)
    write_partition(settings.lake_dir / "static", "stops", day, st)

    con = db.connect(settings)
    try:
        db.replace_static_tables(con, rt, st)
        row = con.execute(
            "SELECT count(*) FROM (SELECT DISTINCT route_id FROM stops) s "
            "WHERE route_id NOT IN (SELECT id FROM routes)"
        ).fetchone()
        unmapped_stops = int(row[0]) if row else 0
        unmapped_subs = _unmapped_sub_routes(settings, con)
    finally:
        con.close()
    result = StaticSyncResult(rt.num_rows, st.num_rows, unmapped_stops, unmapped_subs, day)
    log.info(
        "static sync: %d routes, %d stops; stop route_ids without a route: %d; "
        "collected sub_route_ids without a route: %s",
        result.routes,
        result.stops,
        result.unmapped_stop_routes,
        "n/a" if unmapped_subs is None else unmapped_subs,
    )
    return result


def _unmapped_sub_routes(settings: Settings, con: duckdb.DuckDBPyConnection) -> int | None:
    """Distinct sub_route_ids in the latest bus_positions partition missing from the map."""
    dates = sorted((settings.lake_dir / "bus_positions").glob("date=*"))
    files = sorted(dates[-1].glob("*.parquet")) if dates else []
    if not files:
        return None
    lst = "[" + ", ".join("'" + str(f).replace("'", "''") + "'" for f in files) + "]"
    row = con.execute(
        f"SELECT count(DISTINCT sub_route_id) FROM read_parquet({lst}) "
        "WHERE sub_route_id NOT IN (SELECT sub_route_id FROM sub_route_map)"
    ).fetchone()
    return int(row[0]) if row else 0


async def run(settings: Settings) -> StaticSyncResult:
    async with FeedClient(settings) as client:
        routes = await client.fetch(FeedName.ROUTE, conditional=False)
        stops = await client.fetch(FeedName.STOP, conditional=False)
    assert routes is not None and stops is not None  # unconditional GET never returns 304
    return store(settings, routes, stops)
