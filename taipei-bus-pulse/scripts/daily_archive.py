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
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import actions_stats as a  # noqa: E402 - the sampling helpers, reused read-only
import day_weather  # noqa: E402

ARCHIVE = "tbp-daily"  # the artifact tbp-daily.yml uploads
PATH_RE = re.compile(
    r"^(?:index\.json|\d{4}-\d{2}-\d{2}/(?:summary\.json|routes\.parquet|segments\.parquet|dwell\.parquet|weather\.json))$"
)
DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def is_new(history: dict[str, object], archive: dict[str, object] | None) -> bool:
    """True when `history` was made after the newest archive (or there is none)."""
    return archive is None or str(history.get("created_at", "")) > str(
        archive.get("created_at", "")
    )


def kept_days(out: Path) -> set[str]:
    return {p.name for p in out.iterdir() if p.is_dir() and DAY_RE.match(p.name)}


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
    args = p.parse_args()
    repo = os.environ["GITHUB_REPOSITORY"]
    out = Path(args.out)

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
