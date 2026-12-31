"""由官方現代鐵路線切出沿線未見改線的線段（T05、T10，A 級）。只用標準函式庫。

用法：python3 -I etl/cut_lines.py <輸出資料夾，例如 data/ogdl>
作法：把 tra-lines.geojson 接成路網，在兩端車站之間取最短路徑；圖幅接縫與短橋 200 公尺內視為相連。
端點可以是車站名或座標。隧道與漏畫的圖幅取自 tra-gaps.geojson（etl/fill_gaps.py）。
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
    # M1：現行路線
    "pingtung-kaohsiung-fengshan": ("高雄", "鳳山"),
    "pingtung-fengshan-jiuqutang": ("鳳山", "九曲堂"),
    "pingtung-jiuqutang-pingtung": ("九曲堂", "屏東"),
    "pingtung-pingtung-chaozhou": ("屏東", "潮州"),
    "pingtung-chaozhou-nanzhou": ("潮州", "南州"),
    "pingtung-nanzhou-zhenan": ("南州", (120.511157, 22.455604)),
    "pingtung-zhenan-linbian": ((120.511157, 22.455604), "林邊"),
    "pingtung-linbian-fangliao": ("林邊", "枋寮"),
    "southlink-fangliao-taimali": ("枋寮", "太麻里"),
    "southlink-taimali-zhiben": ("太麻里", "知本"),
    "southlink-zhiben-taitung": ("知本", "臺東"),
    "taitung-shoufeng-nanping": ("壽豐", "南平"),
    "taitung-nanping-fenglin": ("南平", "鳳林"),
    "taitung-fenglin-wanrong": ("鳳林", "萬榮"),
    "taitung-wanrong-guangfu": ("萬榮", "光復"),
    "taitung-guangfu-ruisui": ("光復", "瑞穗"),
    "taitung-ruisui-sanmin": ("瑞穗", "三民"),
    "taitung-sanmin-yuli": ("三民", "玉里"),
    "taitung-yuli-dongli": ("玉里", "東里"),
    "taitung-dongli-guanshan": ("東里", "關山"),
    "taitung-guanshan-ruihe": ("關山", "瑞和"),
    "taitung-ruihe-shanli": ("瑞和", "山里"),
    "taitung-shanli-taitung": ("山里", "臺東"),
    "hualien-harbor-beipu-hualiengang": ("北埔", "花蓮港"),
    "yilan-badu-ruifang": ("八堵", "瑞芳"),
    "yilan-ruifang-houtong": ("瑞芳", "猴硐"),
    "yilan-houtong-sandiaoling": ("猴硐", "三貂嶺"),
    "yilan-sandiaoling-mudan": ("三貂嶺", "牡丹"),
    "yilan-mudan-shuangxi": ("牡丹", "雙溪"),
    "yilan-shuangxi-fulong": ("雙溪", "福隆"),
    "yilan-fulong-shicheng": ("福隆", "石城"),
    "yilan-shicheng-dali": ("石城", "大里"),
    "yilan-dali-toucheng": ("大里", "頭城"),
    "yilan-toucheng-jiaoxi": ("頭城", "礁溪"),
    "yilan-jiaoxi-yilan": ("礁溪", "宜蘭"),
    "yilan-yilan-suao": ("宜蘭", "蘇澳"),
    "pingxi-sandiaoling-jingtong": ("三貂嶺", "菁桐"),
    "shenao-ruifang-haikeguan": ("瑞芳", "海科館"),
    "shenao-haikeguan-badouzi": ("海科館", "八斗子"),
    "northlink-suaoxin-wuta": ("蘇澳新", "武塔"),
    "northlink-wuta-hanben": ("武塔", "漢本"),
    "northlink-hanben-heping": ("漢本", "和平"),
    "northlink-heping-xincheng": ("和平", "新城(太魯閣)"),
    "northlink-xincheng-beipu": ("新城(太魯閣)", "北埔"),
    "northlink-beipu-hualien": ("北埔", "花蓮"),
    "neiwan-hsinchu-zhudong": ("新竹", "竹東"),
    "neiwan-zhudong-hexing": ("竹東", "合興"),
    "neiwan-hexing-neiwan": ("合興", "內灣"),
    "liujia-zhuzhong-liujia": ("竹中", "六家"),
    "jiji-ershui-zhuoshui": ("二水", "濁水"),
    "jiji-zhuoshui-jiji": ("濁水", "集集"),
    "jiji-jiji-checheng": ("集集", "車埕"),
    "trunk-sanyi-fengyuan": ("三義", "豐原"),
    # M1：改線後的縱貫線，切點是舊線開始偏離的位置（docs/DECISIONS.md 第八節）
    "trunk-yingge-taoyuan": ((121.3574, 24.9570), "桃園"),
    "trunk-puxin-zhubei": ((121.17776, 24.91352), (121.00116, 24.85897)),
    "trunk-xiangshan-zhunan": ((120.90635, 24.74518), "竹南"),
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

    for f in load("tra-lines.geojson") + load("tra-gaps.geojson"):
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
                    if q != e and km(e, q) < 0.2:
                        add(e, q, km(e, q) * (5 if km(e, q) < 0.12 else 50))  # 加權，只在真的有接縫時才跨過去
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
        at = [stations[f"臺鐵{n}車站"] if isinstance(n, str) else n for n in names]
        a, b = (min(graph, key=lambda p: km(p, q)) for q in at)
        feature = {
            "type": "Feature",
            "properties": {"id": seg, "source": "tra-lines.geojson"},
            "geometry": {"type": "LineString", "coordinates": route(graph, a, b)},
        }
        text = json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False, separators=(",", ":"))
        (Path(out) / f"{seg}.geojson").write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
