from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

import pytest

from tbp.feeds.client import parse_feed
from tbp.feeds.models import (
    BusPosition,
    BusStatus,
    EtaCode,
    EtaGoBack,
    EtaRecord,
    FeedName,
    GoBack,
    parse_headway_minutes,
)
from tests.conftest import fixture_bytes, fixture_json


@pytest.mark.parametrize("feed", list(FeedName))
def test_all_fixtures_parse(feed: FeedName) -> None:
    snap = parse_feed(feed, fixture_bytes(feed))
    assert snap.invalid_count == 0
    assert len(snap.records) == len(fixture_json(feed)["BusInfo"])
    assert snap.update_time.utcoffset() == timedelta(hours=8)
    assert snap.fetched_at.tzinfo is not None


def test_bus_position_sub_route_id_comes_from_route_id() -> None:
    raw = fixture_json(FeedName.BUS_DATA)["BusInfo"][0]
    pos = BusPosition.model_validate(raw)
    assert pos.sub_route_id == int(raw["RouteID"])
    assert not hasattr(pos, "route_id")
    assert pos.data_time.tzinfo is not None
    assert pos.data_time.astimezone(UTC) == datetime(2026, 12, 1, 1, 3, 41, tzinfo=UTC)


def test_eta_route_id_comes_from_route_id() -> None:
    raw = fixture_json(FeedName.ESTIMATE_TIME)["BusInfo"][0]
    eta = EtaRecord.model_validate(raw)
    assert eta.route_id == int(raw["RouteID"])
    assert not hasattr(eta, "sub_route_id")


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
    raw = dict(fixture_json(FeedName.BUS_DATA)["BusInfo"][0])
    raw.update(BusStatus="7", CarType="6", GoBack="", Azimuth="65535")
    with caplog.at_level(logging.WARNING):
        pos = BusPosition.model_validate(raw)
        BusPosition.model_validate(raw)
    assert pos.bus_status is None and pos.car_type is None and pos.go_back is None
    assert pos.azimuth is None
    assert sum("BusStatus" in r.message and "'7'" in r.message for r in caplog.records) <= 1


def test_known_codes() -> None:
    raw = fixture_json(FeedName.BUS_DATA)["BusInfo"][0]
    pos = BusPosition.model_validate(raw)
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
    snap = parse_feed(FeedName.ROUTE, fixture_bytes(FeedName.ROUTE))
    r = snap.records[0]
    assert r.peak_headway == 11 and r.off_peak_headway == 16
    assert r.path_attribute_id == 104220 and r.id == 10422
