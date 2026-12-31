"""補上臺鐵線形缺的隧道與漏畫圖幅（T10），輸出 data/ogdl/tra-gaps.geojson。需要 geopandas。

用法：python3 -I etl/fill_gaps.py 輸出路徑 年度=ZIP路徑 [年度=ZIP路徑 ...]（版次與順序同 convert_topo.py）
經建版地形圖把隧道畫在 TunnelL 圖層，不在 RailrdL。這裡只收兩端都接到鐵路線端點的隧道。
OLDER 的圖幅新版漏畫了鐵路，改收舊版的整張圖幅。
"""
import json
import math
import sys
import tempfile
from importlib import util
from pathlib import Path

import geopandas as gpd

_spec = util.spec_from_file_location("convert_topo", Path(__file__).with_name("convert_topo.py"))
topo = util.module_from_spec(_spec)
_spec.loader.exec_module(topo)

RAIL = Path(__file__).resolve().parent.parent / "data/ogdl/tra-lines.geojson"
OLDER = {("108", "95182SE"), ("108", "95174NW")}
TOUCH_KM = 0.05


def km(a, b):
    return math.hypot((a[0] - b[0]) * 101.5, (a[1] - b[1]) * 110.8)


def parts(geometry):
    return [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]


def read(files, layer):
    with tempfile.TemporaryDirectory() as tmp:
        for ext, data in files.items():
            (Path(tmp) / f"{layer}.{ext}").write_bytes(data)
        g = gpd.read_file(Path(tmp) / f"{layer}.shp")
    return g if g.empty else g.to_crs(4326)


def main(out, editions):
    features, tunnels = [], []

    def add(row, sheet, edition, name, kind):
        features.append({"type": "Feature", "properties": {"name": name, "kind": kind, "sheet": sheet, "edition": edition},
                         "geometry": topo.ogdl.geometry_obj(row.geometry)})
        return features[-1]

    done = set()
    for edition, path in editions:
        for sheet, files in topo.read_sheets(path, "RailrdL").items():
            if (edition, sheet) in OLDER:
                for _, row in read(files, "RailrdL").iterrows():
                    add(row, sheet, edition, None, "older_sheet")
        for sheet, files in topo.read_sheets(path, "TunnelL").items():
            if sheet not in done:
                done.add(sheet)
                tunnels += [(row, sheet, edition) for _, row in read(files, "TunnelL").iterrows()]
    ends = [tuple(p) for f in json.loads(RAIL.read_text(encoding="utf-8"))["features"] + features
            for line in parts(f["geometry"]) for p in (line[0], line[-1])]
    # 圖幅邊界會把長隧道切成幾段，所以反覆收，直到沒有新的
    pending, changed = tunnels, True
    while changed:
        changed, rest = False, []
        for row, sheet, edition in pending:
            line = parts(topo.ogdl.geometry_obj(row.geometry))
            tips = (line[0][0], line[-1][-1])
            other = [t for r, *_ in pending if r is not row for g in [parts(topo.ogdl.geometry_obj(r.geometry))] for t in (g[0][0], g[-1][-1])]
            near = [any(km(t, e) < TOUCH_KM for e in ends) for t in tips]
            if all(near) or (any(near) and any(km(t, o) < 0.005 for t in tips for o in other)):
                name = topo.ogdl.clean(row.get("tnm"))
                add(row, sheet, edition, None if name == "<Null>" else name, "tunnel")
                ends += [tuple(t) for t in tips]
                changed = True
            else:
                rest.append((row, sheet, edition))
        pending = rest
    topo.ogdl.write(features, Path(out))
    print(f"輸出 {len(features)} 筆，未收隧道 {len(pending)} 筆（公路或不相接）")


if __name__ == "__main__":
    if len(sys.argv) < 3 or not all("=" in a for a in sys.argv[2:]):
        sys.exit(__doc__)
    main(sys.argv[1], [a.split("=", 1) for a in sys.argv[2:]])
