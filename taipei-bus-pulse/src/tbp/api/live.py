"""In-memory live state for the API: latest bus positions, ETAs and static route data."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedError
from tbp.feeds.models import (
    BusPosition,
    DutyStatus,
    EtaRecord,
    FeedName,
    FeedSnapshot,
    RouteInfo,
    StopInfo,
)
from tbp.storage.db import latest_static_snapshot

log = logging.getLogger(__name__)

MAX_BUS_AGE = timedelta(minutes=5)
STATIC_REFRESH = timedelta(hours=6)
STATIC_RETRY = timedelta(minutes=5)


@dataclass
class RouteSummary:
    route_id: int
    name_zh: str
    departure_zh: str | None
    destination_zh: str | None
    provider_name: str | None
    peak_headway: int | None
    off_peak_headway: int | None
    sub_route_ids: list[int] = field(default_factory=list)


@dataclass
class StopRow:
    stop_id: int
    route_id: int
    go_back: int | None
    seq_no: int
    name_zh: str
    lon: float
    lat: float


@dataclass
class StaticData:
    routes: dict[int, RouteSummary] = field(default_factory=dict)
    sub_route_map: dict[int, int] = field(default_factory=dict)
    stops_by_route: dict[int, list[StopRow]] = field(default_factory=dict)
    source: str = "none"
    loaded_at: datetime | None = None

    @classmethod
    def from_rows(
        cls, routes: list[dict[str, Any]], stops: list[dict[str, Any]], source: str
    ) -> StaticData:
        out = cls(source=source, loaded_at=datetime.now(UTC))
        for r in routes:
            rid = int(r["id"])
            if rid not in out.routes:
                out.routes[rid] = RouteSummary(
                    route_id=rid,
                    name_zh=r["name_zh"],
                    departure_zh=r.get("departure_zh"),
                    destination_zh=r.get("destination_zh"),
                    provider_name=r.get("provider_name"),
                    peak_headway=r.get("peak_headway"),
                    off_peak_headway=r.get("off_peak_headway"),
                )
            sub = int(r["path_attribute_id"])
            out.sub_route_map[sub] = rid
            if sub not in out.routes[rid].sub_route_ids:
                out.routes[rid].sub_route_ids.append(sub)
        grouped: dict[int, list[StopRow]] = defaultdict(list)
        for s in stops:
            gb = s.get("go_back")
            grouped[int(s["route_id"])].append(
                StopRow(
                    stop_id=int(s["id"]),
                    route_id=int(s["route_id"]),
                    go_back=None if gb is None else int(gb),
                    seq_no=int(s["seq_no"]),
                    name_zh=s["name_zh"],
                    lon=float(s["lon"]),
                    lat=float(s["lat"]),
                )
            )
        for rid, rows in grouped.items():
            rows.sort(key=lambda x: (x.go_back if x.go_back is not None else 9, x.seq_no))
            out.stops_by_route[rid] = rows
        return out

    @classmethod
    def from_lake(cls, lake_dir: Path) -> StaticData | None:
        rp = latest_static_snapshot(lake_dir, "routes")
        sp = latest_static_snapshot(lake_dir, "stops")
        if rp is None or sp is None:
            return None
        return cls.from_rows(
            pq.read_table(rp).to_pylist(), pq.read_table(sp).to_pylist(), f"lake:{rp.parent.name}"
        )

    @classmethod
    def from_snapshots(
        cls, routes: FeedSnapshot[RouteInfo], stops: FeedSnapshot[StopInfo]
    ) -> StaticData:
        def dump(m: Any) -> dict[str, Any]:
            return {k: (int(v) if hasattr(v, "value") else v) for k, v in m.model_dump().items()}

        return cls.from_rows(
            [dump(r) for r in routes.records], [dump(s) for s in stops.records], "feed"
        )


class LiveState:
    """Holds the newest feed snapshots; optionally polls them in the background."""

    def __init__(
        self,
        settings: Settings,
        *,
        client_factory: Callable[[], FeedClient] | None = None,
        now: Callable[[], datetime] | None = None,
    ) -> None:
        self.settings = settings
        self._client_factory = client_factory or (lambda: FeedClient(settings))
        self.now = now or (lambda: datetime.now(UTC))
        self.buses: FeedSnapshot[BusPosition] | None = None
        self.etas: FeedSnapshot[EtaRecord] | None = None
        self.eta_by_route: dict[int, list[EtaRecord]] = {}
        self.static = StaticData()
        self.last_success: datetime | None = None
        self.last_error: str | None = None
        self._task: asyncio.Task[None] | None = None

    # -------------------------------------------------------------- updates

    def set_snapshot(self, snap: FeedSnapshot[Any]) -> None:
        if snap.feed is FeedName.BUS_DATA:
            self.buses = snap
        elif snap.feed is FeedName.ESTIMATE_TIME:
            self.etas = snap
            grouped: dict[int, list[EtaRecord]] = defaultdict(list)
            for r in snap.records:
                grouped[r.route_id].append(r)
            self.eta_by_route = dict(grouped)
        else:
            raise ValueError(f"not a live feed: {snap.feed}")
        self.last_success = self.now()

    def load_static_from_lake(self) -> bool:
        data = StaticData.from_lake(self.settings.lake_dir)
        if data is None:
            return False
        self.static = data
        return True

    async def refresh_static(self, client: FeedClient) -> None:
        if self.load_static_from_lake():
            return
        routes = await client.fetch(FeedName.ROUTE, conditional=False)
        stops = await client.fetch(FeedName.STOP, conditional=False)
        if routes is not None and stops is not None:
            self.static = StaticData.from_snapshots(routes, stops)

    async def refresh_live(self, client: FeedClient) -> None:
        for feed in (FeedName.BUS_DATA, FeedName.ESTIMATE_TIME):
            try:
                snap = await client.fetch(feed)
            except FeedError as e:
                self.last_error = f"{self.now():%H:%M:%S} {e}"
                log.warning("live poll %s failed: %s", feed.value, e)
                continue
            if snap is not None:
                self.set_snapshot(snap)
            else:
                self.last_success = self.now()

    async def run_poller(self) -> None:
        interval = self.settings.poll_interval_s
        loop = asyncio.get_running_loop()
        async with self._client_factory() as client:
            next_static = loop.time()
            next_tick = loop.time()
            while True:
                if loop.time() >= next_static:
                    try:
                        await self.refresh_static(client)
                        next_static = loop.time() + STATIC_REFRESH.total_seconds()
                    except FeedError as e:
                        self.last_error = f"{self.now():%H:%M:%S} {e}"
                        log.warning("route/stop refresh failed: %s; retrying in 5 min", e)
                        next_static = loop.time() + STATIC_RETRY.total_seconds()
                    except Exception as e:
                        self.last_error = f"{self.now():%H:%M:%S} {e!r}"
                        log.exception("route/stop refresh failed")
                        next_static = loop.time() + STATIC_RETRY.total_seconds()
                try:
                    await self.refresh_live(client)
                except Exception as e:  # keep polling whatever happens
                    self.last_error = f"{self.now():%H:%M:%S} {e!r}"
                    log.exception("live poller error")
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

    def bus_features(self, route_id: int | None = None) -> list[dict[str, Any]]:
        if self.buses is None:
            return []
        now = self.now()
        feats: list[dict[str, Any]] = []
        for b in self.buses.records:
            if b.duty_status is DutyStatus.END:
                continue
            age = now - b.data_time
            if age > MAX_BUS_AGE:
                continue
            rid = self.static.sub_route_map.get(b.sub_route_id)
            if route_id is not None and rid != route_id:
                continue
            route = self.static.routes.get(rid) if rid is not None else None
            feats.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [b.lon, b.lat]},
                    "properties": {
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
