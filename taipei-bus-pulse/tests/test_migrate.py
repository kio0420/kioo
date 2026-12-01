"""scripts/migrate_add_city.py on a hand-built pre-T12 lake."""

from __future__ import annotations

import importlib.util
import os
import sys
import time
from datetime import UTC, date, datetime
from pathlib import Path
from types import ModuleType
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from tbp.storage import db, lake

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "migrate_add_city.py"
DAY = date(2026, 11, 30)
T = datetime(2026, 11, 30, 1, 0, tzinfo=UTC)


def load_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migrate_add_city", SCRIPT)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod  # dataclasses look their module up here
    spec.loader.exec_module(mod)
    return mod


def write(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_pylist(rows), path)
    old = time.time() - 3600  # not "being written"
    os.utime(path, (old, old))


def legacy_lake(root: Path) -> None:
    """The pre-T12 layout: <table>/date=.../ and no city column."""
    pos = {
        k: v
        for k, v in zip(
            lake.SCHEMAS["bus_positions"].names[1:],
            [1, "B-1", 1, 1, 70, 0, 1, 0, 1, 121.5, 25.0, 10.0, 90, T, T, T],
            strict=True,
        )
    }
    write(
        root / "bus_positions/date=2026-11-30/part-090000-aaaa.parquet", [pos, {**pos, "car_id": 2}]
    )
    write(root / "bus_positions/date=2026-11-30/data.parquet", [{**pos, "car_id": 3}])
    write(
        root / "fetch_log/date=2026-11-30/part-090000-bbbb.parquet",
        [
            {
                "fetched_at": T,
                "feed": "GetBusData",
                "status": "ok",
                "records_in": 1,
                "records_kept": 1,
                "latency_ms": 5,
                "feed_update_time": T,
            }
        ],
    )
    write(
        root / "derived/headways/date=2026-11-30/data.parquet",
        [{"route_id": 7, "go_back": 0, "stop_id": 1, "headway_s": 600}],
    )
    old_route = {
        "id": 7,
        "path_attribute_id": 70,
        "name_zh": "307",
        "name_en": "307",
        "provider_id": 1,
        "provider_name": "甲客運",
        "departure_zh": "A",
        "destination_zh": "B",
        "peak_headway": 11,
        "off_peak_headway": 16,
    }
    write(
        root / "static/routes/date=2026-11-30/data.parquet",
        [
            old_route,
            {**old_route, "provider_id": 2, "provider_name": "乙客運"},
            {**old_route, "path_attribute_id": 71},
        ],
    )
    write(
        root / "static/stops/date=2026-11-30/data.parquet",
        [
            {
                "id": 1,
                "route_id": 7,
                "go_back": 0,
                "seq_no": 1,
                "name_zh": "站",
                "lon": 121.5,
                "lat": 25.0,
            }
        ],
    )


@pytest.fixture
def mig() -> ModuleType:
    return load_script()


def test_dry_run_lists_and_changes_nothing(
    tmp_path: Path,
    mig: ModuleType,
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    root = tmp_path / "data" / "lake"
    legacy_lake(root)
    before = sorted(str(p.relative_to(root)) for p in root.rglob("*.parquet"))
    monkeypatch.setattr(sys, "argv", ["migrate", "--data-dir", str(tmp_path / "data")])
    assert mig.main() == 0
    out = capsys.readouterr().out
    assert "bus_positions" in out and "3" in out and "dry run" in out
    assert "3 GetRoute rows -> 1 routes + 2 sub_routes" in out
    assert sorted(str(p.relative_to(root)) for p in root.rglob("*.parquet")) == before


def test_apply_moves_everything_and_keeps_counts(
    tmp_path: Path,
    mig: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    root = tmp_path / "data" / "lake"
    legacy_lake(root)
    monkeypatch.setattr(
        sys, "argv", ["migrate", "--data-dir", str(tmp_path / "data"), "--apply", "--no-rebuild"]
    )
    assert mig.main() == 0
    assert "MISMATCH" not in capsys.readouterr().out
    for table in (
        "bus_positions",
        "fetch_log",
        "derived/headways",
        "static/routes",
        "static/stops",
    ):
        assert not list((root / table).glob("date=*")), table  # no legacy dirs left
        assert list((root / table).glob("city=TPE/date=2026-11-30/*.parquet")), table
    t = pq.read_table(root / "bus_positions/city=TPE/date=2026-11-30/part-090000-aaaa.parquet")
    assert t.schema.equals(lake.SCHEMAS["bus_positions"]) and t.column("city").to_pylist() == [
        "TPE",
        "TPE",
    ]
    con = db.memory_connect()
    db.register_lake_views(con, root)
    assert con.execute("SELECT city, count(*) FROM bus_positions GROUP BY city").fetchall() == [
        ("TPE", 3)
    ]
    assert con.execute("SELECT count(*) FROM fetch_log WHERE city = 'TPE'").fetchone() == (1,)
    assert con.execute("SELECT count(*) FROM headways WHERE city = 'TPE'").fetchone() == (1,)
    assert con.execute("SELECT providers, sub_route_count FROM routes").fetchall() == [
        (["甲客運", "乙客運"], 2)
    ]
    assert con.execute("SELECT count(*) FROM sub_routes").fetchone() == (2,)
    assert con.execute(
        "SELECT count(*) FROM bus_positions_enriched WHERE route_name = '307'"
    ).fetchone() == (3,)
    # running again finds nothing to do
    monkeypatch.setattr(sys, "argv", ["migrate", "--data-dir", str(tmp_path / "data")])
    assert mig.main() == 0


def test_refuses_while_collector_writes(
    tmp_path: Path,
    mig: ModuleType,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    root = tmp_path / "data" / "lake"
    legacy_lake(root)
    fresh = root / "bus_positions/date=2026-11-30/part-090000-aaaa.parquet"
    os.utime(fresh)  # modified just now
    monkeypatch.setattr(sys, "argv", ["migrate", "--data-dir", str(tmp_path / "data"), "--apply"])
    assert mig.main() == 2
    assert "ABORT" in capsys.readouterr().out
    assert fresh.exists()
