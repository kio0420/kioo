# 中國行政區劃地圖

網址：https://kio0420.github.io/kioo/china-map/

中國省級、地級、縣級三層邊界的互動地圖。點任一區縣，側欄會列出它所轄的鄉、鎮、街道（約 41,000 個）。放大後可看到街道（OpenFreeMap 底圖）；全國（大陸 31 個省級單位與港澳）另外標出聯外道路、普速鐵路、高鐵、車站、地鐵／輕軌與機場。

- 點地圖往下鑽：全國 → 省 → 地級 → 區縣。按 Esc、點麵包屑或點空白處往上一層。
- 拖曳平移，滾輪或雙指縮放，雙擊放大。
- 搜尋框可找省、市、區縣、鄉鎮街道，也可以找道路（路線編號如 `G4`、`S1`，或道路名稱）、鐵路（如「京廣高鐵」「滬昆」）與車站（如「廣州南站」）、地鐵路線與地鐵站（如「廣州地鐵 3號線」「體育西路」）、機場（名稱或 IATA／ICAO 代碼，如 `CAN`、「白雲機場」），打繁體、簡體或英文（如 `guangzhou`）都可以。道路、鐵路、車站、地鐵、機場的搜尋資料在第一次輸入時才載入。
- 「繁／简」切換地名字體（預設繁體，逐字轉換）。
- 左下「圖層」可開關行政區上色、聯外道路、普速鐵路、高鐵、車站、地鐵／輕軌、機場。地鐵依各線官方顏色畫出（縮放 8 以上），地鐵站在縮放 10 以上出現，轉乘站畫得較大；機場以飛機圖示標出，國際機場在全國視圖就看得到。
- 滑鼠移到道路、鐵路、車站上會提示名稱；點一下會把整條路線（或車站）標成藍色，側欄列出它的所有資訊，可「縮放到全線」。鐵路的資訊裡有沿線車站，車站的資訊裡有經過的路線，彼此可以互相點選。網址 `#t=<id>` 可直接連到某條路線或車站，例如 `#t=RG4`、`#t=L京广高速线`。
- 網址 `#代碼` 可直接連到某個單位，例如 `#110108` 是北京市海淀區。

## Beta 測試版

網址：https://kio0420.github.io/kioo/china-map-beta/

新功能先改 `public/china-map-beta/` 的 `index.html`、`app.js`、`app.css`，在 Beta 版確認沒問題後再推到正式版。

- Beta 版頂端有紫色橫幅與「Beta」標籤，並設 `noindex`，不會被搜尋引擎收錄，也不列在站台總覽。
- 資料與正式版共用：Beta 的 `index.html` 以 `<meta name="cnmap-data" content="../china-map/data/">` 讀 `public/china-map/data/`，不另外複製約 230 MB 的資料。若 Beta 需要不同的資料，把 meta 改成另一個相對路徑（例如 `data/`）並把資料放進 `public/china-map-beta/` 即可。
- 推到正式版：`bash china-map/tools/promote-beta.sh`。它把 Beta 的三個檔案複製到 `public/china-map/`，並拿掉橫幅、Beta 標籤、`noindex`、共用資料的 meta 與 CSS 末尾的「beta only」區塊。執行後用 `git diff -- public/china-map` 確認再提交。
- CI 的語法檢查與瀏覽器冒煙測試都包含 Beta 版。

### 兵推模式（Beta）

網址：https://kio0420.github.io/kioo/china-map-beta/wargame/

以地級區（367 個）為格子的回合制兵推，雙人輪流或對電腦。檔案在 `public/china-map-beta/wargame/`：`rules.js`（規則與電腦玩家，不碰 DOM，Node 也能跑）、`game.js`（地圖、操作、存檔到 localStorage）、`board.json`（棋盤）。邊界與名稱讀正式版的 `geo.json`、`admin.json`。

- 每回合 8 個行動點；移動或進攻相鄰地區 1 點，無公路鐵路相連的山地、荒漠 2 點。鐵路調動不限距離、公路行軍最多 3 區，都只要 1 點。
- 與自己省會連通才有補給；斷補每回合減 1 個師、戰力減半。進攻用戰力比加擲骰查戰鬥結果表。
- 勝利：攻下對方所有省會，或 30 回合後省會較多。

`board.json` 由 `python3 -I china-map/tools/wargame.py` 產生（需要 shapely 2.0.6）：相鄰關係取 TopoJSON 共用的邊界弧；交通連線沿 `transport/overview`（高速、國道）與 `transport/railov`（鐵路、高鐵）每約 1.5 公里取樣，記下跨越的相鄰地級區。地形（山地、荒漠）與重要城市是腳本裡手寫的簡化名單。`promote-beta.sh` 不會把兵推模式推到正式版。

## 檔案

| 路徑 | 內容 |
|---|---|
| `public/china-map/index.html`、`app.js`、`app.css` | 頁面，純靜態，不需要建置。地圖用 MapLibre GL JS 4.7.1（unpkg，有 SRI），底圖是 OpenFreeMap 的 positron／dark 樣式；行政區、道路、鐵路是自己的 GeoJSON 圖層疊在上面。 |
| `public/china-map/data/geo.json` | TopoJSON（WGS84 經緯度）：區縣（`counties`）、由區縣合併的地級（`prefs`）、省級（`provs`）、全國外框（`nation`）、臺灣輪廓（`tw`，頁面不使用），以及標籤點（`cpt`、`ppt`、`vpt`）。 |
| `public/china-map/data/admin.json` | 名稱與上下級關係（`prov`、`pref`、`cnty`），以及簡轉繁的逐字對照（`t`）和整詞例外（`tx`）。 |
| `public/china-map/data/towns.json` | 各區縣代碼 → 鄉級單位名稱。頁面先畫地圖，這份檔案隨後在背景載入。 |
| `public/china-map/data/transport/` | 全國的道路、鐵路與車站圖塊（見下文〈交通資料〉）。 |
| `china-map/tools/` | 產生上面資料的腳本：`build.sh`（行政區）、`osm.sh`（交通）。 |

`admin.json` 的 `cnty` 每筆是 `[名稱, 地級代碼, 旗標, 舊名?]`，旗標：

| 旗標 | 意思 |
|---|---|
| 0 | 一般 |
| 1 | 邊界是撤併前的舊區縣，2023 年代碼表裡已沒有（代碼以 `x` 開頭，例如杭州原下城區、伊春原各區） |
| 2 | 代碼表裡有、但沒有邊界（多半是開發區、新區等功能區，或來源資料之後才設的區縣） |
| 3 | 來源缺這個縣的邊界，用所屬地級區中沒有其他區縣覆蓋的範圍補上（推估） |

## 重新產生資料

```bash
bash china-map/tools/build.sh                 # 暫存目錄由 mktemp 建立
WORK=/some/dir bash china-map/tools/build.sh  # 指定暫存目錄，重跑時可沿用已下載的檔案
```

需要 Node.js 22、npm、pip，以及連到 npm 與 PyPI 的網路。所有下載都放在暫存目錄，不會進 repo，版本全部固定：

| 來源 | 版本 | 用途 |
|---|---|---|
| [echarts-china-counties-pypkg](https://pypi.org/project/echarts-china-counties-pypkg/)（與 npm 上 MIT 授權的 echarts-china-counties-js 同一份資料） | 0.0.2 | 2,881 個區縣多邊形 |
| [cn-atlas](https://www.npmjs.com/package/cn-atlas) | 0.1.2 | 2023 年地級、省級輪廓，用來判斷區縣現在屬於哪個地級、找出缺漏，以及臺灣輪廓 |
| [china-division](https://www.npmjs.com/package/china-division) | 2.7.0 | 國家統計局 2023 年統計用區劃代碼：省、地、縣、鄉四級名稱與代碼 |
| mapshaper 0.6.102、d3-geo 3.1.1、opencc-js 1.0.5 | | 簡化與合併、地理判斷、繁簡轉換（只在建置時使用） |

步驟：

1. `decode.mjs`：解開 ECharts 編碼的區縣檔，合成一個 GeoJSON。
2. mapshaper 把相鄰邊界對齊（snap）並簡化到 12%。沒有用 `-clean`：它處理重疊時會把整個縣刪掉（鲁山县、叶县、额敏县）。
3. `assign.mjs`：替每個多邊形找 2023 年的代碼與名稱。依序用原始代碼、原地級內的名稱比對、依地理位置判斷所屬地級後再比對名稱；地級內一對一的更名（盘县 → 盘州市等）直接對上；比對不到的保留舊名並標旗標 1。來源缺的縣（和田县、临夏县、伊宁县、蓟州区）用地級輪廓減去其他區縣後的空缺補上。
4. mapshaper 投影、由區縣合併出地級與省級（`-dissolve2`，填補 40 km² 以下的縫隙）、算標籤點，輸出 TopoJSON。
5. `finalize.mjs`：寫出 `geo.json`、`admin.json`、`towns.json`，並用 OpenCC 產生簡轉繁對照（地名中的「里」保持不變）。

## 交通資料

`bash china-map/tools/osm.sh`（可加 `WORK=/some/dir` 沿用下載；需要先有 `public/china-map/data/geo.json` 與 `admin.json`，用來判斷所在區縣）從 [download.openstreetmap.fr](https://download.openstreetmap.fr/extracts/asia/china/) 下載華北（北京、天津、河北、山西、內蒙古）、東北（遼寧、吉林、黑龍江）、華東（上海、江蘇、浙江、安徽、福建、江西、山東）、華中（河南、湖北、湖南）、華南（廣東、廣西、海南、香港、澳門）、西南（重慶、四川、貴州、雲南、西藏）、西北（陝西、甘肅、寧夏、青海、新疆）的 OpenStreetMap 檔（共約 1.9 GB，以 md5 驗證），用 `osm_extract.py`（pyosmium 4.0.2、shapely 2.0.6）取出：

| 類別 | OSM 條件 | 檔案 |
|---|---|---|
| 聯外道路 | `highway=motorway`（高速，`k=m`）、`trunk`（`k=t`）、`primary`（`k=p`），`r` 為路線編號（G4、S1…） | 縮放 5–9：`overview/`，只有高速與國道（G 字頭）幹線，簡化到 800 m，4° 一塊；縮放 9 以上：`roads/`，三類全收、簡化到 10 m，1° 一塊 |
| 鐵路 | `railway=rail`，排除有 `service=*`（側線、站場）與 `usage=industrial/military/tourism/test` 的軌道；`highspeed=yes` 或 `maxspeed` ≥ 250 視為高鐵（`k=hsr`），其餘為普速（`k=rail`） | 縮放 4.5–8：`railov/`，只有有名稱的線路，簡化到 600 m，8° 一塊（全國壓縮後約 1 MB）；縮放 8 以上：`rail/`，簡化到 30 m，4° 一塊 |
| 車站 | `railway=station`，排除地鐵、輕軌、單軌、電車；離高鐵線 120 m 內的標為高鐵站（`k=sh`），其餘 `k=sr` | `stations/`，4° 一塊，縮放 5.5 以上載入 |
| 地鐵／輕軌 | 路線來自 `route=subway/light_rail/monorail` 關係（有 `route_master` 時以它為一條線，否則同名的上下行合成一條），顏色取 `colour`，車站順序取關係裡的 `stop` 成員；軌道取 `railway=subway/light_rail/monorail`（排除 `service=*`）；地鐵站取 `station=subway/light_rail/monorail` 的 `railway=station` | `metro/`（`k=metro`、`i`、`c` 顏色、`n` 線名，簡化到 5 m，4° 一塊，縮放 8 以上）、`mstations/`（4° 一塊，縮放 10 以上；`x=1` 為轉乘站） |
| 機場 | `aeroway=aerodrome`（點、面或多邊形關係），只收有 IATA 或 ICAO 代碼、非軍用的；跑道取機場範圍內的 `aeroway=runway`（同編號只留最長的一段），航站樓數取 `aeroway=terminal` | `airports/`（16° 一塊，縮放 3 以上；`big=1` 為國際機場，全國視圖就顯示） |

### 路線與車站資訊

每段道路、鐵路帶有路線 id（`i`），同一 id 的路段在地圖上一起標示：

| id | 意思 |
|---|---|
| `R<編號>` | 有編號的道路，例如 `RG4`、`RS1`；同一編號跨省也算同一條 |
| `N<名稱>@<地級代碼>` | 沒有編號但有名稱的道路，以所在地級區分開同名道路 |
| `L<名稱>`、`L#<代碼>` | 鐵路線，以線名（沒有線名時用 OSM 的 `ref`）區分 |
| `S<OSM node id>` | 車站 |
| `M<關係 id>` | 地鐵／輕軌路線（`route_master` 或 `route` 關係） |
| `U<OSM node id>` | 地鐵站 |
| `A<n|w|r><id>` | 機場（OSM 的點、線或關係） |

沒有名稱也沒有編號的路段沒有 id，點選時只標示被點到的那段。

`search.json` 是搜尋用的清單，每筆為 `[id, 名稱, 類別, 所在, 其他名稱]`：類別是道路的等級（`m`/`t`/`p`）、鐵路的 `hsr`/`rail` 或車站的 `sh`/`sr`；所在是道路與鐵路經過的省級代碼（逗號分隔，無編號道路則是地級代碼），或車站所在的區縣代碼；其他名稱以 `|` 分隔（道路的其他名稱與英文名、鐵路的舊名／英文名／代碼、車站的英文名／拼音／別名／電報碼）。約 4 萬筆、壓縮後約 680 KB。

`info/<roads|rail|stations|metro|airports>-<n>.json` 是 id → 資訊的對照（地鐵路線與地鐵站同在 `metro`），依 id 的 Unicode 碼位總和取餘數分片（分片數記在 `index.json` 的 `info`），點選時只載入需要的那一片。內容由 `osm_extract.py` 從 OSM 路段彙總：

- 道路：等級、編號、名稱、英文名、經過的省與地級、路線長度、雙向合計長度、速限與車道數範圍、收費／橋梁／隧道長度、路面、路段數、範圍（`bb`）
- 鐵路：類型、英文名、線路代碼、舊名、路線長度與軌道總長、經過的省與地級、營運速限、設計速度、正線數、電氣化與電壓、軌距、用途、CTCS、營運單位、最早開通日期、橋梁與隧道長度、維基百科、沿線車站（依沿線方向大致排序）
- 地鐵路線：名稱、英文名、路線編號、所屬系統、顏色、城市、路線長度與軌道總長、車站數與依行駛順序的車站、營運單位、開通、維基百科、Wikidata、OSM 關係
- 地鐵站：名稱、英文名、所在區縣、經過的路線（含顏色，可點選轉乘）、所屬系統、營運單位、啟用日期、座標、連結
- 機場：名稱、英文名、IATA／ICAO、類型、所在區縣、營運單位、啟用、海拔、跑道（編號、長度、寬度、鋪面）、航站樓數、別名、舊名、座標、連結
- 車站：名稱、英文名、拼音、所在區縣、經過路線（150 m 內）、營運單位、車站代碼、UIC、啟用日期、別名、舊名、海拔、座標、Wikidata、維基百科、OSM node

「路線長度」把平行的路段（複線、雙向分開繪製的車道）只算一次：一段路的 20%、50%、80% 處若有兩處以上離同一路線已計入的路段不到 60 m，就視為平行段不再計入。速限只採 5–150 km/h（道路）、5–450 km/h（鐵路）之間的值，過濾明顯的標記錯誤。

圖塊檔名是 `<經度>_<緯度>.json`（西南角）。`index.json` 列出各圖層每一塊的實際範圍，頁面只載入畫面內、且在該圖層縮放範圍內的圖塊，全國視圖不載入任何交通資料。載入中地圖上方會顯示「載入交通資料…」；某塊載入失敗時，4 秒後自動重試。交通資料共約 220 MB（其中資訊分片約 8 MB）。

## 已知限制

- **最細只到縣級邊界。** 鄉鎮街道沒有公開、可自由使用的邊界資料，所以只列名單，不畫範圍。街道本身來自底圖。
- 道路、鐵路是 OpenStreetMap 志工資料，完整度依地區而異；高鐵與高鐵站是依標籤與距離推定的。
- 底圖與 MapLibre 從外部載入；連不上時頁面仍可瀏覽清單與搜尋，但不會顯示地圖。
- 區縣邊界是 2016–2018 年前後的劃分，之後的撤併在地圖上仍是舊界，並標為「舊邊界」。2023 年代碼表中有、地圖上沒有邊界的單位，在清單裡以灰字列出。
- 邊界經過簡化，只適合瀏覽，不適合量測或法律用途。
- 港澳列到分區，其下沒有鄉級劃分。臺灣在來源資料中沒有區縣邊界，只顯示底圖、不能點選。
- 地名依官方簡體字，繁體是轉換結果，少數字可能與當地慣用寫法不同。

## 授權

道路、鐵路、車站與底圖資料 © OpenStreetMap 貢獻者（ODbL）；底圖由 OpenFreeMap 提供；MapLibre GL JS 為 BSD-3-Clause。區縣邊界源自高德地圖，依 echarts-china-counties 的說明，限於公開、免費存取的用途，不得商用。cn-atlas 為 ISC（資料源自 shengshixian.com），china-division 為 MIT（資料源自國家統計局）。本目錄的程式碼依 repo 的 MIT 授權。
