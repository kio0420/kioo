"""scripts/actions_stats.py: the weekday sampling pipeline's pure parts (no network)."""

from __future__ import annotations

import importlib.util
import io
import sys
import zipfile
from datetime import date, datetime
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "actions_stats.py"


@pytest.fixture(scope="module")
def ac() -> ModuleType:
    spec = importlib.util.spec_from_file_location("actions_stats", SCRIPT)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def taipei(ac: ModuleType, hh: int, mm: int) -> datetime:
    return datetime(2026, 12, 14, hh, mm, tzinfo=ac.TAIPEI)


@pytest.mark.parametrize(
    ("hh", "mm", "slot", "seconds"),
    [
        (6, 47, "am", 9780),  # cron time: until 09:30 (2 h 43 min)
        (5, 45, "am", 10800),  # very early: capped at 3 h
        (7, 30, "am", 7200),  # late start still ends at 09:30
        (9, 27, "am", 0),  # under 5 minutes left: skip
        (11, 47, "noon", 4380),
        (17, 10, "pm", 8400),
        (20, 0, "none", 0),
        (3, 0, "none", 0),
    ],
)
def test_current_slot(ac: ModuleType, hh: int, mm: int, slot: str, seconds: int) -> None:
    s = ac.current_slot(taipei(ac, hh, mm))
    assert (s.name, s.seconds, s.day) == (slot, seconds, date(2026, 12, 14))


def test_slot_uses_taipei_date_for_utc_times(ac: ModuleType) -> None:
    # 22:47 UTC Sunday is 06:47 Monday in Taipei
    s = ac.current_slot(datetime.fromisoformat("2026-12-13T22:47:00+00:00"))
    assert (s.name, s.day) == ("am", date(2026, 12, 14))


def test_manual_slot(ac: ModuleType) -> None:
    s = ac.current_slot(taipei(ac, 21, 5), "10")
    assert (s.name, s.seconds) == ("manual-2105", 600)
    assert ac.current_slot(taipei(ac, 21, 5), "999").seconds == ac.MAX_COLLECT_S


def art(name: str, created: str = "2026-12-14T00:00:00Z", **kw: Any) -> dict[str, Any]:
    return {
        "id": 1,
        "name": name,
        "created_at": created,
        "expired": False,
        "workflow_run": {"head_branch": "main"},
        **kw,
    }


def test_artifact_selection(ac: ModuleType) -> None:
    arts = [
        art("tbp-history", "2026-12-12T00:00:00Z"),
        art("tbp-history", "2026-12-13T00:00:00Z", id=2),
        art("tbp-history", "2026-12-14T00:00:00Z", expired=True),
        art("tbp-history", "2026-12-15T00:00:00Z", workflow_run={"head_branch": "evil"}),
        art("tbp-raw-2026-12-14-am"),
        art("tbp-raw-2026-12-14-pm"),
        art("tbp-raw-2026-12-15-manual-2105"),
        art("tbp-raw-bad"),
    ]
    ok = ac.usable(arts)
    assert ac.newest(ok, "tbp-history")["id"] == 2
    assert ac.newest(ok, "tbp-stats") is None
    raw = ac.raw_by_day(ok)
    assert {d: len(v) for d, v in raw.items()} == {date(2026, 12, 14): 2, date(2026, 12, 15): 1}
    done = {date(2026, 12, 14)}
    assert ac.new_days(raw, done, date(2026, 12, 15), False) == []
    assert ac.new_days(raw, done, date(2026, 12, 15), True) == [date(2026, 12, 15)]
    assert ac.new_days(raw, set(), date(2026, 12, 16), False) == [
        date(2026, 12, 14),
        date(2026, 12, 15),
    ]


def touch(root: Path, rel: str) -> None:
    p = root / rel / "data.parquet"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"x")


def test_prune_keeps_window_and_latest_static(ac: ModuleType, tmp_path: Path) -> None:
    for d in ("2026-12-10", "2026-12-11", "2026-12-14"):
        for city in ("TPE", "NTPC"):
            touch(tmp_path, f"bus_positions/city={city}/date={d}")
            touch(tmp_path, f"eta_snapshots/city={city}/date={d}")
            touch(tmp_path, f"derived/headways/city={city}/date={d}")
            touch(tmp_path, f"static/stops/city={city}/date={d}")
    assert ac.lake_days(tmp_path) == {date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14)}
    ac.prune(tmp_path, {date(2026, 12, 11), date(2026, 12, 14)})
    assert ac.lake_days(tmp_path) == {date(2026, 12, 11), date(2026, 12, 14)}
    assert not (tmp_path / "eta_snapshots").exists()
    assert not (tmp_path / "derived/headways/city=TPE/date=2026-12-10").exists()
    assert (tmp_path / "derived/headways/city=NTPC/date=2026-12-14").exists()
    assert [p.name for p in (tmp_path / "static/stops/city=TPE").iterdir()] == ["date=2026-12-14"]


def make_zip(files: dict[str, bytes]) -> zipfile.ZipFile:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, body in files.items():
            zf.writestr(name, body)
    return zipfile.ZipFile(buf)


def test_safe_extract(ac: ModuleType, tmp_path: Path) -> None:
    n = ac.safe_extract(
        make_zip({"bus_positions/city=TPE/date=2026-12-14/a.parquet": b"1"}), tmp_path
    )
    assert n == 1 and (tmp_path / "bus_positions/city=TPE/date=2026-12-14/a.parquet").exists()
    for bad in ("../evil", "/etc/evil", "a/../../evil"):
        with pytest.raises(ValueError):
            ac.safe_extract(make_zip({bad: b"1"}), tmp_path / "x")
    with pytest.raises(ValueError):
        ac.safe_extract(make_zip({"sub/stats.json": b"{}"}), tmp_path, flat_re=ac.STATS_NAME_RE)
    assert ac.safe_extract(make_zip({"stats.json": b"{}"}), tmp_path, flat_re=ac.STATS_NAME_RE) == 1


@pytest.mark.parametrize(
    ("hh", "mm", "done"), [(19, 29, False), (19, 30, True), (23, 0, True), (6, 0, False)]
)
def test_day_complete(ac: ModuleType, hh: int, mm: int, done: bool) -> None:
    assert ac.day_complete(taipei(ac, hh, mm)) is done


def test_keep_days_per_kind(ac: ModuleType) -> None:
    days = [date(2026, 12, d) for d in range(1, 22)]  # 2026-12-01 is a Tuesday
    kept = ac.keep_days(days, {"weekday": 3, "weekend": 2})
    assert kept["weekday"] == [date(2026, 12, 17), date(2026, 12, 18), date(2026, 12, 21)]
    assert kept["weekend"] == [date(2026, 12, 19), date(2026, 12, 20)]
    assert ac.keep_days([date(2026, 12, 14)], {"weekday": 10, "weekend": 4})["weekend"] == []


def test_stats_artifact_names(ac: ModuleType) -> None:
    ok = ["stats.json", "weekday/stats.json", "weekend/shapes-TPE.json"]
    bad = ["holiday/stats.json", "weekday/a/b.json", "../stats.json", "weekend/x y.json"]
    assert all(ac.STATS_NAME_RE.match(n) for n in ok)
    assert not any(ac.STATS_NAME_RE.match(n) for n in bad)
