"""scripts/daily_archive.py: the daily archive only grows, and only runs on a new history."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


@pytest.fixture
def da() -> ModuleType:
    sys.path.insert(0, str(SCRIPTS))
    spec = importlib.util.spec_from_file_location("daily_archive", SCRIPTS / "daily_archive.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_is_new(da: ModuleType) -> None:
    hist = {"created_at": "2026-12-20T12:05:00Z"}
    assert da.is_new(hist, None)
    assert da.is_new(hist, {"created_at": "2026-12-19T12:30:00Z"})
    assert not da.is_new(hist, {"created_at": "2026-12-20T12:30:00Z"})


def test_archive_paths(da: ModuleType) -> None:
    for name in ("index.json", "2026-12-20/summary.json", "2026-12-20/routes.parquet",
                 "2026-12-20/segments.parquet", "2026-12-20/dwell.parquet",
                 "2026-12-20/weather.json"):  # fmt: skip
        assert da.PATH_RE.match(name)
    for name in ("../index.json", "2026-12-20/../../x.json", "2026-12-20/a.json",
                 "x/summary.json", "2026-12-20/sub/summary.json", "summary.json"):  # fmt: skip
        assert not da.PATH_RE.match(name)


def fake_weather(address: str) -> dict[str, Any]:
    day = address.split("start_date=")[1][:10]
    return {"hourly": {"time": [f"{day}T{h:02d}:00" for h in range(24)],
                       "temperature_2m": [20.0] * 24, "precipitation": [0.0] * 24,
                       "weather_code": [3] * 24, "wind_speed_10m": [5.0] * 24}}  # fmt: skip


ARTIFACTS = {
    "tbp-history": {"id": 1, "name": "tbp-history", "created_at": "2026-12-20T12:05:00Z"},
    "tbp-daily": {"id": 2, "name": "tbp-daily", "created_at": "2026-12-19T12:40:00Z"},
}


def run(da: ModuleType, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, *,
        archive_days: list[str], new_days: list[str], drop: str | None = None,
        archive: bool = True, only_if_new: bool = False) -> dict[str, Any]:  # fmt: skip
    out = tmp_path / "archive"
    seen: dict[str, Any] = {"downloads": [], "tbp": 0}

    def list_artifacts(repo: str, name: str | None = None) -> list[dict[str, Any]]:
        a = ARTIFACTS.get(name or "")
        if a is None or (name == "tbp-daily" and not archive):
            return []
        return [a | {"workflow_run": {"head_branch": "main"}}]

    def download(repo: str, art: dict[str, Any], dest: Path, **kw: Any) -> int:
        seen["downloads"].append(art["name"])
        if art["name"] == "tbp-daily":
            for d in archive_days:
                (dest / d).mkdir(parents=True)
        return 1

    def fake_run(cmd: list[str], check: bool) -> None:
        seen["tbp"] += 1
        for d in new_days:
            (out / d).mkdir(exist_ok=True)
        if drop:
            (out / drop).rmdir()

    monkeypatch.setenv("GITHUB_REPOSITORY", "o/r")
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)
    monkeypatch.setattr(da.a, "list_artifacts", list_artifacts)
    monkeypatch.setattr(da.a, "download", download)
    monkeypatch.setattr(da.subprocess, "run", fake_run)
    monkeypatch.setattr(da.day_weather, "_get", fake_weather)  # never the network
    argv = ["daily_archive.py", "--out", str(out), "--lake", str(tmp_path / "lake")]
    monkeypatch.setattr(sys, "argv", argv + (["--only-if-new"] if only_if_new else []))
    da.main()
    seen["days"] = sorted(da.kept_days(out)) if out.exists() else []
    return seen


def test_old_days_carried_forward(
    da: ModuleType, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    seen = run(da, monkeypatch, tmp_path, archive_days=["2026-12-01", "2026-12-19"],
               new_days=["2026-12-19", "2026-12-20"], only_if_new=True)  # fmt: skip
    assert seen["downloads"] == ["tbp-daily", "tbp-history"]
    assert seen["days"] == ["2026-12-01", "2026-12-19", "2026-12-20"]


def test_first_run_starts_empty(
    da: ModuleType, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    seen = run(da, monkeypatch, tmp_path, archive_days=[], new_days=["2026-12-20"],
               archive=False, only_if_new=True)  # fmt: skip
    assert seen["downloads"] == ["tbp-history"] and seen["days"] == ["2026-12-20"]


def test_nothing_new(da: ModuleType, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    newer = ARTIFACTS["tbp-daily"] | {"created_at": "2026-12-20T13:00:00Z"}
    monkeypatch.setitem(ARTIFACTS, "tbp-daily", newer)
    seen = run(da, monkeypatch, tmp_path, archive_days=["2026-12-20"], new_days=[],
               only_if_new=True)  # fmt: skip
    assert seen["downloads"] == [] and seen["tbp"] == 0


def test_lost_day_stops(da: ModuleType, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    with pytest.raises(SystemExit, match="2026-12-01"):
        run(da, monkeypatch, tmp_path, archive_days=["2026-12-01"], new_days=[],
            drop="2026-12-01")  # fmt: skip


def test_weather_added_to_every_day(
    da: ModuleType, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    run(da, monkeypatch, tmp_path, archive_days=["2026-12-01"], new_days=["2026-12-20"])
    for d in ("2026-12-01", "2026-12-20"):
        assert (tmp_path / "archive" / d / "weather.json").is_file()


def test_weather_failure_is_not_fatal(da: ModuleType, tmp_path: Path) -> None:
    (tmp_path / "2026-12-19").mkdir()
    (tmp_path / "2026-12-20").mkdir()
    (tmp_path / "2026-12-19" / "weather.json").write_text("{}")  # kept as it is

    def broken(address: str) -> Any:
        raise OSError("offline")

    assert da.add_weather(tmp_path, broken) == (0, ["2026-12-20"])
    assert (tmp_path / "2026-12-19" / "weather.json").read_text() == "{}"
    assert not (tmp_path / "2026-12-20" / "weather.json").exists()
    assert da.add_weather(tmp_path, fake_weather) == (1, [])
