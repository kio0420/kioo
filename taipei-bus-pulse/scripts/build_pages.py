"""Build the GitHub Pages copy of the live map (used by .github/workflows/deploy.yml).

    python3 -I taipei-bus-pulse/scripts/build_pages.py "$TBP_API_BASE" dist/taipei-bus-pulse
    python3 -I taipei-bus-pulse/scripts/build_pages.py "" dist/taipei-bus-pulse --stop-snapshots
    python3 -I taipei-bus-pulse/scripts/build_pages.py "" dist/taipei-bus-pulse-beta --beta
    python3 -I taipei-bus-pulse/scripts/build_pages.py "" dist/taipei-bus-pulse-gamma --gamma

With --beta it builds the test copy from web-beta/ instead, and with --gamma the gamma copy
from web-gamma/. Every copy has the historical statistics page (stats.html), whose JSON files
(written by `tbp export-stats` on the machine that collects data) are copied from
web-beta/stats-data/ after a sanity check. With --stats-data=DIR a newer export in DIR (the
weekday sampling of tbp-sample.yml, fetched by deploy.yml) is used instead when it passes the
same check; DIR may hold weekday/ and weekend/ exports, published in stats-data/ and
stats-data-weekend/. The committed sample is always published in stats-data-sample/ as well
and the page offers every set it finds. With --analysis-data=DIR (every copy since 2026-12-24)
the newer results of the 資料分析 page in DIR (recomputed every day by tbp-analysis.yml on main,
fetched by deploy.yml) replace the committed web-gamma/analysis/ files that pass a sanity check.

Moves between the copies (they differ only in their labels after each move):
- 2026-12-16: the gamma's fixes, metro and trip planner changes went into web-beta/.
- 2026-12-17: the beta's trip planner, stats page and metro went into the main copy web/, and
  the gamma's 資料分析 page, 常用站牌 / 到站提醒 / 異常警示 went into web-beta/. The beta and
  gamma publish the same analysis results, from web-gamma/analysis/ (tbp-analysis.yml).
- 2026-12-17: the beta got a new look (index/stats/analysis HTML and CSS, nav.js for the
  section links); its scripts and data files are still the gamma's.
- 2026-12-23: the beta (new look, 資料分析 page, 等時圈, 分段車速, 常用站牌 / 到站提醒 / 異常警示)
  went into the main copy web/; the main copy now publishes the same analysis results as the
  beta. The beta and the main copy differ only in their labels.
- 2026-12-23: the gamma's smallest features went into web-beta/ (BETA_TESTING): clicking a
  route stop on the map, the 今天表定 box and bus types, the 可及性地圖, the planner's slow
  times (analysis/trip-range.json), the 白話摘要 slot and the daily recomputed analysis results.
  The beta now differs from the main copy in those files (tests/test_build_pages.py).
- 2026-12-23: the gamma's light rail and Airport MRT went into the beta's trip planner and
  station search; the beta publishes web-gamma/rail-extra.json (GAMMA_DATA).
- 2026-12-23: YouBike in the trip planner (bike.js, 可騎 YouBike) went into the beta; the beta
  publishes web-gamma/youbike-stations.json (GAMMA_DATA). The gamma has no feature of its own
  left.
- 2026-12-23 (second batch): the route option cards with their timeline, 路線健檢 and the
  捷運站資訊卡 went into web-beta/ as well.
- 2026-12-23 (third batch): the 表定和實際班距 / 實際平均等車時間 sections of the 資料分析 page
  went into web-beta/ (same analysis/headway.json). Still gamma only: light rail, the Airport
  MRT and YouBike in the trip planner.
- 2026-12-24: the beta's 資料分析 page (路線健檢, 表定和實際班距, 實際平均等車時間, the 白話摘要
  slot, daily recomputed results) and its trip planner (route option cards, slow times,
  可及性地圖, light rail, the Airport MRT, YouBike) went into the main copy web/. Still beta
  only (BETA_TESTING): clicking a route stop on the map, the 今天表定 box and bus types, the
  捷運站資訊卡 and its station search, and the 路線健檢 link under a route's name.
- 2026-12-26: the beta's map-page features (clicking a route stop on the map, the 今天表定 box
  and bus types, the 捷運站資訊卡 and its station search, the 路線健檢 link under a route's name)
  went into the main copy web/ as well; the main copy publishes web-gamma/mrt-stations.json too.
  The beta and the main copy differ only in their labels again.

With --stop-snapshots it also writes stops-<CITY>.json for each city: a compact copy of the
stop list that the map falls back to when the live GetStop file is broken (the source has
published a gzipped server error page in its place). Each snapshot comes from the first of
these that is valid: the live GetStop file, the snapshot currently published on the site
(so a broken source never replaces a good copy), the seed committed in scripts/stop-seeds/.
A city with no valid source is skipped with a warning; the build never fails because of it.

Copies the copy's files (MAIN_FILES, BETA_FILES) and writes config.js. When an API base URL is
given it must be an https:// URL; its origin is added to the page's CSP connect-src so the
map may call it (otherwise the CSP would block every API request). Standard library only.
"""

from __future__ import annotations

import gzip
import io
import json
import re
import shutil
import sys
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

WEB = Path(__file__).resolve().parents[1] / "web"
WEB_BETA = Path(__file__).resolve().parents[1] / "web-beta"
WEB_GAMMA = Path(__file__).resolve().parents[1] / "web-gamma"
# The trip planner and the stats page (in the main copy since 2026-12-17).
BASE_FILES = (
    "index.html",
    "app.js",
    "style.css",
    "planner.js",
    "planner-ui.js",
    "stats.html",
    "stats.js",
    "stats.css",
    "stats-clean.js",
    "mrt-trtc.json",
)
# Since 2026-12-17 the beta holds everything the gamma copy had: the 資料分析 page,
# 常用站牌 / 到站提醒 / 異常警示 and the analysis results (analysis/). Since 2026-12-24 every
# copy also has the route option cards (plan-view.js), 路線健檢 (route-card.js) and YouBike in
# the trip planner (bike.js).
GAMMA_FILES = (
    *BASE_FILES,
    "analysis.html",
    "analysis.js",
    "analysis.css",
    "extras.js",
    "extras-core.js",
    "plan-view.js",
    "route-card.js",
    "bike.js",
)
# Gamma only (testing). Empty since 2026-12-23, when YouBike in the trip planner went into the
# beta; the next gamma-only feature goes here.
GAMMA_ONLY: tuple[str, ...] = ()
# Moved from the gamma into the beta on 2026-12-23 and into the main copy on 2026-12-26: the
# 今天表定 box and bus types (bus-schedule.js; the stop click lives in app.js) and the 捷運站資訊卡
# (mrt-station.js, mrt-card.js).
MAP_PAGE_FILES = (
    "bus-schedule.js",
    "mrt-station.js",
    "mrt-card.js",
)
# Beta only (testing), not yet in the main copy. Empty since 2026-12-26, when the map-page
# features went into the main copy; the next beta-only feature goes here.
BETA_TESTING: tuple[str, ...] = ()
# Data that a workflow refreshes in web-gamma/ only: the beta and the gamma both publish that
# one copy. mrt-stations.json (tbp-mrt-ridership.yml): the 捷運站資訊卡's exits and riders.
# rail-extra.json (tbp-transit-data.yml, scripts/build_transit_extra.py): 淡海輕軌, 安坑輕軌 and
# 桃園機場捷運 for the trip planner and the station search (beta since 2026-12-23).
# youbike-stations.json (the same workflow): YouBike stations for the trip planner (beta since
# 2026-12-23).
GAMMA_DATA = ("mrt-stations.json", "rail-extra.json", "youbike-stations.json")
# The main copy publishes them too: rail-extra.json and youbike-stations.json for its trip planner
# (since 2026-12-24) and mrt-stations.json for its 捷運站資訊卡 (since 2026-12-26).
MAIN_DATA = GAMMA_DATA
# Since 2026-12-23 the main copy has the beta's new look; nav.js is the section links of
# stats/analysis.
MAIN_FILES = (*GAMMA_FILES, *MAP_PAGE_FILES, "nav.js")
BETA_FILES = (*MAIN_FILES, *BETA_TESTING)
ANALYSIS_SRC = WEB_GAMMA / "analysis"  # written by tbp-analysis.yml; all copies share it
GAMMA_ANALYSIS = ("own-eta.json", "eta-error.json", "bunching.json")
# The planner's slow times (gamma 2026-12-18, beta 2026-12-23), the headways behind 路線健檢,
# 表定和實際班距 and 實際平均等車時間 (beta 2026-12-23), and the daily summaries with weather
# (daily-weather.json, from tbp-daily).
BETA_ANALYSIS = ("trip-range.json", "headway.json", "daily-weather.json")
GAMMA_ONLY_ANALYSIS: tuple[str, ...] = ()
# The plain-language summary written by a local model (scripts/llm_summary.py), committed by
# hand; the page shows nothing when it is not there.
OPTIONAL_ANALYSIS = ("summary.json",)
STATS_DIR = "stats-data"
SAMPLE_DIR = "stats-data-sample"
WEEKEND_DIR = "stats-data-weekend"
# A committed full-day export (24 h sampling on a home PC), published as its own set.
FULLDAY_DIR = "stats-data-fullday"
FULLDAY_WEEKEND_DIR = "stats-data-fullday-weekend"
MAX_STATS_FILE = 15_000_000
MAX_ANALYSIS_FILE = 5_000_000
STATS_NAME_RE = re.compile(r"^[A-Za-z0-9_-]+\.json$")
CONNECT_SRC = "connect-src 'self' "

FEEDS = {
    "TPE": "https://tcgbusfs.blob.core.windows.net/blobbus/GetStop.gz",
    "NTPC": "https://tcgbusfs.blob.core.windows.net/ntpcbus/GetStop.gz",
}
PUBLISHED = "https://kio0420.github.io/kioo/taipei-bus-pulse/"
SEEDS = Path(__file__).resolve().parent / "stop-seeds"
MIN_STOPS = 1000  # the real lists have ~29k (TPE) and ~33k (NTPC) stops
MAX_DOWNLOAD = 30_000_000
MAX_DECODED = 100_000_000
# A stop outside this box is a data error, not a real stop (both cities fit well inside).
LON_RANGE, LAT_RANGE = (120.5, 122.5), (24.0, 26.0)

Snapshot = dict[
    str, Any
]  # {"update_time": str, "stops": [[id, route_id, go_back, seq, name, lon, lat]]}


def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "taipei-bus-pulse build_pages"})
    with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 - fixed https URLs
        data: bytes = resp.read(MAX_DOWNLOAD + 1)
    if len(data) > MAX_DOWNLOAD:
        raise ValueError(f"{url}: larger than {MAX_DOWNLOAD} bytes")
    return data


def _gunzip(data: bytes) -> bytes:
    if data[:2] != b"\x1f\x8b":
        return data
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as f:
        out = f.read(MAX_DECODED + 1)
    if len(out) > MAX_DECODED:
        raise ValueError("decoded payload too large")
    return out


def _int(v: Any) -> int | None:
    s = str(v).strip() if v is not None else ""
    return int(float(s)) if s else None


def snapshot_from_feed(raw: bytes) -> Snapshot:
    """Compact snapshot from a GetStop payload; raises ValueError if it is not real data."""
    text = _gunzip(raw).decode("utf-8-sig")
    if text.lstrip().startswith("<"):
        raise ValueError("the source returned an HTML error page instead of data")
    obj = json.loads(text)
    info = obj.get("BusInfo") if isinstance(obj, dict) else None
    if not isinstance(info, list):
        raise ValueError("no BusInfo list")
    stops = []
    for s in info:
        try:
            row = [
                _int(s["Id"]),
                _int(s["routeId"]),
                _int(s.get("goBack")),
                _int(s["seqNo"]),
                str(s["nameZh"]).strip(),
                round(float(s["longitude"]), 6),
                round(float(s["latitude"]), 6),
            ]
        except (KeyError, TypeError, ValueError):
            continue
        stops.append(row)
    update = str((obj.get("EssentialInfo") or {}).get("UpdateTime", ""))
    return validate_snapshot({"update_time": update, "stops": stops})


def validate_snapshot(snap: Any) -> Snapshot:
    if not isinstance(snap, dict) or not isinstance(snap.get("stops"), list):
        raise ValueError("not a stop snapshot")
    good = [
        r
        for r in snap["stops"]
        if isinstance(r, list)
        and len(r) == 7
        and all(isinstance(r[i], int) for i in (0, 1, 3))
        and isinstance(r[4], str)
        and r[4]
        and isinstance(r[5], int | float)
        and LON_RANGE[0] < r[5] < LON_RANGE[1]
        and isinstance(r[6], int | float)
        and LAT_RANGE[0] < r[6] < LAT_RANGE[1]
    ]
    if len(good) < MIN_STOPS:
        raise ValueError(f"only {len(good)} valid stops (expected at least {MIN_STOPS})")
    return {"update_time": str(snap.get("update_time") or ""), "stops": good}


def stop_snapshot(
    city: str,
    *,
    fetch: Callable[[str], bytes] = _get,
    published: str = PUBLISHED,
    seeds: Path = SEEDS,
) -> tuple[Snapshot, str] | None:
    """The first valid snapshot for a city: live feed, published copy, committed seed."""
    attempts: list[tuple[str, Callable[[], Snapshot]]] = [
        ("live GetStop", lambda: snapshot_from_feed(fetch(FEEDS[city]))),
        (
            "published copy",
            lambda: validate_snapshot(json.loads(fetch(f"{published}stops-{city}.json"))),
        ),
        (
            "committed seed",
            lambda: validate_snapshot(
                json.loads(_gunzip((seeds / f"{city}.json.gz").read_bytes()))
            ),
        ),
    ]
    for source, load in attempts:
        try:
            return load(), source
        except Exception as e:  # any failure just moves on to the next source
            print(f"stops-{city}: {source} unusable: {e}", file=sys.stderr)
    return None


def write_stop_snapshots(out: Path, **kw: Any) -> dict[str, str]:
    used: dict[str, str] = {}
    for city in FEEDS:
        got = stop_snapshot(city, **kw)
        if got is None:
            print(f"::warning::stops-{city}.json not written: no valid source", file=sys.stderr)
            continue
        snap, source = got
        body = json.dumps(snap, ensure_ascii=False, separators=(",", ":"))
        (out / f"stops-{city}.json").write_text(body, encoding="utf-8")
        used[city] = source
        print(
            f"stops-{city}.json: {len(snap['stops'])} stops from {source} ({snap['update_time']})"
        )
    return used


def api_origin(base: str) -> str:
    """Validate TBP_API_BASE and return its origin (scheme://host[:port])."""
    u = urlsplit(base)
    if u.scheme != "https" or not u.hostname or u.username or u.password:
        raise ValueError(f"TBP_API_BASE must be an https:// URL without credentials: {base!r}")
    if u.query or u.fragment:
        raise ValueError(f"TBP_API_BASE must not have a query or fragment: {base!r}")
    if any(c in base for c in " ;'\"<>\\"):
        raise ValueError(f"TBP_API_BASE contains characters not allowed in a URL: {base!r}")
    return f"https://{u.netloc}"


def copy_stats_data(src: Path, out: Path, dest: str = STATS_DIR) -> list[str]:
    """Copy the stats page's JSON files; a missing or invalid set is skipped with a warning."""
    names = sorted(p.name for p in src.glob("*.json")) if src.is_dir() else []
    try:
        if any(not STATS_NAME_RE.match(n) for n in names):
            raise ValueError("unexpected file name")
        if "stats.json" not in names:
            raise ValueError("no stats.json")
        for name in names:
            path = src / name
            if path.stat().st_size > MAX_STATS_FILE:
                raise ValueError(f"{name} is larger than {MAX_STATS_FILE} bytes")
            obj = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(obj, dict):
                raise ValueError(f"{name} is not a JSON object")
        if json.loads((src / "stats.json").read_text(encoding="utf-8")).get("version") != 1:
            raise ValueError("stats.json has an unknown version")
    except (OSError, ValueError) as e:
        print(f"::warning::{dest} not published: {e}", file=sys.stderr)
        return []
    (out / dest).mkdir(parents=True, exist_ok=True)
    for name in names:
        shutil.copyfile(src / name, out / dest / name)
    print(f"{dest}: {', '.join(names)}")
    return names


def valid_analysis(path: Path) -> bool:
    """A result file of tbp-analysis.yml that can replace the committed one."""
    try:
        if not path.is_file() or path.stat().st_size > MAX_ANALYSIS_FILE:
            return False
        obj = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(obj, dict) and obj.get("version") == 1 and bool(obj.get("days"))


def build(
    api_base: str,
    out: Path,
    *,
    beta: bool = False,
    gamma: bool = False,
    stats_src: Path | None = None,
    analysis_src: Path | None = None,
) -> None:
    api_base = api_base.strip().rstrip("/")
    out.mkdir(parents=True, exist_ok=True)
    web = WEB_GAMMA if gamma else WEB_BETA if beta else WEB
    gamma_files = (*GAMMA_FILES, *MAP_PAGE_FILES, *BETA_TESTING, *GAMMA_ONLY)
    for name in gamma_files if gamma else BETA_FILES if beta else MAIN_FILES:
        shutil.copyfile(web / name, out / name)
    for name in GAMMA_DATA if gamma or beta else MAIN_DATA:
        shutil.copyfile(WEB_GAMMA / name, out / name)
    # Every copy has the 資料分析 page (the main copy since 2026-12-23): results of
    # tbp-analysis.yml (src/tbp/analysis/gamma.py); the page says if one is gone.
    (out / "analysis").mkdir(exist_ok=True)
    if gamma:
        names = (*GAMMA_ANALYSIS, *BETA_ANALYSIS, *GAMMA_ONLY_ANALYSIS, *OPTIONAL_ANALYSIS)
    else:  # the beta (2026-12-23) and the main copy (2026-12-24)
        names = (*GAMMA_ANALYSIS, *BETA_ANALYSIS, *OPTIONAL_ANALYSIS)
    for name in names:
        src = ANALYSIS_SRC / name
        # Newer results recomputed every day on main: gamma (2026-12-18), beta (2026-12-23),
        # main copy (2026-12-24).
        if analysis_src and valid_analysis(analysis_src / name):
            src = analysis_src / name
            print(f"analysis/{name}: newer results")
        if src.is_file():
            shutil.copyfile(src, out / "analysis" / name)
        elif name not in OPTIONAL_ANALYSIS:
            print(f"::warning::analysis/{name} missing", file=sys.stderr)
    sample = WEB_BETA / STATS_DIR  # every copy publishes the beta's committed sample
    # The committed sample stays available in stats-data-sample/ (the page can switch to it);
    # stats-data/ gets the newer export (e.g. from tbp-sample.yml) when there is a valid one,
    # otherwise the committed sample as well.
    copy_stats_data(sample, out, SAMPLE_DIR)
    # 24 h sampling on a home PC, committed by hand (weekdays and weekends)
    for name in (FULLDAY_DIR, FULLDAY_WEEKEND_DIR):
        if (WEB_BETA / name).is_dir():
            copy_stats_data(WEB_BETA / name, out, name)
    weekday = weekend = None
    if stats_src and stats_src.is_dir():
        split = (stats_src / "weekday").is_dir() or (stats_src / "weekend").is_dir()
        weekday = stats_src / "weekday" if split else stats_src
        weekend = stats_src / "weekend" if split else None
    if weekend and weekend.is_dir():
        copy_stats_data(weekend, out, WEEKEND_DIR)
    if not (weekday and weekday.is_dir() and copy_stats_data(weekday, out)):
        copy_stats_data(sample, out)
    html = (out / "index.html").read_text(encoding="utf-8")
    if html.count(CONNECT_SRC) != 1:
        raise RuntimeError("index.html: expected exactly one CSP connect-src directive")
    if api_base:
        origin = api_origin(api_base)
        html = html.replace(CONNECT_SRC, f"{CONNECT_SRC}{origin} ")
        (out / "index.html").write_text(html, encoding="utf-8")
    mode = "api" if api_base else "direct"
    (out / "config.js").write_text(
        "// Generated by taipei-bus-pulse/scripts/build_pages.py\n"
        f"export const API_BASE = {json.dumps(api_base)};\n"
        f"export const DATA_MODE = {json.dumps(mode)};\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    flags = {"--stop-snapshots", "--beta", "--gamma"}
    stats = [a.removeprefix("--stats-data=") for a in sys.argv[1:] if a.startswith("--stats-data=")]
    analysis = [
        a.removeprefix("--analysis-data=") for a in sys.argv[1:] if a.startswith("--analysis-data=")
    ]
    args = [
        a
        for a in sys.argv[1:]
        if a not in flags and not a.startswith(("--stats-data=", "--analysis-data="))
    ]
    if len(args) != 2:
        sys.exit(__doc__)
    try:
        build(
            args[0],
            Path(args[1]),
            beta="--beta" in sys.argv[1:],
            gamma="--gamma" in sys.argv[1:],
            stats_src=Path(stats[-1]) if stats and stats[-1] else None,
            analysis_src=Path(analysis[-1]) if analysis and analysis[-1] else None,
        )
    except ValueError as e:
        sys.exit(f"error: {e}")
    if "--stop-snapshots" in sys.argv[1:]:
        write_stop_snapshots(Path(args[1]))
