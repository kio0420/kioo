"""FastAPI application: live GeoJSON, route search/stops/ETA, headway statistics, the web map.

Routes are identified by ``(city, route_id)``: ``/routes/{city}/{route_id}/...``.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Annotated, Any

import duckdb
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from tbp import __version__
from tbp.api.live import LiveState
from tbp.config import Settings, get_settings
from tbp.feeds.client import FeedClient
from tbp.feeds.models import City, FeedName, parse_city
from tbp.query import RouteNotFoundError, route_eta, search_routes
from tbp.storage.lake import partition_dates, partitions

log = logging.getLogger(__name__)

LIVE_CACHE = "public, max-age=10"
STATIC_CACHE = "public, max-age=3600"
DEFAULT_WEB_DIR = Path(__file__).resolve().parents[3] / "web"


def create_app(
    settings: Settings | None = None,
    *,
    live: LiveState | None = None,
    client_factory: Callable[[], FeedClient] | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    state = live or LiveState(settings, client_factory=client_factory)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if not state.catalog.routes:
            state.load_static_from_lake()
        if settings.api_live_poll:
            state.start()
        yield
        await state.stop()

    app = FastAPI(
        title="taipei-bus-pulse API",
        version=__version__,
        description="雙北（臺北市、新北市）公車即時位置、路線搜尋、預估到站與歷史班距。"
        "資料來源：臺北市公共運輸處（臺北市、新北市公車動態資訊），政府資料開放授權條款第 1 版。",
        lifespan=lifespan,
    )
    app.state.live = state
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    def _city(value: str) -> City:
        try:
            city = parse_city(value)
        except ValueError as e:
            raise HTTPException(404, str(e)) from e
        if city not in state.cities:
            raise HTTPException(404, f"city {city.value} is not served by this API")
        return city

    def _cities(value: str | None) -> list[City]:
        """Parse ``?city=TPE,NTPC``: de-duplicated and limited to the cities this API serves.

        Without de-duplication ``?city=TPE,TPE,...`` would multiply the response size.
        """
        if not value:
            return list(state.cities)
        parts = [v for v in value.split(",") if v.strip()]
        if len(parts) > 2 * len(City):
            raise HTTPException(422, "too many cities")
        out: list[City] = []
        for v in parts:
            try:
                city = parse_city(v)
            except ValueError as e:
                raise HTTPException(422, str(e)) from e
            if city not in state.cities:
                raise HTTPException(422, f"city {city.value} is not served by this API")
            if city not in out:
                out.append(city)
        return out

    @app.get("/health")
    def health(response: Response) -> dict[str, Any]:
        response.headers["Cache-Control"] = "no-store"
        now = state.now()
        per_city: dict[str, Any] = {}
        all_ok = True
        for city in state.cities:
            last = state.last_success.get(city)
            age = (now - last).total_seconds() if last else None
            ok = age is not None and age < 3 * settings.poll_interval_s
            all_ok &= ok
            buses = state.snapshot(city, FeedName.BUS_DATA)
            lake_days = partition_dates(settings.lake_dir, "bus_positions", city)
            per_city[city.value] = {
                "name_zh": city.name_zh,
                "status": "ok" if ok else "degraded",
                "last_success": last.isoformat() if last else None,
                "age_s": None if age is None else round(age, 1),
                "feed_update_time": buses.update_time.isoformat() if buses else None,
                "buses": len(buses.records) if buses else 0,
                "last_error": state.last_error.get(city),
                "static_source": state.catalog.sources.get(city),
                "routes": sum(1 for c, _ in state.catalog.routes if c == city),
                "lake_latest_date": lake_days[-1].isoformat() if lake_days else None,
            }
        return {
            "status": "ok"
            if all_ok
            else ("disabled" if not settings.api_live_poll else "degraded"),
            "version": __version__,
            "live_poll": settings.api_live_poll,
            "buses": sum(c["buses"] for c in per_city.values()),
            "routes": len(state.catalog.routes),
            "cities": per_city,
        }

    @app.get("/live/buses.geojson")
    def live_buses(
        response: Response,
        city: Annotated[
            str | None, Query(description="TPE, NTPC or both (comma separated)")
        ] = None,
        route: Annotated[int | None, Query(description="Main route id (Route.Id)")] = None,
    ) -> dict[str, Any]:
        cities = _cities(city)
        snaps = [state.snapshot(c, FeedName.BUS_DATA) for c in cities]
        if all(s is None for s in snaps):
            raise HTTPException(503, "live data not available yet")
        response.headers["Cache-Control"] = LIVE_CACHE
        updates = {
            c.value: s.update_time.isoformat() for c, s in zip(cities, snaps, strict=True) if s
        }
        return {
            "type": "FeatureCollection",
            "features": state.bus_features(cities, route),
            "update_time": max(updates.values()) if updates else None,
            "update_times": updates,
        }

    @app.get("/routes")
    def routes(
        response: Response,
        q: Annotated[str, Query(description="Route name (exact > prefix > contains)")] = "",
        city: Annotated[str | None, Query(description="TPE, NTPC or both")] = None,
        limit: Annotated[int | None, Query(ge=1, le=2000)] = None,
    ) -> list[dict[str, Any]]:
        if not state.catalog.routes:
            raise HTTPException(503, "route data not loaded yet")
        response.headers["Cache-Control"] = STATIC_CACHE
        out = []
        for m in search_routes(q, _cities(city), catalog=state.catalog, limit=limit):
            d = m.as_dict()
            route = state.catalog.route(m.city, m.route_id)
            if route is not None:
                d.update(
                    peak_headway=route.peak_headway,
                    off_peak_headway=route.off_peak_headway,
                    sub_route_ids=list(route.sub_route_ids),
                )
            out.append(d)
        return out

    def _moved(route_id: int, what: str) -> None:
        raise HTTPException(
            404,
            f"this path moved: use /routes/{{city}}/{route_id}/{what} with city TPE or NTPC "
            f"(e.g. /routes/TPE/{route_id}/{what}); find the city with /routes?q=<name>",
        )

    @app.get("/routes/{route_id}/stops", include_in_schema=False)
    def old_stops(route_id: int) -> None:
        _moved(route_id, "stops")

    @app.get("/routes/{route_id}/eta", include_in_schema=False)
    def old_eta(route_id: int) -> None:
        _moved(route_id, "eta")

    @app.get("/routes/{city}/{route_id}/stops")
    def route_stops(city: str, route_id: int, response: Response) -> dict[str, Any]:
        c = _city(city)
        route = state.catalog.route(c, route_id)
        if route is None:
            raise HTTPException(404, f"unknown route {c.value}/{route_id}")
        response.headers["Cache-Control"] = STATIC_CACHE
        groups: dict[str, list[dict[str, Any]]] = {"go": [], "back": []}
        for s in state.catalog.stops(c, route_id):
            groups["back" if s.go_back == 1 else "go"].append(
                {
                    "stop_id": s.stop_id,
                    "seq_no": s.seq_no,
                    "name_zh": s.name_zh,
                    "lon": s.lon,
                    "lat": s.lat,
                    "pgp": s.pgp,
                }
            )
        return {
            "city": c.value,
            "city_zh": c.name_zh,
            "route_id": route_id,
            "name_zh": route.name_zh,
            **groups,
        }

    @app.get("/routes/{city}/{route_id}/eta")
    def route_eta_endpoint(city: str, route_id: int, response: Response) -> dict[str, Any]:
        c = _city(city)
        etas = state.snapshot(c, FeedName.ESTIMATE_TIME)
        if state.catalog.route(c, route_id) is None:
            raise HTTPException(404, f"unknown route {c.value}/{route_id}")
        if etas is None:
            raise HTTPException(503, "ETA data not available yet")
        try:
            eta = route_eta(
                c,
                route_id,
                catalog=state.catalog,
                etas=etas,
                buses=state.snapshot(c, FeedName.BUS_DATA),
                events=state.snapshot(c, FeedName.BUS_EVENT),
                now=state.now(),
            )
        except RouteNotFoundError as e:
            raise HTTPException(404, str(e)) from e
        response.headers["Cache-Control"] = LIVE_CACHE
        return {
            "city": c.value,
            "route_id": route_id,
            "name_zh": eta.name_zh,
            "update_time": eta.update_time.isoformat() if eta.update_time else None,
            "stops": [
                {
                    "stop_id": s.stop_id,
                    "go_back": s.go_back,
                    "seq_no": s.seq_no,
                    "name_zh": s.name_zh,
                    "eta_seconds": s.eta_seconds,
                    "eta_code": s.eta_code,
                    "minutes": s.minutes,
                    "text": s.text,
                    "pgp": s.pgp,
                }
                for s in eta.stops
            ],
            "buses": [
                {
                    "bus_id": b.bus_id,
                    "go_back": b.go_back,
                    "lon": b.lon,
                    "lat": b.lat,
                    "speed_kmh": b.speed_kmh,
                    "data_time": b.data_time.isoformat(),
                    "last_stop_name": b.last_stop_name,
                    "last_event": b.last_event,
                }
                for b in eta.buses
            ],
        }

    @app.get("/stats/headways")
    def headway_stats(
        route_id: int,
        response: Response,
        city: Annotated[str | None, Query(description="TPE or NTPC")] = None,
        date_: Annotated[str | None, Query(alias="date")] = None,
    ) -> dict[str, Any]:
        derived = settings.lake_dir / "derived"
        if city:
            c = _city(city)
        else:
            hits = [x for x in state.cities if state.catalog.route(x, route_id)]
            if len(hits) != 1:
                raise HTTPException(422, "add ?city=TPE or ?city=NTPC")
            c = hits[0]
        days = [d for x, d in partitions(derived, "headways") if x == c]
        if not days:
            raise HTTPException(
                503, f"headways have not been derived for {c.value} (run `tbp derive`)"
            )
        try:
            day = date.fromisoformat(date_) if date_ else days[-1]
        except ValueError as e:
            raise HTTPException(422, "date must be YYYY-MM-DD") from e
        path = derived / "headways" / f"city={c.value}" / f"date={day.isoformat()}" / "data.parquet"
        if not path.exists():
            raise HTTPException(404, f"no headway data for {c.value} {day}")
        con = duckdb.connect()
        try:
            rel = con.execute(
                """
                SELECT go_back, hour, count(*) AS n,
                       median(headway_s) AS median_headway_s,
                       any_value(scheduled_headway_s) AS scheduled_headway_s,
                       avg(CAST(is_bunching AS DOUBLE)) AS bunching_rate,
                       avg(CAST(is_gap AS DOUBLE)) AS gap_rate
                FROM read_parquet(?, hive_partitioning = false)
                WHERE city = ? AND route_id = ?
                GROUP BY ALL ORDER BY go_back, hour
                """,
                [str(path), c.value, route_id],
            )
            cols = [d[0] for d in rel.description]
            rows = [dict(zip(cols, r, strict=True)) for r in rel.fetchall()]
        finally:
            con.close()
        response.headers["Cache-Control"] = STATIC_CACHE
        return {"city": c.value, "route_id": route_id, "date": day.isoformat(), "by_hour": rows}

    web_dir = settings.web_dir or DEFAULT_WEB_DIR
    if web_dir.is_dir():
        app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    else:
        log.info("web directory %s not found; the map is not served", web_dir)
    return app
