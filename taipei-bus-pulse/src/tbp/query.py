"""Cross-city route search and live per-route arrival estimates.

- :func:`search_routes` searches every city at once: route names never repeat across the two
  cities, and a jointly operated route (e.g. 307) appears in only one city's feed.
- :func:`route_eta` combines a city's EstimateTime, BusData and BusEvent snapshots for one
  route. :func:`fetch_route_eta` fetches those live (or takes them from the API's cache), so
  queries do not need the collector.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from tbp.catalog import RouteCatalog, RouteRow
from tbp.config import Settings
from tbp.feeds.client import FeedClient
from tbp.feeds.models import (
    ETA_CODE_TEXT,
    BusEvent,
    BusPosition,
    CarOnStop,
    City,
    EtaCode,
    EtaRecord,
    FeedName,
    FeedSnapshot,
)

MAX_BUS_AGE = timedelta(minutes=5)

PGP_TEXT: dict[int, str] = {-1: "只能下車", 0: "可上下車", 1: "只能上車"}

# ---------------------------------------------------------------------------- search


def normalize(text: str) -> str:
    """Normalise for matching: full-width -> half-width, no whitespace, 台 == 臺, lowercase."""
    s = unicodedata.normalize("NFKC", text)
    s = re.sub(r"\s+", "", s)
    return s.replace("台", "臺").lower()


@dataclass(frozen=True)
class RouteMatch:
    city: City
    route_id: int
    name_zh: str
    departure_zh: str | None
    destination_zh: str | None
    providers: tuple[str, ...]
    rank: int  # 0 exact, 1 prefix, 2 contains

    @property
    def city_zh(self) -> str:
        return self.city.name_zh

    def as_dict(self) -> dict[str, Any]:
        return {
            "city": self.city.value,
            "city_zh": self.city.name_zh,
            "route_id": self.route_id,
            "name_zh": self.name_zh,
            "departure_zh": self.departure_zh,
            "destination_zh": self.destination_zh,
            "providers": list(self.providers),
            "rank": self.rank,
        }


def _natural_key(s: str) -> list[Any]:
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", s)]


def _match(route: RouteRow, rank: int) -> RouteMatch:
    return RouteMatch(
        city=route.city,
        route_id=route.route_id,
        name_zh=route.name_zh,
        departure_zh=route.departure_zh,
        destination_zh=route.destination_zh,
        providers=route.providers,
        rank=rank,
    )


def search_routes(
    q: str,
    cities: Sequence[City] | None = None,
    *,
    catalog: RouteCatalog,
    limit: int | None = None,
) -> list[RouteMatch]:
    """Search route names in all (or the given) cities.

    Order: exact match, then prefix match, then substring match; within a group shorter
    names first, then natural order of the name, then city (TPE before NTPC), then id.
    An empty query returns every route in that order.
    """
    nq = normalize(q)
    wanted = set(cities) if cities else None
    city_order = {c: i for i, c in enumerate(City)}
    found: list[RouteMatch] = []
    for route in catalog.routes.values():
        if wanted is not None and route.city not in wanted:
            continue
        name = normalize(route.name_zh)
        if not nq:
            rank = 2
        elif name == nq:
            rank = 0
        elif name.startswith(nq):
            rank = 1
        elif nq in name:
            rank = 2
        else:
            continue
        found.append(_match(route, rank))
    found.sort(
        key=lambda m: (
            m.rank,
            len(normalize(m.name_zh)),
            _natural_key(normalize(m.name_zh)),
            city_order[m.city],
            m.route_id,
        )
    )
    return found[:limit] if limit else found


# ---------------------------------------------------------------------------- ETA


@dataclass(frozen=True)
class StopEta:
    stop_id: int
    go_back: int | None
    seq_no: int
    name_zh: str
    lon: float
    lat: float
    eta_seconds: int | None
    eta_code: int | None
    minutes: int | None
    text: str
    pgp: int | None
    pgp_text: str


@dataclass(frozen=True)
class RouteBus:
    bus_id: str
    car_id: int
    sub_route_id: int
    go_back: int | None
    lon: float
    lat: float
    speed_kmh: float | None
    bus_status: int | None
    data_time: datetime
    last_stop_id: int | None
    last_stop_name: str | None
    last_event: str | None  # 進站 / 離站
    last_event_time: datetime | None


@dataclass(frozen=True)
class RouteEta:
    city: City
    route_id: int
    name_zh: str
    departure_zh: str | None
    destination_zh: str | None
    providers: tuple[str, ...]
    update_time: datetime | None
    stops: list[StopEta] = field(default_factory=list)
    buses: list[RouteBus] = field(default_factory=list)

    def direction(self, go_back: int) -> list[StopEta]:
        """Stops of one direction (0 去程, 1 返程)."""
        return [s for s in self.stops if (s.go_back == 1) == (go_back == 1)]


def eta_text(code: EtaCode | int | None, seconds: int | None) -> str:
    """Seconds -> "N 分" / "進站中"; status codes -> Chinese text."""
    if code is None and seconds is None:
        return "無資料"
    if code in (None, EtaCode.OK, 0) and seconds is not None:
        return "進站中" if seconds < 60 else f"{seconds // 60} 分"
    try:
        return ETA_CODE_TEXT.get(EtaCode(int(code)), "未知") if code is not None else "未知"
    except ValueError:
        return "未知"


class RouteNotFoundError(LookupError):
    pass


def route_eta(
    city: City,
    route_id: int,
    *,
    catalog: RouteCatalog,
    etas: FeedSnapshot[EtaRecord] | None,
    buses: FeedSnapshot[BusPosition] | None = None,
    events: FeedSnapshot[BusEvent] | None = None,
    now: datetime | None = None,
) -> RouteEta:
    """Per-stop ETA (sorted by direction then sequence) and the buses now on the route."""
    route = catalog.route(city, route_id)
    if route is None:
        raise RouteNotFoundError(f"{city.value} route {route_id} not found")
    for snap in (etas, buses, events):
        if snap is not None and snap.city != city:
            raise ValueError(f"{snap.feed.value} snapshot is {snap.city.value}, not {city.value}")

    by_stop: dict[int, EtaRecord] = {}
    if etas is not None:
        for rec in etas.records:
            if rec.route_id == route_id:
                by_stop[rec.stop_id] = rec
    stops: list[StopEta] = []
    for s in catalog.stops(city, route_id):  # already sorted by go_back, seq_no
        e = by_stop.get(s.stop_id)
        code = None if e is None or e.eta_code is None else int(e.eta_code)
        seconds = None if e is None else e.eta_seconds
        stops.append(
            StopEta(
                stop_id=s.stop_id,
                go_back=s.go_back,
                seq_no=s.seq_no,
                name_zh=s.name_zh,
                lon=s.lon,
                lat=s.lat,
                eta_seconds=seconds,
                eta_code=code,
                minutes=None if seconds is None else seconds // 60,
                text=eta_text(code, seconds) if e is not None else "無資料",
                pgp=s.pgp,
                pgp_text=PGP_TEXT.get(s.pgp, "") if s.pgp is not None else "",
            )
        )

    last_event: dict[int, BusEvent] = {}
    if events is not None:
        for ev in events.records:
            if catalog.route_for_sub(city, ev.sub_route_id) != route_id:
                continue
            prev = last_event.get(ev.car_id)
            if prev is None or ev.data_time > prev.data_time:
                last_event[ev.car_id] = ev
    now = now or datetime.now(UTC)
    on_route: list[RouteBus] = []
    if buses is not None:
        for b in buses.records:
            if catalog.route_for_sub(city, b.sub_route_id) != route_id:
                continue
            if now - b.data_time > MAX_BUS_AGE:
                continue
            last = last_event.get(b.car_id)
            stop = catalog.stop_index.get((city, last.stop_id)) if last else None
            on_route.append(
                RouteBus(
                    bus_id=b.bus_id,
                    car_id=b.car_id,
                    sub_route_id=b.sub_route_id,
                    go_back=None if b.go_back is None else int(b.go_back),
                    lon=b.lon,
                    lat=b.lat,
                    speed_kmh=b.speed_kmh,
                    bus_status=None if b.bus_status is None else int(b.bus_status),
                    data_time=b.data_time,
                    last_stop_id=last.stop_id if last else None,
                    last_stop_name=stop.name_zh if stop else None,
                    last_event=(
                        None
                        if last is None or last.car_on_stop is None
                        else ("進站" if last.car_on_stop is CarOnStop.ARRIVE else "離站")
                    ),
                    last_event_time=last.data_time if last else None,
                )
            )
    on_route.sort(key=lambda x: (x.go_back if x.go_back is not None else 9, x.bus_id))
    return RouteEta(
        city=city,
        route_id=route_id,
        name_zh=route.name_zh,
        departure_zh=route.departure_zh,
        destination_zh=route.destination_zh,
        providers=route.providers,
        update_time=etas.update_time if etas else None,
        stops=stops,
        buses=on_route,
    )


LiveSnapshots = dict[FeedName, FeedSnapshot[Any]]


async def fetch_live(
    settings: Settings, city: City, *, client: FeedClient | None = None
) -> LiveSnapshots:
    """Fetch a city's EstimateTime, BusData and BusEvent now (unconditional GET)."""
    own = client is None
    c = client or FeedClient(settings)
    if own:
        await c.__aenter__()
    try:
        out: LiveSnapshots = {}
        for feed in (FeedName.ESTIMATE_TIME, FeedName.BUS_DATA, FeedName.BUS_EVENT):
            snap = await c.fetch(city, feed, conditional=False)
            if snap is not None:
                out[feed] = snap
        return out
    finally:
        if own:
            await c.aclose()


async def fetch_route_eta(
    settings: Settings,
    city: City,
    route_id: int,
    *,
    catalog: RouteCatalog,
    cached: LiveSnapshots | None = None,
    client: FeedClient | None = None,
) -> RouteEta:
    """Live ETA for one route; uses ``cached`` snapshots (e.g. the API's) when complete."""
    live = cached if cached and FeedName.ESTIMATE_TIME in cached else None
    if live is None:
        live = await fetch_live(settings, city, client=client)
    return route_eta(
        city,
        route_id,
        catalog=catalog,
        etas=live.get(FeedName.ESTIMATE_TIME),
        buses=live.get(FeedName.BUS_DATA),
        events=live.get(FeedName.BUS_EVENT),
    )
