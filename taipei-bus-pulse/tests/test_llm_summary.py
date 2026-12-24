"""scripts/llm_summary.py: the model only words the numbers it is given, and is checked."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


@pytest.fixture
def ls() -> ModuleType:
    spec = importlib.util.spec_from_file_location("llm_summary", SCRIPTS / "llm_summary.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["llm_summary"] = mod
    spec.loader.exec_module(mod)
    return mod


HW_COLS = ["period", "n", "actual_mean_min", "actual_median_min", "posted_min", "ratio",
           "close_pct", "gap_pct", "bunched_pct", "wait_min", "even_wait_min",
           "posted_wait_min"]  # fmt: skip
OWN_COLS = ["h", "n", "off_mae_s", "off_bias_s", "off_p90_s", "off_within60_pct", "own_mae_s",
            "own_bias_s", "own_p90_s", "own_within60_pct", "city_mae_s", "city_bias_s",
            "city_p90_s", "city_within60_pct", "own_better_pct"]  # fmt: skip


def write_results(d: Path) -> None:
    d.mkdir()
    files: dict[str, Any] = {
        "headway.json": {
            "version": 1, "days": ["2026-12-10", "2026-12-20"], "generated_at": "2026-12-21",
            "columns": {"total": HW_COLS},
            "total": [["am", 9, 16, 13, 11.7, 1.37, 19.5, 24, 5, 12.7, 8, 5.8],
                      ["pm", 9, 16.7, 14, 11.6, 1.44, 17.6, 27, 5, 12.9, 8, 5.8],
                      ["all", 9, 16.1, 13.7, 11.9, 1.35, 19.5, 23, 6, 12.5, 8, 6]],
        },
        "own-eta.json": {"columns": {"total": OWN_COLS},
                         "total": [[5, 9, 78.4, 7, 1, 1, 70.2, 6, 1, 1, 1, 1, 1, 1, 1]]},
        "bunching.json": {"by_tenth": [[0, 9, 3.2], [9, 9, 9.6]]},
        "trip-range.json": {"columns": {"ride_city": ["city", "period", "n", "p50", "slow"]},
                            "ride_city": [["TPE", "all", 9, 1.07, 1.33],
                                          ["NTPC", "all", 9, 1.06, 1.31]]},
    }  # fmt: skip
    for name, obj in files.items():
        (d / name).write_text(json.dumps(obj), encoding="utf-8")


GOOD = (
    "這 10 天，有公告班距的路線實際平均 16.1 分一班，是公告的 1.35 倍。"
    "傍晚最不準，是公告的 1.44 倍。平均要等 12.5 分，照公告只要 6 分。"
    "到站前 5 分鐘，官方預估平均差 78 秒，自己推算差 70 秒。"
)


def test_facts(ls: ModuleType, tmp_path: Path) -> None:
    write_results(tmp_path / "a")
    lines, meta = ls.facts(ls.load(str(tmp_path / "a")))
    text = "\n".join(lines)
    assert meta["days"] == ["2026-12-10", "2026-12-20"]
    assert "實際是公告的 1.35 倍" in text and "最不準的時段是傍晚" in text
    assert "官方平均差 78 秒" in text and "自己推算平均差 70 秒" in text
    assert "最前段 3.2%" in text and "臺北市 1.33 倍、新北市 1.31 倍" in text


def test_check(ls: ModuleType, tmp_path: Path) -> None:
    write_results(tmp_path / "a")
    lines, _ = ls.facts(ls.load(str(tmp_path / "a")))
    allowed = ls.allowed_numbers(lines)
    assert ls.check(GOOD, allowed) == []
    probs = ls.check(GOOD.replace("16.1", "16.4"), allowed)
    assert probs and "16.4" in probs[0]
    assert any("簡體" in p for p in ls.check(GOOD.replace("這", "这"), allowed))
    assert any("句" in p for p in ls.check("只有一句。", allowed))
    assert ls.clean("<think>想一想 99 秒</think>\n" + GOOD) == GOOD


def test_retry_then_fail(ls: ModuleType, tmp_path: Path) -> None:
    write_results(tmp_path / "a")
    lines, _ = ls.facts(ls.load(str(tmp_path / "a")))
    answers = iter([GOOD.replace("12.5", "14.8"), GOOD])
    seen: list[list[dict[str, str]]] = []

    def chat(messages: list[dict[str, str]]) -> str:
        seen.append(list(messages))
        return next(answers)

    assert ls.write_summary(chat, lines) == (GOOD, 2)
    assert "14.8" in seen[1][-1]["content"]  # the retry says which number was wrong
    with pytest.raises(ValueError, match="99"):
        ls.write_summary(lambda m: GOOD.replace("78", "99"), lines)


def test_main_writes_the_page_file(
    ls: ModuleType, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    write_results(tmp_path / "a")
    out = tmp_path / "summary.json"
    monkeypatch.setattr(ls, "first_model", lambda base: "qwen-test-14b")
    monkeypatch.setattr(ls, "openai_chat", lambda base, model, t, n: lambda m: GOOD)
    assert ls.main(["--analysis", str(tmp_path / "a"), "--out", str(out)]) == 0
    s = json.loads(out.read_text("utf-8"))
    assert s["version"] == 1 and s["model"] == "qwen-test-14b" and s["text"] == GOOD
    assert s["days"] == ["2026-12-10", "2026-12-20"] and s["tries"] == 1 and s["facts"]
    # Two bad answers: nothing is written.
    out.unlink()
    monkeypatch.setattr(ls, "openai_chat", lambda base, model, t, n: lambda m: "亂寫 123。")
    assert ls.main(["--analysis", str(tmp_path / "a"), "--out", str(out)]) == 1
    assert not out.exists()


def test_runs_on_old_python() -> None:
    # People run this with their own Anaconda, often older than the project's 3.12.
    import ast

    src = (SCRIPTS / "llm_summary.py").read_text(encoding="utf-8")
    ast.parse(src, feature_version=(3, 8))
    for newer in ("from datetime import UTC", "strict=True", "datetime.UTC"):
        assert newer not in src, newer
