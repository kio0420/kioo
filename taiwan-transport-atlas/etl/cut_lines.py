"""由官方現代圖資切出線段（T05、M1，A 級）。只用標準函式庫。

用法：python3 -I etl/cut_lines.py <輸出資料夾，例如 data> [只切這些線段 id ...]
輸出到其下的 ogdl/；圖層含 osm/ 的線段屬 ODbL，輸出到 osm/（B 或 C 級）。
作法：把圖資接成路網，依序在各點之間取最短路徑；接縫 200 公尺內視為相連。
SEGMENTS 的值是 (圖層, 點...)。點可以是車站名，或途經點座標 (經度, 緯度)；
兩點之間放 None 表示圖資沒有連接，直接畫直線（只用於 C 級舊線）。
圖層寫成「檔名」、「檔名+檔名」（合併，例如鐵路缺段由隧道圖層補）或「檔名:路線名」（只取 MRTCODE 相同的捷運線）。
"""
import heapq
import json
import math
import re
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
SEGMENTS = {
    "trunk-south-tainan-shinei": ("tra-lines", "臺南", "新營"),
    "trunk-south-douliu-changhua": ("tra-lines", "斗六", "彰化"),
    "trunk-south-changhua-huludun": ("tra-lines", "彰化", "豐原"),
    "trunk-south-zhonggang-miaoli": ("tra-lines", "竹南", "苗栗"),
    "coast-qingshui-zhuifen": ("tra-lines", "清水", "追分"),
    "coast-zhuifen-changhua": ("tra-lines", "追分", "彰化"),
    "coast-chenggong-zhuifen": ("tra-lines", "成功", "追分"),
    "trunk-taipei-taoyuan": ("tra-lines", "臺北", "桃園"),
    "trunk-yangmei-hsinchu": ("tra-lines", "楊梅", "新竹"),
    "trunk-hsinchu-zhunan": ("tra-lines", "新竹", "竹南"),
    "trunk-miaoli-sanyi": ("tra-lines", "苗栗", "三義"),
    # 舊山線（三義—后里）加上 1997 年啟用的后里—豐原新線
    "trunk-sanyi-fengyuan-1997": ("tra-lines", "三義", (120.782187, 24.386586), (120.766326, 24.339509),
                                  (120.737992, 24.316364), "豐原"),
    "trunk-sanyi-fengyuan": ("tra-lines", "三義", "豐原"),
    "trunk-gaoxiong-tainan": ("tra-lines", "高雄", "臺南"),
    "yilan-badu-sijiaoting": ("tra-lines", "八堵", "四腳亭"),
    "yilan-sijiaoting-ruifang-old": ("tra-lines", "四腳亭", "瑞芳"),
    "yilan-sijiaoting-ruifang": ("tra-lines", "四腳亭", "瑞芳"),
    "yilan-ruifang-houtong": ("tra-lines", "瑞芳", "猴硐"),
    "yilan-houtong-sandiaoling": ("tra-lines", "猴硐", "三貂嶺"),
    "yilan-sandiaoling-mudan-old": ("tra-lines+topo-tunnels+osm/disused-rail", "三貂嶺", (121.841506, 25.056404), "牡丹"),
    "yilan-sandiaoling-mudan": ("tra-lines", "三貂嶺", "牡丹"),
    "yilan-mudan-shuangxi": ("tra-lines", "牡丹", "雙溪"),
    "yilan-shuangxi-fulong": ("tra-lines", "雙溪", "福隆"),
    "yilan-fulong-shicheng": ("tra-lines", "福隆", "石城"),
    "yilan-shicheng-dali": ("tra-lines", "石城", "大里"),
    "yilan-dali-toucheng": ("tra-lines", "大里", "頭城"),
    "yilan-toucheng-jiaoxi": ("tra-lines", "頭城", "礁溪"),
    "yilan-jiaoxi-yilan": ("tra-lines", "礁溪", "宜蘭"),
    "yilan-yilan-suao": ("tra-lines", "宜蘭", "蘇澳"),
    "beihui-suaoxin-wuta": ("tra-lines", "蘇澳新", "武塔"),
    "beihui-wuta-hanben-old": ("tra-lines+topo-tunnels+osm/disused-rail", "武塔", (121.783875, 24.436627), (121.780404, 24.362935), "漢本"),
    "beihui-wuta-hanben": ("tra-lines", "武塔", "漢本"),
    "beihui-hanben-heping": ("tra-lines", "漢本", "和平"),
    "beihui-heping-xincheng": ("tra-lines", "和平", "新城(太魯閣)"),
    "beihui-xincheng-beipu": ("tra-lines", "新城(太魯閣)", "北埔"),
    "beihui-beipu-hualiangang": ("tra-lines", "北埔", "花蓮港"),
    "beihui-beipu-hualien": ("tra-lines", "北埔", "花蓮"),
    "pingxi-sandiaoling-jingtong": ("tra-lines", "三貂嶺", "菁桐"),
    "shenao-ruifang-haikeguan": ("tra-lines", "瑞芳", "海科館"),
    "shenao-haikeguan-badouzi": ("tra-lines", "海科館", "八斗子"),
    "taitung-shoufeng-fenglin": ("tra-lines+topo-tunnels+osm/disused-rail", "壽豐", (121.469398, 23.811469), "鳳林"),
    "taitung-fenglin-guangfu": ("tra-lines+topo-tunnels+osm/disused-rail", "鳳林", (121.417471, 23.680707), "光復"),
    "taitung-guangfu-fuyuan": ("tra-lines+topo-tunnels", "光復", "富源"),
    "taitung-fuyuan-ruisui": ("tra-lines+topo-tunnels+osm/disused-rail", "富源", (121.376984, 23.541248), "瑞穗"),
    "taitung-ruisui-yuli": ("tra-lines+topo-tunnels+osm/disused-rail", "瑞穗", (121.356733, 23.475275), None, (121.347592, 23.465176), (121.344937, 23.455406), None, (121.350117, 23.441464), "玉里"),
    "taitung-yuli-guanshan": ("tra-lines+topo-tunnels+osm/disused-rail", "玉里", (121.313077, 23.273593), "關山"),
    "taitung-hualien-shoufeng-1067": ("tra-lines+topo-tunnels", "花蓮", "壽豐"),
    "taitung-shoufeng-fenglin-1067": ("tra-lines+topo-tunnels+osm/disused-rail", "壽豐", (121.469398, 23.811469), "鳳林"),
    "taitung-shoufeng-fenglin-2013": ("tra-lines+topo-tunnels", "壽豐", "鳳林"),
    "taitung-fenglin-ruisui-1067": ("tra-lines+topo-tunnels", "鳳林", "瑞穗"),
    "taitung-ruisui-sanmin-1067": ("tra-lines+topo-tunnels+osm/disused-rail", "瑞穗", (121.356733, 23.475275), None, (121.347592, 23.465176), (121.344937, 23.455406), None, (121.350117, 23.441464), "三民"),
    "taitung-ruisui-sanmin-ziqiang": ("tra-lines+topo-tunnels", "瑞穗", "三民"),
    "taitung-sanmin-yuli-1067": ("tra-lines+topo-tunnels", "三民", "玉里"),
    "taitung-yuli-guanshan-1067": ("tra-lines+topo-tunnels", "玉里", "關山"),
    "taitung-guanshan-taitung-1067": ("tra-lines+topo-tunnels", "關山", "臺東"),
    "hualien-port-hualien-hualienport": ("tra-lines", "花蓮", "花蓮港"),
    "pingtung-kaohsiung-jiuqutang": ("tra-lines", "高雄", "九曲堂"),
    "pingtung-jiuqutang-pingtung": ("tra-lines", "九曲堂", "屏東"),
    "pingtung-pingtung-chaozhou": ("tra-lines", "屏東", "潮州"),
    "pingtung-chaozhou-nanzhou": ("tra-lines", "潮州", "南州"),
    "pingtung-nanzhou-linbian": ("tra-lines", "南州", "林邊"),
    "pingtung-linbian-jiadong": ("tra-lines", "林邊", "佳冬"),
    "pingtung-jiadong-fangliao": ("tra-lines", "佳冬", "枋寮"),
    "nanhui-taitung-zhiben": ("tra-lines+topo-tunnels", "臺東", "知本"),
    "nanhui-zhiben-taimali": ("tra-lines+topo-tunnels", "知本", "太麻里"),
    "nanhui-taimali-fangliao": ("tra-lines+topo-tunnels+osm/nanhui-rail", (121.004927, 22.619492), "枋寮"),
    "taitung-guanshan-taitung": ("tra-lines+topo-tunnels+osm/disused-rail", "關山", (121.103583, 22.790533), (121.14798, 22.751)),
    "taitung-taitung-taitungjiu": ("tra-lines+topo-tunnels+osm/disused-rail", "臺東", (121.123373, 22.768558), (121.14798, 22.751)),
    "taitung-taitungjiu-taitunghaian": ("tra-lines+topo-tunnels+osm/disused-rail", (121.14798, 22.751), (121.158033, 22.751846)),
    "donggang-zhenan-donggang": ("tra-lines+topo-tunnels+osm/disused-rail", "鎮安", (120.462105, 22.46342), (120.45832, 22.464547)),
    "shenao-badouzi-shenao": ("tra-lines+topo-tunnels+osm/disused-rail", "八斗子", (121.814343, 25.124788)),
    "shenao-shenao-haibin": ("tra-lines+topo-tunnels+osm/disused-rail", (121.814343, 25.124788), (121.828687, 25.120677)),
    # 淡水線與新北投支線：臺鐵舊線已拆，以沿舊路廊興建的捷運代替（C 級）
    "tamsui-taipei-tamsui": ("metro-lines:淡水信義線", "臺北捷運台北車站", "臺北捷運淡水站"),
    "xinbeitou-beitou-xinbeitou": ("metro-lines:新北投線", "臺北捷運北投站", "臺北捷運新北投站"),
    "linkou-taoyuan-linkou": ("tra-lines+osm/disused-rail", "桃園", (121.322848, 24.989519), None, (121.325388, 24.990416), (121.30129, 25.120651)),
    "neiwan-xinzhu-zhudong": ("tra-lines", "新竹", "竹東"),
    "neiwan-zhudong-hexing": ("tra-lines", "竹東", "合興"),
    "neiwan-hexing-neiwan": ("tra-lines", "合興", "內灣"),
    "liujia-zhuzhong-liujia": ("tra-lines", "竹中", "六家"),
    "jiji-ershui-zhuoshui": ("tra-lines", "二水", "濁水"),
    "jiji-zhuoshui-jiji": ("tra-lines", "濁水", "集集"),
    "jiji-jiji-checheng": ("tra-lines", "集集", "車埕"),
    "shengang-tanzi-shengang": ("tra-lines+osm/disused-rail", "潭子", (120.678015, 24.246052), (120.643044, 24.251903), (120.621458, 24.223427)),
    "dongshi-fengyuan-dongshi": ("tra-lines+osm/disused-rail", "豐原", (120.804781, 24.274004), (120.832545, 24.256449)),
    "taichung-port-jianan-taichunggang": ("tra-lines", "臺中港", (120.534008, 24.276474)),
    "shalun-zhongzhou-shalun": ("tra-lines", "中洲", "沙崙"),
    "hsr-nangang-taipei": ("hsr-lines", "南港", "臺北"),
    "hsr-taipei-banqiao": ("hsr-lines", "臺北", "板橋"),
    "hsr-banqiao-zuoying": ("hsr-lines", "板橋", "新左營站"),
    "trtc-br-dongwuyuan-zhongshanguozhong": ("metro-lines:文湖線", "臺北捷運動物園站", "臺北捷運中山國中站"),
    "trtc-br-zhongshanguozhong-nangangzhanlanguan": ("metro-lines:文湖線", "臺北捷運中山國中站", "臺北捷運南港展覽館站"),
    "trtc-r-danshui-zhongshan": ("metro-lines:淡水信義線", "臺北捷運淡水站", "臺北捷運中山站"),
    "trtc-r-zhongshan-taibeichezhan": ("metro-lines:淡水信義線", "臺北捷運中山站", "臺北捷運台北車站"),
    "trtc-r-taibeichezhan-zhongzhengjiniantang": ("metro-lines:淡水信義線", "臺北捷運台北車站", "臺北捷運中正紀念堂站"),
    "trtc-r-zhongzhengjiniantang-xiangshan": ("metro-lines:淡水信義線", "臺北捷運中正紀念堂站", "臺北捷運象山站"),
    "trtc-r-xiangshan-guangcifengtiangong": ("metro-lines:淡水信義線", "臺北捷運象山站", "臺北捷運廣慈/奉天宮站"),
    "trtc-xbt-beitou-xinbeitou": ("metro-lines:新北投線", "臺北捷運北投站", "臺北捷運新北投站"),
    "trtc-g-zhongzhengjiniantang-guting": ("metro-lines:松山新店線", "臺北捷運中正紀念堂站", "臺北捷運古亭站"),
    "trtc-g-guting-xindian": ("metro-lines:松山新店線", "臺北捷運古亭站", "臺北捷運新店站"),
    "trtc-g-ximen-zhongzhengjiniantang": ("metro-lines:松山新店線", "臺北捷運西門站", "臺北捷運中正紀念堂站"),
    "trtc-g-ximen-songshan": ("metro-lines:松山新店線", "臺北捷運西門站", "臺北捷運松山站"),
    "trtc-xbl-qizhang-xiaobitan": ("metro-lines", "臺北捷運七張站", "臺北捷運小碧潭站"),
    "trtc-o-guting-nanshijiao": ("metro-lines:中和新蘆線", "臺北捷運古亭站", "臺北捷運南勢角站"),
    "trtc-o-zhongxiaoxinsheng-luzhou": ("metro-lines:中和新蘆線", "臺北捷運忠孝新生站", "臺北捷運蘆洲站"),
    "trtc-o-daqiaotou-fuda": ("metro-lines:中和新蘆線", "臺北捷運大橋頭站", "臺北捷運輔大站"),
    "trtc-o-zhongxiaoxinsheng-guting": ("metro-lines:中和新蘆線", "臺北捷運忠孝新生站", "臺北捷運古亭站"),
    "trtc-o-fuda-huilong": ("metro-lines:中和新蘆線", "臺北捷運輔大站", "臺北捷運迴龍站"),
    "trtc-bl-longshansi-shizhengfu": ("metro-lines:板南線", "臺北捷運龍山寺站", "臺北捷運市政府站"),
    "trtc-bl-xinpu-longshansi": ("metro-lines:板南線", "臺北捷運新埔站", "臺北捷運龍山寺站"),
    "trtc-bl-xinpu-yongning": ("metro-lines:板南線", "臺北捷運新埔站", "臺北捷運永寧站"),
    "trtc-bl-shizhengfu-kunyang": ("metro-lines:板南線", "臺北捷運市政府站", "臺北捷運昆陽站"),
    "trtc-bl-kunyang-nangang": ("metro-lines:板南線", "臺北捷運昆陽站", "臺北捷運南港站"),
    "trtc-bl-nangang-nangangzhanlanguan": ("metro-lines:板南線", "臺北捷運南港站", "臺北捷運南港展覽館站"),
    "trtc-bl-yongning-dingpu": ("metro-lines:板南線", "臺北捷運永寧站", "臺北捷運頂埔站"),
    "ntmc-y-dapinglin-xinbeichanyeyuanqu": ("metro-lines:環狀線", "新北捷運大坪林站", "新北捷運新北產業園區站"),
    "ntmc-lb-dingpu-yingtaofude": ("metro-lines:三鶯線", "新北捷運頂埔站", "新北捷運鶯桃福德站"),
    "tymc-a-taibeichezhan-huanbei": ("metro-lines:機場捷運", "桃園機場捷運台北車站", "桃園機場捷運環北站"),
    "tymc-a-huanbei-laojiexi": ("metro-lines:機場捷運", "桃園機場捷運環北站", "桃園機場捷運老街溪站"),
    "krtc-r-xiaogang-qiaotouhuochezhan": ("metro-lines:紅線", "高雄捷運小港站", "高雄捷運橋頭火車站"),
    "krtc-r-qiaotouhuochezhan-nangangshan": ("metro-lines:紅線", "高雄捷運橋頭火車站", "高雄捷運岡山高醫站"),
    "krtc-r-nangangshan-gangshanchezhan": ("metro-lines:紅線", "高雄捷運岡山高醫站", "高雄捷運岡山車站"),
    "krtc-o-xiziwan-daliao": ("metro-lines:橘線", "高雄捷運哈瑪星站", "高雄捷運大寮站"),
    "tmrt-g-beitunzongzhan-gaotietaizhongzhan": ("metro-lines:綠線", "臺中捷運北屯總站", "臺中捷運臺中高鐵站"),
    # 官方圖資的輕軌不完整，改用 OSM（B 級）；高雄各站座標與國土測繪中心電子地圖核對過
    "krtc-c-lizinei-kaixuanzhonghua": ("osm/light-rail", (120.324612, 22.604578), (120.310536, 22.593615)),
    "krtc-c-kaixuanzhonghua-gaoxiongzhanlanguan": ("osm/light-rail", (120.310536, 22.593615), (120.29801, 22.610096)),
    "krtc-c-gaoxiongzhanlanguan-boerdayi": ("osm/light-rail", (120.29801, 22.610096), (120.284174, 22.618519)),
    "krtc-c-boerdayi-hamaxing": ("osm/light-rail", (120.284174, 22.618519), (120.275828, 22.621589)),
    "krtc-c-hamaxing-gushanqugongsuo": ("osm/light-rail", (120.275828, 22.621589), (120.28259, 22.635944)),
    "krtc-c-kaixuangongyuan-lizinei": ("osm/light-rail", (120.322824, 22.629413), (120.324612, 22.604578)),
    "krtc-c-gushanqugongsuo-taitiemeishuguan": ("osm/light-rail", (120.28259, 22.635944), (120.281749, 22.652114)),
    "krtc-c-taitiemeishuguan-aihezhixin": ("osm/light-rail", (120.281749, 22.652114), (120.303253, 22.656171)),
    "krtc-c-aihezhixin-kaixuangongyuan": ("osm/light-rail", (120.303253, 22.656171), (120.322824, 22.629413)),
    "ntmc-v-hongshulin-kanding": ("osm/light-rail", (121.458965, 25.155448), (121.434621, 25.200950)),
    "ntmc-v-binhaishalun-danshuiyurenmatou": ("osm/light-rail", (121.431551, 25.190476), (121.418637, 25.182018)),
    "ntmc-k-shuangcheng-shisizhang": ("osm/light-rail", (121.489662, 24.946331), (121.527308, 24.984363)),
}


def km(a, b):
    """台灣緯度範圍內的近似距離（公里）。"""
    return math.hypot((a[0] - b[0]) * 101.5, (a[1] - b[1]) * 110.8)


def load(name):
    return json.loads((DATA / ("" if name.startswith("osm/") else "ogdl") / name).read_text(encoding="utf-8"))["features"]


def network(layer):
    files, _, code = layer.partition(":")
    graph, ends = {}, []

    def add(a, b, w):
        for x, y in ((a, b), (b, a)):
            graph.setdefault(x, {})
            graph[x][y] = min(w, graph[x].get(y, w))

    for f in (f for name in files.split("+") for f in load(f"{name}.geojson")):
        if code and f["properties"]["MRTCODE"] != code:
            continue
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


def station_points():
    """站名 → 座標。捷運站取各出入口的平均，名稱保留原檔寫法（例如「臺北捷運新店站」）。"""
    points = {f["properties"]["MARKNAME1"].removeprefix("臺鐵").removesuffix("車站"): f["geometry"]["coordinates"]
              for f in load("tra-stations.geojson")}
    exits = {}
    for f in load("metro-stations.geojson"):
        exits.setdefault(re.split(r"[-_]", f["properties"]["MARKNAME1"])[0], []).append(f["geometry"]["coordinates"])
    return points | {n: [sum(c) / len(c) for c in zip(*ps)] for n, ps in exits.items()}


def main(out, only=()):
    graphs, stations = {}, station_points()
    for seg, (layer, *names) in SEGMENTS.items():
        if only and seg not in only:
            continue
        graph = graphs.setdefault(layer, None) or network(layer)
        graphs[layer] = graph
        stops = [n and min(graph, key=lambda p: km(p, stations[n] if isinstance(n, str) else n)) for n in names]
        line, straight = [stops[0]], False
        for b in stops[1:]:
            if b:
                for p in [b] if straight else route(graph, line[-1], b)[1:]:
                    # 途經點在死巷盡頭時會原路折返，去掉來回的部分
                    if line[-2:-1] == [p]:
                        line.pop()
                    else:
                        line.append(p)
            straight = b is None
        feature = {
            "type": "Feature",
            "properties": {"id": seg, "source": " ".join(f"{n}.geojson" for n in layer.partition(":")[0].split("+"))},
            "geometry": {"type": "LineString", "coordinates": line},
        }
        text = json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False, separators=(",", ":"))
        folder = Path(out) / ("osm" if "osm/" in layer else "ogdl")
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{seg}.geojson").write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
