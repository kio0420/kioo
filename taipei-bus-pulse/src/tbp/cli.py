"""Command line interface.

``tbp collect | sync-static | compact | derive | report | serve | query``
Every command takes ``--city TPE`` / ``--city NTPC`` (repeatable); the default is all
configured cities (TBP_CITIES).
"""

from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Annotated

import typer

from tbp.config import Settings, get_settings
from tbp.feeds.models import City, parse_city

app = typer.Typer(
    help="taipei-bus-pulse：雙北（臺北市、新北市）公車動態收集、分析與查詢",
    no_args_is_help=True,
    add_completion=False,
)

log = logging.getLogger("tbp")

CityOption = Annotated[
    list[str] | None,
    typer.Option(
        "--city",
        "-c",
        help="TPE（臺北市）或 NTPC（新北市）；可重複；預設為全部設定的城市",
    ),
]


@app.callback()
def _main(
    verbose: Annotated[bool, typer.Option("--verbose", "-v", help="Debug logging")] = False,
) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("matplotlib").setLevel(logging.WARNING)


def _cities(values: list[str] | None, settings: Settings | None = None) -> list[City]:
    if not values:
        return list((settings or get_settings()).cities)
    out: list[City] = []
    for v in values:
        for part in v.split(","):
            if not part.strip():
                continue
            try:
                c = parse_city(part)
            except ValueError as e:
                raise typer.BadParameter(str(e), param_hint="--city") from e
            if c not in out:
                out.append(c)
    return out


def _yesterday() -> date:
    from tbp.feeds.models import TAIPEI

    return datetime.now(TAIPEI).date() - timedelta(days=1)


def _parse_date(value: str | None) -> date | None:
    if value is None:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError as e:
        raise typer.BadParameter(f"not a YYYY-MM-DD date: {value}") from e


@app.command()
def collect(
    city: CityOption = None,
    duration: Annotated[
        float | None, typer.Option(help="Stop after this many seconds (default: run forever)")
    ] = None,
) -> None:
    """Poll the dynamic feeds of each city and write them to the Parquet lake."""
    from tbp.collector.runner import collect as run_collect

    settings = get_settings()
    asyncio.run(run_collect(settings, duration, _cities(city, settings)))


@app.command("sync-static")
def sync_static(
    city: CityOption = None,
    force: Annotated[
        bool, typer.Option("--force", help="即使資料筆數驟減或為空也寫入（確認官方資料無誤時用）")
    ] = False,
) -> None:
    """Download routes and stops into DuckDB (and dated lake snapshots)."""
    from tbp import static_sync

    settings = get_settings()
    results = asyncio.run(static_sync.run(settings, _cities(city, settings), force=force))
    done = {r.city for r in results}
    failed = [c.value for c in _cities(city, settings) if c not in done]
    if failed:
        log.error("static sync failed for %s", ", ".join(failed))
        raise typer.Exit(1)


@app.command()
def compact(
    city: CityOption = None,
    date_: Annotated[
        str | None,
        typer.Option("--date", help="Compact only this date (default: all days before today)"),
    ] = None,
    prune: Annotated[bool, typer.Option("--prune", help="Also delete old partitions")] = False,
) -> None:
    """Merge the collector's part files into one file per city and day."""
    from tbp.storage import lake

    settings = get_settings()
    cities = _cities(city, settings)
    day = _parse_date(date_)
    if day is not None:
        for c in cities:
            for table in lake.RAW_TABLES:
                n = lake.compact(settings.lake_dir, table, c, day)
                log.info(
                    "%s %s %s: %s",
                    table,
                    c.value,
                    day,
                    "nothing to do" if n is None else f"{n} rows",
                )
    else:
        done = lake.compact_pending(settings.lake_dir, cities=cities)
        log.info("compacted %d partitions", len(done))
    if prune:
        lake.prune(settings.lake_dir, settings.retention_days, cities=cities)


@app.command()
def derive(
    city: CityOption = None,
    date_: Annotated[
        str | None, typer.Option("--date", help="Day to process (default: yesterday)")
    ] = None,
    only: Annotated[
        str | None,
        typer.Option(help="Comma separated subset: arrivals,headways,eta_accuracy,segments"),
    ] = None,
) -> None:
    """Build stop arrivals, headways, ETA accuracy and segment speeds for one day."""
    from tbp.derive import run_all

    settings = get_settings()
    day = _parse_date(date_) or _yesterday()
    steps = [s.strip() for s in only.split(",")] if only else None
    try:
        counts = run_all(settings, day, steps, _cities(city, settings))
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    for (c, name), n in counts.items():
        log.info("derived %s %s %s: %d rows", name, c.value, day, n)


@app.command()
def report(
    from_: Annotated[str, typer.Option("--from", help="First day YYYY-MM-DD")],
    to: Annotated[str, typer.Option("--to", help="Last day YYYY-MM-DD")],
    city: CityOption = None,
    route: Annotated[
        str | None, typer.Option(help="Limit to one route (route name such as 307, or Id)")
    ] = None,
    out: Annotated[Path, typer.Option(help="Output directory")] = Path("reports"),
) -> None:
    """Write research reports (Markdown, CSV, PNG) for a date range."""
    from tbp.analysis.reports import build_report

    start, end = _parse_date(from_), _parse_date(to)
    assert start is not None and end is not None
    if end < start:
        raise typer.BadParameter("--to is before --from")
    cities = _cities(city) if city else None
    result = build_report(get_settings(), start, end, out, route=route, cities=cities)
    if not result.has_data:
        typer.echo(f"{result.message}；請先執行 collect 與 derive。", err=True)
        raise typer.Exit(2)
    typer.echo(f"report written to {out}")


@app.command("export-stats")
def export_stats(
    from_: Annotated[str, typer.Option("--from", help="First day YYYY-MM-DD")],
    to: Annotated[str, typer.Option("--to", help="Last day YYYY-MM-DD")],
    city: CityOption = None,
    out: Annotated[Path, typer.Option(help="Output directory")] = Path("stats-data"),
    note: Annotated[
        str, typer.Option(help="Shown on the stats page, e.g. how the data was collected")
    ] = "",
    days: Annotated[str, typer.Option(help="all, weekday (Mon-Fri) or weekend (Sat-Sun)")] = "all",
) -> None:
    """Write the stats page's JSON files (web-beta/stats.html) for a date range."""
    from tbp.analysis.export import export_stats as run

    start, end = _parse_date(from_), _parse_date(to)
    assert start is not None and end is not None
    if end < start:
        raise typer.BadParameter("--to is before --from")
    cities = _cities(city) if city else None
    if days not in ("all", "weekday", "weekend"):
        raise typer.BadParameter("--days must be all, weekday or weekend")
    result = run(get_settings(), start, end, out, cities=cities, sample_note=note, days=days)
    if not result.has_data:
        typer.echo(f"{result.message}；請先執行 collect 與 derive。", err=True)
        raise typer.Exit(2)
    for f in result.files:
        typer.echo(f"{f} ({f.stat().st_size:,} bytes)")


@app.command("analyze-gamma")
def analyze_gamma(
    out: Annotated[Path, typer.Option(help="Output directory")] = Path("web-gamma/analysis"),
    note: Annotated[str, typer.Option(help="Shown on the analysis page")] = "",
) -> None:
    """Write the gamma analysis page's JSON files (web-gamma/analysis.html) from the lake."""
    from tbp.analysis.gamma import analyze

    try:
        files = analyze(get_settings(), out, note=note)
    except ValueError as e:
        typer.echo(f"{e}；請先執行 collect 與 derive。", err=True)
        raise typer.Exit(2) from e
    for f in files:
        typer.echo(f"{f} ({f.stat().st_size:,} bytes)")


@app.command("daily-summary")
def daily_summary(
    out: Annotated[Path, typer.Option(help="Archive folder (one folder per day)")] = Path(
        "daily-archive"
    ),
    note: Annotated[str, typer.Option(help="Where the data came from")] = "",
) -> None:
    """Add a small summary of each day in the lake that the archive folder lacks."""
    from tbp.analysis.daily import summarize

    try:
        days = summarize(get_settings(), out, note=note)
    except ValueError as e:
        typer.echo(f"{e}；請先執行 collect 與 derive。", err=True)
        raise typer.Exit(2) from e
    typer.echo(f"新增 {len(days)} 天：{', '.join(d.isoformat() for d in days) or '（無）'}")


@app.command()
def serve(
    city: CityOption = None,
    host: Annotated[str, typer.Option(help="Bind address")] = "127.0.0.1",
    port: Annotated[int, typer.Option(help="Port")] = 8000,
) -> None:
    """Run the HTTP API and the live map (http://HOST:PORT/)."""
    import uvicorn

    from tbp.api.app import create_app

    settings = get_settings()
    if city:
        settings = settings.model_copy(update={"cities": _cities(city, settings)})
    uvicorn.run(create_app(settings), host=host, port=port, log_level="info")


@app.command()
def query(
    q: Annotated[
        str | None, typer.Argument(help="路線名稱，例如 307、藍38、紅（部分名稱也可）")
    ] = None,
    city: CityOption = None,
    route_id: Annotated[
        int | None, typer.Option("--route-id", help="直接指定主路線 Id（搭配 --city）")
    ] = None,
    go_back: Annotated[
        int | None, typer.Option("--go-back", help="只顯示 0 去程 或 1 返程", min=0, max=1)
    ] = None,
    list_only: Annotated[bool, typer.Option("--list", help="只列出符合的路線")] = False,
) -> None:
    """Search routes in both cities and show live arrival estimates for one route."""
    from rich.console import Console
    from rich.markup import escape

    from tbp.catalog import load_catalog
    from tbp.query import RouteNotFoundError, fetch_route_eta, search_routes
    from tbp.render import print_matches, print_route_eta

    settings = get_settings()
    cities = _cities(city, settings)
    console = Console()
    # unknown-code warnings are for the collector's logs; keep the query output clean
    logging.getLogger("tbp.feeds").setLevel(logging.ERROR)
    if q is None and route_id is None:
        raise typer.BadParameter("give a route name, or --city and --route-id")

    async def run() -> int:
        catalog = await load_catalog(settings, cities)
        for c, why in catalog.failed.items():
            console.print(
                f"[yellow]{c.name_zh}的路線／站牌資料暫時無法取得，這次只查其他城市"
                f"（{escape(why)}）。執行過 `tbp sync-static` 的話會改用本機快照。[/]"
            )
        if catalog.failed and not catalog.cities:
            return 1
        target: tuple[City, int] | None = None
        if route_id is not None:
            hits = [c for c in cities if catalog.route(c, route_id)]
            if not hits:
                names = ", ".join(c.value for c in cities)
                console.print(f"[red]找不到路線 Id {route_id}[/]（城市：{names}）")
                return 1
            if len(hits) > 1:
                console.print("[yellow]兩個城市都有這個 Id，請加上 --city[/]")
                return 1
            target = (hits[0], route_id)
        else:
            assert q is not None
            matches = search_routes(q, cities, catalog=catalog)
            if not matches:
                console.print(f"[red]找不到符合「{escape(q)}」的路線[/]")
                return 1
            exact = [m for m in matches if m.rank == 0]
            if list_only or not (len(exact) == 1 or len(matches) == 1):
                print_matches(console, matches)
                return 0
            pick = exact[0] if exact else matches[0]
            target = (pick.city, pick.route_id)
            others = len(matches) - 1
            if others:
                console.print(
                    f"[dim]另有 {others} 條名稱相近的路線，"
                    f"用 `tbp query {escape(q)} --list` 查看[/]"
                )
        try:
            eta = await fetch_route_eta(settings, target[0], target[1], catalog=catalog)
        except RouteNotFoundError as e:
            console.print(f"[red]{escape(str(e))}[/]")
            return 1
        print_route_eta(console, eta, go_back)
        return 0

    code = asyncio.run(run())
    if code:
        raise typer.Exit(code)


if __name__ == "__main__":  # pragma: no cover
    app()
