"""線段幾何（T05）：檔案、等級與依據齊全，相鄰線段相接，長度與文獻相符。只用標準函式庫。"""
import json
import math
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parent.parent / "data"
SEGMENTS = [s for p in sorted((DATA / "events").glob("*.json")) for s in json.loads(p.read_text(encoding="utf-8"))]
QING = ["keelung-badu", "badu-shuifanjiao", "shuifanjiao-xikou", "xikou-dadaocheng", "dadaocheng-daleikeng",
        "daleikeng-taoyuan", "taoyuan-zhongli", "zhongli-yangmei", "yangmei-hsinchu"]
CHAINS = {
    "清代": [f"trunk-qing-{s}" for s in QING],
    "1908 縱貫線": [
        "trunk-north-keelung-badu", "trunk-north-badu-xizhi", "trunk-north-xizhi-taipei", "trunk-north-taipei-taoyuan",
        "trunk-qing-taoyuan-zhongli", "trunk-qing-zhongli-yangmei", "trunk-north-yangmei-hsinchu",
        "trunk-south-hsinchu-zhonggang", "trunk-south-zhonggang-miaoli", "trunk-south-miaoli-sanchahe",
        "trunk-south-sanchahe-huludun", "-trunk-south-changhua-huludun", "-trunk-south-douliu-changhua",
        "-trunk-south-chiayi-douliu", "-trunk-south-shinei-chiayi", "-trunk-south-tainan-shinei", "-trunk-south-takao-tainan"],
    "海線": ["coast-zhunan-qingshui", "coast-qingshui-zhuifen", "coast-zhuifen-changhua"],
    "成追線": ["coast-chenggong-zhuifen", "coast-zhuifen-changhua"],
    "宜蘭線": [f"yilan-{s}" for s in (
        "badu-sijiaoting", "sijiaoting-ruifang", "ruifang-houtong", "houtong-sandiaoling", "sandiaoling-mudan", "mudan-shuangxi",
        "shuangxi-fulong", "fulong-shicheng", "shicheng-dali", "dali-toucheng", "toucheng-jiaoxi", "jiaoxi-yilan", "yilan-suao")],
    "北迴線": [f"beihui-{s}" for s in ("suaoxin-wuta", "wuta-hanben", "hanben-heping", "heping-xincheng", "xincheng-beipu", "beipu-hualien")],
    "臺東線（762 公釐）": [f"taitung-{s}" for s in (
        "hualien-shoufeng", "shoufeng-fenglin", "fenglin-guangfu", "guangfu-fuyuan", "fuyuan-ruisui", "ruisui-yuli", "yuli-guanshan", "guanshan-taitung")],
    "臺東線與南迴線": ["taitung-hualien-shoufeng-1067", "taitung-shoufeng-fenglin-2013", "taitung-fenglin-ruisui-1067", "taitung-ruisui-sanmin-ziqiang",
                 "taitung-sanmin-yuli-1067", "taitung-yuli-guanshan-1067", "taitung-guanshan-taitung-1067",
                 "nanhui-taitung-zhiben", "nanhui-zhiben-taimali", "nanhui-taimali-fangliao"],
    "屏東線": [f"pingtung-{s}" for s in (
        "kaohsiung-jiuqutang", "jiuqutang-pingtung", "pingtung-chaozhou", "chaozhou-nanzhou", "nanzhou-linbian", "linbian-jiadong", "jiadong-fangliao")],
    "高雄第一臨港線": ["-kaohsiung-port-chenggongroad-kaohsiunggang", "-kaohsiung-port-qianzhenyard-chenggongroad", "kaohsiung-port-qianzhenyard-kaohsiung"],
    "基隆臨港線": ["keelung-port-keelung-xi4", "keelung-port-xi4-xiandong"],
    "高鐵": ["hsr-nangang-taipei", "hsr-taipei-banqiao", "hsr-banqiao-zuoying"],
    "高雄輕軌（環狀）": [f"krtc-c-{s}" for s in (
        "lizinei-kaixuanzhonghua", "kaixuanzhonghua-gaoxiongzhanlanguan", "gaoxiongzhanlanguan-boerdayi", "boerdayi-hamaxing", "hamaxing-gushanqugongsuo",
        "gushanqugongsuo-taitiemeishuguan", "taitiemeishuguan-aihezhixin", "aihezhixin-kaixuangongyuan", "kaixuangongyuan-lizinei")],
}
CHAINS |= {f"糖鐵 {ids}": [f"{'-' if i[0] == '-' else ''}sugar-{i.lstrip('-')}" for i in ids.split()] for ids in (
    "hukou-xinzhu-xinzhuangzi hukou-xinzhuangzi-boluowen",
    "zhongnan-taichung-wandouliu zhongnan-wandouliu-nantou -zhuoshui-mingjian-nantou -zhuoshui-ershui-mingjian",
    "zhuoshui-zhuoshui-mingjian zhuoshui-mingjian-nantou",
    "-xianxilugang-hemei-xianxi -xianxilugang-changhua-hemei xianxilugang-changhua-lugang -yuanlinlugang-xihu-lugang yuanlinlugang-xihu-erlin",
    "tianlin-tianzhong-xizhou tianlin-xizhou-erlin", "houjia-houli-dajia houjia-dajia-songzijiao houjia-songzijiao-daangang",
    "xiluo-huwei-tianwei-old xiluo-tianwei-xiluo xiluo-xiluo-nanzhou", "xiluo-huwei-tianwei lunbei-tianwei-xinghuacuo lunbei-xinghuacuo-mailiao",
    "longyan-huwei-longyan longyan-longyan-baozhong longyan-baozhong-dongshi longyan-dongshi-wukuailiao longyan-wukuailiao-haikou",
    "maoergan-wukuaicuo-shicuo maoergan-shicuo-qiaotou maoergan-qiaotou-sanxing", "-dounan-dounan-huwei dounan-dounan-dalun kantoucuo-dalun-kantoucuo",
    "puzi-jiayi-puzi puzi-puzi-gangqian", "budai-xinying-yanshui budai-yanshui-budai", "xuejia-xinying-liuying xuejia-liuying-xuejia",
    "longtian-fanzitian-jiali longtian-jiali-jialixing longtian-jialixing-erchonggang", "yushan-shanhua-zuozhen yushan-zuozhen-yujing",
    "qiwei-jiuqutang-xipu qiwei-xipu-qiwei qiwei-qiwei-zhutoujiao",
    "ligang-pingtung-pingzhong ligang-pingzhong-ligang ligang-ligang-zhuanzaidi ligang-zhuanzaidi-jiuliao",
    "donggang-pingtung-gantangmen donggang-gantangmen-xinyuan")}


def km(a, b):
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians((a[1] + b[1]) / 2)), (a[1] - b[1]) * 110.8)


def length(line):
    return sum(km(a, b) for a, b in zip(line, line[1:]))


def feature(seg):
    fc = json.loads((DATA / seg["geometry_ref"]).read_text(encoding="utf-8"))
    assert len(fc["features"]) == 1
    return fc["features"][0]


GRADES = {s["id"]: s["geometry_grade"] for s in SEGMENTS}
ROADS = {s["id"] for s in SEGMENTS if s["mode"] == "road"}
LINES = {s["id"]: feature(s)["geometry"]["coordinates"] for s in SEGMENTS if s["geometry_ref"]}


def test_every_segment_has_geometry_grade_and_basis():
    assert set(LINES) == {s["id"] for s in SEGMENTS}
    for s in SEGMENTS:
        assert s["geometry_grade"] and s["geometry_basis"], s["id"]
        assert Path(s["geometry_ref"]).stem == s["id"] == feature(s)["properties"]["id"]


def test_traced_files_name_their_maps_and_are_all_used():
    used = {s["geometry_ref"] for s in SEGMENTS}
    assert {f"traced/{p.name}" for p in (DATA / "traced").glob("*.geojson")} == {u for u in used if u.startswith("traced/")}
    for s in SEGMENTS:
        if s["geometry_ref"].startswith("traced/"):
            maps = feature(s)["properties"]["maps"]
            assert maps and all(m["title"] and m["year"] and m["scale"] for m in maps), s["id"]


@pytest.mark.parametrize("seg", LINES)
def test_line_is_plausible(seg):
    line = LINES[seg]
    assert len(line) >= 2
    assert all(120 < x < 122.1 and 21.9 < y < 25.3 for x, y in line)
    # 直的長隧道只有兩個點；C 級可以有推估的長直線
    # 公路中線化簡過，長直線只留兩端，位置由 test_road_lines_follow_the_official_centrelines 檢查
    limit = 10 if seg in ROADS else 6 if GRADES[seg] == "C" else 4
    assert all(0 < km(a, b) < limit for a, b in zip(line, line[1:]))
    # 沒有折返尖角（描點順序錯誤）；圖幅接縫處有 80 公尺內的小折，不算
    for a, b, c in zip(line, line[1:], line[2:]):
        if km(a, b) > 0.08 and km(b, c) > 0.08:
            assert km(a, c) > 0.75 * max(km(a, b), km(b, c)), (seg, b)


@pytest.mark.parametrize("name", CHAINS)
def test_neighbours_meet(name):
    lines = [LINES[s.lstrip("-")][:: -1 if s.startswith("-") else 1] for s in CHAINS[name]]
    for a, b, s in zip(lines, lines[1:], CHAINS[name][1:]):
        assert km(a[-1], b[0]) < 0.05, s


def test_qing_length_matches_source():
    """S0001：清代鐵路全長 96 公里。"""
    assert length(sum((LINES[f"trunk-qing-{s}"] for s in QING), [])) == pytest.approx(96, abs=3)


# S0013 第15–16、24、40、45頁引《臺灣鐵道史》：各站離基隆海岸的（哩, 鎖）
MILEPOSTS = [(0, 45), (3, 75), (9, 4), (14, 63), (19, 26), (28, 6), (34, 76), (41, 34)]


@pytest.mark.parametrize("i", range(len(MILEPOSTS) - 1))
def test_qing_segments_match_recorded_mileposts(i):
    (m1, c1), (m2, c2) = MILEPOSTS[i : i + 2]
    recorded = (m2 - m1 + (c2 - c1) / 80) * 1.60935
    # 八堵—水返腳短約一成二：舊線的彎道位置查不到
    assert length(LINES[f"trunk-qing-{QING[i]}"]) == pytest.approx(recorded, rel=0.13 if i == 1 else 0.07)


# S0004（臺鐵沿革表）與各線官方里程（公里）
RECORDED = {
    "宜蘭線": (CHAINS["宜蘭線"], 95.0), "北迴線": (CHAINS["北迴線"], 79.2), "屏東線": (CHAINS["屏東線"], 61.3),
    "平溪線": (["pingxi-sandiaoling-jingtong"], 12.9), "東港線": (["donggang-zhenan-donggang"], 6.2),
    "內灣線": (["neiwan-xinzhu-zhudong", "neiwan-zhudong-hexing", "neiwan-hexing-neiwan"], 27.9),
    "集集線": (["jiji-ershui-zhuoshui", "jiji-zhuoshui-jiji", "jiji-jiji-checheng"], 29.7),
    "淡水線": (["tamsui-taipei-tamsui"], 21.2), "新店線": (["xindian-wanhua-gongguan", "xindian-gongguan-xindian"], 10.4),
    "中和線": (["zhonghe-banqiao-zhonghe"], 6.5), "東勢線": (["dongshi-fengyuan-dongshi"], 14.1),
    "高雄—前鎮車場": (["kaohsiung-port-qianzhenyard-kaohsiung"], 5.2),  # 臺鐵里程檔 https://data.gov.tw/dataset/6999
    # 公路：S1103、S1251、S1256、S1281、S1159、S1206、S1303
    "國5 南港—頭城": (["freeway-5-nangang-shiding", "freeway-5-shiding-toucheng"], 31),
    "國5 頭城—蘇澳": (["freeway-5-toucheng-suao"], 24),
    "南橫梅山口—天池": (["prov-20-meishankou-tianchi"], 25),
    "蘇花改": (["prov-9-suhua-suaogai-dongaogai", "prov-9-suhua-nanaogai-hepinggai", "prov-9-suhua-hezhonggai-daqingshuigai"], 38.8),
    "台14甲": (["prov-14a-wushe-dayuling"], 41.7), "台62": (["expwy-62-anle-ruibin"], 18.76),
    "台1線": (["prov-1-taipei-xizhou", "prov-1-xizhou-xiluoxin", "prov-1-xiluo-daliao", "prov-1-daliao-pingtung", "prov-1-pingtung-fenggang"], 461.081),
    # 糖鐵：S1330 各線里程
    "糖鐵布袋線": (["sugar-budai-xinying-yanshui", "sugar-budai-yanshui-budai"], 22.2), "糖鐵朴子線": (["sugar-puzi-jiayi-puzi"], 21.3),
    "糖鐵南靖線": (["sugar-nanjing-suantou-nanjing"], 11.5), "糖鐵口湖線": (["sugar-kouhu-beigang-wumayuan"], 12.9),
    "台61 白沙屯—通霄": (["expwy-61-baishatun-tongxiao"], 9.5),
}


@pytest.mark.parametrize("name", RECORDED)
def test_lengths_match_recorded_mileage(name):
    ids, recorded = RECORDED[name]
    assert sum(length(LINES[i]) for i in ids) == pytest.approx(recorded, rel=0.05)


def test_grade_a_vertices_come_from_the_official_files():
    official = set()
    for name in ("tra-lines", "hsr-lines", "metro-lines", "topo-tunnels"):
        for f in json.loads((DATA / f"ogdl/{name}.geojson").read_text(encoding="utf-8"))["features"]:
            g = f["geometry"]
            for line in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
                official |= {tuple(p[:2]) for p in line}
    for s in SEGMENTS:
        if s["geometry_grade"] == "A" and s["id"] not in ROADS:
            assert s["geometry_ref"].startswith("ogdl/"), s["id"]
            assert all(tuple(p) in official for p in LINES[s["id"]]), s["id"]


def along(line, step=0.05):
    for a, b in zip(line, line[1:]):
        n = math.ceil(km(a, b) / step) or 1
        yield from ((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n))


def test_road_lines_follow_the_official_centrelines():
    """國道、快速公路與省道沿線每 50 公尺取一點，都要在官方中線（或 OSM 舊線）約 200 公尺內。"""
    near = set()
    for name in ("ogdl/roads", "osm/disused-road"):
        for f in json.loads((DATA / f"{name}.geojson").read_text(encoding="utf-8"))["features"]:
            for x, y in along(f["geometry"]["coordinates"]):
                cx, cy = round(x * 1000), round(y * 1000)
                near |= {(cx + i, cy + j) for i in (-1, 0, 1) for j in (-1, 0, 1)}
    for s in SEGMENTS:
        if s["id"] in ROADS:
            assert s["geometry_ref"].split("/")[0] in (("ogdl",) if s["geometry_grade"] == "A" else ("ogdl", "osm")), s["id"]
            off = [p for p in along(LINES[s["id"]]) if (round(p[0] * 1000), round(p[1] * 1000)) not in near]
            assert len(off) * 0.05 < (1.5 if "以直線連接" in s["geometry_basis"] else 0.3), (s["id"], off[0])


def test_osm_geometry_stays_in_its_own_folder():
    """ODbL 的線段只放 data/osm，且不得列 A。"""
    files = {f"osm/{p.name}" for p in (DATA / "osm").glob("*.geojson")} - {f"osm/{n}.geojson" for n in ("disused-rail", "nanhui-rail", "light-rail", "disused-road")}
    assert files == {s["geometry_ref"] for s in SEGMENTS if s["geometry_ref"].startswith("osm/")}
