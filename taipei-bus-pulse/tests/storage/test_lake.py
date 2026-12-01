from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from tbp.feeds.models import TAIPEI, City
from tbp.storage import db, lake

DAY = date(2026, 11, 30)
TODAY = date(2026, 12, 1)


def pos(
    car: int, t: datetime, fetched: datetime | None = None, city: City = City.TPE
) -> dict[str, Any]:
    return {
        "city": city.value,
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


def test_append_splits_by_city_and_taipei_date(tmp_path: Path) -> None:
    rows = [
        pos(1, at(DAY, 23, 59, 50)),
        pos(1, at(TODAY, 0, 0, 10)),
        pos(1, at(DAY, 23, 59, 50), city=City.NTPC),
    ]
    paths = lake.append_records(tmp_path, "bus_positions", rows)
    rel = sorted(str(p.parent.relative_to(tmp_path)) for p in paths)
    assert rel == [
        "bus_positions/city=NTPC/date=2026-11-30",
        "bus_positions/city=TPE/date=2026-11-30",
        "bus_positions/city=TPE/date=2026-12-01",
    ]
    t = pq.read_table(paths[0])
    assert t.schema.equals(lake.SCHEMAS["bus_positions"])
    assert set(t.column("city").to_pylist()) == {paths[0].parent.parent.name.removeprefix("city=")}


def test_every_schema_has_city() -> None:
    assert all(s.names[0] == "city" for s in lake.SCHEMAS.values())
    assert all(k is None or k[0] == "city" for k in lake.UNIQUE_KEYS.values())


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
    pdir = lake.partition_dir(tmp_path, "bus_positions", City.TPE, DAY)
    assert len(list(pdir.glob("part-*.parquet"))) == 3
    n = lake.compact(tmp_path, "bus_positions", City.TPE, DAY, today=TODAY)
    assert n == 4  # (1,t) (2,t) (3,t) (1,t+30)
    assert [p.name for p in pdir.iterdir()] == ["data.parquet"]
    t = pq.read_table(pdir / "data.parquet")
    times = t.column("data_time").to_pylist()
    assert times == sorted(times)
    first = [r for r in t.to_pylist() if r["car_id"] == 1][0]
    assert first["fetched_at"] == at(DAY, 8).astimezone(UTC)


def test_same_car_id_in_two_cities_is_two_cars(tmp_path: Path) -> None:
    t = at(DAY, 8)
    rows = [pos(7, t), pos(7, t, city=City.NTPC), pos(7, t)]
    lake.append_records(tmp_path, "bus_positions", rows)
    assert lake.compact(tmp_path, "bus_positions", City.TPE, DAY, today=TODAY) == 1
    assert lake.compact(tmp_path, "bus_positions", City.NTPC, DAY, today=TODAY) == 1


def test_compact_twice_is_stable(tmp_path: Path) -> None:
    make_parts(tmp_path)
    lake.compact(tmp_path, "bus_positions", City.TPE, DAY, today=TODAY)
    path = lake.partition_dir(tmp_path, "bus_positions", City.TPE, DAY) / "data.parquet"
    before = pq.read_table(path)
    assert lake.compact(tmp_path, "bus_positions", City.TPE, DAY, today=TODAY) is None
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY, 8))])
    assert lake.compact(tmp_path, "bus_positions", City.TPE, DAY, today=TODAY) == 4
    assert pq.read_table(path).equals(before)


def test_compact_refuses_today(tmp_path: Path) -> None:
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(TODAY, 8))])
    with pytest.raises(ValueError):
        lake.compact(tmp_path, "bus_positions", City.TPE, TODAY, today=TODAY)
    lake.append_records(
        tmp_path, "bus_positions", [pos(1, at(DAY, 8)), pos(1, at(DAY, 8), city=City.NTPC)]
    )
    done = lake.compact_pending(tmp_path, today=TODAY)
    assert set(done) == {("bus_positions", City.TPE, DAY), ("bus_positions", City.NTPC, DAY)}
    assert list(lake.partition_dir(tmp_path, "bus_positions", City.TPE, TODAY).glob("part-*"))


def test_compact_pending_city_filter(tmp_path: Path) -> None:
    lake.append_records(
        tmp_path, "bus_positions", [pos(1, at(DAY, 8)), pos(1, at(DAY, 8), city=City.NTPC)]
    )
    done = lake.compact_pending(tmp_path, cities=[City.NTPC], today=TODAY)
    assert set(done) == {("bus_positions", City.NTPC, DAY)}


def test_compact_failure_keeps_parts(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    make_parts(tmp_path)
    pdir = lake.partition_dir(tmp_path, "bus_positions", City.TPE, DAY)

    def boom(*_: Any, **__: Any) -> Any:
        raise RuntimeError("disk full")

    monkeypatch.setattr(lake.duckdb, "connect", boom)
    with pytest.raises(RuntimeError):
        lake.compact(tmp_path, "bus_positions", City.TPE, DAY, today=TODAY)
    assert len(list(pdir.glob("part-*.parquet"))) == 3
    assert not (pdir / "data.parquet").exists()
    assert not list(pdir.glob("*.tmp"))


def test_eta_compact_distinct_all_columns(tmp_path: Path) -> None:
    t = at(DAY, 9)
    row = {
        "city": "TPE",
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
    assert lake.compact(tmp_path, "eta_snapshots", City.TPE, DAY, today=TODAY) == 2


def test_prune(tmp_path: Path) -> None:
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY - timedelta(days=100), 8))])
    lake.append_records(
        tmp_path, "bus_positions", [pos(1, at(DAY - timedelta(days=100), 8), city=City.NTPC)]
    )
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY, 8))])
    lake.write_partition(
        tmp_path / "static",
        "routes",
        City.TPE,
        DAY - timedelta(days=100),
        db.ROUTES_SCHEMA.empty_table(),
    )
    removed = lake.prune(tmp_path, 90, today=TODAY)
    assert len(removed) == 2
    assert lake.partitions(tmp_path, "bus_positions") == [(City.TPE, DAY)]
    assert lake.partition_dates(tmp_path / "static", "routes")  # static snapshots are kept


def test_prune_never_deletes_recent_partitions(tmp_path: Path) -> None:
    for back in (0, 1, 2):
        lake.append_records(
            tmp_path, "bus_positions", [pos(1, at(TODAY - timedelta(days=back), 8))]
        )
    with pytest.raises(ValueError):
        lake.prune(tmp_path, 0, today=TODAY)
    with pytest.raises(ValueError):
        lake.prune(tmp_path, -1, today=TODAY)
    assert len(lake.partitions(tmp_path, "bus_positions")) == 3
    lake.prune(tmp_path, 1, today=TODAY)
    days = [d for _, d in lake.partitions(tmp_path, "bus_positions")]
    assert days == [TODAY - timedelta(days=1), TODAY]


@pytest.mark.parametrize("value", ["0", "-1"])
def test_settings_reject_non_positive_retention(
    value: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from pydantic import ValidationError

    from tbp.config import Settings

    monkeypatch.setenv("TBP_RETENTION_DAYS", value)
    with pytest.raises(ValidationError, match="retention_days"):
        Settings()


def write_static(tmp_path: Path) -> None:
    def row(schema: pa.Schema, **kw: Any) -> dict[str, Any]:
        return {c: None for c in schema.names} | kw

    for city, name in ((City.TPE, "307"), (City.NTPC, "藍38")):
        lake.write_partition(
            tmp_path / "static",
            "routes",
            city,
            DAY,
            pa.Table.from_pylist(
                [row(db.ROUTES_SCHEMA, city=city.value, id=7, name_zh=name)], db.ROUTES_SCHEMA
            ),
        )
        lake.write_partition(
            tmp_path / "static",
            "sub_routes",
            city,
            DAY,
            pa.Table.from_pylist(
                [
                    row(
                        db.SUB_ROUTES_SCHEMA,
                        city=city.value,
                        path_attribute_id=100,
                        route_id=7,
                        name_zh=name,
                    )
                ],
                db.SUB_ROUTES_SCHEMA,
            ),
        )
        lake.write_partition(tmp_path / "static", "stops", city, DAY, db.STOPS_SCHEMA.empty_table())


def test_register_lake_views_both_cities(tmp_path: Path) -> None:
    con = db.memory_connect()
    db.register_lake_views(con, tmp_path)  # no data at all: views still work
    assert con.execute("SELECT count(*) FROM bus_positions_enriched").fetchone() == (0,)
    make_parts(tmp_path)
    lake.append_records(tmp_path, "bus_positions", [pos(1, at(DAY, 8), city=City.NTPC)])
    write_static(tmp_path)
    con = db.memory_connect()
    db.register_lake_views(con, tmp_path)
    assert con.execute(
        "SELECT city, count(*) FROM bus_positions GROUP BY city ORDER BY city"
    ).fetchall() == [
        ("NTPC", 1),
        ("TPE", 6),
    ]
    rows = con.execute(
        "SELECT city, min(route_id), min(route_name), min(date) FROM bus_positions_enriched "
        "GROUP BY city ORDER BY city"
    ).fetchall()
    # the same sub_route_id 100 maps to a different route name in each city
    assert rows == [("NTPC", 7, "藍38", DAY), ("TPE", 7, "307", DAY)]


def test_legacy_partitions_detected(tmp_path: Path) -> None:
    (tmp_path / "bus_positions" / "date=2026-11-30").mkdir(parents=True)
    assert [p.name for p in lake.legacy_partitions(tmp_path, "bus_positions")] == [
        "date=2026-11-30"
    ]
    assert lake.partitions(tmp_path, "bus_positions") == []


def test_memory_connect_spills_into_given_dir(tmp_path: Path) -> None:
    from tbp.storage import db as tbp_db

    spill = tmp_path / "data" / ".duckdb_tmp"
    con = tbp_db.memory_connect(spill)
    try:
        row = con.execute("SELECT current_setting('temp_directory')").fetchone()
    finally:
        con.close()
    assert row is not None and row[0] == str(spill) and spill.is_dir()
