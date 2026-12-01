"""In-memory de-duplication of feed records between polling rounds (DESIGN §5.2).

Every key starts with the city: car ids are small integers in New Taipei and 9-digit numbers
in Taipei, and nothing guarantees they never collide. Round history is also kept per city, so
one city's round never pushes the other city's keys out of the window.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Hashable, Iterable
from datetime import datetime, timedelta

from tbp.feeds.models import BusEvent, BusPosition, City, EtaCode, EtaRecord


class _KeyDeduper[R]:
    """Lets a record through only if its key was not seen in the city's last ``rounds`` rounds.

    Memory is bounded: only the keys of each city's most recent ``rounds`` calls are kept.
    """

    def __init__(self, rounds: int = 2) -> None:
        self.rounds = rounds
        self._rounds: dict[City, deque[set[Hashable]]] = {}

    def key(self, city: City, record: R) -> Hashable:  # pragma: no cover - overridden
        raise NotImplementedError

    def filter(self, city: City, records: Iterable[R]) -> list[R]:
        history = self._rounds.setdefault(city, deque(maxlen=self.rounds))
        current: set[Hashable] = set()
        out: list[R] = []
        for r in records:
            k = self.key(city, r)
            seen = k in current or any(k in s for s in history)
            # Remember every key of this round, including already-known ones, so a record
            # repeated round after round stays suppressed while older keys expire.
            current.add(k)
            if not seen:
                out.append(r)
        history.append(current)
        return out

    def __len__(self) -> int:
        return sum(len(s) for h in self._rounds.values() for s in h)


class PositionDeduper(_KeyDeduper[BusPosition]):
    def key(self, city: City, record: BusPosition) -> Hashable:
        return (city, record.car_id, record.data_time)


class EventDeduper(_KeyDeduper[BusEvent]):
    def key(self, city: City, record: BusEvent) -> Hashable:
        return (city, record.car_id, record.stop_id, record.car_on_stop, record.data_time)


EtaKey = tuple[City, int, int, int | None]


class EtaChangeFilter:
    """Keeps only ETA records that changed meaningfully.

    A record for ``(city, route_id, stop_id, go_back)`` is stored when it is new, when its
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
        max_entries: int = 1_000_000,
    ) -> None:
        self.threshold_s = threshold_s
        self.max_age = max_age
        self.max_entries = max_entries
        self._last: dict[EtaKey, tuple[int | None, EtaCode | None, datetime]] = {}

    def filter(
        self, city: City, records: Iterable[EtaRecord], update_time: datetime
    ) -> list[EtaRecord]:
        out: list[EtaRecord] = []
        for r in records:
            key = (city, r.route_id, r.stop_id, None if r.go_back is None else int(r.go_back))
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
