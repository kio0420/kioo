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


def test_rail_lines():
    lines = json.loads((ROOT / "data/ogdl/tra-lines.geojson").read_text(encoding="utf-8"))["features"]
    assert len(lines) == 980
    for f in lines:
        g = f["geometry"]
        assert g["type"] in ("LineString", "MultiLineString")
        assert f["properties"]["sheet"] and f["properties"]["edition"]
        for part in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
            assert len(part) >= 2
            assert all(LON[0] <= x <= LON[1] and LAT[0] <= y <= LAT[1] for x, y in part)


def test_trunk_and_coast_stations_are_on_a_line(features):
    """縱貫線與海線沿線抽樣車站，300 公尺內應有鐵路線。"""
    lines = json.loads((ROOT / "data/ogdl/tra-lines.geojson").read_text(encoding="utf-8"))["features"]
    points = [p for f in lines for part in ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "LineString"
              else f["geometry"]["coordinates"]) for a, b in zip(part, part[1:])
              for p in [(a[0] + (b[0] - a[0]) * i / 9, a[1] + (b[1] - a[1]) * i / 9) for i in range(10)]]
    names = {f["properties"]["MARKNAME1"]: f["geometry"]["coordinates"] for f in features}
    for n in ("八堵", "臺北", "桃園", "新竹", "竹南", "苗栗", "豐原", "彰化", "斗六", "嘉義", "臺南", "高雄",
              "通霄", "大甲", "清水", "追分", "成功"):
        x, y = names[f"臺鐵{n}車站"]
        assert min(((px - x) * 102) ** 2 + ((py - y) * 111) ** 2 for px, py in points) < 0.3 ** 2, n


@pytest.mark.parametrize("name,count", [("hsr-lines", 56), ("metro-lines", 413), ("metro-stations", 804)])
def test_m1_layers_match_source_counts(name, count):
    layer = json.loads((ROOT / f"data/ogdl/{name}.geojson").read_text(encoding="utf-8"))["features"]
    assert len(layer) == count
    for f in layer:
        g = f["geometry"]
        parts = {"Point": lambda c: [[c]], "LineString": lambda c: [c], "MultiLineString": lambda c: c}[g["type"]](g["coordinates"])
        assert all(LON[0] <= x <= LON[1] and LAT[0] <= y <= LAT[1] for part in parts for x, y in part)
