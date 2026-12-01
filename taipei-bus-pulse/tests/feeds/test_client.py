from __future__ import annotations

import gzip

import httpx
import pytest
import respx

from tbp.config import Settings
from tbp.feeds.client import FeedClient, FeedFetchError, FeedFormatError, parse_feed
from tbp.feeds.models import City, FeedName
from tests.conftest import feed_url, fixture_bytes, make_payload

LM = "Tue, 01 Dec 2026 01:04:00 GMT"
TPE_URL = feed_url(City.TPE, FeedName.BUS_DATA)
NTPC_URL = feed_url(City.NTPC, FeedName.BUS_DATA)


def client(settings: Settings) -> FeedClient:
    return FeedClient(settings, retry_delays=(0, 0, 0))


def ok(city: City, lm: str = LM) -> httpx.Response:
    return httpx.Response(
        200, content=fixture_bytes(city, FeedName.BUS_DATA), headers={"Last-Modified": lm}
    )


@respx.mock
async def test_304_returns_none_and_sends_if_modified_since(settings: Settings) -> None:
    route = respx.get(TPE_URL).mock(side_effect=[ok(City.TPE), httpx.Response(304)])
    async with client(settings) as c:
        first = await c.fetch(City.TPE, FeedName.BUS_DATA)
        second = await c.fetch(City.TPE, FeedName.BUS_DATA)
    assert first is not None and len(first.records) == 30 and first.city is City.TPE
    assert second is None
    assert "If-Modified-Since" not in route.calls[0].request.headers
    assert route.calls[1].request.headers["If-Modified-Since"] == LM
    assert route.calls[0].request.headers["User-Agent"] == settings.user_agent


@respx.mock
async def test_last_modified_cache_is_per_city(settings: Settings) -> None:
    tpe = respx.get(TPE_URL).mock(return_value=ok(City.TPE))
    ntpc = respx.get(NTPC_URL).mock(return_value=ok(City.NTPC, "Tue, 01 Dec 2026 02:00:00 GMT"))
    async with client(settings) as c:
        await c.fetch(City.TPE, FeedName.BUS_DATA)
        snap = await c.fetch(City.NTPC, FeedName.BUS_DATA)
        await c.fetch(City.NTPC, FeedName.BUS_DATA)
    assert snap is not None and snap.city is City.NTPC
    assert "If-Modified-Since" not in ntpc.calls[0].request.headers  # TPE's value not reused
    assert ntpc.calls[1].request.headers["If-Modified-Since"] == "Tue, 01 Dec 2026 02:00:00 GMT"
    assert tpe.call_count == 1


@respx.mock
async def test_city_urls(settings: Settings) -> None:
    respx.get(NTPC_URL).mock(return_value=ok(City.NTPC))
    async with client(settings) as c:
        assert c.url_for(City.NTPC, FeedName.BUS_DATA) == NTPC_URL
        snap = await c.fetch(City.NTPC, FeedName.BUS_DATA)
    assert snap is not None and snap.invalid_count == 0


@respx.mock
async def test_5xx_is_retried(settings: Settings) -> None:
    route = respx.get(TPE_URL).mock(
        side_effect=[httpx.Response(503), httpx.ConnectError("boom"), ok(City.TPE)]
    )
    async with client(settings) as c:
        snap = await c.fetch(City.TPE, FeedName.BUS_DATA)
    assert snap is not None
    assert route.call_count == 3


@respx.mock
async def test_persistent_5xx_raises(settings: Settings) -> None:
    route = respx.get(NTPC_URL).mock(return_value=httpx.Response(500))
    async with client(settings) as c:
        with pytest.raises(FeedFetchError, match="NTPC GetBusData"):
            await c.fetch(City.NTPC, FeedName.BUS_DATA)
    assert route.call_count == 4  # 1 + 3 retries


@respx.mock
async def test_404_is_not_retried(settings: Settings) -> None:
    route = respx.get(TPE_URL).mock(return_value=httpx.Response(404))
    async with client(settings) as c:
        with pytest.raises(FeedFetchError):
            await c.fetch(City.TPE, FeedName.BUS_DATA)
    assert route.call_count == 1


@respx.mock
async def test_broken_json_goes_to_quarantine_with_city(settings: Settings) -> None:
    respx.get(NTPC_URL).mock(return_value=httpx.Response(200, content=gzip.compress(b"{not json")))
    async with client(settings) as c:
        with pytest.raises(FeedFormatError):
            await c.fetch(City.NTPC, FeedName.BUS_DATA)
    files = list(settings.quarantine_dir.glob("NTPC-GetBusData-*.gz"))
    assert len(files) == 1
    assert gzip.decompress(files[0].read_bytes()) == b"{not json"


@respx.mock
async def test_missing_businfo_goes_to_quarantine(settings: Settings) -> None:
    body = gzip.compress('{"EssentialInfo": {}}'.encode("utf-8-sig"))
    respx.get(TPE_URL).mock(return_value=httpx.Response(200, content=body))
    async with client(settings) as c:
        with pytest.raises(FeedFormatError):
            await c.fetch(City.TPE, FeedName.BUS_DATA)
    assert [p.name.split("-")[0] for p in settings.quarantine_dir.iterdir()] == ["TPE"]


@pytest.mark.parametrize("bom", [True, False])
def test_with_and_without_bom(bom: bool) -> None:
    raw = make_payload(
        "2026/12/01 09:04:00",
        [{"RouteID": 1, "StopID": 2, "EstimateTime": "60", "GoBack": "0"}],
        bom=bom,
    )
    assert gzip.decompress(raw).startswith(b"\xef\xbb\xbf") is bom
    snap = parse_feed(City.NTPC, FeedName.ESTIMATE_TIME, raw)
    assert len(snap.records) == 1 and snap.invalid_count == 0


def test_invalid_records_are_counted() -> None:
    raw = make_payload(
        "2026/12/01 09:04:00",
        [{"RouteID": 1, "StopID": 2, "EstimateTime": "60", "GoBack": "0"}, {"RouteID": "x"}],
    )
    snap = parse_feed(City.TPE, FeedName.ESTIMATE_TIME, raw)
    assert len(snap.records) == 1 and snap.invalid_count == 1


def test_plain_json_without_gzip_is_accepted() -> None:
    raw = gzip.decompress(make_payload("2026/12/01 09:04:00", []))
    assert parse_feed(City.TPE, FeedName.BUS_DATA, raw).records == []


def test_gzip_bomb_is_rejected() -> None:
    from tbp.feeds.client import decode_payload

    bomb = gzip.compress(b'{"BusInfo": [], "x": "' + b"a" * 5_000_000 + b'"}')
    assert len(bomb) < 20_000
    with pytest.raises(FeedFormatError, match="exceeds 1000000 bytes"):
        decode_payload(bomb, max_decoded=1_000_000)
    assert decode_payload(bomb, max_decoded=6_000_000)["BusInfo"] == []
    with pytest.raises(FeedFormatError, match="truncated"):
        decode_payload(bomb[:-20])


@respx.mock
async def test_oversized_response_is_rejected(settings: Settings) -> None:
    s = settings.model_copy(update={"max_feed_bytes": 1000})
    respx.get(TPE_URL).mock(return_value=ok(City.TPE))
    async with FeedClient(s, retry_delays=()) as c:
        with pytest.raises(FeedFormatError, match="limit 1000|exceeds 1000"):
            await c.fetch(City.TPE, FeedName.BUS_DATA)


@respx.mock
async def test_redirects_are_not_followed(settings: Settings) -> None:
    respx.get(TPE_URL).mock(
        return_value=httpx.Response(302, headers={"Location": "https://evil.example/x.gz"})
    )
    evil = respx.get("https://evil.example/x.gz").mock(return_value=ok(City.TPE))
    async with client(settings) as c:
        with pytest.raises(FeedFetchError):
            await c.fetch(City.TPE, FeedName.BUS_DATA)
    assert not evil.called
