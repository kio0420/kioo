"""國道及省道道路中線（data.gov.tw 73232）轉 WGS84 GeoJSON（T17）。

用法：python3 -I etl/convert_road.py ZIP路徑 輸出資料夾（寫入 roads.geojson 與 road-junctions.geojson）

原檔 5.8 萬筆、每個路口一筆，整包太大。這裡只留 D16 收錄的路線，去掉匝道，
把編號、別名、隧道橋梁名都相同的相鄰線段接起來，再簡化到約 5 公尺。
匝道的名稱就是交流道名，取同名匝道範圍的中心，當作切線的端點。
"""
import re
import sys
import tempfile
from importlib import util
from pathlib import Path

from shapely.geometry import LineString
from shapely.ops import linemerge

_spec = util.spec_from_file_location("convert_ogdl", Path(__file__).with_name("convert_ogdl.py"))
ogdl = util.module_from_spec(_spec)
_spec.loader.exec_module(ogdl)

KEEP = re.compile(r"國\d+甲?|台(1|7|7甲|8|14甲|20|20臨93|20臨105|9|9丁|9戊)|台(6[1-8]|7[2468]|8[2468])[甲乙]?")
RAMP = "9421001"
TOLERANCE = 5  # 公尺


def convert(zip_path, out):
    ogdl.SPEC["roads"] = {"required": ["ROADNUM", "ROADNUM1", "ROADNAME", "ROADALIAS", "BRITUNNAME", "ROADCLASS2"],
                          "geom": {"LineString", "MultiLineString"}, "label": "道路中線"}
    with tempfile.TemporaryDirectory() as tmp:
        g = ogdl.load(ogdl.extract_shp(zip_path, tmp), "roads")
    if g.crs.to_epsg() != 3826:
        raise ogdl.ConvertError("簡化以公尺計算，原檔應為 EPSG:3826")
    # 共線路段的第二編號也要留，例如台7甲借道別條省道
    hit = g[["ROADNUM", "ROADNUM1"]].map(lambda v: isinstance(v, str) and bool(KEEP.fullmatch(v))).any(axis=1)
    ramps = g[(g.ROADCLASS2 == RAMP) & g.ROADNAME.notna()].dissolve("ROADNAME")
    centres = ogdl.gpd.GeoDataFrame({"name": ramps.index}, geometry=ramps.envelope.centroid.values, crs=3826)
    # 國2甲的主線大半編成匝道，保留
    g = g[hit & ((g.ROADCLASS2 != RAMP) | (g.ROADNUM == "國2甲"))].explode(index_parts=False)
    groups = {}
    for num, num1, alias, bridge, geom in zip(g.ROADNUM, g.ROADNUM1, g.ROADALIAS, g.BRITUNNAME, g.geometry):
        groups.setdefault(tuple(ogdl.clean(v) for v in (num, num1, alias, bridge)), []).append(LineString([c[:2] for c in geom.coords]))
    rows = []
    for key in sorted(groups, key=str):
        merged = linemerge(groups[key]) if len(groups[key]) > 1 else groups[key][0]
        for line in getattr(merged, "geoms", [merged]):
            rows.append((*key, line.simplify(TOLERANCE)))
    lines = ogdl.gpd.GeoDataFrame(rows, columns=["num", "num1", "alias", "bridge", "geometry"], crs=3826)
    for name, table in (("roads", lines), ("road-junctions", centres)):
        features = ogdl.build_features(table.to_crs(4326))
        ogdl.check(features, len(table))
        ogdl.write(features, Path(out) / f"{name}.geojson")
    return len(g), len(lines), len(centres)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        print("採用原檔 %d 筆，合併後 %d 筆，交流道 %d 處" % convert(*sys.argv[1:]))
    except ogdl.ConvertError as e:
        sys.exit(f"失敗：{e}。未產生輸出檔。")
