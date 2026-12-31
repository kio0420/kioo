"""線段幾何（T05）：檔案、等級與依據齊全，相鄰線段相接，長度與文獻相符。只用標準函式庫。"""
import json
import math
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parent.parent / "data"
SEGMENTS = [s for p in sorted((DATA / "events").glob("*.json")) for s in json.loads(p.read_text(encoding="utf-8"))]
QING = ["keelung-badu", "badu-shuifanjiao", "shuifanjiao-xikou", "xikou-dadaocheng", "dadaocheng-daleikeng",
        "daleikeng-taoyuan", "taoyuan-zhongli", "zhongli-puxin", "puxin-yangmei", "yangmei-hsinchu"]
# 沒有可用圖資、暫時不畫的線段（docs/DATA_GAPS.md）
NO_GEOMETRY = set("""
hsr-nangang-yilan metro-newtaipeiindustrialpark-jiannanroad metro-dapinglin-taipeizoo metro-chiangkaishekmemorialhall-juguang metro-donghu-xizhi
taoyuan-airport-laojieriver-zhongli taoyuan-green-zhongli-jiandexingfeng taichung-blue-taichungport-xinjianguomarket kaohsiung-red-southluzhu-gangshan
kaohsiung-red-siaogang-linyuanindustrialpark kaohsiung-lrt-lizihnei-kaisyuanjhonghua kaohsiung-lrt-kaisyuanjhonghua-exhibitioncenter
kaohsiung-lrt-exhibitioncenter-dayipier2 kaohsiung-lrt-dayipier2-hamasen kaohsiung-lrt-hamasen-gushandistrictoffice kaohsiung-lrt-kaisyuanpark-lizihnei
kaohsiung-lrt-gushandistrictoffice-tramuseumoffinearts kaohsiung-lrt-tramuseumoffinearts-heartofloveriver kaohsiung-lrt-heartofloveriver-kaisyuanpark
""".split())
CHAINS = {
    "清代": [f"trunk-qing-{s}" for s in QING],
    "1908 縱貫線": [
        "trunk-north-keelung-badu", "trunk-north-badu-xizhi", "trunk-north-xizhi-taipei", "trunk-north-taipei-yingge",
        "trunk-old-yingge-taoyuan",
        "trunk-qing-taoyuan-zhongli", "trunk-qing-zhongli-puxin", "trunk-qing-puxin-yangmei",
        "trunk-old-yangmei-zhubei", "trunk-north-zhubei-hsinchu",
        "trunk-south-hsinchu-xiangshan", "trunk-old-xiangshan-zhonggang", "trunk-south-zhonggang-miaoli", "trunk-south-miaoli-sanchahe",
        "trunk-south-sanchahe-huludun", "-trunk-south-changhua-huludun", "-trunk-south-douliu-changhua",
        "-trunk-south-chiayi-douliu", "-trunk-south-shinei-chiayi", "-trunk-south-tainan-shinei", "-trunk-south-takao-tainan"],
    "海線": ["coast-zhunan-qingshui", "coast-qingshui-zhuifen", "coast-zhuifen-changhua"],
    "成追線": ["coast-chenggong-zhuifen", "coast-zhuifen-changhua"],
    "東部": [
        "yilan-badu-ruifang", "yilan-ruifang-houtong", "yilan-houtong-sandiaoling", "yilan-sandiaoling-mudan", "yilan-mudan-shuangxi",
        "yilan-shuangxi-fulong", "yilan-fulong-shicheng", "yilan-shicheng-dali", "yilan-dali-toucheng", "yilan-toucheng-jiaoxi", "yilan-jiaoxi-yilan"],
    "臺東線窄軌": [
        "taitung-ng-hualien-tianpu", "taitung-ng-tianpu-shoufeng", "taitung-ng-shoufeng-fenglin", "taitung-ng-fenglin-guangfu",
        "taitung-ng-guangfu-yuli", "taitung-ng-yuli-dongli", "taitung-ng-dongli-chishang", "taitung-ng-chishang-guanshan", "taitung-ng-guanshan-taitung"],
    "臺東線": [
        "taitung-hualien-tianpu", "taitung-tianpu-shoufeng", "taitung-shoufeng-nanping", "taitung-nanping-fenglin", "taitung-fenglin-wanrong",
        "taitung-wanrong-guangfu", "taitung-guangfu-ruisui", "taitung-ruisui-sanmin", "taitung-sanmin-yuli", "taitung-yuli-dongli",
        "taitung-dongli-guanshan", "taitung-guanshan-ruihe", "taitung-ruihe-shanli", "taitung-shanli-taitung"],
    "北迴線": ["northlink-suaoxin-wuta", "northlink-wuta-hanben", "northlink-hanben-heping", "northlink-heping-xincheng",
              "northlink-xincheng-beipu", "northlink-beipu-hualien"],
    "屏東線與南迴線": [
        "pingtung-kaohsiung-fengshan", "pingtung-fengshan-jiuqutang", "pingtung-jiuqutang-pingtung", "pingtung-pingtung-chaozhou",
        "pingtung-chaozhou-nanzhou", "pingtung-nanzhou-zhenan", "pingtung-zhenan-linbian", "pingtung-linbian-fangliao",
        "southlink-fangliao-taimali", "southlink-taimali-zhiben", "southlink-zhiben-taitung"],
    "高鐵": ["hsr-nangang-taipei", "hsr-taipei-banqiao", "hsr-banqiao-zuoying"],
    "高雄第一臨港線": ["-kaohsiung-harbor-chenggongroad-kaohsiunggang", "-kaohsiung-harbor-qianzhenyard-chenggongroad", "kaohsiung-harbor-qianzhenyard-kaohsiung"],
    "基隆臨港線": ["keelung-harbor-keelung-xi4", "keelung-harbor-xi4-xiandong"],
    "深澳線": ["shenao-ruifang-haikeguan", "shenao-haikeguan-badouzi", "shenao-badouzi-shenao", "shenao-shenao-haibin", "shenao-haibin-liandong"],
}


def km(a, b):
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians((a[1] + b[1]) / 2)), (a[1] - b[1]) * 110.8)


def length(line):
    return sum(km(a, b) for a, b in zip(line, line[1:]))


def feature(seg):
    fc = json.loads((DATA / seg["geometry_ref"]).read_text(encoding="utf-8"))
    assert len(fc["features"]) == 1
    return fc["features"][0]


LINES = {s["id"]: feature(s)["geometry"]["coordinates"] for s in SEGMENTS if s["geometry_ref"]}


def test_every_segment_has_geometry_grade_and_basis():
    assert set(LINES) == {s["id"] for s in SEGMENTS} - NO_GEOMETRY
    for s in SEGMENTS:
        if s["id"] in NO_GEOMETRY:
            assert s["geometry_ref"] is s["geometry_grade"] is s["geometry_basis"] is None
            continue
        assert s["geometry_grade"] and s["geometry_basis"], s["id"]
        assert Path(s["geometry_ref"]).stem == s["id"] == feature(s)["properties"]["id"]


def test_traced_files_name_their_maps_and_are_all_used():
    used = {s["geometry_ref"] for s in SEGMENTS if s["geometry_ref"]}
    assert {f"traced/{p.name}" for p in (DATA / "traced").glob("*.geojson")} == {u for u in used if u.startswith("traced/")}
    for s in SEGMENTS:
        if (s["geometry_ref"] or "").startswith("traced/"):
            maps = feature(s)["properties"]["maps"]
            assert maps and all(m["title"] and m["year"] and m["scale"] for m in maps), s["id"]


@pytest.mark.parametrize("seg", LINES)
def test_line_is_plausible(seg):
    line = LINES[seg]
    assert len(line) >= 2
    assert all(120 < x < 122.1 and 22.2 < y < 25.3 for x, y in line)
    assert all(0 < km(a, b) < 2.8 for a, b in zip(line, line[1:]))
    # 沒有折返尖角（描點順序錯誤）
    for a, b, c in zip(line, line[1:], line[2:]):
        if km(a, b) > 0.05 and km(b, c) > 0.05:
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


# S0004（臺鐵路線修築沿革）逐段登載的里程，公里
RECORDED = {
    "淡水—臺北": (21.2, "tamsui-tamsui-taipei"),
    "新北投": (1.2, "xinbeitou-xinbeitou-beitou"),
    "新竹—竹東": (16.6, "neiwan-hsinchu-zhudong"),
    "竹東—合興": (7.7, "neiwan-zhudong-hexing"),
    "合興—內灣": (3.6, "neiwan-hexing-neiwan"),
    "萬華—新店": (10.4, "xindian-wanhua-gongguan xindian-gongguan-xindian"),
    "潭子—神岡": (8.7, "shengang-tanzi-shengang"),
    "豐原—東勢": (14.1, "dongshi-fengyuan-dongshi"),
    "瑞芳—深澳": (6.3, "shenao-ruifang-haikeguan shenao-haikeguan-badouzi shenao-badouzi-shenao"),
    "深澳—濂洞": (6, "shenao-shenao-haibin shenao-haibin-liandong"),
    "海濱—濂洞": (3.7, "shenao-haibin-liandong"),
    "板橋—中和": (6.5, "zhonghe-banqiao-zhonghe"),
    "桃園—林口": (19.2, "linkou-linkou-taoyuan"),
    "三貂嶺—菁桐": (12.9, "pingxi-sandiaoling-jingtong"),
    "二水—車埕": (29.7, "jiji-ershui-zhuoshui jiji-zhuoshui-jiji jiji-jiji-checheng"),
    "竹中—六家": (3.1, "liujia-zhuzhong-liujia"),
    "花蓮—花蓮港（窄軌）": (4, "hualien-harbor-ng-hualien-hualiengang"),
    "花蓮港線（1979）": (5.8, "hualien-harbor-hualien-hualiengang"),
    "鎮安—東港": (6.2, "donggang-zhenan-donggang"),
    "臺東—臺東海岸": (1.3, "taitung-coast-taitung-taitungcoast"),
    "屏東—南州": (22.4, "pingtung-pingtung-chaozhou pingtung-chaozhou-nanzhou"),
    "南州—枋寮": (18, "pingtung-nanzhou-zhenan pingtung-zhenan-linbian pingtung-linbian-fangliao"),
    "林邊—枋寮": (11.2, "pingtung-linbian-fangliao"),
    "九曲堂—屏東": (7.2, "pingtung-jiuqutang-pingtung"),
    "八堵—蘇澳（1924）": (95, "yilan-badu-ruifang yilan-old-ruifang-houtong yilan-houtong-sandiaoling yilan-old-sandiaoling-mudan yilan-mudan-shuangxi yilan-shuangxi-fulong yilan-old-fulong-shicheng yilan-shicheng-dali yilan-dali-toucheng yilan-toucheng-jiaoxi yilan-jiaoxi-yilan yilan-yilan-suao"),
    "花蓮—和平": (39.4, "northlink-beipu-hualien northlink-xincheng-beipu northlink-heping-xincheng"),
    "和平—蘇澳新": (39.8, "northlink-suaoxin-wuta northlink-old-wuta-hanben northlink-hanben-heping"),
    "臺東—知本": (12.7, "southlink-zhiben-taitung"),
    "知本—太麻里": (11.8, "southlink-taimali-zhiben"),
    "太麻里—枋寮": (73.7, "southlink-fangliao-taimali"),
    "玉里—關山（窄軌）": (41.4, "taitung-ng-yuli-dongli taitung-ng-dongli-chishang taitung-ng-chishang-guanshan"),
    "關山—臺東（窄軌）": (41.9, "taitung-ng-guanshan-taitung"),
    "花蓮—玉里（窄軌）": (87.1, "taitung-ng-hualien-tianpu taitung-ng-tianpu-shoufeng taitung-ng-shoufeng-fenglin taitung-ng-fenglin-guangfu taitung-ng-guangfu-yuli"),
    "甲南—臺中港": (7.8, "taichung-port-jianan-taichungport"),
    "竹南—彰化（海線）": (91.2, "coast-zhunan-qingshui coast-qingshui-zhuifen coast-zhuifen-changhua"),
    # 臺鐵里程檔 https://data.gov.tw/dataset/6999
    "高雄—前鎮車場": (5.2, "kaohsiung-harbor-qianzhenyard-kaohsiung"),
    "成功—追分": (2.2, "coast-chenggong-zhuifen"),
}


@pytest.mark.parametrize("name", RECORDED)
def test_length_matches_railway_records(name):
    recorded, ids = RECORDED[name]
    # 起訖點在車站的哪一端、終點推估與手工描點，合計容許 1.1 公里或 4%
    assert sum(length(LINES[i]) for i in ids.split()) == pytest.approx(recorded, abs=max(1.1, recorded * 0.04))


def test_grade_a_vertices_come_from_the_official_file():
    official = set()
    for name in ("tra-lines", "tra-gaps", "hsr-lines", "metro-lines"):
        for f in json.loads((DATA / f"ogdl/{name}.geojson").read_text(encoding="utf-8"))["features"]:
            g = f["geometry"]
            for line in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
                official |= {tuple(p) for p in line}
    grade_a = [s["id"] for s in SEGMENTS if s["geometry_grade"] == "A"]
    assert grade_a
    for seg in grade_a:
        assert all(tuple(p) in official for p in LINES[seg]), seg
