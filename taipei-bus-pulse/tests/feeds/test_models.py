from __future__ import annotations

import gzip
import logging
from datetime import UTC, datetime, timedelta

import pytest

from tbp.feeds.client import parse_feed
from tbp.feeds.models import (
    BusPosition,
    BusStatus,
    City,
    EtaCode,
    EtaGoBack,
    EtaRecord,
    FeedName,
    GoBack,
    parse_city,
    parse_headway_minutes,
)
from tests.conftest import available_fixtures, fixture_bytes, fixture_json


def test_fixture_sets_present() -> None:
    have = set(available_fixtures())
    for feed in (
        FeedName.BUS_DATA,
        FeedName.BUS_EVENT,
        FeedName.ESTIMATE_TIME,
        FeedName.ROUTE,
        FeedName.STOP,
    ):
        assert (City.TPE, feed) in have and (City.NTPC, feed) in have
    assert (City.NTPC, FeedName.PATH_DETAIL) in have


@pytest.mark.parametrize(("city", "feed"), available_fixtures())
def test_all_fixtures_parse(city: City, feed: FeedName) -> None:
    snap = parse_feed(city, feed, fixture_bytes(city, feed))
    assert snap.invalid_count == 0
    assert len(snap.records) == len(fixture_json(city, feed)["BusInfo"])
    assert snap.city is city
    assert snap.update_time.utcoffset() == timedelta(hours=8)
    assert snap.fetched_at.tzinfo is not None


def test_bom_presence_differs_by_city() -> None:
    tpe = gzip.decompress(fixture_bytes(City.TPE, FeedName.BUS_DATA))
    ntpc = gzip.decompress(fixture_bytes(City.NTPC, FeedName.BUS_DATA))
    assert tpe.startswith(b"\xef\xbb\xbf")
    assert not ntpc.startswith(b"\xef\xbb\xbf")


def test_city_comes_from_caller_not_essential_info() -> None:
    raw = fixture_bytes(City.NTPC, FeedName.BUS_DATA)
    assert (
        fixture_json(City.NTPC, FeedName.BUS_DATA)["EssentialInfo"]["Location"]["name"] == "台北市"
    )
    assert parse_feed(City.NTPC, FeedName.BUS_DATA, raw).city is City.NTPC


@pytest.mark.parametrize("city", list(City))
def test_bus_position_sub_route_id_comes_from_route_id(city: City) -> None:
    raw = fixture_json(city, FeedName.BUS_DATA)["BusInfo"][0]
    pos = BusPosition.model_validate(raw)
    assert pos.sub_route_id == int(raw["RouteID"])
    assert not hasattr(pos, "route_id")
    assert pos.data_time.tzinfo is not None


def test_bus_position_time_is_taipei() -> None:
    pos = BusPosition.model_validate(fixture_json(City.TPE, FeedName.BUS_DATA)["BusInfo"][0])
    assert pos.data_time.astimezone(UTC) == datetime(2026, 12, 1, 1, 3, 41, tzinfo=UTC)


@pytest.mark.parametrize("city", list(City))
def test_eta_route_id_comes_from_route_id(city: City) -> None:
    raw = fixture_json(city, FeedName.ESTIMATE_TIME)["BusInfo"][0]
    eta = EtaRecord.model_validate(raw)
    assert eta.route_id == int(raw["RouteID"])
    assert not hasattr(eta, "sub_route_id")


def test_ntpc_route_without_genus_parses() -> None:
    raw = fixture_json(City.NTPC, FeedName.ROUTE)["BusInfo"]
    assert all("genus" not in r for r in raw)
    snap = parse_feed(City.NTPC, FeedName.ROUTE, fixture_bytes(City.NTPC, FeedName.ROUTE))
    assert snap.invalid_count == 0 and snap.records[0].path_attribute_id


@pytest.mark.parametrize("code", ["5", "6"])  # NTPC uses 5, TPE uses 6 (both undocumented)
def test_undocumented_car_type_becomes_none(code: str, caplog: pytest.LogCaptureFixture) -> None:
    raw = dict(fixture_json(City.NTPC, FeedName.BUS_DATA)["BusInfo"][0], CarType=code)
    with caplog.at_level(logging.WARNING):
        pos = BusPosition.model_validate(raw)
    assert pos.car_type is None


def test_eta_special_code() -> None:
    eta = EtaRecord.model_validate({"RouteID": 1, "StopID": 2, "EstimateTime": "-3", "GoBack": "3"})
    assert eta.eta_seconds is None
    assert eta.eta_code == EtaCode.LAST_PASSED
    assert eta.go_back == EtaGoBack.LAST_PASSED


def test_eta_seconds() -> None:
    eta = EtaRecord.model_validate(
        {"RouteID": 1, "StopID": 2, "EstimateTime": "125", "GoBack": "0"}
    )
    assert eta.eta_seconds == 125 and eta.eta_code == EtaCode.OK


def test_unknown_codes_do_not_fail_record(caplog: pytest.LogCaptureFixture) -> None:
    raw = dict(fixture_json(City.TPE, FeedName.BUS_DATA)["BusInfo"][0])
    raw.update(BusStatus="7", CarType="6", GoBack="", Azimuth="65535")
    with caplog.at_level(logging.WARNING):
        pos = BusPosition.model_validate(raw)
        BusPosition.model_validate(raw)
    assert pos.bus_status is None and pos.car_type is None and pos.go_back is None
    assert pos.azimuth is None
    assert sum("BusStatus" in r.message and "'7'" in r.message for r in caplog.records) <= 1


def test_known_codes() -> None:
    pos = BusPosition.model_validate(fixture_json(City.TPE, FeedName.BUS_DATA)["BusInfo"][0])
    assert pos.bus_status == BusStatus.NORMAL
    assert pos.go_back == GoBack.BACK


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("0715", 11),
        ("1220", 16),
        ("10", 10),
        ("", None),
        (" ", None),
        ("abc", None),
        ("0000", None),
        ("999", None),
        (None, None),
        ("05", 5),
    ],
)
def test_parse_headway_minutes(value: str | None, expected: int | None) -> None:
    assert parse_headway_minutes(value) == expected


def test_route_headways_parsed() -> None:
    snap = parse_feed(City.TPE, FeedName.ROUTE, fixture_bytes(City.TPE, FeedName.ROUTE))
    r = snap.records[0]
    assert r.peak_headway == 11 and r.off_peak_headway == 16
    assert r.path_attribute_id == 104220 and r.id == 10422


@pytest.mark.parametrize(
    ("value", "city"),
    [
        ("TPE", City.TPE),
        ("ntpc", City.NTPC),
        ("臺北市", City.TPE),
        ("台北", City.TPE),
        ("新北市", City.NTPC),
        ("新北", City.NTPC),
    ],
)
def test_parse_city(value: str, city: City) -> None:
    assert parse_city(value) is city


def test_parse_city_rejects_unknown() -> None:
    with pytest.raises(ValueError):
        parse_city("KHH")


def test_city_names() -> None:
    assert City.TPE.name_zh == "臺北市" and City.NTPC.name_zh == "新北市"
