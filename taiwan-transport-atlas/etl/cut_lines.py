"""由官方現代圖資切出線段（T05、T10）。只用標準函式庫。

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
    "taitung-hualien-tianpu": ("花蓮", (121.592, 23.9746)),
    "taitung-tianpu-shoufeng": ((121.592, 23.9746), "壽豐"),
    "taichung-port-jianan-taichungport": ("臺中港", (120.537523, 24.28465)),
    "shalun-zhongzhou-shalun": ("中洲", "沙崙"),
    "kaohsiung-harbor-qianzhen-container3": ((120.316734, 22.596581), (120.324615, 22.561987)),
    "hualien-harbor-hualien-hualiengang": ("花蓮", "花蓮港"),
    "danhai-kanding-hongshulin": ((121.4315, 25.2020), (121.4610, 25.1550)),
    "danhai-tamsuifishermanswharf-binhaishalun": ((121.4168, 25.1822), (121.4311, 25.1920)),
    "ankeng-shuangcheng-shisizhang": ((121.486, 24.943), (121.528, 24.986)),
}
# 圖上仍畫出停駛舊線（exs=6）。現行路線把它的權重調高以避開；這裡的線段調低，優先走舊線
DISUSED = {
    "taitung-old-shanli-taitung": ("山里", "臺東"),
}
HSR = {
    "hsr-nangang-taipei": ("南港", "臺北"),
    "hsr-taipei-banqiao": ("臺北", "板橋"),
    "hsr-banqiao-zuoying": ("板橋", (120.3075, 22.6870)),
}
# 捷運：(MRTCODE, 起站, 迄站)。站名是 metro-stations.geojson 的 MARKNAME1 去掉「站_代碼」
METRO = {
    "metro-zhongshanjuniorhighschool-taipeizoo": ("文湖線", "臺北捷運中山國中", "臺北捷運動物園"),
    "metro-zhongshanjuniorhighschool-taipeinangangexhibitioncenter": ("文湖線", "臺北捷運中山國中", "臺北捷運南港展覽館"),
    "metro-tamsui-zhongshan": ("淡水信義線", "臺北捷運淡水", "臺北捷運中山"),
    "metro-zhongshan-taipeimainstation": ("淡水信義線", "臺北捷運中山", "臺北捷運台北車"),
    "metro-taipeimainstation-chiangkaishekmemorialhall": ("淡水信義線", "臺北捷運台北車", "臺北捷運中正紀念堂"),
    "metro-chiangkaishekmemorialhall-xiangshan": ("淡水信義線", "臺北捷運中正紀念堂", "臺北捷運象山"),
    "metro-xiangshan-guangcifengtiantemple": ("淡水信義線", "臺北捷運象山", "臺北捷運廣慈/奉天宮"),
    "metro-beitou-xinbeitou": ("新北投線", "臺北捷運北投", "臺北捷運新北投"),
    "metro-chiangkaishekmemorialhall-guting": ("松山新店線", "臺北捷運中正紀念堂", "臺北捷運古亭"),
    "metro-guting-xindian": ("松山新店線", "臺北捷運古亭", "臺北捷運新店"),
    "metro-ximen-chiangkaishekmemorialhall": ("松山新店線", "臺北捷運西門", "臺北捷運中正紀念堂"),
    "metro-ximen-songshan": ("松山新店線", "臺北捷運西門", "臺北捷運松山"),
    "metro-qizhang-xiaobitan": ("小碧潭線", "臺北捷運七張", "臺北捷運小碧潭"),
    "metro-guting-nanshijiao": ("中和新蘆線", "臺北捷運古亭", "臺北捷運南勢角"),
    "metro-luzhou-zhongxiaoxinsheng": ("中和新蘆線", "臺北捷運蘆洲", "臺北捷運忠孝新生"),
    "metro-zhongxiaoxinsheng-guting": ("中和新蘆線", "臺北捷運忠孝新生", "臺北捷運古亭"),
    "metro-daqiaotou-fujenuniversity": ("中和新蘆線", "臺北捷運大橋頭", "臺北捷運輔大"),
    "metro-fujenuniversity-huilong": ("中和新蘆線", "臺北捷運輔大", "臺北捷運迴龍"),
    "metro-longshantemple-taipeicityhall": ("板南線", "臺北捷運龍山寺", "臺北捷運市政府"),
    "metro-xinpu-longshantemple": ("板南線", "臺北捷運新埔", "臺北捷運龍山寺"),
    "metro-taipeicityhall-kunyang": ("板南線", "臺北捷運市政府", "臺北捷運昆陽"),
    "metro-yongning-xinpu": ("板南線", "臺北捷運永寧", "臺北捷運新埔"),
    "metro-kunyang-nangang": ("板南線", "臺北捷運昆陽", "臺北捷運南港"),
    "metro-nangang-taipeinangangexhibitioncenter": ("板南線", "臺北捷運南港", "臺北捷運南港展覽館"),
    "metro-dingpu-yongning": ("板南線", "臺北捷運頂埔", "臺北捷運永寧"),
    "metro-newtaipeiindustrialpark-banqiao": ("環狀線", "新北捷運新北產業園區", "新北捷運板橋"),
    "metro-banqiao-zhonghe": ("環狀線", "新北捷運板橋", "新北捷運中和"),
    "metro-zhonghe-dapinglin": ("環狀線", "新北捷運中和", "新北捷運大坪林"),
    "metro-yingtaofude-dingpu": ("三鶯線", "新北捷運鶯桃福德", "新北捷運頂埔"),
    "taoyuan-airport-taipeimain-huanbei": ("機場捷運", "桃園機場捷運台北車", "桃園機場捷運環北"),
    "taoyuan-airport-huanbei-laojieriver": ("機場捷運", "桃園機場捷運環北", "桃園機場捷運老街溪"),
    "taoyuan-green-jiandexingfeng-kengkou": ("綠線", (121.279987, 24.929127), (121.266546, 25.086391)),
    "taichung-green-beitunmain-hsrtaichung": ("綠線", "臺中捷運北屯總", "臺中捷運臺中高鐵"),
    "kaohsiung-red-ciaotoustation-siaogang": ("紅線", "高雄捷運橋頭火車", "高雄捷運小港"),
    "kaohsiung-red-gangshansouth-ciaotoustation": ("紅線", "高雄捷運岡山高醫", "高雄捷運橋頭火車"),
    "kaohsiung-red-gangshan-gangshansouth": ("紅線", "高雄捷運岡山車", "高雄捷運岡山高醫"),
    "kaohsiung-orange-sizihwan-daliao": ("橘線", "高雄捷運哈瑪星", "高雄捷運大寮"),
}


def km(a, b):
    """台灣緯度範圍內的近似距離（公里）。"""
    return math.hypot((a[0] - b[0]) * 101.5, (a[1] - b[1]) * 110.8)


def load(name):
    return json.loads((OGDL / name).read_text(encoding="utf-8"))["features"]


def network(features, disused=1):
    graph, ends = {}, []

    def add(a, b, w):
        for x, y in ((a, b), (b, a)):
            graph.setdefault(x, {})
            graph[x][y] = min(w, graph[x].get(y, w))

    for f in features:
        g, scale = f["geometry"], disused if f["properties"].get("exs") == 6 else 1
        for line in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
            pts = [tuple(p[:2]) for p in line]
            for a, b in zip(pts, pts[1:]):
                add(a, b, km(a, b) * scale)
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


def cut(out, seg, source, graph, ends):
    a, b = (min(graph, key=lambda p: km(p, q)) for q in ends)
    feature = {
        "type": "Feature",
        "properties": {"id": seg, "source": source},
        "geometry": {"type": "LineString", "coordinates": route(graph, a, b)},
    }
    text = json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False, separators=(",", ":"))
    (Path(out) / f"{seg}.geojson").write_text(text + "\n", encoding="utf-8")


def main(out):
    stations = {f["properties"]["MARKNAME1"]: f["geometry"]["coordinates"] for f in load("tra-stations.geojson")}
    rail = load("tra-lines.geojson") + load("tra-gaps.geojson")
    for source, segments, graph in (
        ("tra-lines.geojson", SEGMENTS, network(rail, 20)),
        ("tra-lines.geojson", DISUSED, network(rail, 0.3)),
        ("hsr-lines.geojson", HSR, network(load("hsr-lines.geojson"))),
    ):
        for seg, names in segments.items():
            cut(out, seg, source, graph, [stations[f"臺鐵{n}車站"] if isinstance(n, str) else n for n in names])
    stops = {f["properties"]["MARKNAME1"].split("站_")[0]: f["geometry"]["coordinates"] for f in load("metro-stations.geojson")}
    lines = load("metro-lines.geojson")
    for seg, (code, *names) in METRO.items():
        # 未填路線名的多為機廠線，但高雄部分正線也沒填，所以同一系統的都放進路網，由最短路徑挑
        system = {f["properties"]["MRTSYS"] for f in lines if f["properties"]["MRTCODE"] == code}
        graph = network([f for f in lines if f["properties"]["MRTSYS"] in system and f["properties"]["MRTCODE"] in (code, None)])
        cut(out, seg, "metro-lines.geojson", graph, [stops[n] if isinstance(n, str) else n for n in names])


if __name__ == "__main__":
    main(sys.argv[1])
