"""政府資料開放（OGDL）SHP 轉 WGS84 GeoJSON（T03）。

用法：python3 -I etl/convert_ogdl.py {stations|lines|metro-lines|metro-stations} ZIP路徑 輸出路徑

只讀 zip 內唯一的 .shp。欄位或幾何型別不符、座標超出範圍、筆數不同時失敗，
不產生輸出檔。輸出可重現：同一份輸入重跑，位元組相同。
"""
import json
import os
import sys
import tempfile
import zipfile
from pathlib import Path

import geopandas as gpd
import pandas as pd

# 地圖用不到的欄位：車站地址、電話，以及原檔的流水號與座標代碼
DROP = {"ADDRESS", "TEL", "EPSGCode", "OBJECTID"}
SPEC = {
    "stations": {
        "required": ["MARKID", "MARKNAME1", "MARKNAME2"],
        "geom": {"Point"},
        "label": "臺鐵車站",
    },
    "lines": {
        "required": ["RAILID", "RAILNAME", "RAILTYPE"],
        "geom": {"LineString", "MultiLineString"},
        "label": "臺鐵路線",
    },
    "metro-lines": {
        "required": ["MRTID", "MRTSYS", "MRTCODE"],
        "geom": {"LineString", "MultiLineString"},
        "label": "捷運路線",
    },
    "metro-stations": {
        "required": ["MARKID", "MARKNAME1", "MARKNAME2"],
        "geom": {"Point"},
        "label": "捷運車站",
    },
}
LON = (119.0, 123.0)
LAT = (21.0, 26.5)
DECIMALS = 6


class ConvertError(Exception):
    pass


def extract_shp(zip_path, out_dir):
    with zipfile.ZipFile(zip_path) as zf:
        for name in zf.namelist():
            p = Path(name)
            if p.is_absolute() or ".." in p.parts:
                raise ConvertError(f"zip 內有不安全的路徑：{name}")
        zf.extractall(out_dir)
    shps = sorted(Path(out_dir).rglob("*.shp"))
    if len(shps) != 1:
        raise ConvertError(f"zip 內應有唯一一個 .shp，實際找到 {len(shps)} 個")
    return shps[0]


def load(shp_path, mode):
    spec = SPEC[mode]
    g = gpd.read_file(shp_path)
    if g.crs is None:
        raise ConvertError("原檔沒有座標系統，無法轉換")
    missing = [c for c in spec["required"] if c not in g.columns]
    if missing:
        raise ConvertError(
            f"欄位不符：{spec['label']}需要 {', '.join(spec['required'])}，"
            f"缺少 {', '.join(missing)}（這個檔案可能不是{spec['label']}的正確版本）"
        )
    if g.geometry.isna().any() or g.geometry.is_empty.any():
        raise ConvertError("原檔有空的幾何")
    types = set(g.geom_type)
    if not types <= spec["geom"]:
        raise ConvertError(
            f"幾何型別不符：原檔有 {sorted(types)}，{spec['label']}應全為 {'、'.join(sorted(spec['geom']))}"
        )
    return g


def _pos(xy):
    return [round(float(xy[0]), DECIMALS), round(float(xy[1]), DECIMALS)]


def geometry_obj(geom):
    if geom.geom_type == "Point":
        return {"type": "Point", "coordinates": _pos((geom.x, geom.y))}
    if geom.geom_type == "LineString":
        return {"type": "LineString", "coordinates": [_pos(c) for c in geom.coords]}
    return {
        "type": "MultiLineString",
        "coordinates": [[_pos(c) for c in part.coords] for part in geom.geoms],
    }


def clean(v):
    """空值寫 null；空字串也視為空值。其餘值原樣保留。"""
    if isinstance(v, str):
        return v if v != "" else None
    if v is None or pd.isna(v):
        return None
    if hasattr(v, "item"):
        v = v.item()
    if not isinstance(v, (bool, int, float)):
        raise ConvertError(f"無法寫入 GeoJSON 的欄位型別：{type(v).__name__}")
    return v


def build_features(g):
    keep = [c for c in g.columns if c not in DROP and c != g.geometry.name]
    columns = {c: g[c].tolist() for c in keep}
    features = []
    for i, geom in enumerate(g.geometry.tolist()):
        props = {c: clean(columns[c][i]) for c in keep}
        features.append({"type": "Feature", "properties": props, "geometry": geometry_obj(geom)})
    return features


def positions(geometry):
    if geometry["type"] == "Point":
        return [geometry["coordinates"]]
    if geometry["type"] == "LineString":
        return geometry["coordinates"]
    return [p for part in geometry["coordinates"] for p in part]


def check(features, n_in):
    if len(features) != n_in:
        raise ConvertError(f"筆數不符：原檔 {n_in} 筆，轉換後 {len(features)} 筆")
    for f in features:
        pts = positions(f["geometry"])
        if not pts:
            raise ConvertError("有空的幾何（轉換後沒有座標）")
        for lon, lat in pts:
            if not (LON[0] <= lon <= LON[1] and LAT[0] <= lat <= LAT[1]):
                raise ConvertError(f"座標超出臺灣範圍：經度 {lon}、緯度 {lat}")


def write(features, out_path):
    lines = [json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in features]
    text = '{"type":"FeatureCollection","features":[\n' + ",\n".join(lines) + "\n]}\n"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_name(out_path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    os.replace(tmp, out_path)


def main(argv):
    if len(argv) != 4 or argv[1] not in SPEC:
        print("用法：python3 -I etl/convert_ogdl.py {stations|lines|metro-lines|metro-stations} ZIP路徑 輸出路徑", file=sys.stderr)
        return 2
    mode, zip_path, out_path = argv[1], Path(argv[2]), Path(argv[3])
    try:
        with tempfile.TemporaryDirectory() as tmp:
            shp = extract_shp(zip_path, tmp)
            g = load(shp, mode)
            n_in = len(g)
            g = g.to_crs(4326)
            features = build_features(g)
            check(features, n_in)
            write(features, out_path)
    except ConvertError as e:
        print(f"失敗：{e}。未產生輸出檔。", file=sys.stderr)
        return 1
    except Exception as e:  # 讀檔或解壓失敗，訊息交給使用者判斷
        print(f"失敗：{type(e).__name__}: {e}。未產生輸出檔。", file=sys.stderr)
        return 1
    print(f"原檔 {n_in} 筆，輸出 {len(features)} 筆")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
