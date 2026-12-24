"""檢查已提交的 OGDL 轉換結果（T03）。只用標準函式庫與 pytest，CI 不需要 geopandas。"""
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
STATIONS = ROOT / "data/ogdl/tra-stations.geojson"
LON = (119.0, 123.0)
LAT = (21.0, 26.5)
EXPECTED_COUNT = 268


@pytest.fixture(scope="module")
def features():
    data = json.loads(STATIONS.read_text(encoding="utf-8"))
    assert data["type"] == "FeatureCollection"
    return data["features"]


def test_station_count(features):
    assert len(features) == EXPECTED_COUNT


def test_markid_unique(features):
    ids = [f["properties"]["MARKID"] for f in features]
    assert all(isinstance(i, str) and i for i in ids)
    assert len(set(ids)) == len(ids), "MARKID 有重複"


def test_all_points(features):
    assert all(f["geometry"]["type"] == "Point" for f in features)


def test_coordinates_in_taiwan(features):
    for f in features:
        lon, lat = f["geometry"]["coordinates"]
        assert LON[0] <= lon <= LON[1], f["properties"]["MARKID"]
        assert LAT[0] <= lat <= LAT[1], f["properties"]["MARKID"]


def test_marknames_nonempty(features):
    for f in features:
        name = f["properties"]["MARKNAME1"]
        assert isinstance(name, str) and name.strip(), f["properties"]["MARKID"]


def test_removed_fields_absent(features):
    for f in features:
        for key in ("ADDRESS", "TEL", "EPSGCode", "OBJECTID"):
            assert key not in f["properties"]
