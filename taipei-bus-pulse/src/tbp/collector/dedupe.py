"""In-memory de-duplication of feed records between polling rounds (DESIGN §5.2)."""

from __future__ import annotations

from collections import deque
from collections.abc import Hashable, Iterable
from datetime import datetime, timedelta

from tbp.feeds.models import BusEvent, BusPosition, EtaCode, EtaRecord


class _KeyDeduper[R]:
    """Lets a record through only if its key was not seen in the last ``rounds`` rounds.

    Memory is bounded: only the keys of the most recent ``rounds`` calls are kept.
    """

    def __init__(self, rounds: int = 2) -> None:
        self._rounds: deque[set[Hashable]] = deque(maxlen=rounds)

    def key(self, record: R) -> Hashable:  # pragma: no cover - overridden
        raise NotImplementedError

    def filter(self, records: Iterable[R]) -> list[R]:
        current: set[Hashable] = set()
        out: list[R] = []
        for r in records:
            k = self.key(r)
            seen = k in current or any(k in s for s in self._rounds)
            # Remember every key of this round, including already-known ones, so a record
            # repeated round after round stays suppressed while older keys expire.
            current.add(k)
            if not seen:
                out.append(r)
        self._rounds.append(current)
        return out

    def __len__(self) -> int:
        return sum(len(s) for s in self._rounds)


class PositionDeduper(_KeyDeduper[BusPosition]):
    def key(self, record: BusPosition) -> Hashable:
        return (record.car_id, record.data_time)


class EventDeduper(_KeyDeduper[BusEvent]):
    def key(self, record: BusEvent) -> Hashable:
        return (record.car_id, record.stop_id, record.car_on_stop, record.data_time)


class EtaChangeFilter:
    """Keeps only ETA records that changed meaningfully.

    A record for ``(route_id, stop_id, go_back)`` is stored when it is new, when its
    ``eta_code`` changed, when the ETA moved by more than ``threshold_s`` seconds, or when
    the last stored record is older than ``max_age``.

    "Moved" compares the *predicted arrival time* (``update_time + eta_seconds``), i.e. the
    previous ETA is first reduced by the time elapsed since it was stored. Otherwise a
    normally counting-down ETA would be re-stored every ~30 seconds.
    """

    def __init__(
        self,
        threshold_s: int = 30,
        max_age: timedelta = timedelta(minutes=5),
        max_entries: int = 500_000,
    ) -> None:
        self.threshold_s = threshold_s
        self.max_age = max_age
        self.max_entries = max_entries
        self._last: dict[
            tuple[int, int, int | None], tuple[int | None, EtaCode | None, datetime]
        ] = {}

    def filter(self, records: Iterable[EtaRecord], update_time: datetime) -> list[EtaRecord]:
        out: list[EtaRecord] = []
        for r in records:
            key = (r.route_id, r.stop_id, None if r.go_back is None else int(r.go_back))
            prev = self._last.get(key)
            if prev is None or self._changed(prev, r, update_time):
                self._last[key] = (r.eta_seconds, r.eta_code, update_time)
                out.append(r)
        if len(self._last) > self.max_entries:
            # Drop the oldest half; they will simply be stored again when next seen.
            items = sorted(self._last.items(), key=lambda kv: kv[1][2])
            self._last = dict(items[len(items) // 2 :])
        return out

    def _changed(
        self,
        prev: tuple[int | None, EtaCode | None, datetime],
        r: EtaRecord,
        update_time: datetime,
    ) -> bool:
        prev_eta, prev_code, prev_time = prev
        elapsed = update_time - prev_time
        if elapsed >= self.max_age:
            return True
        if r.eta_code != prev_code:
            return True
        if r.eta_seconds is None or prev_eta is None:
            return (r.eta_seconds is None) != (prev_eta is None)
        expected = prev_eta - elapsed.total_seconds()
        return abs(r.eta_seconds - expected) > self.threshold_s

    def __len__(self) -> int:
        return len(self._last)
