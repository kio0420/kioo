"""Research reports over the derived tables: ETA accuracy, reliability, slow segments."""

from __future__ import annotations

import csv
import logging
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import duckdb

from tbp.config import Settings
from tbp.derive.common import date_literal
from tbp.derive.headways import PEAK_HOURS
from tbp.feeds.models import City
from tbp.storage import db

log = logging.getLogger(__name__)

MIN_SAMPLES = 30
INSUFFICIENT = "樣本不足"
GAP_THRESHOLD_S = 120  # no successful fetch for longer than this = a collection gap


@dataclass
class ReportResult:
    has_data: bool
    files: list[Path] = field(default_factory=list)
    message: str = ""


def _rows(con: duckdb.DuckDBPyConnection, sql: str) -> list[dict[str, Any]]:
    rel = con.execute(sql)
    cols = [d[0] for d in rel.description]
    return [dict(zip(cols, r, strict=True)) for r in rel.fetchall()]


def _write_csv(path: Path, rows: Sequence[dict[str, Any]], columns: Sequence[str]) -> Path:
    with path.open("w", newline="", encoding="utf-8-sig") as f:  # BOM: opens cleanly in Excel
        w = csv.DictWriter(f, fieldnames=list(columns), extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: _fmt(r.get(k)) for k in columns})
    return path


def _fmt(v: Any) -> Any:
    if isinstance(v, float):
        return round(v, 4)
    if v is None:
        return ""
    return v


def _num(v: Any, digits: int = 1) -> str:
    if v is None:
        return "–"
    if isinstance(v, float):
        return f"{v:.{digits}f}"
    return str(v)


def _pct(v: Any) -> str:
    return "–" if v is None else f"{100 * float(v):.1f}%"


def _md_table(rows: Sequence[dict[str, Any]], cols: Sequence[tuple[str, str]]) -> str:
    rows = [{**r, "city_zh": City(r["city"]).name_zh} if r.get("city") else r for r in rows]
    if not rows:
        return "（沒有資料）\n"
    head = "| " + " | ".join(t for _, t in cols) + " |\n"
    sep = "|" + "|".join("---" for _ in cols) + "|\n"
    body = "".join("| " + " | ".join(str(r.get(k, "")) for k, _ in cols) + " |\n" for r in rows)
    return head + sep + body


def resolve_routes(
    con: duckdb.DuckDBPyConnection, route: str | None, cities: Sequence[City] | None = None
) -> list[tuple[str, int]] | None:
    """Turn ``--route`` (a name such as 307 or a numeric Route.Id) into (city, route_id)s.

    The name is looked up in every requested city (route names do not repeat across cities,
    and a jointly operated route appears in only one city's feed).
    """
    if route is None:
        return None
    cs = [c.value for c in (cities or list(City))]
    found = [
        (str(r[0]), int(r[1]))
        for r in con.execute(
            "SELECT city, route_id FROM route_names "
            "WHERE (name_zh = ? OR CAST(route_id AS VARCHAR) = ?) AND list_contains(?, city)",
            [route, route, cs],
        ).fetchall()
    ]
    if not found and route.isdigit():
        # Without static route data, accept a numeric Route.Id in every requested city.
        row = con.execute("SELECT count(*) FROM route_names").fetchone()
        if not row or row[0] == 0:
            found = [(c, int(route)) for c in cs]
    return found


def _filter(
    alias: str,
    start: date,
    end: date,
    cities: Sequence[City] | None,
    routes: list[tuple[str, int]] | None,
) -> str:
    """WHERE clause on date, city and (city, route_id) for a table alias ('' for none)."""
    a = f"{alias}." if alias else ""
    parts = [f"{a}date BETWEEN {date_literal(start)} AND {date_literal(end)}"]
    if cities:
        parts.append(f"{a}city IN ({', '.join(repr(c.value) for c in cities)})")
    if routes is not None:
        pairs = ", ".join(f"('{c}', {r})" for c, r in routes) or "('', -1)"
        parts.append(f"({a}city, {a}route_id) IN ({pairs})")
    return " AND ".join(parts)


def build_report(
    settings: Settings,
    start: date,
    end: date,
    out: Path,
    *,
    route: str | None = None,
    cities: Sequence[City] | None = None,
) -> ReportResult:
    """Build the report for the given cities (default: all cities in the lake)."""
    con = db.memory_connect(settings.duckdb_temp_dir)
    try:
        db.register_lake_views(con, settings.lake_dir)
        return _build(con, start, end, out, route, list(cities) if cities else None)
    finally:
        con.close()


def _build(
    con: duckdb.DuckDBPyConnection,
    start: date,
    end: date,
    out: Path,
    route: str | None,
    cities: list[City] | None,
) -> ReportResult:
    routes = resolve_routes(con, route, cities)

    def where(alias: str = "") -> str:
        return _filter(alias, start, end, cities, routes)

    rng = _filter("", start, end, cities, None)
    city_label = "、".join(c.name_zh for c in cities) if cities else "臺北市、新北市"

    n_arrivals = con.execute(f"SELECT count(*) FROM stop_arrivals WHERE {where()}").fetchone()
    if not n_arrivals or not n_arrivals[0]:
        msg = (
            f"{start}～{end}（{city_label}"
            + (f"，路線 {route}" if route else "")
            + "）沒有衍生資料"
        )
        log.warning("%s", msg)
        return ReportResult(False, message=msg)

    out.mkdir(parents=True, exist_ok=True)
    files: list[Path] = []

    # ---------------------------------------------------------------- ETA accuracy
    eta_stats = """count(*) AS n, avg(abs(error_s)) AS mae_s, median(error_s) AS median_error_s,
                   quantile_cont(abs(error_s), 0.9) AS p90_abs_error_s"""
    by_horizon = _rows(
        con,
        f"SELECT 'horizon' AS breakdown, city, CAST(horizon_min AS VARCHAR) AS key, horizon_min, "
        f"{eta_stats} FROM eta_accuracy WHERE {where()} GROUP BY city, horizon_min "
        f"ORDER BY horizon_min, city",
    )
    by_route = _rows(
        con,
        f"""SELECT 'route' AS breakdown, e.city,
                   coalesce(rn.name_zh, CAST(e.route_id AS VARCHAR)) AS key,
                   e.route_id, horizon_min, {eta_stats}
            FROM eta_accuracy e
            LEFT JOIN route_names rn ON rn.city = e.city AND rn.route_id = e.route_id
            WHERE {where("e")}
            GROUP BY ALL ORDER BY horizon_min, mae_s DESC""",
    )
    by_hour = _rows(
        con,
        f"""SELECT 'hour' AS breakdown, city,
                   CAST(hour(timezone('Asia/Taipei', arrive_time)) AS VARCHAR) AS key,
                   horizon_min, {eta_stats}
            FROM eta_accuracy WHERE {where()} GROUP BY ALL ORDER BY horizon_min, city, key""",
    )
    eta_rows = by_horizon + by_route + by_hour
    for r in eta_rows:
        r["note"] = INSUFFICIENT if r["n"] < MIN_SAMPLES else ""
    files.append(
        _write_csv(
            out / "eta_accuracy.csv",
            eta_rows,
            [
                "breakdown",
                "city",
                "key",
                "route_id",
                "horizon_min",
                "n",
                "mae_s",
                "median_error_s",
                "p90_abs_error_s",
                "note",
            ],
        )
    )
    worst_eta = [r for r in by_route if r["horizon_min"] == 5 and r["n"] >= MIN_SAMPLES][:10]

    # ---------------------------------------------------------------- reliability
    reliability = _rows(
        con,
        f"""SELECT h.city, coalesce(rn.name_zh, CAST(h.route_id AS VARCHAR)) AS route_name,
                   h.route_id,
                   count(*) AS n,
                   median(headway_s) AS median_headway_s,
                   median(scheduled_headway_s) AS scheduled_headway_s,
                   median(headway_s) / nullif(median(scheduled_headway_s), 0) AS ratio,
                   avg(CAST(is_bunching AS DOUBLE)) AS bunching_rate,
                   avg(CAST(is_gap AS DOUBLE)) AS gap_rate,
                   stddev_samp(headway_s) / nullif(avg(headway_s), 0) AS cv
            FROM headways h
            LEFT JOIN route_names rn ON rn.city = h.city AND rn.route_id = h.route_id
            WHERE {where("h")}
            GROUP BY ALL ORDER BY h.city, route_name""",
    )
    for r in reliability:
        r["note"] = INSUFFICIENT if r["n"] < MIN_SAMPLES else ""
        r["instability"] = (r["bunching_rate"] or 0) + (r["gap_rate"] or 0)
    files.append(
        _write_csv(
            out / "reliability.csv",
            reliability,
            [
                "city",
                "route_name",
                "route_id",
                "n",
                "median_headway_s",
                "scheduled_headway_s",
                "ratio",
                "bunching_rate",
                "gap_rate",
                "cv",
                "note",
            ],
        )
    )
    unstable = sorted(
        (r for r in reliability if r["n"] >= MIN_SAMPLES and r["bunching_rate"] is not None),
        key=lambda r: (-r["instability"], -(r["cv"] or 0)),
    )[:10]

    # ---------------------------------------------------------------- slow segments
    peak = ", ".join(str(h) for h in PEAK_HOURS)
    segments = _rows(
        con,
        f"""SELECT s.city, coalesce(rn.name_zh, CAST(s.route_id AS VARCHAR)) AS route_name,
                   s.route_id,
                   s.go_back, s.from_stop_id, fs.stop_name AS from_stop, s.to_stop_id,
                   ts.stop_name AS to_stop, count(*) AS n,
                   median(s.speed_kmh) AS median_speed_kmh, median(s.travel_s) AS median_travel_s,
                   any_value(s.dist_m) AS dist_m
            FROM segment_speeds s
            LEFT JOIN route_names rn ON rn.city = s.city AND rn.route_id = s.route_id
            LEFT JOIN route_stops fs
              ON fs.city = s.city AND fs.stop_id = s.from_stop_id AND fs.route_id = s.route_id
            LEFT JOIN route_stops ts
              ON ts.city = s.city AND ts.stop_id = s.to_stop_id AND ts.route_id = s.route_id
            WHERE {where("s")} AND s.hour IN ({peak})
            GROUP BY ALL""",
    )
    ranked = sorted(
        (r for r in segments if r["n"] >= MIN_SAMPLES), key=lambda r: r["median_speed_kmh"]
    )[:20]
    files.append(
        _write_csv(
            out / "slow_segments.csv",
            ranked,
            [
                "city",
                "route_name",
                "route_id",
                "go_back",
                "from_stop_id",
                "from_stop",
                "to_stop_id",
                "to_stop",
                "n",
                "median_speed_kmh",
                "median_travel_s",
                "dist_m",
            ],
        )
    )

    # ---------------------------------------------------------------- coverage
    coverage = _rows(
        con,
        f"""SELECT city, feed, count(*) AS n,
                   avg(CAST(status <> 'error' AS DOUBLE)) AS success_rate,
                   count(*) FILTER (WHERE status = 'error') AS errors
            FROM fetch_log WHERE {rng} GROUP BY city, feed ORDER BY city, feed""",
    )
    gaps = _rows(
        con,
        f"""WITH ok AS (
                SELECT city, feed, fetched_at,
                       lag(fetched_at) OVER (PARTITION BY city, feed ORDER BY fetched_at) AS prev
                FROM fetch_log WHERE {rng} AND status <> 'error')
            SELECT city, feed, timezone('Asia/Taipei', prev) AS gap_start,
                   timezone('Asia/Taipei', fetched_at) AS gap_end,
                   CAST(epoch(fetched_at - prev) AS INTEGER) AS seconds
            FROM ok WHERE epoch(fetched_at - prev) > {GAP_THRESHOLD_S}
            ORDER BY seconds DESC LIMIT 20""",
    )
    trips = con.execute(
        f"""SELECT count(*) FILTER (WHERE arrive_time IS NOT NULL),
                   count(DISTINCT (city, date, car_id, route_id)),
                   count(DISTINCT (city, route_id))
            FROM stop_arrivals WHERE {where()}"""
    ).fetchone()
    assert trips is not None

    # ---------------------------------------------------------------- charts
    files += _charts(con, where(), out)

    # ---------------------------------------------------------------- summary.md
    days = (end - start).days + 1
    lines: list[str] = [
        "# 臺北公車脈動：分析報告\n",
        f"- 城市：{city_label}",
        f"- 期間：{start} ～ {end}（{days} 天）" + (f"，路線 {route}" if route else ""),
        f"- 到站紀錄：{trips[0]:,} 筆；車輛 × 路線 × 日：{trips[1]:,}；路線數：{trips[2]:,}",
        f"- 排名只納入樣本數 ≥ {MIN_SAMPLES} 的組別；不足者在 CSV 標示「{INSUFFICIENT}」。\n",
        "## 收集完整度\n",
        _md_table(
            [{**r, "success_rate": _pct(r["success_rate"])} for r in coverage],
            [
                ("city_zh", "城市"),
                ("feed", "Feed"),
                ("n", "抓取次數"),
                ("success_rate", "成功率"),
                ("errors", "失敗"),
            ],
        ),
        f"\n資料缺口（超過 {GAP_THRESHOLD_S} 秒沒有成功抓取，最長 20 段）：\n",
        _md_table(
            gaps,
            [
                ("city_zh", "城市"),
                ("feed", "Feed"),
                ("gap_start", "開始"),
                ("gap_end", "結束"),
                ("seconds", "秒"),
            ],
        ),
        "\n## 預估到站準確度\n",
        "誤差 = 預估到站 − 實際到站；正值代表公車比預估早到。\n",
        _md_table(
            [
                {
                    **r,
                    "mae_s": _num(r["mae_s"]),
                    "median_error_s": _num(r["median_error_s"]),
                    "p90_abs_error_s": _num(r["p90_abs_error_s"]),
                    "note": r["note"],
                }
                for r in by_horizon
            ],
            [
                ("city_zh", "城市"),
                ("horizon_min", "到站前（分）"),
                ("n", "樣本數"),
                ("mae_s", "MAE（秒）"),
                ("median_error_s", "誤差中位數"),
                ("p90_abs_error_s", "P90 絕對誤差"),
                ("note", "備註"),
            ],
        ),
        "\n到站前 5 分鐘誤差最大的 10 條路線：\n",
        _md_table(
            [{**r, "mae_s": _num(r["mae_s"])} for r in worst_eta],
            [("city_zh", "城市"), ("key", "路線"), ("n", "樣本數"), ("mae_s", "MAE（秒）")],
        ),
        "\n![ETA 誤差](eta_error_by_horizon.png)\n",
        "\n## 班距穩定度\n",
        "串車（bunching）= 班距 < 公告班距的 25%；脫班（gap）= 班距 > 公告班距的 200%。\n",
        "最不穩定的 10 條路線（串車比例 + 脫班比例）：\n",
        _md_table(
            [
                {
                    **r,
                    "median_headway_s": _num(r["median_headway_s"], 0),
                    "scheduled_headway_s": _num(r["scheduled_headway_s"], 0),
                    "bunching_rate": _pct(r["bunching_rate"]),
                    "gap_rate": _pct(r["gap_rate"]),
                }
                for r in unstable
            ],
            [
                ("city_zh", "城市"),
                ("route_name", "路線"),
                ("n", "樣本數"),
                ("median_headway_s", "實際班距中位數（秒）"),
                ("scheduled_headway_s", "公告班距（秒）"),
                ("bunching_rate", "串車"),
                ("gap_rate", "脫班"),
            ],
        ),
        "\n![串車比例](bunching_by_hour.png)\n",
        "\n## 尖峰最慢路段\n",
        f"尖峰 = {', '.join(f'{h:02d}' for h in PEAK_HOURS)} 時；完整清單見 slow_segments.csv。\n",
        _md_table(
            [{**r, "median_speed_kmh": _num(r["median_speed_kmh"])} for r in ranked[:10]],
            [
                ("city_zh", "城市"),
                ("route_name", "路線"),
                ("from_stop", "起站"),
                ("to_stop", "迄站"),
                ("n", "樣本數"),
                ("median_speed_kmh", "速度中位數（km/h）"),
            ],
        ),
        "\n---\n資料來源：臺北市政府公共運輸處｜政府資料開放授權條款第 1 版\n",
    ]
    summary = out / "summary.md"
    summary.write_text("\n".join(lines), encoding="utf-8")
    files.insert(0, summary)
    log.info("report: %d files in %s", len(files), out)
    return ReportResult(True, files)


# -------------------------------------------------------------------- charts

_CJK_FONTS = (
    "Noto Sans CJK TC",
    "Noto Sans TC",
    "Noto Sans CJK JP",
    "Microsoft JhengHei",
    "PingFang TC",
    "Heiti TC",
    "WenQuanYi Zen Hei",
)


def _charts(con: duckdb.DuckDBPyConnection, where: str, out: Path) -> list[Path]:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager

    available = {f.name for f in font_manager.fontManager.ttflist}
    cjk = next((f for f in _CJK_FONTS if f in available), None)
    if cjk:
        plt.rcParams["font.sans-serif"] = [cjk, "DejaVu Sans"]
    zh = cjk is not None

    files: list[Path] = []
    data = con.execute(
        f"""SELECT horizon_min, list(error_s) FROM (
                SELECT horizon_min, error_s FROM eta_accuracy WHERE {where}
                USING SAMPLE 200000 ROWS)
            GROUP BY horizon_min ORDER BY horizon_min"""
    ).fetchall()
    fig, ax = plt.subplots(figsize=(7, 4.2), dpi=120)
    if data:
        ax.boxplot([d[1] for d in data], showfliers=False)
        ax.set_xticks(range(1, len(data) + 1), [str(d[0]) for d in data])
    ax.axhline(0, color="#888", lw=0.8)
    ax.set_xlabel("到站前（分鐘）" if zh else "Minutes before arrival")
    ax.set_ylabel("誤差（秒，正值＝早到）" if zh else "Error (s, + = bus earlier)")
    ax.set_title("預估到站誤差" if zh else "ETA error by horizon")
    ax.grid(axis="y", alpha=0.3)
    fig.tight_layout()
    p = out / "eta_error_by_horizon.png"
    fig.savefig(p)
    plt.close(fig)
    files.append(p)

    hourly = con.execute(
        f"""SELECT hour, avg(CAST(is_bunching AS DOUBLE)), count(*) FROM headways
            WHERE {where} AND is_bunching IS NOT NULL GROUP BY hour ORDER BY hour"""
    ).fetchall()
    fig, ax = plt.subplots(figsize=(7, 4.2), dpi=120)
    pts = [(h, r) for h, r, n in hourly if n >= MIN_SAMPLES]
    if pts:
        ax.plot([h for h, _ in pts], [100 * r for _, r in pts], marker="o", color="#0b6bcb")
    ax.set_xlim(0, 23)
    ax.set_xlabel("時" if zh else "Hour")
    ax.set_ylabel("串車比例（%）" if zh else "Bunching (%)")
    ax.set_title("各時段串車比例" if zh else "Bus bunching by hour")
    ax.grid(alpha=0.3)
    fig.tight_layout()
    p = out / "bunching_by_hour.png"
    fig.savefig(p)
    plt.close(fig)
    files.append(p)
    return files


def default_range(days: int = 7) -> tuple[date, date]:
    from datetime import datetime

    from tbp.feeds.models import TAIPEI

    end = datetime.now(TAIPEI).date() - timedelta(days=1)
    return end - timedelta(days=days - 1), end
