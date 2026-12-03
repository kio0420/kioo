"""In-memory catalog of routes, sub routes and stops for every city.

Used by the route query (``tbp query``) and the API. Loaded from each city's latest static
snapshot in the lake, or fetched live from GetRoute / GetStop when a city has no snapshot,
so it works without the collector.

All keys are ``(city, id)``: ids are not guaranteed to be unique across cities.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedError
from tbp.feeds.models import City, FeedName, FeedSnapshot, RouteInfo, StopInfo
from tbp.static_sync import collapse_routes
from tbp.storage.db import latest_static_snapshot
from tbp.storage.lake import record_to_row

log = logging.getLogger(__name__)

Key = tuple[City, int]


@dataclass(frozen=True)
class RouteRow:
    city: City
    route_id: int
    name_zh: str
    departure_zh: str | None
    destination_zh: str | None
    providers: tuple[str, ...]
    peak_headway: int | None = None
    off_peak_headway: int | None = None
    sub_route_ids: tuple[int, ...] = ()


@dataclass(frozen=True)
class StopRow:
    city: City
    stop_id: int
    route_id: int
    go_back: int | None
    seq_no: int
    name_zh: str
    lon: float
    lat: float
    pgp: int | None


@dataclass
class RouteCatalog:
    routes: dict[Key, RouteRow] = field(default_factory=dict)
    sub_route_map: dict[Key, int] = field(default_factory=dict)  # (city, sub_route_id) -> id
    stops_by_route: dict[Key, list[StopRow]] = field(default_factory=dict)
    stop_index: dict[Key, StopRow] = field(default_factory=dict)  # (city, stop_id) -> stop
    sources: dict[City, str] = field(default_factory=dict)
    loaded_at: datetime | None = None
    # Cities that could not be loaded, with the reason (e.g. the source published an error
    # page in place of GetStop). The other cities still work.
    failed: dict[City, str] = field(default_factory=dict)

    # -------------------------------------------------------------- building

    def add_city(
        self,
        city: City,
        routes: Sequence[dict[str, Any]],
        sub_routes: Sequence[dict[str, Any]],
        stops: Sequence[dict[str, Any]],
        source: str,
    ) -> None:
        """Add (or replace) one city from rows shaped like the static tables."""
        for key in [k for k in self.routes if k[0] == city]:
            del self.routes[key]
        for d in (self.sub_route_map, self.stops_by_route, self.stop_index):
            for key in [k for k in d if k[0] == city]:
                del d[key]

        subs_of: dict[int, list[int]] = defaultdict(list)
        for s in sub_routes:
            self.sub_route_map[(city, int(s["path_attribute_id"]))] = int(s["route_id"])
            subs_of[int(s["route_id"])].append(int(s["path_attribute_id"]))
        for r in routes:
            rid = int(r["id"])
            self.routes[(city, rid)] = RouteRow(
                city=city,
                route_id=rid,
                name_zh=str(r["name_zh"]),
                departure_zh=r.get("departure_zh"),
                destination_zh=r.get("destination_zh"),
                providers=tuple(r.get("providers") or ()),
                peak_headway=r.get("peak_headway"),
                off_peak_headway=r.get("off_peak_headway"),
                sub_route_ids=tuple(sorted(subs_of.get(rid, []))),
            )
        grouped: dict[int, list[StopRow]] = defaultdict(list)
        for s in stops:
            gb = s.get("go_back")
            row = StopRow(
                city=city,
                stop_id=int(s["id"]),
                route_id=int(s["route_id"]),
                go_back=None if gb is None else int(gb),
                seq_no=int(s["seq_no"]),
                name_zh=str(s["name_zh"]),
                lon=float(s["lon"]),
                lat=float(s["lat"]),
                pgp=None if s.get("pgp") is None else int(s["pgp"]),
            )
            grouped[row.route_id].append(row)
            self.stop_index[(city, row.stop_id)] = row
        for rid, rows in grouped.items():
            rows.sort(key=lambda x: (x.go_back if x.go_back is not None else 9, x.seq_no))
            self.stops_by_route[(city, rid)] = rows
        self.sources[city] = source
        self.loaded_at = datetime.now(UTC)

    def add_city_from_lake(self, lake_dir: Path, city: City) -> bool:
        paths = {
            n: latest_static_snapshot(lake_dir, n, city) for n in ("routes", "sub_routes", "stops")
        }
        if any(p is None for p in paths.values()):
            return False
        rows = {n: pq.read_table(p).to_pylist() for n, p in paths.items() if p is not None}
        day = paths["routes"].parent.name if paths["routes"] else "?"
        self.add_city(city, rows["routes"], rows["sub_routes"], rows["stops"], f"lake:{day}")
        return True

    def add_city_from_snapshots(
        self, routes: FeedSnapshot[RouteInfo], stops: FeedSnapshot[StopInfo]
    ) -> None:
        city = routes.city
        route_rows, sub_rows = collapse_routes(city, routes.records)
        stop_rows = [record_to_row(s) for s in stops.records]
        self.add_city(city, route_rows, sub_rows, stop_rows, "feed")

    # -------------------------------------------------------------- queries

    @property
    def cities(self) -> list[City]:
        return [c for c in City if c in self.sources]

    def route(self, city: City, route_id: int) -> RouteRow | None:
        return self.routes.get((city, route_id))

    def stops(self, city: City, route_id: int) -> list[StopRow]:
        return self.stops_by_route.get((city, route_id), [])

    def route_for_sub(self, city: City, sub_route_id: int) -> int | None:
        return self.sub_route_map.get((city, sub_route_id))


async def load_catalog(
    settings: Settings,
    cities: Sequence[City] | None = None,
    *,
    client: FeedClient | None = None,
    prefer_lake: bool = True,
) -> RouteCatalog:
    """Load cities from the lake where possible, otherwise from the live static feeds.

    A city whose live files cannot be downloaded or parsed is skipped and listed in
    ``catalog.failed``; the other cities are still loaded.
    """
    catalog = RouteCatalog()
    missing: list[City] = []
    for city in cities or settings.cities:
        if prefer_lake and catalog.add_city_from_lake(settings.lake_dir, city):
            continue
        missing.append(city)
    if missing:
        own = client is None
        c = client or FeedClient(settings)
        if own:
            await c.__aenter__()
        try:
            for city in missing:
                try:
                    routes = await c.fetch(city, FeedName.ROUTE, conditional=False)
                    stops = await c.fetch(city, FeedName.STOP, conditional=False)
                except FeedError as e:
                    catalog.failed[city] = str(e)
                    log.warning("%s route/stop data unavailable: %s", city.value, e)
                    continue
                assert routes is not None and stops is not None
                catalog.add_city_from_snapshots(routes, stops)
        finally:
            if own:
                await c.aclose()
    return catalog
