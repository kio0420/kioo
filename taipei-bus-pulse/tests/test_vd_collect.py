from __future__ import annotations

import gzip
import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "vd_collect.py"
spec = importlib.util.spec_from_file_location("vd_collect", SCRIPT)
assert spec and spec.loader
vd = importlib.util.module_from_spec(spec)
sys.modules["vd_collect"] = vd
spec.loader.exec_module(vd)


def feed(clock: str) -> bytes:
    text = f"<VDInfoSet><ExchangeTime>2026/12/28T{clock}</ExchangeTime><VDInfo/></VDInfoSet>"
    return gzip.compress(text.encode())


class Clock:
    now = 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


def test_keeps_each_file_once_and_survives_failures(tmp_path: Path) -> None:
    answers = iter(
        [
            (feed("07:01:02"), "a"),
            None,  # unchanged
            OSError("no connection"),
            (b"<html>busy</html>", "x"),
            (feed("07:06:02")[:-12], "x"),  # cut off
            (feed("07:06:02"), "b"),
            (feed("07:06:02"), "c"),  # the same data again
        ]
    )
    asked = []

    def get(etag: str | None) -> tuple[bytes, str | None] | None:
        asked.append(etag)
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return answer

    clock = Clock()
    assert vd.collect(tmp_path, 7 * vd.PAUSE_S, get, clock, clock.sleep) == 2
    names = sorted(p.name for p in tmp_path.iterdir())
    assert names == ["2026-12-28T070102.xml.gz", "2026-12-28T070602.xml.gz"]
    assert (tmp_path / names[1]).read_bytes() == feed("07:06:02")
    assert asked == [None, "a", "a", "a", "a", "a", "b"]


def test_only_detector_files_have_a_stamp() -> None:
    for body in (b"", b"<html>", gzip.compress(b"<VDInfoSet/>"), b"0" * (vd.MAX_BYTES + 1)):
        with pytest.raises(ValueError):
            vd.stamp(body)
