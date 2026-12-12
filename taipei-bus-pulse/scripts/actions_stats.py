"""Daily sampling on GitHub Actions for the stats page (.github/workflows/tbp-sample.yml).

Raw data never goes into the repository: it lives in short-lived workflow artifacts.

  slot          Which sampling window is open now (07:00-09:30, 12:00-13:00, 17:00-19:30
                Taipei) and how many seconds to collect; written as step outputs.
  publish       Merge the rolling history with new days of raw samples, derive them, keep the
                last 10 weekdays and 4 weekend days and export each kind's JSON files.
  fetch-stats   Download the newest stats export made on main (used by deploy.yml).

Standard library only (deploy.yml runs it with the runner's python3); the `gh` CLI does the
authenticated API calls and `tbp` (inside `uv run`) does the data work.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any

TAIPEI = timezone(timedelta(hours=8))
# (name, start, end) in Taipei time. A run may start up to EARLY before `start`
# (scheduled runs are often late, so the crons fire a little early).
SLOTS = (
    ("am", time(7, 0), time(9, 30)),
    ("noon", time(12, 0), time(13, 0)),
    ("pm", time(17, 0), time(19, 30)),
)
EARLY = timedelta(minutes=90)
MAX_COLLECT_S = 3 * 3600
MIN_COLLECT_S = 300
# Sampled days kept per kind of day; each kind is exported on its own (out/<kind>/).
WINDOW_DAYS = {"weekday": 10, "weekend": 4}
HISTORY = "tbp-history"
STATS = "tbp-stats"
RAW_RE = re.compile(r"^tbp-raw-(\d{4}-\d{2}-\d{2})-([a-z0-9-]+)$")
STATS_NAME_RE = re.compile(r"^(?:(?:weekday|weekend)/)?[A-Za-z0-9_-]+\.json$")
# Tables kept in the history artifact (everything the stats export reads). The rest of the
# raw data is only needed by `tbp derive` and is dropped once a day is derived.
KEEP_RAW = ("bus_positions", "fetch_log")
DROP_RAW = ("eta_snapshots", "bus_events")
NOTES = {
    "weekday": "GitHub Actions 自動取樣・平日（週一至週五，臺北時間每天 07:00–09:30、12:00–13:00、"
    "17:00–19:30），最近 {n} 個取樣日：{days}",
    "weekend": "GitHub Actions 自動取樣・假日（週六、週日，時段同平日；國定假日未另外區分），"
    "最近 {n} 個取樣日：{days}",
}


def kind_of(day: date) -> str:
    return "weekend" if day.weekday() >= 5 else "weekday"


def keep_days(days: Iterable[date], windows: dict[str, int]) -> dict[str, list[date]]:
    """The newest `windows[kind]` days of each kind (oldest first)."""
    out: dict[str, list[date]] = {k: [] for k in windows}
    for d in sorted(days):
        out[kind_of(d)].append(d)
    return {k: v[-windows[k] :] if windows[k] > 0 else [] for k, v in out.items()}


# --- slot ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Slot:
    name: str
    day: date
    seconds: int


def current_slot(now: datetime, minutes: str = "") -> Slot:
    """The window open at `now` and how long to collect; seconds == 0 means skip."""
    local = now.astimezone(TAIPEI)
    if minutes.strip():
        secs = max(60, min(int(float(minutes) * 60), MAX_COLLECT_S))
        return Slot(f"manual-{local:%H%M}", local.date(), secs)
    for name, start, end in SLOTS:
        start_at = datetime.combine(local.date(), start, TAIPEI)
        end_at = datetime.combine(local.date(), end, TAIPEI)
        if start_at - EARLY <= local < end_at:
            secs = min(int((end_at - local).total_seconds()), MAX_COLLECT_S)
            return Slot(name, local.date(), secs if secs >= MIN_COLLECT_S else 0)
    return Slot("none", local.date(), 0)


# --- artifacts ----------------------------------------------------------------------------


def gh_api(path: str, *args: str) -> bytes:
    return subprocess.run(["gh", "api", *args, path], check=True, capture_output=True).stdout


def list_artifacts(repo: str, name: str | None = None) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for page in range(1, 21):
        q = f"per_page=100&page={page}" + (f"&name={name}" if name else "")
        batch = json.loads(gh_api(f"repos/{repo}/actions/artifacts?{q}"))["artifacts"]
        out += batch
        if len(batch) < 100:
            break
    return out


def usable(artifacts: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Unexpired artifacts made by runs on main (never a branch or a fork's run)."""
    return [
        a
        for a in artifacts
        if not a.get("expired") and (a.get("workflow_run") or {}).get("head_branch") == "main"
    ]


def newest(artifacts: Iterable[dict[str, Any]], name: str) -> dict[str, Any] | None:
    named = [a for a in artifacts if a.get("name") == name]
    return max(named, key=lambda a: str(a.get("created_at", ""))) if named else None


def raw_by_day(artifacts: Iterable[dict[str, Any]]) -> dict[date, list[dict[str, Any]]]:
    days: dict[date, list[dict[str, Any]]] = {}
    for a in artifacts:
        m = RAW_RE.match(str(a.get("name", "")))
        if m:
            days.setdefault(date.fromisoformat(m.group(1)), []).append(a)
    return days


def safe_extract(zf: zipfile.ZipFile, dest: Path, *, flat_re: re.Pattern[str] | None = None) -> int:
    """Extract regular files only, refusing paths that leave `dest` (or, with `flat_re`,
    anything but top-level files whose names match it)."""
    dest = dest.resolve()
    n = 0
    for info in zf.infolist():
        if info.is_dir():
            continue
        name = info.filename
        if flat_re is not None and not flat_re.match(name):
            raise ValueError(f"unexpected file in artifact: {name!r}")
        target = (dest / name).resolve()
        if name.startswith(("/", "\\")) or not target.is_relative_to(dest) or target == dest:
            raise ValueError(f"unsafe path in artifact: {name!r}")
        target.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(info) as src, target.open("wb") as dst:
            shutil.copyfileobj(src, dst)
        n += 1
    return n


def download(repo: str, artifact: dict[str, Any], dest: Path, **kw: Any) -> int:
    tmp = dest.parent / f".artifact-{artifact['id']}.zip"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(gh_api(f"repos/{repo}/actions/artifacts/{int(artifact['id'])}/zip"))
    try:
        with zipfile.ZipFile(tmp) as zf:
            n = safe_extract(zf, dest, **kw)
    finally:
        tmp.unlink(missing_ok=True)
    print(f"downloaded {artifact['name']} ({n} files)")
    return n


# --- lake housekeeping --------------------------------------------------------------------


def _date_dirs(lake: Path) -> Iterable[tuple[Path, date]]:
    for d in lake.glob("**/city=*/date=*"):
        try:
            yield d, date.fromisoformat(d.name.removeprefix("date="))
        except ValueError:
            continue


def lake_days(lake: Path) -> set[date]:
    """Days that have bus positions in the lake."""
    return {day for d, day in _date_dirs(lake / "bus_positions")}


def new_days(
    raw: dict[date, list[dict[str, Any]]], done: set[date], today: date, include_today: bool
) -> list[date]:
    return sorted(d for d in raw if d not in done and (d < today or include_today))


def prune(lake: Path, keep: set[date]) -> None:
    """Drop raw tables only needed by derive, days outside `keep`, and all but the newest
    static snapshot of each table and city."""
    for name in DROP_RAW:
        shutil.rmtree(lake / name, ignore_errors=True)
    for table in (*(lake / t for t in KEEP_RAW), lake / "derived"):
        for d, day in list(_date_dirs(table)):
            if day not in keep:
                shutil.rmtree(d)
    for city_dir in lake.glob("static/*/city=*"):
        snaps = sorted(_date_dirs_in(city_dir), key=lambda x: x[1])
        for d, _ in snaps[:-1]:
            shutil.rmtree(d)


def _date_dirs_in(city_dir: Path) -> Iterable[tuple[Path, date]]:
    for d in city_dir.glob("date=*"):
        try:
            yield d, date.fromisoformat(d.name.removeprefix("date="))
        except ValueError:
            continue


# --- commands -----------------------------------------------------------------------------


def set_outputs(**values: object) -> None:
    lines = "".join(
        f"{k}={str(v).lower() if isinstance(v, bool) else v}\n" for k, v in values.items()
    )
    print(lines, end="")
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(lines)


def tbp(*args: str, check: bool = True) -> int:
    print("+ tbp", " ".join(args), flush=True)
    return subprocess.run(["tbp", *args], check=check).returncode


def cmd_slot(args: argparse.Namespace) -> None:
    s = current_slot(datetime.now(UTC), args.minutes)
    set_outputs(slot=s.name, day=s.day.isoformat(), seconds=s.seconds)


def day_complete(now: datetime) -> bool:
    """Whether today's last sampling window has ended (Taipei time)."""
    local = now.astimezone(TAIPEI)
    return local.time() >= SLOTS[-1][2]


def cmd_publish(args: argparse.Namespace) -> None:
    repo = os.environ["GITHUB_REPOSITORY"]
    lake = Path(args.lake)
    now = datetime.now(TAIPEI)
    today = now.date()
    # After the last window today is complete and can be published (and kept) right away.
    complete = day_complete(now)
    include_today = args.include_today or complete
    arts = usable(list_artifacts(repo))
    hist = newest(arts, HISTORY)
    if hist:
        download(repo, hist, lake)
    done = lake_days(lake)
    raw = raw_by_day(arts)
    todo = new_days(raw, done, today, include_today)
    print(f"history: {sorted(map(str, done)) or 'none'}; new days: {[str(d) for d in todo]}")
    if not todo:
        set_outputs(changed=False, save_history=False)
        return
    for day in todo:
        for a in raw[day]:
            download(repo, a, lake)
    if tbp("sync-static", check=False):
        print("::warning::static sync failed; using the stored route and stop snapshot")
    tbp("compact")  # merges part files of every day before today
    for day in todo:
        tbp("derive", "--date", day.isoformat())
    windows = {"weekday": args.weekdays, "weekend": args.weekends}
    kept = keep_days(lake_days(lake), windows)
    prune(lake, {d for v in kept.values() for d in v})
    out = Path(args.out)
    shutil.rmtree(out, ignore_errors=True)
    exported = 0
    for kind, days in kept.items():
        if not days:
            continue
        listed = "、".join(f"{d.month}/{d.day}" for d in days)
        failed = tbp(
            "export-stats",
            "--from", days[0].isoformat(),
            "--to", days[-1].isoformat(),
            "--days", kind,
            "--out", str(out / kind),
            "--note", NOTES[kind].format(n=len(days), days=listed),
            check=False,
        )  # fmt: skip
        if failed:
            print(f"::warning::no {kind} statistics exported (exit {failed})")
        else:
            exported += 1
    if not exported:
        raise SystemExit("error: nothing was exported")
    # A run that included today's partial data must not become the history: the rest of
    # today's samples would then be skipped as already done.
    set_outputs(changed=True, save_history=complete or not args.include_today)


def cmd_fetch_stats(args: argparse.Namespace) -> None:
    repo = os.environ["GITHUB_REPOSITORY"]
    a = newest(usable(list_artifacts(repo, STATS)), STATS)
    if a is None:
        print("no sampled statistics yet; the committed sample stays")
        return
    out = Path(args.out)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    download(repo, a, out, flat_re=STATS_NAME_RE)


def main(argv: Sequence[str] | None = None) -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("slot")
    s.add_argument("--minutes", default="", help="manual run: collect this long")
    s.set_defaults(func=cmd_slot)
    s = sub.add_parser("publish")
    s.add_argument("--lake", default="data/lake")
    s.add_argument("--out", required=True)
    s.add_argument("--weekdays", type=int, default=WINDOW_DAYS["weekday"])
    s.add_argument("--weekends", type=int, default=WINDOW_DAYS["weekend"])
    s.add_argument("--include-today", action="store_true")
    s.set_defaults(func=cmd_publish)
    s = sub.add_parser("fetch-stats")
    s.add_argument("--out", required=True)
    s.set_defaults(func=cmd_fetch_stats)
    args = p.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as e:
        err = (e.stderr or b"").decode(errors="replace").strip()
        sys.exit(f"error: {' '.join(map(str, e.cmd))} failed ({e.returncode}) {err}")
