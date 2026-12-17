"""scripts/build_mrt.py: the trip planner's Taipei Metro file, all three copies (no network)."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "build_mrt.py"


@pytest.fixture
def bm() -> ModuleType:
    spec = importlib.util.spec_from_file_location("build_mrt", SCRIPT)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def test_committed_file_is_up_to_date(bm: ModuleType) -> None:
    for out in bm.OUTS:
        assert out.read_text(encoding="utf-8") == bm.render(), out


def test_station_key_joins_names_across_files(bm: ModuleType) -> None:
    assert bm.station_key("台北車站") == "台北車"
    assert bm.station_key("捷運台北車站出口M8") == "台北車"
    assert bm.station_key("新埔民生") == "新埔民生"
    assert bm.station_key("新埔站") == "新埔"


def test_services_are_consistent(bm: ModuleType) -> None:
    data = json.loads(bm.render())
    assert set(data["lines"]) == set(bm.LINES)
    assert len(data["services"]) == len(bm.SERVICES)
    for s in data["services"]:
        n = len(s["stations"])
        assert n >= 2
        assert len(s["run"]) == n - 1
        assert len(s["dwell"]) == n
        assert all(30 <= r <= 600 for r in s["run"]), s["id"]
        assert all(k in data["stations"] for k in s["stations"])
        for day in ("weekday", "holiday"):
            spans = s["headways"][day]
            assert spans and spans[0][0] == 360 and spans[-1][1] == 1440, (s["id"], day)
            assert all(a[1] == b[0] for a, b in zip(spans, spans[1:], strict=False))
    # only the Circular line's headway is an estimate
    assert [s["id"] for s in data["services"] if s.get("headways_estimated")] == ["Y-1"]
    for st in data["stations"].values():
        assert 121.3 < st["lon"] < 121.7 and 24.9 < st["lat"] < 25.2
