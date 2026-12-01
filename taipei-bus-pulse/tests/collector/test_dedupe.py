from __future__ import annotations

from datetime import datetime, timedelta

from tbp.collector.dedupe import EtaChangeFilter, EventDeduper, PositionDeduper
from tbp.feeds.client import parse_feed
from tbp.feeds.models import TAIPEI, EtaRecord, FeedName
from tests.conftest import fixture_bytes

T0 = datetime(2026, 12, 1, 9, 0, tzinfo=TAIPEI)


def test_position_deduper_drops_repeats() -> None:
    recs = parse_feed(FeedName.BUS_DATA, fixture_bytes(FeedName.BUS_DATA)).records
    d = PositionDeduper()
    first = d.filter(recs)
    assert len(first) == len({(r.car_id, r.data_time) for r in recs})
    assert d.filter(recs) == []
    changed = recs[0].model_copy(update={"data_time": recs[0].data_time + timedelta(seconds=20)})
    assert d.filter([*recs, changed]) == [changed]


def test_position_deduper_memory_is_bounded() -> None:
    recs = parse_feed(FeedName.BUS_DATA, fixture_bytes(FeedName.BUS_DATA)).records
    d = PositionDeduper(rounds=2)
    for i in range(10):
        d.filter(
            [r.model_copy(update={"data_time": r.data_time + timedelta(minutes=i)}) for r in recs]
        )
    assert len(d) <= 2 * len(recs)


def test_event_deduper_key_includes_stop_and_flag() -> None:
    recs = parse_feed(FeedName.BUS_EVENT, fixture_bytes(FeedName.BUS_EVENT)).records
    d = EventDeduper()
    d.filter(recs)
    other_stop = recs[0].model_copy(update={"stop_id": recs[0].stop_id + 1})
    assert d.filter([recs[0], other_stop]) == [other_stop]


def eta(value: int | None, code: int = 0) -> EtaRecord:
    return EtaRecord(route_id=1, stop_id=2, go_back=0, eta_seconds=value, eta_code=code)


def test_eta_filter_threshold() -> None:
    f = EtaChangeFilter(threshold_s=30)
    assert len(f.filter([eta(600)], T0)) == 1
    # 20 s later the ETA counted down normally (580) -> unchanged
    assert f.filter([eta(580)], T0 + timedelta(seconds=20)) == []
    # 40 s after the stored record: expected 560; 590 is +30 -> not more than 30 -> kept out
    assert f.filter([eta(590)], T0 + timedelta(seconds=40)) == []
    # expected 540 at +60 s; 571 deviates by 31 -> stored
    assert len(f.filter([eta(571)], T0 + timedelta(seconds=60))) == 1


def test_eta_filter_code_change() -> None:
    f = EtaChangeFilter()
    f.filter([eta(None, -1)], T0)
    assert f.filter([eta(None, -1)], T0 + timedelta(seconds=20)) == []
    assert len(f.filter([eta(300)], T0 + timedelta(seconds=40))) == 1
    assert len(f.filter([eta(None, -3)], T0 + timedelta(seconds=60))) == 1


def test_eta_filter_forces_store_after_5_minutes() -> None:
    f = EtaChangeFilter()
    f.filter([eta(None, -1)], T0)
    assert f.filter([eta(None, -1)], T0 + timedelta(minutes=4, seconds=59)) == []
    assert len(f.filter([eta(None, -1)], T0 + timedelta(minutes=5))) == 1
    # counter restarts from the forced store
    assert f.filter([eta(None, -1)], T0 + timedelta(minutes=9)) == []


def test_eta_filter_bounded() -> None:
    f = EtaChangeFilter(max_entries=10)
    f.filter([EtaRecord(route_id=1, stop_id=i, eta_seconds=60) for i in range(25)], T0)
    assert len(f) <= 13
