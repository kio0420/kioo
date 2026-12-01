"""Command line interface: ``tbp collect | sync-static | compact | derive | report | serve``."""

from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Annotated

import typer

from tbp.config import get_settings

app = typer.Typer(
    help="taipei-bus-pulse：臺北市公車動態收集與分析",
    no_args_is_help=True,
    add_completion=False,
)

log = logging.getLogger("tbp")


@app.callback()
def _main(
    verbose: Annotated[bool, typer.Option("--verbose", "-v", help="Debug logging")] = False,
) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)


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
    duration: Annotated[
        float | None, typer.Option(help="Stop after this many seconds (default: run forever)")
    ] = None,
) -> None:
    """Poll the dynamic feeds and write them to the Parquet lake."""
    from tbp.collector.runner import collect as run_collect

    asyncio.run(run_collect(get_settings(), duration))


@app.command("sync-static")
def sync_static() -> None:
    """Download routes and stops into DuckDB (and a dated lake snapshot)."""
    from tbp import static_sync

    asyncio.run(static_sync.run(get_settings()))


@app.command()
def compact(
    date_: Annotated[
        str | None,
        typer.Option("--date", help="Compact only this date (default: all days before today)"),
    ] = None,
    prune: Annotated[bool, typer.Option("--prune", help="Also delete old partitions")] = False,
) -> None:
    """Merge the collector's part files into one file per day."""
    from tbp.storage import lake

    settings = get_settings()
    day = _parse_date(date_)
    if day is not None:
        for table in lake.RAW_TABLES:
            n = lake.compact(settings.lake_dir, table, day)
            log.info("%s %s: %s", table, day, "nothing to do" if n is None else f"{n} rows")
    else:
        done = lake.compact_pending(settings.lake_dir)
        log.info("compacted %d partitions", len(done))
    if prune:
        lake.prune(settings.lake_dir, settings.retention_days)


@app.command()
def derive(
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

    day = _parse_date(date_) or _yesterday()
    steps = [s.strip() for s in only.split(",")] if only else None
    try:
        counts = run_all(get_settings(), day, steps)
    except ValueError as e:
        raise typer.BadParameter(str(e)) from e
    for name, n in counts.items():
        log.info("derived %s %s: %d rows", name, day, n)


@app.command()
def report(
    from_: Annotated[str, typer.Option("--from", help="First day YYYY-MM-DD")],
    to: Annotated[str, typer.Option("--to", help="Last day YYYY-MM-DD")],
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
    result = build_report(get_settings(), start, end, out, route=route)
    if not result.has_data:
        typer.echo(f"{start}～{end} 沒有可用的衍生資料；請先執行 collect 與 derive。", err=True)
        raise typer.Exit(2)
    typer.echo(f"report written to {out}")


@app.command()
def serve(
    host: Annotated[str, typer.Option(help="Bind address")] = "127.0.0.1",
    port: Annotated[int, typer.Option(help="Port")] = 8000,
) -> None:
    """Run the HTTP API and the live map (http://HOST:PORT/)."""
    import uvicorn

    from tbp.api.app import create_app

    uvicorn.run(create_app(get_settings()), host=host, port=port, log_level="info")


if __name__ == "__main__":  # pragma: no cover
    app()
