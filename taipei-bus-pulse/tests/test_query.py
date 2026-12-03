from __future__ import annotations

import gzip
from datetime import datetime
from typing import Any

import httpx
import pytest
import respx
from typer.testing import CliRunner

from tbp.catalog import RouteCatalog
from tbp.cli import app
from tbp.config import Settings
from tbp.feeds.client import parse_feed
from tbp.feeds.models import TAIPEI, City, FeedName
from tbp.query import RouteNotFoundError, eta_text, normalize, route_eta, search_routes
from tests.conftest import feed_url, fixture_bytes, make_payload


def route(rid: int, name: str, **kw: Any) -> dict[str, Any]:
    return {"id": rid, "name_zh": name, "providers": kw.pop("providers", ["甲"]), **kw}


@pytest.fixture
def cat() -> RouteCatalog:
    c = RouteCatalog()
    c.add_city(
        City.TPE,
        [
            route(1, "307"),
            route(2, "307西藏三民"),
            route(3, "1307"),
            route(4, "紅25"),
            route(5, "臺北觀光巴士"),
            route(6, "藍1"),
        ],
        [],
        [],
        "test",
    )
    c.add_city(
        City.NTPC,
        [
            route(11, "藍38", departure_zh="樹林", destination_zh="板橋"),
            route(12, "藍3"),
            route(13, "台北小城-大坪林"),
            route(14, "紅2"),
        ],
        [],
        [],
        "test",
    )
    return c


def names(matches: list[Any]) -> list[tuple[str, str]]:
    return [(m.city.value, m.name_zh) for m in matches]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("台北", "臺北"), ("ＢＲ　３０７", "br307"), ("藍 ３８", "藍38"), ("臺", "臺")],
)
def test_normalize(raw: str, expected: str) -> None:
    assert normalize(raw) == expected


def test_order_exact_prefix_contains(cat: RouteCatalog) -> None:
    assert names(search_routes("307", catalog=cat)) == [
        ("TPE", "307"),  # exact
        ("TPE", "307西藏三民"),  # prefix
        ("TPE", "1307"),  # contains
    ]


def test_both_cities_and_natural_order(cat: RouteCatalog) -> None:
    assert names(search_routes("藍", catalog=cat)) == [
        ("TPE", "藍1"),
        ("NTPC", "藍3"),
        ("NTPC", "藍38"),
    ]
    assert names(search_routes("紅", catalog=cat)) == [("NTPC", "紅2"), ("TPE", "紅25")]


def test_tai_and_full_width(cat: RouteCatalog) -> None:
    assert names(search_routes("台北", catalog=cat)) == [
        ("TPE", "臺北觀光巴士"),
        ("NTPC", "台北小城-大坪林"),
    ]
    assert names(search_routes("臺北小城", catalog=cat)) == [("NTPC", "台北小城-大坪林")]
    assert names(search_routes("藍３８", catalog=cat)) == [("NTPC", "藍38")]
    assert names(search_routes("  藍 38 ", catalog=cat)) == [("NTPC", "藍38")]


def test_city_filter_and_fields(cat: RouteCatalog) -> None:
    assert names(search_routes("藍", [City.NTPC], catalog=cat)) == [
        ("NTPC", "藍3"),
        ("NTPC", "藍38"),
    ]
    m = search_routes("藍38", catalog=cat)[0]
    assert (m.city, m.route_id, m.departure_zh, m.destination_zh, m.providers, m.rank) == (
        City.NTPC,
        11,
        "樹林",
        "板橋",
        ("甲",),
        0,
    )
    assert search_routes("不存在", catalog=cat) == []


# ------------------------------------------------------------------ route_eta

T = "2026/12/01 10:23:30"
NOW = datetime(2026, 12, 1, 10, 24, tzinfo=TAIPEI)


def eta_catalog() -> RouteCatalog:
    c = RouteCatalog()
    stop = lambda i, gb, seq, name, pgp=0: {  # noqa: E731
        "id": i,
        "route_id": 50,
        "go_back": gb,
        "seq_no": seq,
        "name_zh": name,
        "lon": 121.5,
        "lat": 25.0,
        "pgp": pgp,
    }
    c.add_city(
        City.NTPC,
        [route(50, "藍50", departure_zh="A", destination_zh="B")],
        [{"path_attribute_id": 500, "route_id": 50}],
        # deliberately unsorted: back before go, seq out of order
        [
            stop(13, 1, 1, "返1"),
            stop(12, 0, 2, "去2", -1),
            stop(11, 0, 1, "去1"),
            stop(14, 1, 2, "返2", 1),
            stop(15, 0, 3, "去3"),
            stop(16, 1, 3, "返3"),
        ],
        "test",
    )
    return c


def etas() -> Any:
    rows = [
        {"RouteID": "50", "StopID": "11", "EstimateTime": "45", "GoBack": "0"},
        {"RouteID": "50", "StopID": "12", "EstimateTime": "200", "GoBack": "0"},
        {"RouteID": "50", "StopID": "15", "EstimateTime": "-2", "GoBack": "0"},
        {"RouteID": "50", "StopID": "13", "EstimateTime": "-1", "GoBack": "2"},
        {"RouteID": "50", "StopID": "14", "EstimateTime": "-3", "GoBack": "3"},
        {"RouteID": "50", "StopID": "16", "EstimateTime": "-4", "GoBack": "1"},
        {"RouteID": "99", "StopID": "11", "EstimateTime": "5", "GoBack": "0"},  # other route
    ]
    return parse_feed(City.NTPC, FeedName.ESTIMATE_TIME, make_payload(T, rows, bom=False))


def bus(car: int, plate: str, sub: int, dt: str = "2026-12-01 10:23:20") -> dict[str, Any]:
    return {
        "ProviderID": 1,
        "StationID": 1,
        "BusID": plate,
        "CarType": "5",
        "CarID": car,
        "DutyStatus": "1",
        "BusStatus": "0",
        "RouteID": str(sub),
        "GoBack": "0",
        "Longitude": "121.5",
        "Latitude": "25.0",
        "Speed": "20",
        "Azimuth": "90",
        "DataTime": dt,
    }


def test_route_eta_order_and_text() -> None:
    eta = route_eta(City.NTPC, 50, catalog=eta_catalog(), etas=etas(), now=NOW)
    assert [(s.go_back, s.seq_no, s.name_zh) for s in eta.stops] == [
        (0, 1, "去1"),
        (0, 2, "去2"),
        (0, 3, "去3"),
        (1, 1, "返1"),
        (1, 2, "返2"),
        (1, 3, "返3"),
    ]
    assert [s.text for s in eta.stops] == [
        "進站中",
        "3 分",
        "交管不停靠",
        "尚未發車",
        "末班車已過",
        "今日未營運",
    ]
    assert [s.minutes for s in eta.stops][:2] == [0, 3]
    assert eta.stops[1].pgp_text == "只能下車" and eta.stops[4].pgp_text == "只能上車"
    assert [s.name_zh for s in eta.direction(1)] == ["返1", "返2", "返3"]
    assert eta.update_time is not None and eta.city is City.NTPC


def test_route_eta_buses_and_last_stop() -> None:
    buses = parse_feed(
        City.NTPC,
        FeedName.BUS_DATA,
        make_payload(
            T,
            [
                bus(7, "AAA-1", 500),
                bus(8, "BBB-2", 999),  # other route
                bus(9, "OLD-3", 500, "2026-12-01 10:10:00"),  # older than 5 minutes
            ],
            bom=False,
        ),
    )
    events = parse_feed(
        City.NTPC,
        FeedName.BUS_EVENT,
        make_payload(
            T,
            [
                {
                    **bus(7, "AAA-1", 500),
                    "StopID": "11",
                    "CarOnStop": "1",
                    "DataTime": "2026-12-01 10:22:00",
                },
                {
                    **bus(7, "AAA-1", 500),
                    "StopID": "12",
                    "CarOnStop": "0",
                    "DataTime": "2026-12-01 10:23:00",
                },
            ],
            bom=False,
        ),
    )
    eta = route_eta(
        City.NTPC, 50, catalog=eta_catalog(), etas=etas(), buses=buses, events=events, now=NOW
    )
    assert [(b.bus_id, b.last_stop_name, b.last_event) for b in eta.buses] == [
        ("AAA-1", "去2", "離站")
    ]


def test_route_eta_rejects_other_city_snapshots() -> None:
    tpe = parse_feed(City.TPE, FeedName.ESTIMATE_TIME, make_payload(T, []))
    with pytest.raises(ValueError):
        route_eta(City.NTPC, 50, catalog=eta_catalog(), etas=tpe)
    with pytest.raises(RouteNotFoundError):
        route_eta(City.TPE, 50, catalog=eta_catalog(), etas=tpe)


def test_eta_text() -> None:
    assert eta_text(0, 125) == "2 分"
    assert eta_text(-1, None) == "尚未發車"
    assert eta_text(None, None) == "無資料"


# ------------------------------------------------------------------ CLI (respx, no network)


def mock_city(city: City) -> None:
    for feed in (
        FeedName.ROUTE,
        FeedName.STOP,
        FeedName.ESTIMATE_TIME,
        FeedName.BUS_DATA,
        FeedName.BUS_EVENT,
    ):
        respx.get(feed_url(city, feed)).mock(
            return_value=httpx.Response(200, content=fixture_bytes(city, feed))
        )


@respx.mock
def test_cli_query_list_and_route(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    for k, v in {
        "TBP_DATA_DIR": str(settings.data_dir),
        "TBP_BASE_URL": settings.url_for(City.TPE),
        "TBP_CITY_BASE_URLS": f'{{"NTPC": "{settings.url_for(City.NTPC)}"}}',
    }.items():
        monkeypatch.setenv(k, v)
    from tbp.config import get_settings

    get_settings.cache_clear()
    mock_city(City.TPE)
    mock_city(City.NTPC)
    runner = CliRunner()
    env = {"COLUMNS": "200"}
    listed = runner.invoke(app, ["query", "6", "--list"], env=env)
    assert listed.exit_code == 0, listed.output
    assert "臺北市" in listed.output and "新北市" in listed.output  # 617 / 622 / 藍... in both
    one = runner.invoke(app, ["query", "--city", "TPE", "--route-id", "10422"], env=env)
    assert one.exit_code == 0, one.output
    assert "617" in one.output and "目前在線上的車" in one.output
    missing = runner.invoke(app, ["query", "沒有這條"], env=env)
    assert missing.exit_code == 1
    get_settings.cache_clear()


def test_render_does_not_parse_markup_from_feed_data(cat: RouteCatalog) -> None:
    import io

    from rich.console import Console

    from tbp.query import RouteMatch
    from tbp.render import print_matches

    m = RouteMatch(
        city=City.TPE,
        route_id=1,
        name_zh="[/x]",
        departure_zh="[link=https://evil.example]甲",
        destination_zh="乙",
        providers=("[bold]X客運",),
        rank=0,
    )
    out = io.StringIO()
    print_matches(Console(file=out, width=200, color_system=None), [m])
    text = out.getvalue()
    assert "[/x]" in text and "[link=https://evil.example]甲" in text and "[bold]X客運" in text


ERROR_PAGE = gzip.compress(b"<!doctype html><html><title>HTTP Status 500</title></html>")


@respx.mock
def test_cli_query_with_one_city_broken(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Taipei's GetStop is an error page: New Taipei queries still work, with a warning."""
    for k, v in {
        "TBP_DATA_DIR": str(settings.data_dir),
        "TBP_BASE_URL": settings.url_for(City.TPE),
        "TBP_CITY_BASE_URLS": f'{{"NTPC": "{settings.url_for(City.NTPC)}"}}',
    }.items():
        monkeypatch.setenv(k, v)
    from tbp.config import get_settings

    get_settings.cache_clear()
    mock_city(City.NTPC)
    respx.get(feed_url(City.TPE, FeedName.ROUTE)).mock(
        return_value=httpx.Response(200, content=fixture_bytes(City.TPE, FeedName.ROUTE))
    )
    respx.get(feed_url(City.TPE, FeedName.STOP)).mock(
        return_value=httpx.Response(200, content=ERROR_PAGE)
    )
    try:
        res = CliRunner().invoke(
            app,
            ["query", "--city", "NTPC", "--city", "TPE", "--route-id", "16487"],
            env={"COLUMNS": "200"},
        )
        assert res.exit_code == 0, res.output
        assert "臺北市的路線／站牌資料暫時無法取得" in res.output
        assert "藍38" in res.output
    finally:
        get_settings.cache_clear()
