"""產生底圖 data/ogdl/basemap.geojson（T07）：本島海岸線＋現代地名。只用標準函式庫。

用法：python3 -I etl/build_basemap.py <taiwan-atlas 的 nation-10t.json> data/ogdl

海岸線取自 taiwan-atlas（來源為內政部國土測繪中心），只留本島並簡化；地名位置取自 tra-stations.geojson。
"""
import json
import math
import sys
from pathlib import Path

TOLERANCE = 0.001  # 度，約 100 公尺
# 車站名：(顯示名稱, 幾級縮放起顯示)
PLACES = {
    "基隆車站(南站)": ("基隆", 0), "臺北車站": ("臺北", 0), "桃園車站": ("桃園", 8.5), "中壢車站(後站)": ("中壢", 9),
    "新竹車站": ("新竹", 0), "竹南車站": ("竹南", 8.5), "苗栗車站": ("苗栗", 8), "清水車站": ("清水", 9),
    "豐原車站": ("豐原", 9), "臺中車站": ("臺中", 0), "彰化車站": ("彰化", 8), "斗六車站": ("斗六", 8),
    "嘉義車站": ("嘉義", 0), "新營車站": ("新營", 8.5), "臺南車站": ("臺南", 0), "高雄車站": ("高雄", 0),
    "宜蘭車站": ("宜蘭", 0), "蘇澳車站": ("蘇澳", 8.5), "花蓮車站": ("花蓮", 0), "玉里車站": ("玉里", 8), "臺東車站": ("臺東", 0),
    "屏東車站": ("屏東", 8), "枋寮車站": ("枋寮", 8),
}


def decode(topo):
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        out = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            out.append((x * sx + tx, y * sy + ty))
        arcs.append(out)
    geoms = topo["objects"]["nation"]
    for g in geoms.get("geometries", [geoms]):
        for poly in g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]:
            ring = []
            for i in poly[0]:
                part = arcs[i] if i >= 0 else arcs[~i][::-1]
                ring += part[1:] if ring else part
            yield ring


def area(ring):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))) / 2


def simplify(line):
    """Douglas–Peucker，非遞迴。"""
    keep = {0, len(line) - 1}
    stack = [(0, len(line) - 1)]
    while stack:
        i, j = stack.pop()
        (ax, ay), (bx, by) = line[i], line[j]
        length = math.hypot(bx - ax, by - ay)
        best, at = TOLERANCE, None
        for k in range(i + 1, j):
            px, py = line[k]
            d = abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length if length else math.hypot(px - ax, py - ay)
            if d > best:
                best, at = d, k
        if at:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [line[k] for k in sorted(keep)]


def main(nation, ogdl):
    ring = max(decode(json.loads(Path(nation).read_text(encoding="utf-8"))), key=area)
    half = len(ring) // 2  # 環的頭尾同點，分兩半簡化
    ring = simplify(ring[: half + 1]) + simplify(ring[half:])[1:]
    features = [{"type": "Feature", "properties": {"kind": "land"}, "geometry": {
        "type": "Polygon", "coordinates": [[[round(x, 4), round(y, 4)] for x, y in ring]]}}]
    stations = {f["properties"]["MARKNAME1"]: f["geometry"]["coordinates"]
                for f in json.loads((Path(ogdl) / "tra-stations.geojson").read_text(encoding="utf-8"))["features"]}
    for station, (name, zoom) in PLACES.items():
        x, y = stations["臺鐵" + station]
        features.append({"type": "Feature", "properties": {"kind": "place", "name": name, "minzoom": zoom},
                         "geometry": {"type": "Point", "coordinates": [round(x, 4), round(y, 4)]}})
    out = Path(ogdl) / "basemap.geojson"
    out.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False,
                              separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(ring), "點", out.stat().st_size, "bytes")


if __name__ == "__main__":
    main(*sys.argv[1:])
