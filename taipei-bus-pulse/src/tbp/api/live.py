"""In-memory live state for the API: latest feed snapshots per city plus the route catalog."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from tbp.catalog import RouteCatalog
from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedError
from tbp.feeds.models import City, DutyStatus, FeedName, FeedSnapshot
from tbp.query import LiveSnapshots

log = logging.getLogger(__name__)

MAX_BUS_AGE = timedelta(minutes=5)
STATIC_REFRESH = timedelta(hours=6)
STATIC_RETRY = timedelta(minutes=5)
LIVE_FEEDS: tuple[FeedName, ...] = (FeedName.BUS_DATA, FeedName.ESTIMATE_TIME, FeedName.BUS_EVENT)


class LiveState:
    """Holds the newest snapshots of every city; optionally polls them in the background.

    Each city is refreshed independently, so one city being down never blocks the other.
    """

    def __init__(
        self,
        settings: Settings,
        *,
        client_factory: Callable[[], FeedClient] | None = None,
        now: Callable[[], datetime] | None = None,
    ) -> None:
        self.settings = settings
        self.cities: tuple[City, ...] = tuple(settings.cities)
        self._client_factory = client_factory or (lambda: FeedClient(settings))
        self.now = now or (lambda: datetime.now(UTC))
        self.snapshots: dict[City, LiveSnapshots] = {c: {} for c in self.cities}
        self.catalog = RouteCatalog()
        self.last_success: dict[City, datetime] = {}
        self.last_error: dict[City, str] = {}
        self._task: asyncio.Task[None] | None = None

    # -------------------------------------------------------------- updates

    def set_snapshot(self, snap: FeedSnapshot[Any]) -> None:
        if snap.feed not in LIVE_FEEDS:
            raise ValueError(f"not a live feed: {snap.feed}")
        self.snapshots.setdefault(snap.city, {})[snap.feed] = snap
        self.last_success[snap.city] = self.now()

    def snapshot(self, city: City, feed: FeedName) -> FeedSnapshot[Any] | None:
        return self.snapshots.get(city, {}).get(feed)

    def load_static_from_lake(self) -> bool:
        ok = True
        for city in self.cities:
            ok &= self.catalog.add_city_from_lake(self.settings.lake_dir, city)
        return ok

    def _public_error(self, where: str, e: BaseException) -> str:
        """Short status for the public /health endpoint.

        Only the time, the failing step and the exception type: messages can carry internal
        hosts, proxy addresses or file paths, so the full text goes to the log only.
        """
        return f"{self.now():%H:%M:%S} {where}: {type(e).__name__}"

    async def refresh_static(self, client: FeedClient, cities: Sequence[City]) -> None:
        """Reload routes/stops: the latest lake snapshot, else GetRoute/GetStop live."""
        for city in cities:
            if self.catalog.add_city_from_lake(self.settings.lake_dir, city):
                continue
            routes = await client.fetch(city, FeedName.ROUTE, conditional=False)
            stops = await client.fetch(city, FeedName.STOP, conditional=False)
            if routes is not None and stops is not None:
                self.catalog.add_city_from_snapshots(routes, stops)

    async def refresh_city(self, client: FeedClient, city: City) -> None:
        for feed in LIVE_FEEDS:
            try:
                snap = await client.fetch(city, feed)
            except FeedError as e:
                self.last_error[city] = self._public_error(feed.value, e)
                log.warning("live poll %s %s failed: %s", city.value, feed.value, e)
                continue
            if snap is not None:
                self.set_snapshot(snap)
            else:
                self.last_success[city] = self.now()

    async def run_poller(self) -> None:
        interval = self.settings.poll_interval_s
        loop = asyncio.get_running_loop()
        async with self._client_factory() as client:
            next_static: dict[City, float] = {c: loop.time() for c in self.cities}
            next_tick = loop.time()
            while True:
                due = [c for c in self.cities if loop.time() >= next_static[c]]
                for city in due:
                    try:
                        await self.refresh_static(client, [city])
                        next_static[city] = loop.time() + STATIC_REFRESH.total_seconds()
                    except Exception as e:
                        self.last_error[city] = self._public_error("route/stop refresh", e)
                        log.warning("route/stop refresh %s failed: %s; retry in 5 min", city, e)
                        next_static[city] = loop.time() + STATIC_RETRY.total_seconds()
                results = await asyncio.gather(
                    *(self.refresh_city(client, c) for c in self.cities), return_exceptions=True
                )
                for city, res in zip(self.cities, results, strict=True):
                    if isinstance(res, BaseException):
                        self.last_error[city] = self._public_error("poller", res)
                        log.error("live poller %s error: %r", city.value, res)
                next_tick += interval
                await asyncio.sleep(max(0.0, next_tick - loop.time()))

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self.run_poller(), name="tbp-live-poller")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    # -------------------------------------------------------------- queries

    def bus_features(
        self, cities: Sequence[City] | None = None, route_id: int | None = None
    ) -> list[dict[str, Any]]:
        now = self.now()
        feats: list[dict[str, Any]] = []
        for city in cities or self.cities:
            snap = self.snapshot(city, FeedName.BUS_DATA)
            if snap is None:
                continue
            for b in snap.records:
                if b.duty_status is DutyStatus.END:
                    continue
                age = now - b.data_time
                if age > MAX_BUS_AGE:
                    continue
                rid = self.catalog.route_for_sub(city, b.sub_route_id)
                if route_id is not None and rid != route_id:
                    continue
                route = self.catalog.route(city, rid) if rid is not None else None
                feats.append(
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [b.lon, b.lat]},
                        "properties": {
                            "city": city.value,
                            "city_zh": city.name_zh,
                            "bus_id": b.bus_id,
                            "route_id": rid,
                            "route_name": route.name_zh if route else None,
                            "sub_route_id": b.sub_route_id,
                            "go_back": None if b.go_back is None else int(b.go_back),
                            "speed_kmh": b.speed_kmh,
                            "azimuth": b.azimuth,
                            "bus_status": None if b.bus_status is None else int(b.bus_status),
                            "data_time": b.data_time.isoformat(),
                            "age_s": max(0, int(age.total_seconds())),
                        },
                    }
                )
        return feats
