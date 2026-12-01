"""Daily sync of routes, sub routes and stops into DuckDB (+ dated Parquet snapshots).

GetRoute has one row per **sub route × operator**: a jointly operated sub route appears once
per operator (some rows are exact duplicates). Here those rows are collapsed:

- ``sub_routes``: one row per (city, path_attribute_id); each maps to exactly one route id.
- ``routes``: one row per (city, id); ``providers`` lists every operator.

Each city is synced independently: a failure in one city keeps the other city's data.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any

import duckdb
import pyarrow as pa

from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedError
from tbp.feeds.models import City, FeedName, FeedSnapshot, RouteInfo, StopInfo
from tbp.storage import db
from tbp.storage.lake import partitions, record_to_row, write_partition

log = logging.getLogger(__name__)


class StaticDataError(ValueError):
    """GetRoute contradicts itself (a sub route mapped to two different routes)."""


@dataclass(frozen=True)
class StaticSyncResult:
    city: City
    route_rows: int  # raw GetRoute rows (sub route × operator)
    routes: int  # distinct main routes
    sub_routes: int  # distinct sub routes
    stops: int
    unmapped_stop_routes: int
    unmapped_sub_routes: int | None  # None when no bus_positions have been collected yet
    snapshot_date: date


def _unique(values: list[str | None]) -> list[str]:
    out: list[str] = []
    for v in values:
        if v and v not in out:
            out.append(v)
    return out


def collapse_routes(
    city: City, records: Sequence[RouteInfo]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Collapse GetRoute rows into (routes, sub_routes) row dicts.

    Raises StaticDataError if one path_attribute_id points at two route ids.
    """
    by_sub: dict[int, list[RouteInfo]] = {}
    for r in records:
        by_sub.setdefault(r.path_attribute_id, []).append(r)

    sub_rows: list[dict[str, Any]] = []
    by_route: dict[int, list[RouteInfo]] = {}
    for sub_id in sorted(by_sub):
        rows = by_sub[sub_id]
        route_ids = {r.id for r in rows}
        if len(route_ids) > 1:
            raise StaticDataError(
                f"{city.value}: pathAttributeId {sub_id} maps to several route ids {route_ids}"
            )
        first = rows[0]
        sub_rows.append(
            {
                "city": city.value,
                "path_attribute_id": sub_id,
                "route_id": first.id,
                "name_zh": first.name_zh,
                "path_attribute_name": first.path_attribute_name,
                "departure_zh": first.departure_zh,
                "destination_zh": first.destination_zh,
                "providers": _unique([r.provider_name for r in rows]),
                "peak_headway": first.peak_headway,
                "off_peak_headway": first.off_peak_headway,
            }
        )
        by_route.setdefault(first.id, []).extend(rows)

    route_rows: list[dict[str, Any]] = []
    for route_id in sorted(by_route):
        rows = sorted(by_route[route_id], key=lambda r: r.path_attribute_id)
        first = rows[0]  # the lowest sub route id carries the route-level fields
        route_rows.append(
            {
                "city": city.value,
                "id": route_id,
                "name_zh": first.name_zh,
                "name_en": first.name_en,
                "departure_zh": first.departure_zh,
                "destination_zh": first.destination_zh,
                "providers": _unique([r.provider_name for r in rows]),
                "go_first_bus_time": first.go_first_bus_time,
                "go_last_bus_time": first.go_last_bus_time,
                "back_first_bus_time": first.back_first_bus_time,
                "back_last_bus_time": first.back_last_bus_time,
                "peak_headway": first.peak_headway,
                "off_peak_headway": first.off_peak_headway,
                "distance_km": first.distance_km,
                "route_type": first.route_type,
                "sub_route_count": len({r.path_attribute_id for r in rows}),
            }
        )
    return route_rows, sub_rows


def _table(rows: list[dict[str, Any]], schema: pa.Schema) -> pa.Table:
    return pa.Table.from_pylist([{c: r.get(c) for c in schema.names} for r in rows], schema)


def stops_table(city: City, records: Sequence[StopInfo]) -> pa.Table:
    rows: dict[int, dict[str, Any]] = {}
    for r in records:  # (city, id) is unique; keep the first if the feed ever repeats one
        rows.setdefault(r.id, record_to_row(r, city=city))
    return _table(list(rows.values()), db.STOPS_SCHEMA)


def store(
    settings: Settings,
    routes: FeedSnapshot[RouteInfo],
    stops: FeedSnapshot[StopInfo],
) -> StaticSyncResult:
    """Write one city's already-fetched static snapshots to the lake and DuckDB."""
    city = routes.city
    if stops.city != city:
        raise ValueError(f"routes are {city.value} but stops are {stops.city.value}")
    route_rows, sub_rows = collapse_routes(city, routes.records)
    rt = _table(route_rows, db.ROUTES_SCHEMA)
    srt = _table(sub_rows, db.SUB_ROUTES_SCHEMA)
    st = stops_table(city, stops.records)
    day = routes.update_time.date()  # update_time is Asia/Taipei aware
    static_root = settings.lake_dir / "static"
    write_partition(static_root, "routes", city, day, rt)
    write_partition(static_root, "sub_routes", city, day, srt)
    write_partition(static_root, "stops", city, day, st)

    con = db.connect(settings)
    try:
        db.replace_static_city(con, city, rt, srt, st)
        row = con.execute(
            "SELECT count(*) FROM (SELECT DISTINCT route_id FROM stops WHERE city = ?) s "
            "WHERE route_id NOT IN (SELECT id FROM routes WHERE city = ?)",
            [city.value, city.value],
        ).fetchone()
        unmapped_stops = int(row[0]) if row else 0
        unmapped_subs = _unmapped_sub_routes(settings, con, city)
    finally:
        con.close()
    result = StaticSyncResult(
        city=city,
        route_rows=len(routes.records),
        routes=rt.num_rows,
        sub_routes=srt.num_rows,
        stops=st.num_rows,
        unmapped_stop_routes=unmapped_stops,
        unmapped_sub_routes=unmapped_subs,
        snapshot_date=day,
    )
    log.info(
        "static sync %s: %d GetRoute rows -> %d routes / %d sub routes, %d stops; "
        "stop route_ids without a route: %d; collected sub_route_ids without a route: %s",
        city.value,
        result.route_rows,
        result.routes,
        result.sub_routes,
        result.stops,
        result.unmapped_stop_routes,
        "n/a" if unmapped_subs is None else unmapped_subs,
    )
    return result


def _unmapped_sub_routes(
    settings: Settings, con: duckdb.DuckDBPyConnection, city: City
) -> int | None:
    """Distinct sub_route_ids in the city's latest bus_positions partition missing from the map."""
    parts = partitions(settings.lake_dir, "bus_positions", city)
    if not parts:
        return None
    _, day = parts[-1]
    files = sorted(
        (settings.lake_dir / "bus_positions" / f"city={city.value}" / f"date={day}").glob(
            "*.parquet"
        )
    )
    if not files:
        return None
    lst = "[" + ", ".join("'" + str(f).replace("'", "''") + "'" for f in files) + "]"
    row = con.execute(
        f"SELECT count(DISTINCT sub_route_id) FROM read_parquet({lst}, hive_partitioning = false) "
        "WHERE sub_route_id NOT IN (SELECT sub_route_id FROM sub_route_map WHERE city = ?)",
        [city.value],
    ).fetchone()
    return int(row[0]) if row else 0


async def run(settings: Settings, cities: Sequence[City] | None = None) -> list[StaticSyncResult]:
    """Sync each city; a failing city is logged and skipped. Raises if every city failed."""
    cities = list(cities or settings.cities)
    results: list[StaticSyncResult] = []
    errors: list[str] = []
    async with FeedClient(settings) as client:
        for city in cities:
            try:
                routes = await client.fetch(city, FeedName.ROUTE, conditional=False)
                stops = await client.fetch(city, FeedName.STOP, conditional=False)
                assert routes is not None and stops is not None  # unconditional GET
                results.append(store(settings, routes, stops))
            except (FeedError, StaticDataError) as e:
                errors.append(f"{city.value}: {e}")
                log.error("static sync %s failed: %s", city.value, e)
    if errors and not results:
        raise RuntimeError("static sync failed for every city: " + "; ".join(errors))
    return results
