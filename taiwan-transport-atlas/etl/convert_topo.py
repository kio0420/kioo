"""經建版地形圖（二萬五千分之一，SHP）的鐵路圖層 RailrdL 轉 WGS84 GeoJSON（T03）。

用法：python3 -I etl/convert_topo.py 輸出路徑 年度=ZIP路徑 [年度=ZIP路徑 ...]

地形圖每年只更新部分圖幅，所以要給多個年度，**由新到舊**排列；
每個圖幅採用最先出現的年度。保留原檔全部線段，不依名稱篩選。
"""
import io
import json
import re
import sys
import tempfile
import zipfile
from pathlib import Path

import geopandas as gpd

from importlib import util

_spec = util.spec_from_file_location("convert_ogdl", Path(__file__).with_name("convert_ogdl.py"))
ogdl = util.module_from_spec(_spec)
_spec.loader.exec_module(ogdl)

SHEET = re.compile(r"(?<!\d)(9\d{4}[NS][EW])(?![A-Za-z])")
LAYER = re.compile(r"(?:^|[/\\])RailrdL\.(shp|shx|dbf|prj|cpg)$")
KEEP = {"rrn": "name", "exs": "exs", "loc": "loc", "rgc": "rgc", "topo_code": "topo_code"}


def read_sheets(source):
    """回傳 {圖幅: {副檔名: 內容}}；zip 內可能再包一層 zip。"""
    sheets = {}
    with zipfile.ZipFile(source) as zf:
        for info in zf.infolist():
            if info.filename.lower().endswith(".zip"):
                sheets.update(read_sheets(io.BytesIO(zf.read(info))))
                continue
            layer, sheet = LAYER.search(info.filename), SHEET.search(info.filename)
            if layer and sheet:
                sheets.setdefault(sheet[1], {})[layer[1]] = zf.read(info)
    return sheets


def convert(out_path, editions):
    chosen = {}
    for edition, path in editions:
        sheets = read_sheets(path)
        if not sheets:
            raise ogdl.ConvertError(f"{edition}：找不到 RailrdL 圖層")
        for sheet, files in sheets.items():
            chosen.setdefault(sheet, (edition, files))
    features, n_in = [], 0
    for sheet, (edition, files) in sorted(chosen.items()):
        with tempfile.TemporaryDirectory() as tmp:
            for ext, data in files.items():
                (Path(tmp) / f"RailrdL.{ext}").write_bytes(data)
            g = gpd.read_file(Path(tmp) / "RailrdL.shp")
        if g.empty:
            continue
        if g.crs is None:
            raise ogdl.ConvertError(f"{sheet}：沒有座標系統")
        n_in += len(g)
        g = g.to_crs(4326)
        for _, row in g.iterrows():
            props = {new: ogdl.clean(row.get(old)) for old, new in KEEP.items()}
            if props["name"] == "<Null>":
                props["name"] = None
            props.update(sheet=sheet, edition=edition)
            features.append({"type": "Feature", "properties": props, "geometry": ogdl.geometry_obj(row.geometry)})
    ogdl.check(features, n_in)
    ogdl.write(features, Path(out_path))
    return len(chosen), n_in, len(features)


if __name__ == "__main__":
    if len(sys.argv) < 3 or not all("=" in a for a in sys.argv[2:]):
        sys.exit(__doc__)
    try:
        sheets, n_in, n_out = convert(sys.argv[1], [a.split("=", 1) for a in sys.argv[2:]])
    except ogdl.ConvertError as e:
        sys.exit(f"失敗：{e}。未產生輸出檔。")
    print(f"{sheets} 個圖幅，原檔 {n_in} 筆，輸出 {n_out} 筆")
