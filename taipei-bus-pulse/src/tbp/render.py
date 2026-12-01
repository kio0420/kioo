"""Terminal rendering for ``tbp query`` (rich tables).

Route, stop, operator and bus names come from the feeds: they are always passed through
``rich.markup.escape`` so a ``[`` in the data is shown as text, never parsed as markup.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime

from rich.console import Console
from rich.markup import escape
from rich.table import Table

from tbp.feeds.models import TAIPEI
from tbp.query import RouteEta, RouteMatch

DIRECTION = {0: "去程", 1: "返程"}


def _hhmmss(dt: datetime | None) -> str:
    return "–" if dt is None else dt.astimezone(TAIPEI).strftime("%H:%M:%S")


def print_matches(console: Console, matches: Sequence[RouteMatch]) -> None:
    table = Table(title=f"符合的路線（{len(matches)} 條）", title_justify="left")
    table.add_column("城市")
    table.add_column("路線", style="bold")
    table.add_column("起訖站")
    table.add_column("業者")
    table.add_column("查詢指令", style="dim")
    for m in matches:
        od = " – ".join(x for x in (m.departure_zh, m.destination_zh) if x)
        table.add_row(
            m.city_zh,
            escape(m.name_zh),
            escape(od),
            escape("、".join(m.providers)),
            f"tbp query --city {m.city.value} --route-id {m.route_id}",
        )
    console.print(table)


def _eta_style(code: int | None, seconds: int | None) -> str:
    if code == 0 and seconds is not None:
        return "bold red" if seconds < 180 else "bold cyan"
    return "dim"


def print_route_eta(console: Console, eta: RouteEta, go_back: int | None = None) -> None:
    od = " – ".join(x for x in (eta.departure_zh, eta.destination_zh) if x)
    console.print(
        f"[bold]{escape(eta.name_zh)}[/]  {eta.city.name_zh}  {escape(od)}  "
        f"[dim]業者：{escape('、'.join(eta.providers)) or '–'}｜Id {eta.route_id}｜"
        f"資料時間 {_hhmmss(eta.update_time)}[/]"
    )
    directions = [go_back] if go_back is not None else [0, 1]
    for gb in directions:
        stops = eta.direction(gb)
        if not stops:
            continue
        dest = stops[-1].name_zh
        table = Table(title=f"{DIRECTION[gb]}（往 {escape(dest)}）", title_justify="left")
        table.add_column("站序", justify="right")
        table.add_column("站名")
        table.add_column("預估到站", justify="right")
        table.add_column("上下車", style="dim")
        for s in stops:
            table.add_row(
                str(s.seq_no),
                escape(s.name_zh),
                f"[{_eta_style(s.eta_code, s.eta_seconds)}]{escape(s.text)}[/]",
                s.pgp_text,
            )
        console.print(table)

    buses = [b for b in eta.buses if go_back is None or b.go_back == go_back]
    table = Table(title=f"目前在線上的車（{len(buses)} 輛）", title_justify="left")
    table.add_column("車牌", style="bold")
    table.add_column("方向")
    table.add_column("最近一站")
    table.add_column("速度", justify="right")
    table.add_column("位置")
    table.add_column("資料時間")
    now = datetime.now(UTC)
    for b in buses:
        last = (
            f"{b.last_stop_name}（{b.last_event}）"
            if b.last_stop_name and b.last_event
            else (b.last_stop_name or "–")
        )
        ago = int((now - b.data_time).total_seconds())
        table.add_row(
            escape(b.bus_id),
            DIRECTION.get(b.go_back, "–") if b.go_back is not None else "–",
            escape(last),
            "–" if b.speed_kmh is None else f"{b.speed_kmh:.0f} km/h",
            f"{b.lat:.5f}, {b.lon:.5f}",
            f"{_hhmmss(b.data_time)}（{ago} 秒前）",
        )
    console.print(table)
