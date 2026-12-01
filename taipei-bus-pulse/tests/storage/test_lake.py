from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq
import pytest

from tbp.feeds.models import TAIPEI
from tbp.storage import db, lake

DAY = date(2026, 11, 30)
TODAY = date(2026, 12, 1)


def pos(car: int, t: datetime, fetched: datetime | None = None) -> dict[str, Any]:
    return {
        "car_id": car,
        "bus_id": f"B-{car}",
        "provider_id": 1,
        "station_id": 1,
        "sub_route_id": 100,
        "go_back": 0,
        "duty_status": 1,
        "bus_status": 0,
        "car_type": 1,
        "lon": 121.5,
        "lat": 25.0,
        "speed_kmh": 10.0,
        "azimuth": 90,
        "data_time": t,
        "fetched_at": fetched or t,
        "feed_update_time": t,
    }


def at(day: date, h: int, m: int = 0, s: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, h, m, s, tzinfo=TAIPEI)


def test_append_splits_by_taipei_date(tmp_path: Path) -> None:
    rows = [pos(1, at(DAY, 23, 59, 50)), pos(1, at(TODAY, 0, 0, 10))]
    paths = lake.append_records(tmp_path, "bus_positions", rows)
    assert len(paths) == 2
    assert {p.parent.name for p in paths} == {"date=2026-11-30", "date=2026-12-01"}
    t = pq.read_table(paths[0])
    assert t.schema.equals(lake.SCHEMAS["bus_positions"])
    assert t.column("data_time")[0].as_py() == at(DAY, 23, 59, 50).astimezone(UTC)


def test_append_uses_fixed_schema_with_nulls(tmp_path: Path) -> None:
    row = pos(1, at(DAY, 8))
    row.update(go_back=None, azimuth=None, speed_kmh=None)
    (p,) = lake.append_records(tmp_path, "bus_positions", [row])
    assert pq.read_table(p).schema.equals(lake.SCHEMAS["bus_positions"])


def make_parts(tmp_path: Path) -> None:
    t = at(DAY, 8)
    lake.append_records(tmp_path, "bus_positions", [pos(1, t), pos(2, t)])
    lake.append_records(
        tmp_path, "bus_positions", [pos(1, t, t + timedelta(seconds=20)), pos(3, t)]
    )
    lake.append_records(tmp_path, "bus_positions", [pos(2, t), pos(1, t + timedelta(seconds=30))])


def test_compact_dedupes_and_removes_parts(tmp_path: Path) -> None:
    make_parts(tmp_path)
    pdir = lake.partition_dir(tmp_path, "bus_positions", DAY)
    assert len(list(pdir.glob("part-*.parquet"))) == 3
    n = lake.compact(tmp_path, "bus_positions", DAY, today=TODAY)
    assert n == 4  # (1,t) (2,t) (3,t) (1,t+30)
    assert [p.name for p in pdir.iterdir()] == ["data.parquet"]
    t = pq.read_table(pdir / "data.parquet")
    times = t.column("data_time").to_pylist()
    assert times == sorted(times)
    # The earliest fetch of a duplicate is kept
    first = [r for r in t.to_pylist() if r["car_id"] == 1][0]
    assert first["fetched_at"] == at(DAY, 8).astimezone(UTC)


def test_compact_twice_is_stable(tmp_path: Path) -> None:
    make_parts(tmp_path)
    lake.compact(tmp_path, "bus_positions", DAY, today=TODAY)
    path = lake.partition_dir(tmp_path, "bus_positions", DAY) / "data.parquet"
    before = pq.read_table(path)
    assert lake.compact(tmp_path, "bus_positions", DAY, today=TODAY) is None
    # late part files are merged into the existing file
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY, 8))])
    assert lake.compact(tmp_path, "bus_positions", DAY, today=TODAY) == 4
    assert pq.read_table(path).equals(before)


def test_compact_refuses_today(tmp_path: Path) -> None:
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(TODAY, 8))])
    with pytest.raises(ValueError):
        lake.compact(tmp_path, "bus_positions", TODAY, today=TODAY)
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY, 8))])
    done = lake.compact_pending(tmp_path, today=TODAY)
    assert set(done) == {("bus_positions", DAY)}
    assert list(lake.partition_dir(tmp_path, "bus_positions", TODAY).glob("part-*"))


def test_compact_failure_keeps_parts(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    make_parts(tmp_path)
    pdir = lake.partition_dir(tmp_path, "bus_positions", DAY)

    def boom(*_: Any, **__: Any) -> Any:
        raise RuntimeError("disk full")

    monkeypatch.setattr(lake.duckdb, "connect", boom)
    with pytest.raises(RuntimeError):
        lake.compact(tmp_path, "bus_positions", DAY, today=TODAY)
    assert len(list(pdir.glob("part-*.parquet"))) == 3
    assert not (pdir / "data.parquet").exists()
    assert not list(pdir.glob("*.tmp"))


def test_eta_compact_distinct_all_columns(tmp_path: Path) -> None:
    t = at(DAY, 9)
    row = {
        "route_id": 1,
        "stop_id": 2,
        "go_back": 0,
        "eta_seconds": 60,
        "eta_code": 0,
        "fetched_at": t,
        "feed_update_time": t,
    }
    lake.append_records(tmp_path, "eta_snapshots", [row, row])
    lake.append_records(tmp_path, "eta_snapshots", [row, {**row, "eta_seconds": 30}])
    assert lake.compact(tmp_path, "eta_snapshots", DAY, today=TODAY) == 2


def test_prune(tmp_path: Path) -> None:
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY - timedelta(days=100), 8))])
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY, 8))])
    lake.write_partition(
        tmp_path / "static", "routes", DAY - timedelta(days=100), db.ROUTES_SCHEMA.empty_table()
    )
    removed = lake.prune(tmp_path, 90, today=TODAY)
    assert len(removed) == 1
    assert lake.partition_dates(tmp_path, "bus_positions") == [DAY]
    assert lake.partition_dates(tmp_path / "static", "routes")  # static snapshots are kept


def test_register_lake_views(tmp_path: Path) -> None:
    con = db.memory_connect()
    db.register_lake_views(con, tmp_path)  # no data at all: views still work
    assert con.execute("SELECT count(*) FROM bus_positions_enriched").fetchone() == (0,)
    make_parts(tmp_path)
    routes = db.ROUTES_SCHEMA.empty_table().to_pylist()
    routes.append(
        {c: None for c in db.ROUTES_SCHEMA.names}
        | {"id": 7, "path_attribute_id": 100, "name_zh": "307"}
    )
    import pyarrow as pa

    lake.write_partition(
        tmp_path / "static", "routes", DAY, pa.Table.from_pylist(routes, db.ROUTES_SCHEMA)
    )
    lake.write_partition(tmp_path / "static", "stops", DAY, db.STOPS_SCHEMA.empty_table())
    con = db.memory_connect()
    db.register_lake_views(con, tmp_path)
    assert con.execute("SELECT count(*) FROM bus_positions").fetchone() == (6,)
    row = con.execute(
        "SELECT count(*), min(route_id), min(route_name), min(date) FROM bus_positions_enriched"
    ).fetchone()
    assert row == (6, 7, "307", DAY)
