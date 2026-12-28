"""由官方現代鐵路線切出沿線未見改線的線段（T05，A 級）。只用標準函式庫。

用法：python3 -I etl/cut_lines.py <輸出資料夾，例如 data/ogdl>
作法：把 tra-lines.geojson 接成路網，在兩端車站之間取最短路徑；圖幅接縫 120 公尺內視為相連。
"""
import heapq
import json
import math
import sys
from pathlib import Path

OGDL = Path(__file__).resolve().parent.parent / "data/ogdl"
SEGMENTS = {
    "trunk-south-tainan-shinei": ("臺南", "新營"),
    "trunk-south-douliu-changhua": ("斗六", "彰化"),
    "trunk-south-changhua-huludun": ("彰化", "豐原"),
    "trunk-south-zhonggang-miaoli": ("竹南", "苗栗"),
    "coast-qingshui-zhuifen": ("清水", "追分"),
    "coast-zhuifen-changhua": ("追分", "彰化"),
    "coast-chenggong-zhuifen": ("成功", "追分"),
}


def km(a, b):
    """台灣緯度範圍內的近似距離（公里）。"""
    return math.hypot((a[0] - b[0]) * 101.5, (a[1] - b[1]) * 110.8)


def load(name):
    return json.loads((OGDL / name).read_text(encoding="utf-8"))["features"]


def network():
    graph, ends = {}, []

    def add(a, b, w):
        for x, y in ((a, b), (b, a)):
            graph.setdefault(x, {})
            graph[x][y] = min(w, graph[x].get(y, w))

    for f in load("tra-lines.geojson"):
        g = f["geometry"]
        for line in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
            pts = [tuple(p[:2]) for p in line]
            for a, b in zip(pts, pts[1:]):
                add(a, b, km(a, b))
            ends += [pts[0], pts[-1]]
    cells = {}
    for p in graph:
        cells.setdefault((round(p[0] * 500), round(p[1] * 500)), []).append(p)
    for e in ends:
        cx, cy = round(e[0] * 500), round(e[1] * 500)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for q in cells.get((cx + dx, cy + dy), []):
                    if q != e and km(e, q) < 0.12:
                        add(e, q, km(e, q) * 5)  # 加權，只在真的有接縫時才跨過去
    return graph


def route(graph, start, goal):
    best, prev, heap = {start: 0}, {}, [(0, start)]
    while heap:
        d, u = heapq.heappop(heap)
        if u == goal:
            break
        if d > best[u]:
            continue
        for v, w in graph[u].items():
            if d + w < best.get(v, math.inf):
                best[v], prev[v] = d + w, u
                heapq.heappush(heap, (d + w, v))
    path = [goal]
    while path[-1] != start:
        path.append(prev[path[-1]])
    return path[::-1]


def main(out):
    graph = network()
    stations = {f["properties"]["MARKNAME1"]: f["geometry"]["coordinates"] for f in load("tra-stations.geojson")}
    for seg, names in SEGMENTS.items():
        a, b = (min(graph, key=lambda p: km(p, stations[f"臺鐵{n}車站"])) for n in names)
        feature = {
            "type": "Feature",
            "properties": {"id": seg, "source": "tra-lines.geojson"},
            "geometry": {"type": "LineString", "coordinates": route(graph, a, b)},
        }
        text = json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False, separators=(",", ":"))
        (Path(out) / f"{seg}.geojson").write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
