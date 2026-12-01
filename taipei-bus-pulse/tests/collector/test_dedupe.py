from __future__ import annotations

from datetime import datetime, timedelta

from tbp.collector.dedupe import EtaChangeFilter, EventDeduper, PositionDeduper
from tbp.feeds.client import parse_feed
from tbp.feeds.models import TAIPEI, City, EtaRecord, FeedName
from tests.conftest import fixture_bytes

T0 = datetime(2026, 12, 1, 9, 0, tzinfo=TAIPEI)
TPE, NTPC = City.TPE, City.NTPC


def positions(city: City = TPE) -> list:  # type: ignore[type-arg]
    return parse_feed(city, FeedName.BUS_DATA, fixture_bytes(city, FeedName.BUS_DATA)).records


def test_position_deduper_drops_repeats() -> None:
    recs = positions()
    d = PositionDeduper()
    first = d.filter(TPE, recs)
    assert len(first) == len({(r.car_id, r.data_time) for r in recs})
    assert d.filter(TPE, recs) == []
    changed = recs[0].model_copy(update={"data_time": recs[0].data_time + timedelta(seconds=20)})
    assert d.filter(TPE, [*recs, changed]) == [changed]


def test_same_car_in_two_cities_is_two_cars() -> None:
    rec = positions(NTPC)[0]
    d = PositionDeduper()
    assert d.filter(NTPC, [rec]) == [rec]
    assert d.filter(TPE, [rec]) == [rec]  # identical car_id + data_time, other city
    assert d.filter(NTPC, [rec]) == []


def test_round_history_is_per_city() -> None:
    """NTPC rounds must not push TPE keys out of TPE's 2-round window."""
    rec = positions()[0]
    d = PositionDeduper(rounds=2)
    d.filter(TPE, [rec])
    for _ in range(5):
        d.filter(NTPC, positions(NTPC))
    assert d.filter(TPE, [rec]) == []


def test_position_deduper_memory_is_bounded() -> None:
    recs = positions()
    d = PositionDeduper(rounds=2)
    for i in range(10):
        d.filter(
            TPE,
            [r.model_copy(update={"data_time": r.data_time + timedelta(minutes=i)}) for r in recs],
        )
    assert len(d) <= 2 * len(recs)


def test_event_deduper_key_includes_stop_and_flag() -> None:
    recs = parse_feed(TPE, FeedName.BUS_EVENT, fixture_bytes(TPE, FeedName.BUS_EVENT)).records
    d = EventDeduper()
    d.filter(TPE, recs)
    other_stop = recs[0].model_copy(update={"stop_id": recs[0].stop_id + 1})
    assert d.filter(TPE, [recs[0], other_stop]) == [other_stop]
    assert d.filter(NTPC, [recs[0]]) == [recs[0]]


def eta(value: int | None, code: int = 0) -> EtaRecord:
    return EtaRecord(route_id=1, stop_id=2, go_back=0, eta_seconds=value, eta_code=code)


def test_eta_filter_threshold() -> None:
    f = EtaChangeFilter(threshold_s=30)
    assert len(f.filter(TPE, [eta(600)], T0)) == 1
    assert f.filter(TPE, [eta(580)], T0 + timedelta(seconds=20)) == []
    assert f.filter(TPE, [eta(590)], T0 + timedelta(seconds=40)) == []
    assert len(f.filter(TPE, [eta(571)], T0 + timedelta(seconds=60))) == 1


def test_eta_filter_key_includes_city() -> None:
    f = EtaChangeFilter()
    assert len(f.filter(TPE, [eta(600)], T0)) == 1
    assert len(f.filter(NTPC, [eta(600)], T0)) == 1  # same route/stop ids, other city
    assert f.filter(NTPC, [eta(580)], T0 + timedelta(seconds=20)) == []


def test_eta_filter_code_change() -> None:
    f = EtaChangeFilter()
    f.filter(TPE, [eta(None, -1)], T0)
    assert f.filter(TPE, [eta(None, -1)], T0 + timedelta(seconds=20)) == []
    assert len(f.filter(TPE, [eta(300)], T0 + timedelta(seconds=40))) == 1
    assert len(f.filter(TPE, [eta(None, -3)], T0 + timedelta(seconds=60))) == 1


def test_eta_filter_forces_store_after_5_minutes() -> None:
    f = EtaChangeFilter()
    f.filter(TPE, [eta(None, -1)], T0)
    assert f.filter(TPE, [eta(None, -1)], T0 + timedelta(minutes=4, seconds=59)) == []
    assert len(f.filter(TPE, [eta(None, -1)], T0 + timedelta(minutes=5))) == 1
    assert f.filter(TPE, [eta(None, -1)], T0 + timedelta(minutes=9)) == []


def test_eta_filter_bounded() -> None:
    f = EtaChangeFilter(max_entries=10)
    f.filter(TPE, [EtaRecord(route_id=1, stop_id=i, eta_seconds=60) for i in range(25)], T0)
    assert len(f) <= 13
