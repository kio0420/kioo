from __future__ import annotations

import gzip
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from tbp.config import Settings
from tbp.feeds.models import City, FeedName

FIXTURES = Path(__file__).parent / "fixtures"
FIXTURE_DIRS: dict[City, Path] = {City.TPE: FIXTURES / "tpe", City.NTPC: FIXTURES / "ntpc"}
TEST_URLS: dict[City, str] = {
    City.TPE: "https://feeds.test/blobbus/",
    City.NTPC: "https://feeds.test/ntpcbus/",
}
BASE_URL = TEST_URLS[City.TPE]  # backwards-compatible name


def feed_url(city: City, feed: FeedName) -> str:
    return f"{TEST_URLS[city]}{feed.value}.gz"


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        base_url=TEST_URLS[City.TPE],
        city_base_urls={City.NTPC: TEST_URLS[City.NTPC]},
        data_dir=tmp_path / "data",
        poll_interval_s=15,
        flush_interval_s=3600,
        http_timeout_s=2,
        web_dir=tmp_path / "no-web",
    )


def fixture_path(city: City, feed: FeedName) -> Path:
    return FIXTURE_DIRS[city] / f"{feed.value}.sample.gz"


def fixture_bytes(city: City, feed: FeedName) -> bytes:
    return fixture_path(city, feed).read_bytes()


def fixture_json(city: City, feed: FeedName) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(
        gzip.decompress(fixture_bytes(city, feed)).decode("utf-8-sig")
    )
    return data


def available_fixtures() -> list[tuple[City, FeedName]]:
    return [(c, f) for c in City for f in FeedName if fixture_path(c, f).exists()]


def make_payload(update_time: str, records: list[dict[str, Any]], *, bom: bool = True) -> bytes:
    """Build a feed payload in the official format (gzip; UTF-8 with BOM like Taipei, or
    without BOM like New Taipei)."""
    obj = {
        "EssentialInfo": {
            "Location": {"name": "台北市"},
            "UpdateTime": update_time,
            "CoordinateSystem": "WGS84",
        },
        "BusInfo": records,
    }
    return gzip.compress(
        json.dumps(obj, ensure_ascii=False).encode("utf-8-sig" if bom else "utf-8")
    )


@pytest.fixture
def payload() -> Callable[..., bytes]:
    return make_payload
