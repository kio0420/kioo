"""scripts/build_pages.py: stop snapshots for the map's fallback (no network)."""

from __future__ import annotations

import gzip
import importlib.util
import json
import re
import shutil
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "build_pages.py"
# What the source served in place of GetStop.gz on 2026-12-03 (abridged).
ERROR_PAGE = gzip.compress(
    b'<!doctype html><html lang="en"><head><title>HTTP Status 500 \xe2\x80\x93 Internal Server '
    b"Error</title></head><body><h1>HTTP Status 500</h1><p>java.lang.OutOfMemoryError: Java "
    b"heap space</p></body></html>"
)


@pytest.fixture
def bp() -> ModuleType:
    spec = importlib.util.spec_from_file_location("build_pages", SCRIPT)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def feed(n: int = 1200, *, bom: bool = True) -> bytes:
    stops = [
        {
            "Id": i,
            "routeId": 7 + i % 3,
            "goBack": str(i % 2),
            "seqNo": i,
            "nameZh": f"站{i}",
            "longitude": "121.5",
            "latitude": "25.03",
        }
        for i in range(n)
    ]
    body = json.dumps(
        {"EssentialInfo": {"UpdateTime": "2026/12/03 10:00:00"}, "BusInfo": stops},
        ensure_ascii=False,
    )
    return gzip.compress(body.encode("utf-8-sig" if bom else "utf-8"))


def test_error_page_is_rejected(bp: ModuleType) -> None:
    with pytest.raises(ValueError, match="HTML error page"):
        bp.snapshot_from_feed(ERROR_PAGE)


@pytest.mark.parametrize("bom", [True, False])
def test_feed_to_compact_snapshot(bp: ModuleType, bom: bool) -> None:
    snap = bp.snapshot_from_feed(feed(bom=bom))
    assert snap["update_time"] == "2026/12/03 10:00:00"
    assert snap["stops"][1] == [1, 8, 1, 1, "站1", 121.5, 25.03]
    assert len(snap["stops"]) == 1200


def test_too_few_or_bad_stops_are_rejected(bp: ModuleType) -> None:
    with pytest.raises(ValueError, match="valid stops"):
        bp.snapshot_from_feed(feed(10))
    bad = bp.snapshot_from_feed(feed())
    bad["stops"] = [[*r[:5], 0.0, 0.0] for r in bad["stops"]]  # (0, 0) coordinates
    with pytest.raises(ValueError):
        bp.validate_snapshot(bad)


def make_fetch(live: bytes | Exception, published: bytes | Exception) -> Any:
    def fetch(url: str) -> bytes:
        res = published if url.endswith(".json") else live
        if isinstance(res, Exception):
            raise res
        return res

    return fetch


def published_copy(bp: ModuleType) -> bytes:
    snap = bp.snapshot_from_feed(feed())
    snap["update_time"] = "published"
    return json.dumps(snap).encode()


def test_live_first(bp: ModuleType, tmp_path: Path) -> None:
    snap, source = bp.stop_snapshot(
        "TPE", fetch=make_fetch(feed(), published_copy(bp)), seeds=tmp_path
    )
    assert source == "live GetStop" and snap["update_time"] == "2026/12/03 10:00:00"


def test_broken_live_uses_published_copy(bp: ModuleType, tmp_path: Path) -> None:
    snap, source = bp.stop_snapshot(
        "TPE", fetch=make_fetch(ERROR_PAGE, published_copy(bp)), seeds=tmp_path
    )
    assert source == "published copy" and snap["update_time"] == "published"


def test_then_seed_then_nothing(bp: ModuleType, tmp_path: Path) -> None:
    fetch = make_fetch(ERROR_PAGE, OSError("404"))
    assert bp.stop_snapshot("TPE", fetch=fetch, seeds=tmp_path) is None
    seed = bp.snapshot_from_feed(feed())
    seed["update_time"] = "seed"
    (tmp_path / "TPE.json.gz").write_bytes(gzip.compress(json.dumps(seed).encode()))
    snap, source = bp.stop_snapshot("TPE", fetch=fetch, seeds=tmp_path)
    assert source == "committed seed" and snap["update_time"] == "seed"


def test_write_stop_snapshots_never_fails(bp: ModuleType, tmp_path: Path) -> None:
    out = tmp_path / "out"
    out.mkdir()
    used = bp.write_stop_snapshots(
        out, fetch=make_fetch(ERROR_PAGE, OSError("down")), seeds=tmp_path
    )
    assert used == {} and not list(out.iterdir())
    used = bp.write_stop_snapshots(out, fetch=make_fetch(feed(), OSError("down")), seeds=tmp_path)
    assert used == {"TPE": "live GetStop", "NTPC": "live GetStop"}
    assert json.loads((out / "stops-NTPC.json").read_text(encoding="utf-8"))["stops"]


@pytest.mark.parametrize("city", ["TPE", "NTPC"])
def test_committed_seeds_are_valid(bp: ModuleType, city: str) -> None:
    snap = bp.validate_snapshot(
        json.loads(gzip.decompress((bp.SEEDS / f"{city}.json.gz").read_bytes()))
    )
    assert len(snap["stops"]) > 25_000


def test_main_build_has_everything_the_beta_has(bp: ModuleType, tmp_path: Path) -> None:
    # since 2026-12-23 the main copy has the beta's new look, 資料分析 page and extras, since
    # 2026-12-24 its 資料分析 additions and trip planner, and since 2026-12-26 its map-page
    # features (MAP_PAGE_FILES); anything new in the beta (BETA_TESTING) is not in it yet
    bp.build("", tmp_path / "main")
    main = tmp_path / "main"
    names = {p.name for p in main.iterdir()}
    assert set(bp.MAIN_FILES) | {"config.js"} <= names
    for name in ("plan-view.js", "route-card.js", "bike.js", *bp.MAP_PAGE_FILES, *bp.MAIN_DATA):
        assert name in names
    for name in (*bp.GAMMA_ONLY, *bp.BETA_TESTING, *(set(bp.GAMMA_DATA) - set(bp.MAIN_DATA))):
        assert name not in names
    html = (main / "index.html").read_text(encoding="utf-8")
    for href in ("./stats.html", "./analysis.html"):
        assert href in html
    for page in ("index.html", "stats.html", "analysis.html"):
        text = (main / page).read_text(encoding="utf-8")
        assert "測試版" not in text and "伽瑪版" not in text, page
    for name in ("own-eta.json", "eta-error.json", "bunching.json"):
        assert (main / "analysis" / name).is_file()
    assert (main / "analysis" / "headway.json").is_file()
    assert (main / "analysis" / "trip-range.json").is_file()
    assert (main / "analysis" / "daily-weather.json").is_file()
    assert (main / "stats-data" / "stats.json").is_file()
    assert (main / "stats-data-sample" / "stats.json").is_file()


# Files of the beta not yet in the main copy, and files that differ in more than their labels.
# Both empty since 2026-12-26, when the beta's map-page features (clicking a route stop on the
# map, the 今天表定 box and bus types, the 捷運站資訊卡 and its station search, the 路線健檢 link
# under a route's name) went into the main copy; the next beta-only feature goes here.
BETA_TESTING_NEW: set[str] = set()
BETA_TESTING_CHANGED: set[str] = set()


def test_main_and_beta_differ_only_in_their_labels() -> None:
    root = Path(__file__).resolve().parents[1]
    beta_names = sorted(p.name for p in (root / "web-beta").iterdir() if p.is_file())
    main_names = sorted(p.name for p in (root / "web").iterdir() if p.is_file())
    assert main_names == sorted(set(beta_names) - BETA_TESTING_NEW)
    for name in main_names:
        if name in BETA_TESTING_CHANGED:
            continue
        beta = (root / "web-beta" / name).read_text(encoding="utf-8")
        beta = beta.replace(' <span class="beta">測試版</span>', "").replace("（測試版）", "")
        assert (root / "web" / name).read_text(encoding="utf-8") == beta, name


def test_beta_and_gamma_builds_have_the_analysis_page(bp: ModuleType, tmp_path: Path) -> None:
    for label, flag in (("測試版", "beta"), ("伽瑪版", "gamma")):
        bp.build("", tmp_path / flag, **{flag: True})
        out = tmp_path / flag
        names = {p.name for p in out.iterdir()}
        assert {
            "index.html",
            "stats.html",
            "stats.js",
            "stats-clean.js",
            "config.js",
            "mrt-trtc.json",
            "analysis.html",
            "analysis.js",
            "analysis.css",
            "extras.js",
            "extras-core.js",
        } <= names
        for name in ("own-eta.json", "eta-error.json", "bunching.json"):
            assert (out / "analysis" / name).is_file()
        # Posted versus actual headways: gamma, and the beta for its 路線健檢 (2026-12-23).
        assert (out / "analysis" / "headway.json").is_file()
        # The planner's slow times: beta and gamma (the file comes from tbp-analysis.yml).
        assert (out / "analysis" / "trip-range.json").is_file()
        html = (out / "index.html").read_text(encoding="utf-8")
        assert label in html
        assert "./analysis.html" in html
        assert ("nav.js" in names) == (flag == "beta")
        for name in bp.GAMMA_ONLY:
            assert (name in names) == (flag == "gamma")
        for name in (*bp.BETA_TESTING, *bp.GAMMA_DATA):
            assert name in names
        assert label in (out / "analysis.html").read_text(encoding="utf-8")
        assert (out / "stats-data" / "stats.json").is_file()
        assert (out / "stats-data-sample" / "stats.json").is_file()
    assert "伽瑪版" not in (tmp_path / "beta" / "index.html").read_text(encoding="utf-8")


def test_gamma_publishes_newer_analysis_results(bp: ModuleType, tmp_path: Path) -> None:
    # tbp-analysis.yml recomputes the results every day on main; deploy.yml fetches them.
    newer = tmp_path / "newer"
    newer.mkdir()
    good = {"version": 1, "days": ["2026-12-18"], "total": {}}
    (newer / "headway.json").write_text(json.dumps(good), encoding="utf-8")
    (newer / "bunching.json").write_text('{"version": 1, "days": []}', encoding="utf-8")
    (newer / "own-eta.json").write_text("not json", encoding="utf-8")
    trip = {"version": 1, "days": ["2026-12-22"], "columns": {}}
    (newer / "trip-range.json").write_text(json.dumps(trip), encoding="utf-8")
    for flag in ("beta", "gamma"):
        bp.build("", tmp_path / flag, analysis_src=newer, **{flag: True})
    bp.build("", tmp_path / "main", analysis_src=newer)
    gamma = tmp_path / "gamma" / "analysis"
    assert json.loads((gamma / "headway.json").read_text(encoding="utf-8")) == good
    # Files that fail the check (or are missing) fall back to the committed ones.
    committed = bp.ANALYSIS_SRC
    for name in ("bunching.json", "own-eta.json", "eta-error.json"):
        assert (gamma / name).read_bytes() == (committed / name).read_bytes()
    # Since 2026-12-23 the beta takes the newer results too, with the same check.
    beta = tmp_path / "beta" / "analysis"
    for name in ("bunching.json", "own-eta.json", "eta-error.json"):
        assert (beta / name).read_bytes() == (committed / name).read_bytes()
    # And the main copy since 2026-12-24.
    main = tmp_path / "main" / "analysis"
    for name in ("bunching.json", "own-eta.json", "eta-error.json"):
        assert (main / name).read_bytes() == (committed / name).read_bytes()
    for out in (gamma, beta, main):
        assert json.loads((out / "trip-range.json").read_text(encoding="utf-8")) == trip
        assert json.loads((out / "headway.json").read_text(encoding="utf-8")) == good


def test_gamma_publishes_the_summary_only_when_written(
    bp: ModuleType, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # summary.json (scripts/llm_summary.py) is committed by hand; until then the page hides it.
    src = tmp_path / "analysis"
    shutil.copytree(bp.ANALYSIS_SRC, src)
    (src / "summary.json").unlink(missing_ok=True)
    monkeypatch.setattr(bp, "ANALYSIS_SRC", src)
    bp.build("", tmp_path / "g1", gamma=True)
    assert not (tmp_path / "g1" / "analysis" / "summary.json").exists()
    (src / "summary.json").write_text(
        '{"version": 1, "days": ["2026-12-20"], "text": "x"}', "utf-8"
    )
    bp.build("", tmp_path / "g2", gamma=True)
    bp.build("", tmp_path / "b2", beta=True)
    assert (tmp_path / "g2" / "analysis" / "summary.json").is_file()
    # the beta has the 白話摘要 slot since 2026-12-23
    assert (tmp_path / "b2" / "analysis" / "summary.json").is_file()
    # and the main copy since 2026-12-24
    bp.build("", tmp_path / "m2")
    assert (tmp_path / "m2" / "analysis" / "summary.json").is_file()


def test_analysis_results_check(bp: ModuleType, tmp_path: Path) -> None:
    f = tmp_path / "a.json"
    assert not bp.valid_analysis(f)
    for text, ok in (
        ('{"version": 1, "days": ["2026-12-18"]}', True),
        ('{"version": 2, "days": ["2026-12-18"]}', False),
        ('{"version": 1, "days": []}', False),
        ("[1, 2]", False),
        ("{", False),
    ):
        f.write_text(text, encoding="utf-8")
        assert bp.valid_analysis(f) is ok, text
    f.write_text('{"version": 1, "days": ["x"], "pad": "' + "x" * bp.MAX_ANALYSIS_FILE + '"}')
    assert not bp.valid_analysis(f)


# The beta's new look (2026-12-17) changed only its pages and style sheets.
BETA_REDESIGNED = {
    "index.html",
    "style.css",
    "stats.html",
    "stats.css",
    "analysis.html",
}
# Files the gamma has and the beta keeps nowhere or differently. Gamma-only testing started
# 2026-12-18 with light rail, the Airport MRT and YouBike in the trip planner; those, the
# 表定和實際班距 / 等車時間 sections and the rest moved over on 2026-12-23.
GAMMA_TESTING = {
    "analysis.css",
    "rail-extra.json",  # the beta publishes web-gamma's copy (build_pages.GAMMA_DATA)
    "youbike-stations.json",  # the same
    "planner-transit-extra.test.mjs",  # the beta's: planner-rail-extra / planner-bike
    "mrt-station.test.mjs",  # the beta's reads web-gamma/rail-extra.json
    "mrt-stations.json",  # the beta publishes web-gamma's copy (build_pages.GAMMA_DATA)
}
GAMMA_TESTING_IDS: set[str] = set()


def test_beta_pages_keep_the_ids_their_scripts_use() -> None:
    root = Path(__file__).resolve().parents[1]
    for page in ("index.html", "stats.html", "analysis.html"):
        ids = set(
            re.findall(r'id="([^"]+)"', (root / "web-gamma" / page).read_text(encoding="utf-8"))
        )
        beta = set(
            re.findall(r'id="([^"]+)"', (root / "web-beta" / page).read_text(encoding="utf-8"))
        )
        assert ids - GAMMA_TESTING_IDS <= beta, (page, sorted(ids - beta))
        for href in ("./", "./stats.html", "./analysis.html"):
            assert f'href="{href}"' in (root / "web-beta" / page).read_text(encoding="utf-8")


def test_copies_differ_only_in_their_labels() -> None:
    root = Path(__file__).resolve().parents[1]
    for name in sorted(p.name for p in (root / "web-gamma").iterdir() if p.is_file()):
        if name in BETA_REDESIGNED or name in GAMMA_TESTING:
            continue
        gamma = (root / "web-gamma" / name).read_bytes().replace("伽瑪版".encode(), b"X")
        beta = (root / "web-beta" / name).read_bytes().replace("測試版".encode(), b"X")
        assert beta == gamma, name


def stats_dir(tmp_path: Path, **files: Any) -> Path:
    src = tmp_path / "src"
    src.mkdir()
    for name, obj in files.items():
        body = obj if isinstance(obj, str) else json.dumps(obj)
        (src / f"{name}.json").write_text(body, encoding="utf-8")
    return src


def test_stats_data_copied_when_valid(bp: ModuleType, tmp_path: Path) -> None:
    src = stats_dir(tmp_path, stats={"version": 1}, **{"routes-TPE": {"routes": {}}})
    out = tmp_path / "out"
    out.mkdir()
    assert bp.copy_stats_data(src, out) == ["routes-TPE.json", "stats.json"]
    assert json.loads((out / "stats-data" / "stats.json").read_text())["version"] == 1


@pytest.mark.parametrize(
    "files",
    [
        {},
        {"stats": {"version": 99}},
        {"stats": {"version": 1}, "segments-TPE": "{not json"},
        {"stats": [1, 2]},
    ],
)
def test_bad_stats_data_is_skipped(bp: ModuleType, tmp_path: Path, files: dict[str, Any]) -> None:
    out = tmp_path / "out"
    out.mkdir()
    assert bp.copy_stats_data(stats_dir(tmp_path, **files), out) == []
    assert not (out / "stats-data").exists()


def test_beta_build_prefers_a_valid_newer_export(bp: ModuleType, tmp_path: Path) -> None:
    src = stats_dir(tmp_path, stats={"version": 1, "sample_note": "newer"})
    bp.build("", tmp_path / "beta", beta=True, stats_src=src)
    got = json.loads((tmp_path / "beta" / "stats-data" / "stats.json").read_text())
    assert got["sample_note"] == "newer"
    assert not (tmp_path / "beta" / "stats-data" / "shapes-TPE.json").exists()
    # the committed sample is still published next to it
    committed = sorted(p.name for p in (bp.WEB_BETA / "stats-data").glob("*.json"))
    assert sorted(p.name for p in (tmp_path / "beta" / "stats-data-sample").iterdir()) == committed


@pytest.mark.parametrize("files", [None, {"stats": {"version": 99}}])
def test_beta_build_falls_back_to_the_committed_sample(
    bp: ModuleType, tmp_path: Path, files: dict[str, Any] | None
) -> None:
    src = tmp_path / "missing" if files is None else stats_dir(tmp_path, **files)
    bp.build("", tmp_path / "beta", beta=True, stats_src=src)
    committed = sorted(p.name for p in (bp.WEB_BETA / "stats-data").glob("*.json"))
    for d in ("stats-data", "stats-data-sample"):
        assert sorted(p.name for p in (tmp_path / "beta" / d).iterdir()) == committed


def test_stats_file_names_are_checked(bp: ModuleType, tmp_path: Path) -> None:
    src = stats_dir(tmp_path, stats={"version": 1}, **{"x y": {}})
    out = tmp_path / "out"
    out.mkdir()
    assert bp.copy_stats_data(src, out) == []


def test_beta_build_publishes_weekday_and_weekend_exports(bp: ModuleType, tmp_path: Path) -> None:
    src = tmp_path / "src"
    for kind in ("weekday", "weekend"):
        (src / kind).mkdir(parents=True)
        (src / kind / "stats.json").write_text(json.dumps({"version": 1, "days": kind}))
    bp.build("", tmp_path / "beta", beta=True, stats_src=src)
    for d, kind in (("stats-data", "weekday"), ("stats-data-weekend", "weekend")):
        assert json.loads((tmp_path / "beta" / d / "stats.json").read_text())["days"] == kind
    assert (tmp_path / "beta" / "stats-data-sample" / "stats.json").exists()


def test_weekend_only_export_keeps_the_sample_as_default(bp: ModuleType, tmp_path: Path) -> None:
    (tmp_path / "src" / "weekend").mkdir(parents=True)
    (tmp_path / "src" / "weekend" / "stats.json").write_text(json.dumps({"version": 1}))
    bp.build("", tmp_path / "beta", beta=True, stats_src=tmp_path / "src")
    sample = (bp.WEB_BETA / "stats-data" / "stats.json").read_text()
    assert (tmp_path / "beta" / "stats-data" / "stats.json").read_text() == sample
    assert (tmp_path / "beta" / "stats-data-weekend" / "stats.json").exists()


# Page elements of the beta that the main copy does not have yet (BETA_TESTING_NEW). Empty since
# 2026-12-26, when route-card, route-sched and mrt-card went into the main copy.
MAP_PAGE_TESTING_IDS: set[str] = set()


def test_main_pages_have_the_ids_of_the_beta_planner_and_analysis_page() -> None:
    # since 2026-12-24 the main copy has the beta's trip planner and 資料分析 page, and since
    # 2026-12-26 its map page
    root = Path(__file__).resolve().parents[1]
    for page in ("index.html", "analysis.html"):
        main, beta = (
            set(re.findall(r'id="([^"]+)"', (root / d / page).read_text(encoding="utf-8")))
            for d in ("web", "web-beta")
        )
        assert main == beta - MAP_PAGE_TESTING_IDS, (page, sorted(main ^ beta))


def test_every_copy_publishes_the_committed_full_day_exports(
    bp: ModuleType, tmp_path: Path
) -> None:
    for kind in ("main", "beta", "gamma"):
        bp.build("", tmp_path / kind, beta=kind == "beta", gamma=kind == "gamma")
        for name in (bp.FULLDAY_DIR, bp.FULLDAY_WEEKEND_DIR):
            committed = sorted(p.name for p in (bp.WEB_BETA / name).glob("*.json"))
            assert "stats.json" in committed
            got = sorted(p.name for p in (tmp_path / kind / name).iterdir())
            assert got == committed, (kind, name)
