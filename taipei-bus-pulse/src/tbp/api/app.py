"""FastAPI application: live GeoJSON, routes/stops/ETA, headway statistics, the web map."""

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
from tbp.feeds.models import ETA_CODE_TEXT, EtaCode
from tbp.storage.lake import partition_dates

log = logging.getLogger(__name__)

LIVE_CACHE = "public, max-age=10"
STATIC_CACHE = "public, max-age=3600"
DEFAULT_WEB_DIR = Path(__file__).resolve().parents[3] / "web"


def _eta_text(code: EtaCode | None, seconds: int | None) -> str:
    if code is None:
        return "未知"
    if code is EtaCode.OK and seconds is not None:
        return "進站中" if seconds < 60 else f"{seconds // 60} 分"
    return ETA_CODE_TEXT.get(code, "未知")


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
        if not state.static.routes:
            state.load_static_from_lake()
        if settings.api_live_poll:
            state.start()
        yield
        await state.stop()

    app = FastAPI(
        title="taipei-bus-pulse API",
        version=__version__,
        description="臺北市公車即時位置、路線、預估到站與歷史班距。資料來源：臺北市政府公共運輸處"
        "（政府資料開放授權條款第 1 版）。",
        lifespan=lifespan,
    )
    app.state.live = state
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health(response: Response) -> dict[str, Any]:
        response.headers["Cache-Control"] = "no-store"
        now = state.now()
        age = (now - state.last_success).total_seconds() if state.last_success else None
        lake_dates = partition_dates(settings.lake_dir, "bus_positions")
        ok = age is not None and age < 3 * settings.poll_interval_s
        return {
            "status": "ok" if ok else ("disabled" if not settings.api_live_poll else "degraded"),
            "version": __version__,
            "live_poll": settings.api_live_poll,
            "last_success": state.last_success.isoformat() if state.last_success else None,
            "age_s": None if age is None else round(age, 1),
            "feed_update_time": state.buses.update_time.isoformat() if state.buses else None,
            "buses": len(state.buses.records) if state.buses else 0,
            "last_error": state.last_error,
            "static_source": state.static.source,
            "routes": len(state.static.routes),
            "lake_latest_date": lake_dates[-1].isoformat() if lake_dates else None,
        }

    @app.get("/live/buses.geojson")
    def live_buses(
        response: Response,
        route: Annotated[int | None, Query(description="Main route id (Route.Id)")] = None,
    ) -> dict[str, Any]:
        if state.buses is None:
            raise HTTPException(503, "live data not available yet")
        response.headers["Cache-Control"] = LIVE_CACHE
        return {
            "type": "FeatureCollection",
            "features": state.bus_features(route),
            "update_time": state.buses.update_time.isoformat(),
        }

    @app.get("/routes")
    def routes(response: Response) -> list[dict[str, Any]]:
        if not state.static.routes:
            raise HTTPException(503, "route data not loaded yet")
        response.headers["Cache-Control"] = STATIC_CACHE
        return [
            {
                "route_id": r.route_id,
                "name_zh": r.name_zh,
                "departure_zh": r.departure_zh,
                "destination_zh": r.destination_zh,
                "provider_name": r.provider_name,
                "peak_headway": r.peak_headway,
                "off_peak_headway": r.off_peak_headway,
                "sub_route_ids": r.sub_route_ids,
            }
            for r in sorted(state.static.routes.values(), key=lambda r: (r.name_zh, r.route_id))
        ]

    def _route_or_404(route_id: int) -> Any:
        route = state.static.routes.get(route_id)
        if route is None:
            raise HTTPException(404, f"unknown route_id {route_id}")
        return route

    @app.get("/routes/{route_id}/stops")
    def route_stops(route_id: int, response: Response) -> dict[str, Any]:
        route = _route_or_404(route_id)
        response.headers["Cache-Control"] = STATIC_CACHE
        groups: dict[str, list[dict[str, Any]]] = {"go": [], "back": []}
        for s in state.static.stops_by_route.get(route_id, []):
            key = "back" if s.go_back == 1 else "go"
            groups[key].append(
                {
                    "stop_id": s.stop_id,
                    "seq_no": s.seq_no,
                    "name_zh": s.name_zh,
                    "lon": s.lon,
                    "lat": s.lat,
                }
            )
        return {"route_id": route_id, "name_zh": route.name_zh, **groups}

    @app.get("/routes/{route_id}/eta")
    def route_eta(route_id: int, response: Response) -> dict[str, Any]:
        _route_or_404(route_id)
        if state.etas is None:
            raise HTTPException(503, "ETA data not available yet")
        response.headers["Cache-Control"] = LIVE_CACHE
        return {
            "route_id": route_id,
            "update_time": state.etas.update_time.isoformat(),
            "stops": [
                {
                    "stop_id": e.stop_id,
                    "go_back": None if e.go_back is None else int(e.go_back),
                    "eta_seconds": e.eta_seconds,
                    "eta_code": None if e.eta_code is None else int(e.eta_code),
                    "text": _eta_text(e.eta_code, e.eta_seconds),
                }
                for e in state.eta_by_route.get(route_id, [])
            ],
        }

    @app.get("/stats/headways")
    def headway_stats(
        route_id: int,
        response: Response,
        date_: Annotated[str | None, Query(alias="date")] = None,
    ) -> dict[str, Any]:
        root = settings.lake_dir / "derived" / "headways"
        days = partition_dates(settings.lake_dir / "derived", "headways")
        if not days:
            raise HTTPException(503, "headways have not been derived yet (run `tbp derive`)")
        try:
            day = date.fromisoformat(date_) if date_ else days[-1]
        except ValueError as e:
            raise HTTPException(422, "date must be YYYY-MM-DD") from e
        path = root / f"date={day.isoformat()}" / "data.parquet"
        if not path.exists():
            raise HTTPException(404, f"no headway data for {day}")
        con = duckdb.connect()
        try:
            rel = con.execute(
                """
                SELECT go_back, hour, count(*) AS n,
                       median(headway_s) AS median_headway_s,
                       any_value(scheduled_headway_s) AS scheduled_headway_s,
                       avg(CAST(is_bunching AS DOUBLE)) AS bunching_rate,
                       avg(CAST(is_gap AS DOUBLE)) AS gap_rate
                FROM read_parquet(?) WHERE route_id = ?
                GROUP BY ALL ORDER BY go_back, hour
                """,
                [str(path), route_id],
            )
            cols = [d[0] for d in rel.description]
            rows = [dict(zip(cols, r, strict=True)) for r in rel.fetchall()]
        finally:
            con.close()
        response.headers["Cache-Control"] = STATIC_CACHE
        return {"route_id": route_id, "date": day.isoformat(), "by_hour": rows}

    web_dir = settings.web_dir or DEFAULT_WEB_DIR
    if web_dir.is_dir():
        app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    else:
        log.info("web directory %s not found; the map is not served", web_dir)
    return app
