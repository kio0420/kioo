from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from typing import Any

import pyarrow as pa
import pytest

from tbp.feeds.models import TAIPEI, City
from tbp.storage import db, lake

D = date(2026, 11, 30)
D1 = date(2026, 12, 1)
ROUTE, SUB = 7, 70


def at(h: int, m: int = 0, s: int = 0, day: date = D) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, s, tzinfo=TAIPEI)


def ev(car: int, stop: int, flag: int, t: datetime, city: City = City.TPE) -> dict[str, Any]:
    return {
        "city": city.value,
        "car_id": car,
        "bus_id": f"BUS-{car}",
        "provider_id": 1,
        "station_id": 1,
        "sub_route_id": SUB,
        "go_back": 0,
        "stop_id": stop,
        "car_on_stop": flag,
        "duty_status": 1,
        "bus_status": 0,
        "car_type": 1,
        "data_time": t,
        "fetched_at": t,
        "feed_update_time": t,
    }


def eta_row(stop: int, t: datetime, seconds: int | None, code: int = 0) -> dict[str, Any]:
    return {
        "city": "TPE",
        "route_id": ROUTE,
        "stop_id": stop,
        "go_back": 0,
        "eta_seconds": seconds,
        "eta_code": code,
        "fetched_at": t,
        "feed_update_time": t,
    }


def _row(schema: pa.Schema, **kw: Any) -> dict[str, Any]:
    return {c: None for c in schema.names} | kw


def write_static(lake_dir: Path, city: City = City.TPE, name: str = "307") -> None:
    c = city.value
    routes = [
        _row(db.ROUTES_SCHEMA, city=c, id=ROUTE, name_zh=name, peak_headway=10, off_peak_headway=20)
    ]
    subs = [_row(db.SUB_ROUTES_SCHEMA, city=c, path_attribute_id=SUB, route_id=ROUTE, name_zh=name)]
    stops = [
        _row(
            db.STOPS_SCHEMA,
            city=c,
            id=1000 + i,
            route_id=ROUTE,
            go_back=0,
            seq_no=i,
            name_zh=f"站{i}",
            lon=121.5,
            lat=25.0 + 0.01 * (i - 1),
        )
        for i in (1, 2, 3)
    ]
    root = lake_dir / "static"
    lake.write_partition(root, "routes", city, D, pa.Table.from_pylist(routes, db.ROUTES_SCHEMA))
    lake.write_partition(
        root, "sub_routes", city, D, pa.Table.from_pylist(subs, db.SUB_ROUTES_SCHEMA)
    )
    lake.write_partition(root, "stops", city, D, pa.Table.from_pylist(stops, db.STOPS_SCHEMA))


@pytest.fixture
def lake_dir(tmp_path: Path) -> Path:
    d = tmp_path / "lake"
    write_static(d)
    events = [
        # car 1: full trip 1001 -> 1002 -> 1003
        ev(1, 1001, 1, at(10, 0, 0)),
        ev(1, 1001, 1, at(10, 0, 10)),  # repeated arrival within 2 min
        ev(1, 1001, 0, at(10, 0, 30)),
        ev(1, 1002, 1, at(10, 2, 30)),
        ev(1, 1002, 0, at(10, 3, 0)),
        ev(1, 1003, 1, at(10, 3, 10)),  # arrival only; implausibly fast segment
        # headways at stop 1001
        ev(2, 1001, 1, at(10, 12, 0)),
        ev(2, 1001, 0, at(10, 12, 20)),
        ev(3, 1001, 1, at(10, 13, 0)),  # 60 s after car 2 -> bunching
        ev(4, 1001, 1, at(11, 30, 0)),  # 77 min after car 3 -> gap
        ev(9, 1001, 1, at(11, 30, 5)),  # duplicate device 5 s later -> ignored for headways
        # departure without arrival
        ev(6, 1002, 0, at(14, 0, 0)),
        # cross-midnight: arrive 23:58, depart 00:01 next day
        ev(5, 1003, 1, at(23, 58, 0)),
        ev(5, 1003, 0, at(0, 1, 0, day=D1)),
        ev(5, 1001, 1, at(0, 5, 0, day=D1)),
    ]
    lake.append_records(d, "bus_events", events)
    etas = [
        eta_row(1001, at(9, 55, 0), None, -1),
        eta_row(1001, at(10, 6, 30), 300),  # predicts 10:11:30, car 2 came 10:12:00 -> -30
        eta_row(1001, at(10, 10, 50), 120),  # predicts 10:12:50 -> +50 (bus earlier)
    ]
    lake.append_records(d, "eta_snapshots", etas)
    return d
