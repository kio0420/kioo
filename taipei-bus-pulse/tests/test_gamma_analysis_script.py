"""scripts/gamma_analysis.py: the daily recompute only runs on a history it has not seen."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


@pytest.fixture(scope="module")
def ga() -> ModuleType:
    sys.path.insert(0, str(SCRIPTS))
    spec = importlib.util.spec_from_file_location("gamma_analysis", SCRIPTS / "gamma_analysis.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_is_new(ga: ModuleType) -> None:
    hist = {"created_at": "2026-12-18T12:05:00Z"}
    assert ga.is_new(hist, None)
    assert ga.is_new(hist, {"created_at": "2026-12-17T12:30:00Z"})
    assert not ga.is_new(hist, {"created_at": "2026-12-18T12:30:00Z"})
    assert not ga.is_new(hist, {"created_at": "2026-12-18T12:05:00Z"})


def test_result_names(ga: ModuleType) -> None:
    for name in ("headway.json", "own-eta.json"):
        assert ga.RESULT_NAME_RE.match(name)
    for name in ("../x.json", "a/b.json", "x.js", "Headway.json"):
        assert not ga.RESULT_NAME_RE.match(name)
