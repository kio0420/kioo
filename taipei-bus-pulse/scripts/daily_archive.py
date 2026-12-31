"""Keep a summary of every sampled day on GitHub Actions (.github/workflows/tbp-daily.yml).

    uv run python scripts/daily_archive.py --out daily-archive [--only-if-new]

The rolling history made on main by tbp-sample.yml keeps only the last 10 weekdays and 4
weekend days (actions_stats.py). This script downloads the newest daily archive made on main
(artifact ``tbp-daily``), downloads the newest history, adds the days the archive lacks with
`tbp daily-summary` and leaves the folder for the workflow to upload as the next archive. So
each day stays in the archive after it leaves the history; the workflow re-uploads the whole
archive every day, which renews its 90-day retention. Every day without a ``weather.json``
also gets the hourly weather of that day (day_weather.py, Open-Meteo); a failed weather
download only leaves that file out until the next run.

The archive never loses a day: if an archive exists but cannot be read the script stops
before anything is uploaded, and it checks that every day of the old archive is still there.
With --only-if-new it does nothing when the newest archive is already newer than the history
(only the evening publish makes a new history).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import actions_stats as a  # noqa: E402 - the sampling helpers, reused read-only
import day_weather  # noqa: E402

ARCHIVE = "tbp-daily"  # the artifact tbp-daily.yml uploads
PATH_RE = re.compile(
    r"^(?:index\.json|\d{4}-\d{2}-\d{2}/(?:summary\.json|routes\.parquet|segments\.parquet|dwell\.parquet|weather\.json))$"
)
WEB_PATH_RE = re.compile(r"^(?:index\.json|\d{4}-\d{2}-\d{2}/(?:summary\.json|weather\.json))$")
DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PERIOD_ORDER = ("am", "noon", "pm")
WEB_COLUMNS = [
    "date",
    "kind",
    "city",
    "period",
    "buses",
    "arrivals",
    "mean_min",
    "wait_min",
    "bunched_pct",
    "posted_ratio",
    "gap_pct",
    "eta5_mae_s",
    "p50_kmh",
    "p10_kmh",
    "rain_mm",
    "wet_hours",
    "temp_c",
    "day_rain_mm",
    "day_temp_min",
    "day_temp_max",
]


def is_new(history: dict[str, object], archive: dict[str, object] | None) -> bool:
    """True when `history` was made after the newest archive (or there is none)."""
    return archive is None or str(history.get("created_at", "")) > str(
        archive.get("created_at", "")
    )


def kept_days(out: Path) -> set[str]:
    return {p.name for p in out.iterdir() if p.is_dir() and DAY_RE.match(p.name)}


def _index_rows(cols: list[str], rows: list[list[Any]]) -> dict[tuple[str, str], dict[str, Any]]:
    out: dict[tuple[str, str], dict[str, Any]] = {}
    for r in rows:
        item = dict(zip(cols, r, strict=False))
        city, period = item.get("city"), item.get("period")
        if isinstance(city, str) and isinstance(period, str):
            out[(city, period)] = item
    return out


def build_web_payload(archive_dir: Path) -> dict[str, Any]:
    """Build a compact analysis/daily-weather.json payload from a daily archive directory."""
    days: list[str] = []
    rows: list[list[Any]] = []
    periods_meta: dict[str, str] = {
        "am": "早上 07:00–09:30",
        "noon": "中午 12:00–13:00",
        "pm": "傍晚 17:00–19:30",
    }
    generated_at = ""
    source = day_weather.SOURCE
    idx_file = archive_dir / "index.json"
    if idx_file.is_file():
        try:
            idx = json.loads(idx_file.read_text(encoding="utf-8"))
            if isinstance(idx, dict) and isinstance(idx.get("updated_at"), str):
                generated_at = idx["updated_at"]
        except (OSError, ValueError):
            pass

    for day_name in sorted(kept_days(archive_dir)):
        sum_file = archive_dir / day_name / "summary.json"
        if not sum_file.is_file():
            continue
        try:
            s = json.loads(sum_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(s, dict) or s.get("version") != 1:
            continue
        days.append(day_name)
        if isinstance(s.get("periods"), dict) and s["periods"]:
            periods_meta = {str(k): str(v) for k, v in s["periods"].items()}
        if not generated_at and isinstance(s.get("generated_at"), str):
            generated_at = s["generated_at"]

        cols = s.get("columns") or {}
        cov = _index_rows(cols.get("coverage") or [], s.get("coverage") or [])
        hw = _index_rows(cols.get("headway") or [], s.get("headway") or [])
        spd = _index_rows(cols.get("speed") or [], s.get("speed") or [])
        eta5: dict[tuple[str, str], dict[str, Any]] = {}
        eta_cols = cols.get("eta") or []
        for r in s.get("eta") or []:
            item = dict(zip(eta_cols, r, strict=False))
            if (
                item.get("h") == 5
                and isinstance(item.get("city"), str)
                and isinstance(item.get("period"), str)
            ):
                eta5[(item["city"], item["period"])] = item

        weather_cities: dict[str, Any] = {}
        w_file = archive_dir / day_name / "weather.json"
        if w_file.is_file():
            try:
                w = json.loads(w_file.read_text(encoding="utf-8"))
                if isinstance(w, dict) and isinstance(w.get("cities"), dict):
                    weather_cities = w["cities"]
                    if isinstance(w.get("source"), str) and w["source"]:
                        source = w["source"]
            except (OSError, ValueError):
                pass

        kind = str(s.get("kind") or "")
        cities = sorted({c for c, _ in (*cov, *hw, *spd, *eta5)})
        for city in cities:
            wc = weather_cities.get(city) if isinstance(weather_cities.get(city), dict) else {}
            w_periods = wc.get("periods") if isinstance(wc.get("periods"), dict) else {}
            hourly = wc.get("hourly") if isinstance(wc.get("hourly"), list) else []
            temps = [
                float(h[1])
                for h in hourly
                if isinstance(h, list) and len(h) > 1 and isinstance(h[1], int | float)
            ]
            day_t_min = round(min(temps), 1) if temps else None
            day_t_max = round(max(temps), 1) if temps else None
            day_rain = wc.get("rain_mm")

            for period in PERIOD_ORDER:
                key = (city, period)
                if key not in cov and key not in hw and key not in spd and key not in eta5:
                    continue
                c_row = cov.get(key, {})
                h_row = hw.get(key, {})
                s_row = spd.get(key, {})
                e_row = eta5.get(key, {})
                wp = w_periods.get(period) if isinstance(w_periods.get(period), dict) else {}
                rows.append(
                    [
                        day_name,
                        kind,
                        city,
                        period,
                        c_row.get("buses"),
                        c_row.get("arrivals"),
                        h_row.get("mean_min"),
                        h_row.get("wait_min"),
                        h_row.get("bunched_pct"),
                        h_row.get("posted_ratio"),
                        h_row.get("gap_pct"),
                        e_row.get("mae_s"),
                        s_row.get("p50_kmh"),
                        s_row.get("p10_kmh"),
                        wp.get("rain_mm"),
                        wp.get("wet_hours"),
                        wp.get("temp_c"),
                        day_rain,
                        day_t_min,
                        day_t_max,
                    ]
                )

    return {
        "version": 1,
        "generated_at": generated_at,
        "source": source,
        "wet_mm": day_weather.WET_MM,
        "periods": periods_meta,
        "days": days,
        "columns": WEB_COLUMNS,
        "rows": rows,
    }


def write_web_payload(archive_dir: Path, out_file: Path) -> dict[str, Any]:
    payload = build_web_payload(archive_dir)
    if not payload["days"]:
        raise ValueError(f"no daily summaries found in {archive_dir}")
    out_file.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_file.with_suffix(out_file.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(out_file)
    print(f"daily-weather: {len(payload['days'])} days, {len(payload['rows'])} rows -> {out_file}")
    return payload


def fetch_web(repo: str, out_file: Path) -> bool:
    """Download the newest main tbp-daily artifact (JSONs only) and export daily-weather.json."""
    art = a.newest(a.usable(a.list_artifacts(repo, ARCHIVE)), ARCHIVE)
    if art is None:
        print("no tbp-daily artifact on main yet; committed copy stays")
        return False
    with tempfile.TemporaryDirectory(prefix="tbp-daily-") as tmp:
        dest = Path(tmp)
        a.download(repo, art, dest, flat_re=WEB_PATH_RE)
        write_web_payload(dest, out_file)
    return True


def add_weather(out: Path, get: day_weather.Get | None = None) -> tuple[int, list[str]]:
    """Write weather.json for the days in `out` that lack it. Returns (added, failed days)."""
    get = get or day_weather._get
    added, failed = 0, []
    for name in sorted(kept_days(out)):
        target = out / name / "weather.json"
        if target.is_file():
            continue
        try:
            w = day_weather.fetch_day(date.fromisoformat(name), get)
        except Exception as e:  # noqa: BLE001 - weather is optional; retried next run
            print(f"warning: no weather for {name}: {e}")
            failed.append(name)
            continue
        tmp = target.with_suffix(".tmp")
        tmp.write_text(json.dumps(w, ensure_ascii=False, separators=(",", ":")), "utf-8")
        tmp.replace(target)
        rain = ", ".join(f"{c} {v['rain_mm']} mm" for c, v in w["cities"].items())
        print(f"weather {name}: {rain}")
        added += 1
    return added, failed


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--lake", default="data/lake")
    p.add_argument("--out", required=True)
    p.add_argument("--only-if-new", action="store_true")
    p.add_argument("--fetch-web", action="store_true")
    p.add_argument("--export-web", default="")
    args = p.parse_args()
    out = Path(args.out)

    if args.export_web:
        write_web_payload(Path(args.export_web), out)
        return
    repo = os.environ["GITHUB_REPOSITORY"]
    if args.fetch_web:
        fetch_web(repo, out)
        return

    hist = a.newest(a.usable(a.list_artifacts(repo, a.HISTORY)), a.HISTORY)
    if hist is None:
        sys.exit("error: no tbp-history artifact on main")
    prev = a.newest(a.usable(a.list_artifacts(repo, ARCHIVE)), ARCHIVE)
    if args.only_if_new and not is_new(hist, prev):
        print(f"{hist['name']} ({hist['created_at']}) already kept; nothing to do")
        a.set_outputs(ran="false")
        return

    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    if prev is not None:
        # A failed download stops the job here, before an archive without the old days could
        # be uploaded in its place.
        a.download(repo, prev, out, flat_re=PATH_RE)
    before = kept_days(out)
    print(f"archive has {len(before)} days" + (f" ({prev['created_at']})" if prev else ""))

    a.download(repo, hist, Path(args.lake))
    note = f"GitHub Actions 自動取樣（{hist['name']}，{str(hist['created_at'])[:10]} 產生）"
    subprocess.run(["tbp", "daily-summary", "--out", str(out), "--note", note], check=True)

    after = kept_days(out)
    lost = before - after
    if lost:
        sys.exit(f"error: days missing from the new archive: {sorted(lost)}")
    added = sorted(after - before)
    print(f"archive now has {len(after)} days; added: {', '.join(added) or 'none'}")
    weather, failed = add_weather(out)
    print(f"weather added for {weather} days; failed: {', '.join(failed) or 'none'}")
    a.set_outputs(ran="true", days=len(after), added=len(added), weather=weather)


if __name__ == "__main__":
    main()
