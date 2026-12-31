"""由官方現代圖資切出線段（T05、M1，A 級）。只用標準函式庫。

用法：python3 -I etl/cut_lines.py <輸出資料夾，例如 data> [只切這些線段 id ...]
輸出到其下的 ogdl/；圖層含 osm/ 的線段屬 ODbL，輸出到 osm/（B 或 C 級）。
作法：把圖資接成路網，依序在各點之間取最短路徑；接縫 200 公尺內視為相連。
SEGMENTS 的值是 (圖層, 點...)。點可以是車站名，或途經點座標 (經度, 緯度)；
兩點之間放 None 表示圖資沒有連接，直接畫直線（只用於 C 級舊線）。
圖層寫成「檔名」、「檔名+檔名」（合併，例如鐵路缺段由隧道圖層補）或「檔名:路線名」（只取 MRTCODE 相同的捷運線）。
公路寫成 roads:編號 或 roads:編號/別名，多條用逗號分開（例如 roads:國1/中山高速公路,國3）；點可以用交流道名。
"""
import heapq
import json
import math
import re
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
S20 = "roads:台20,台20臨93,台20臨105"
F1 = "roads:國1/中山高速公路"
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
    "kaohsiung-port-qianzhen-container3": ("tra-lines", (120.316734, 22.596581), (120.324615, 22.561987)),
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
    # 國道
    "freeway-1-keelung-neihu": (F1, "基隆端", "內湖交流道"),
    "freeway-1-neihu-yuanshan": (F1, "內湖交流道", "圓山交流道"),
    "freeway-1-yuanshan-taipei": (F1, "圓山交流道", "台北交流道"),
    "freeway-1-taipei-sanchong": (F1, "台北交流道", "三重交流道"),
    "freeway-1-sanchong-zhongli": (F1, "三重交流道", "中壢交流道"),
    "freeway-1-zhongli-yangmei": (F1, "中壢交流道", "楊梅交流道"),
    "freeway-1-yangmei-hsinchu": (F1, "楊梅交流道", "新竹交流道"),
    "freeway-1-hsinchu-fengyuan": (F1, "新竹交流道", "豐原交流道"),
    "freeway-1-fengyuan-taichung": (F1, "豐原交流道", "台中交流道"),
    "freeway-1-taichung-wangtian": (F1, "台中交流道", "王田交流道"),
    "freeway-1-wangtian-chiayi": (F1, "王田交流道", "嘉義交流道"),
    "freeway-1-chiayi-tainan": (F1, "嘉義交流道", "仁德交流道"),
    "freeway-1-tainan-gaoxiong": (F1, "仁德交流道", "高雄端"),
    "freeway-1h-xizhi-dingti": ("roads:國1/汐止五股高架道路", "汐止端", "堤頂交流道"),
    "freeway-1h-dingti-huanbei": ("roads:國1/汐止五股高架道路", "堤頂交流道", "環北交流道"),
    "freeway-1h-huanbei-wugu": ("roads:國1/汐止五股高架道路", "環北交流道", "五股轉接道"),
    "freeway-1h-wugu-zhongli": ("roads:國1/五股楊梅高架道路", "五股轉接道", (121.226039, 24.978354)),
    "freeway-1h-zhongli-yangmei": ("roads:國1/五股楊梅高架道路", (121.226039, 24.978354), None, (121.216204, 24.96954), "楊梅端"),
    "freeway-2-jichang-jichangxitong": ("roads:國2", "機場端", "機場系統交流道"),
    "freeway-2-jichangxitong-yingge": ("roads:國2", "機場系統交流道", "鶯歌系統交流道"),
    "freeway-2a-zhentou-dayuan": ("roads:國2甲", "圳頭交流道", "大園交流道"),
    "freeway-3-jijin-xizhi": ("roads:國3", "基金交流道", "汐止系統交流道"),
    "freeway-3-xizhi-muzha": ("roads:國3", "汐止系統交流道", "木柵交流道"),
    "freeway-3-muzha-zhonghe": ("roads:國3", "木柵交流道", (121.4957, 24.9848)),
    "freeway-3-zhonghe-tucheng": ("roads:國3", (121.4957, 24.9848), "土城交流道"),
    "freeway-3-tucheng-sanying": ("roads:國3", "土城交流道", "三鶯交流道"),
    "freeway-3-sanying-xinzhu": ("roads:國3", "三鶯交流道", "新竹系統交流道"),
    "freeway-3-xinzhu-xiangshan": ("roads:國3", "新竹系統交流道", "香山交流道"),
    "freeway-3-xiangshan-zhunan": ("roads:國3", "香山交流道", "竹南交流道"),
    "freeway-3-zhunan-houlong": ("roads:國3", "竹南交流道", "後龍交流道"),
    "freeway-3-houlong-zhonggang": ("roads:國3", "後龍交流道", "中港系統交流道"),
    "freeway-3-zhonggang-longjing": ("roads:國3", "中港系統交流道", "龍井交流道"),
    "freeway-3-longjing-kuaiguan": ("roads:國3", "龍井交流道", "快官交流道"),
    "freeway-3-kuaiguan-caotun": ("roads:國3", "快官交流道", "草屯交流道"),
    "freeway-3-caotun-douliu": ("roads:國3", "草屯交流道", "斗六交流道"),
    "freeway-3-douliu-xinhua": ("roads:國3", "斗六交流道", "新化系統交流道"),
    "freeway-3-xinhua-guanmiao": ("roads:國3", "新化系統交流道", "關廟交流道"),
    "freeway-3-guanmiao-yanchao": ("roads:國3", "關廟交流道", "燕巢系統交流道"),
    "freeway-3-yanchao-jiuru": ("roads:國3", "燕巢系統交流道", "九如交流道"),
    "freeway-3-jiuru-linluo": ("roads:國3", "九如交流道", "麟洛交流道"),
    "freeway-3-linluo-linbian": ("roads:國3", "麟洛交流道", "林邊交流道"),
    "freeway-3-linbian-dapengwan": ("roads:國3", "林邊交流道", (120.49, 22.40)),
    "freeway-3a-taibei-shenkeng": ("roads:國3甲", "台北端", "深坑端"),
    "freeway-4-qingshui-houfeng": ("roads:國4", "清水端", "后豐交流道"),
    "freeway-4-houfeng-fengshi": ("roads:國4", "后豐交流道", "豐勢交流道"),
    "freeway-4-fengshi-tanzi": ("roads:國4", "豐勢交流道", "潭子交流道"),
    "freeway-4-tanzi-tanzixitong": ("roads:國4", "潭子交流道", "潭子系統交流道"),
    "freeway-5-nangang-shiding": ("roads:國5", "南港系統交流道", "石碇交流道"),
    "freeway-5-shiding-toucheng": ("roads:國5", "石碇交流道", "頭城交流道"),
    "freeway-5-toucheng-suao": ("roads:國5", "頭城交流道", (121.812583, 24.619557)),
    "freeway-6-wufeng-dongcaotun": ("roads:國6", "霧峰系統交流道", "東草屯交流道"),
    "freeway-6-dongcaotun-ailan": ("roads:國6", "東草屯交流道", "愛蘭交流道"),
    "freeway-6-ailan-puli": ("roads:國6", "愛蘭交流道", "埔里端"),
    "freeway-8-tainan-xinhua": ("roads:國8", (120.15, 23.05), "新化端"),
    "freeway-10-zuoying-qishan": ("roads:國10", "左營端", "旗山端"),
    # 橫貫公路、蘇花、南迴（省道沒有交流道，用交會點座標）
    "prov-7-daxi-qilan": ("roads:台7", (121.285, 24.8795), (121.513408, 24.597334)),
    "prov-7-qilan-yilan": ("roads:台7", (121.513408, 24.597334), (121.765772, 24.751857)),
    "prov-7a-lishan-qilan": ("roads:台7甲", (121.246155, 24.25496), (121.513408, 24.597334)),
    "prov-14a-wushe-dayuling": ("roads:台14甲", (121.134356, 24.023746), (121.310265, 24.180646)),
    "prov-8-dongshi-guguan": ("roads:台8", (120.8226, 24.2616), (121.0050, 24.2040)),
    "prov-8-deji-taroko": ("roads:台8", (121.162503, 24.2504), (121.641919, 24.132625)),
    "prov-9-suhua-suao-heren": ("roads:台9丁,台9", (121.8365, 24.596), (121.866237, 24.560028), (121.83, 24.517), (121.798, 24.464), (121.787027, 24.399704), (121.749, 24.312), (121.746, 24.28), (121.736022, 24.254749), (121.713934, 24.246295)),
    "prov-9-suhua-suaogai-dongaogai": ("roads:台9", (121.8365, 24.596), (121.83, 24.517)),
    "prov-9-suhua-nanaogai-hepinggai": ("roads:台9", (121.798, 24.464), (121.749, 24.312)),
    "prov-9-suhua-hezhonggai-daqingshuigai": ("roads:台9", (121.746, 24.28), (121.689266, 24.220367)),
    "prov-9-suhua-daqingshui-hualien": ("roads:台9", (121.689266, 24.220367), (121.6060, 23.9930)),
    "prov-9-nanhui-fenggang-caopu": ("roads:台9", (120.687585, 22.206033), (120.803782, 22.238816)),
    "prov-9-nanhui-caopu-anshuo": ("roads:台9戊", (120.803782, 22.238816), (120.883999, 22.294584)),
    "prov-9-nanhui-anshuo-dawu": ("roads:台9", (120.883999, 22.294584), (120.8905, 22.3420)),
    "prov-9-nanhui-dawu-taitung": ("roads:台9", (120.8905, 22.3420), (121.1280, 22.7560)),
    "prov-9-nanhui-caopugai-anshuogai": ("roads:台9", (120.803782, 22.238816), (120.837633, 22.264651), (120.883999, 22.294584)),
    "prov-20-yujing-meishankou": (S20, (120.4600, 23.1240), (120.8250, 23.2661)),
    "prov-20-meishankou-tianchi": (S20, (120.8250, 23.2661), (120.9150, 23.2760)),
    "prov-20-tianchi-xiangyang": (S20, (120.9150, 23.2760), (120.9853, 23.2428)),
    "prov-20-xiangyang-haiduan": (S20, (120.9853, 23.2428), (121.176384, 23.085707)),
    "prov-9-suhua-heren-daqingshui": ("roads+osm/disused-road:台9丁,台9", (121.713934, 24.246295), (121.707391, 24.230733), (121.694, 24.2199), (121.689266, 24.220367)),
    "prov-8-guguan-deji": ("roads+osm/disused-road:台8", (121.005, 24.204), (121.162503, 24.2504)),
    # 縱貫公路
    "prov-1-taipei-xizhou": ("roads:台1", (121.5215, 25.0453), (120.4668, 23.825)),
    "prov-1-xizhou-xiluoxin": ("roads:台1", (120.4668, 23.825), (120.4719, 23.797)),
    "prov-1-xiluo-daliao": ("roads:台1", (120.4719, 23.797), (120.4147, 22.6415)),
    "prov-1-daliao-pingtung": ("roads:台1", (120.4147, 22.6415), (120.4439, 22.649)),
    "prov-1-pingtung-fenggang": ("roads:台1", (120.4439, 22.649), (120.687585, 22.206033)),
    "prov-1-xizhou-xiluo": ("roads+osm/disused-road:台1", (120.462875, 23.822389), (120.459381, 23.805215)),
    # 快速公路
    "expwy-61-tamsui-bali": ("roads:台61", (121.4206, 25.1806), "八里交流道"),
    "expwy-61-bali-linkou": ("roads:台61", "八里交流道", "林口平交匝道"),
    "expwy-61-linkou-luzhu": ("roads:台61", "林口平交匝道", "蘆竹交流道"),
    "expwy-61-luzhu-dayuan": ("roads:台61", "蘆竹交流道", "沙崙交流道"),
    "expwy-61-dayuan-guanyin": ("roads:台61", "沙崙交流道", "觀音交流道"),
    "expwy-61-guanyin-yongan": ("roads:台61", "觀音交流道", "永安交流道"),
    "expwy-61-yongan-xinfeng": ("roads:台61", "永安交流道", "新豐一交流道"),
    "expwy-61-xinfeng-fengbi": ("roads:台61", "新豐一交流道", (120.9600, 24.8930)),
    "expwy-61-jinshuiqiao-xiangshan": ("roads:台61", (120.9239, 24.7989), "香山聯絡道平交匝道"),
    "expwy-61-xiangshan-baishatun": ("roads:台61", "香山聯絡道平交匝道", "白沙屯交流道"),
    "expwy-61-baishatun-tongxiao": ("roads:台61", "白沙屯交流道", "通霄二交流道"),
    "expwy-61-tongxiao-fangli": ("roads:台61", "通霄二交流道", "房裡交流道"),
    "expwy-61-fangli-xianxi": ("roads:台61", "房裡交流道", "線西交流道"),
    "expwy-61-xianxi-fuxing": ("roads:台61", "線西交流道", "福興交流道"),
    "expwy-61-fuxing-wanggong": ("roads:台61", "福興交流道", "王功交流道"),
    "expwy-61-wanggong-fangyuan": ("roads:台61", "王功交流道", "芳苑交流道"),
    "expwy-61-fangyuan-dacheng": ("roads:台61", "芳苑交流道", "大城交流道"),
    "expwy-61-dacheng-xibinbei": ("roads:台61", "大城交流道", (120.2915, 23.8380)),
    "expwy-61-xibinbei-xibinnan": ("roads:台61", (120.2915, 23.8380), (120.2830, 23.8122)),
    "expwy-61-xibinnan-qiaotou": ("roads:台61", (120.2830, 23.8122), "橋頭交流道"),
    "expwy-61-qiaotou-huzinei": ("roads:台61", "橋頭交流道", "湖仔內交流道"),
    "expwy-61-huzinei-wutiaogang": ("roads:台61", "湖仔內交流道", "五條港交流道"),
    "expwy-61-wutiaogang-kouhu": ("roads:台61", "五條港交流道", "口湖交流道"),
    "expwy-61-kouhu-shuijing": ("roads:台61", "口湖交流道", "水井交流道"),
    "expwy-61-shuijing-budaiyi": ("roads:台61", "水井交流道", "布袋一交流道"),
    "expwy-61-budaiyi-budaier": ("roads:台61", "布袋一交流道", "布袋二交流道"),
    "expwy-61-budaier-nankunshen": ("roads:台61", "布袋二交流道", "南鯤鯓交流道"),
    "expwy-61-nankunshen-beimen": ("roads:台61", "南鯤鯓交流道", "北門交流道"),
    "expwy-61-beimen-jiangjun": ("roads:台61", "北門交流道", "將軍交流道"),
    "expwy-61-jiangjun-qigu": ("roads:台61", "將軍交流道", "七股交流道"),
    "expwy-61-qigu-shifen": ("roads:台61", "七股交流道", "十份交流道"),
    "expwy-61b-shengang-hemei": ("roads:台61乙", (120.4600, 24.1585), (120.5193, 24.1477)),
    "expwy-62-anle-ruibin": ("roads:台62", "安樂端", "瑞濱端"),
    "expwy-62a-keelung-xiaodong": ("roads:台62甲", "基隆端", "孝東交流道"),
    "expwy-62a-xiaodong-sijiaoting": ("roads:台62甲", "孝東交流道", "四腳亭交流道"),
    "expwy-63-taichung-caotun": ("roads:台63", (120.6724, 24.1192), (120.6536, 23.9836)),
    "expwy-63a-zhongtou-caotun": ("roads:台63甲", (120.6760, 24.0058), (120.6786, 23.9869)),
    "expwy-64-bali-wugu": ("roads:台64", (121.3926, 25.1503), "五股二交流道"),
    "expwy-64-wugu-xiulang": ("roads:台64", "五股二交流道", (121.5243, 24.9903)),
    "expwy-65-wugu-xinzhuang": ("roads:台65", (121.4378, 25.0677), "新莊一交流道"),
    "expwy-65-xinzhuang-banqiao": ("roads:台65", "新莊一交流道", "板橋二交流道"),
    "expwy-65-banqiao-tucheng": ("roads:台65", "板橋二交流道", (121.4326, 24.9651)),
    "expwy-66-guanyin-daxi": ("roads:台66", (121.0529, 25.0297), (121.2628, 24.8987)),
    "expwy-68-nanliao-rongbin": ("roads:台68", (120.9327, 24.8459), (120.9357, 24.8442)),
    "expwy-68-rongbin-zhudong": ("roads:台68", (120.9357, 24.8442), (121.1022, 24.7234)),
    "expwy-72-houlong-shitan": ("roads:台72", (120.7914, 24.6098), "獅潭端"),
    "expwy-74-kuaiguan-zhongqing": ("roads:台74", (120.6035, 24.0914), (120.6570, 24.2000)),
    "expwy-74-zhongqing-tanzi": ("roads:台74", (120.6570, 24.2000), (120.7013, 24.2014)),
    "expwy-74-tanzi-songzhu": ("roads:台74", (120.7013, 24.2014), "松竹交流道"),
    "expwy-74-songzhu-wufeng": ("roads:台74", "松竹交流道", (120.6849, 24.0555)),
    "expwy-74a-zhanghua-huatan": ("roads:台74甲", (120.6035, 24.0914), (120.5496, 24.0169)),
    "expwy-76-fangyuan-wenjin": ("roads:台76", (120.3253, 23.9377), (120.3790, 23.9366)),
    "expwy-76-wenjin-xizhuang": ("roads:台76", (120.3790, 23.9366), (120.4260, 23.9506)),
    "expwy-76-xizhuang-puyan": ("roads:台76", (120.4260, 23.9506), (120.4989, 23.9965)),
    "expwy-76-puyan-linchu": ("roads:台76", (120.4708, 24.0129), "林厝交流道"),
    "expwy-76-linchu-zhongxing": ("roads:台76", "林厝交流道", (120.6529, 23.9564)),
    "expwy-78-taixi-gukeng": ("roads:台78", (120.1792, 23.6916), (120.5699, 23.6653)),
    "expwy-82-dongshi-puzi": ("roads:台82", (120.1662, 23.4595), "朴子交流道"),
    "expwy-82-puzi-shuishang": ("roads:台82", "朴子交流道", (120.4646, 23.4310)),
    "expwy-84-beimen-xuejia": ("roads:台84", (120.1276, 23.2802), "學甲交流道"),
    "expwy-84-xuejia-xiaying": ("roads:台84", "學甲交流道", "下營系統交流道"),
    "expwy-84-xiaying-madou": ("roads:台84", "下營系統交流道", "麻豆交流道"),
    "expwy-84-madou-xizhuang": ("roads:台84", "麻豆交流道", "西庄交流道"),
    "expwy-84-xizhuang-taiyixian": ("roads:台84", "西庄交流道", (120.3410, 23.1636)),
    "expwy-84-taiyixian-yujing": ("roads:台84", (120.3410, 23.1636), (120.4585, 23.1197)),
    "expwy-86-tainan-wanli": ("roads:台86", (120.1776, 22.9359), "灣裡交流道"),
    "expwy-86-wanli-guanmiao": ("roads:台86", "灣裡交流道", (120.3192, 22.9748)),
    "expwy-88-wujia-zhutian": ("roads:台88", "五甲系統交流道", "竹田端"),
}


def km(a, b):
    """台灣緯度範圍內的近似距離（公里）。"""
    return math.hypot((a[0] - b[0]) * 101.5, (a[1] - b[1]) * 110.8)


def load(name):
    return json.loads((DATA / ("" if name.startswith("osm/") else "ogdl") / name).read_text(encoding="utf-8"))["features"]


def densify(pts, step=0.1):
    """公路中線的節點很疏，補點後端點才落在正確位置。"""
    out = pts[:1]
    for a, b in zip(pts, pts[1:]):
        n = math.ceil(km(a, b) / step)
        out += [(round(a[0] + (b[0] - a[0]) * i / n, 6), round(a[1] + (b[1] - a[1]) * i / n, 6)) for i in range(1, n)] + [b]
    return out


def straighten(line):
    """去掉落在前後兩點連線上（誤差 2 公尺內）的點。"""
    out = line[:1]
    for i, p in enumerate(line[1:-1], 1):
        a, b, base = out[-1], line[i + 1], km(out[-1], line[i + 1])
        area = abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * 101.5 * 110.8
        if not base or area / base > 0.002:
            out.append(p)
    return out + line[-1:]


def network(layer):
    road = layer.startswith("roads")
    files, _, code = layer.partition(":")
    graph, ends = {}, []
    wanted = [c.partition("/")[::2] for c in code.split(",")]

    def matches(p):
        if "MRTCODE" in p:
            return p["MRTCODE"] == code
        if "osm_id" in p:
            return True
        return any(num in (p["num"], p["num1"]) and alias in ("", p["alias"]) for num, alias in wanted)

    def add(a, b, w):
        for x, y in ((a, b), (b, a)):
            graph.setdefault(x, {})
            graph[x][y] = min(w, graph[x].get(y, w))

    for f in (f for name in files.split("+") for f in load(f"{name}.geojson")):
        if code and not matches(f["properties"]):
            continue
        g = f["geometry"]
        for line in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
            pts = [tuple(p[:2]) for p in line]
            if road:
                pts = densify(pts)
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
    # 雙向分隔的車道在圖資上不相連，每一點都可以跨到 80 公尺內的對向；山路不行，會切過髮夾彎
    if re.match(r"roads:(國|台[678]\d|台1$)", layer):
        for e in list(graph):
            cx, cy = round(e[0] * 500), round(e[1] * 500)
            near = [q for dx in (-1, 0, 1) for dy in (-1, 0, 1) for q in cells.get((cx + dx, cy + dy), [])]
            for q in near:
                if q not in graph[e] and km(e, q) < 0.08:
                    add(e, q, km(e, q) * 5)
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
    """站名、交流道名 → 座標。捷運站取各出入口的平均，名稱保留原檔寫法（例如「臺北捷運新店站」）。"""
    points = {f["properties"]["MARKNAME1"].removeprefix("臺鐵").removesuffix("車站"): f["geometry"]["coordinates"]
              for f in load("tra-stations.geojson")}
    exits = {}
    for f in load("metro-stations.geojson"):
        exits.setdefault(re.split(r"[-_]", f["properties"]["MARKNAME1"])[0], []).append(f["geometry"]["coordinates"])
    junctions = {f["properties"]["name"]: f["geometry"]["coordinates"] for f in load("road-junctions.geojson")}
    return junctions | points | {n: [sum(c) / len(c) for c in zip(*ps)] for n, ps in exits.items()}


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
        if layer.startswith("roads"):
            line = straighten(line)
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
