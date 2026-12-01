from __future__ import annotations

import gzip
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from tbp.config import Settings
from tbp.feeds.models import FeedName

FIXTURES = Path(__file__).parent / "fixtures"
BASE_URL = "https://feeds.test/blobbus/"


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        base_url=BASE_URL,
        data_dir=tmp_path / "data",
        poll_interval_s=15,
        flush_interval_s=3600,
        http_timeout_s=2,
        web_dir=tmp_path / "no-web",
    )


def fixture_bytes(feed: FeedName) -> bytes:
    return (FIXTURES / f"{feed.value}.sample.gz").read_bytes()


def fixture_json(feed: FeedName) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(gzip.decompress(fixture_bytes(feed)).decode("utf-8-sig"))
    return data


def make_payload(update_time: str, records: list[dict[str, Any]]) -> bytes:
    """Build a feed payload in the official format (gzip + UTF-8 BOM)."""
    obj = {
        "EssentialInfo": {"UpdateTime": update_time, "CoordinateSystem": "WGS84"},
        "BusInfo": records,
    }
    return gzip.compress(json.dumps(obj, ensure_ascii=False).encode("utf-8-sig"))


@pytest.fixture
def payload() -> Callable[[str, list[dict[str, Any]]], bytes]:
    return make_payload
