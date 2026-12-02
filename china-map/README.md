# 中國行政區劃地圖

網址：https://kio0420.github.io/kioo/china-map/

中國省級、地級、縣級三層邊界的互動地圖。點任一區縣，側欄會列出它所轄的鄉、鎮、街道（約 41,000 個）。放大後可看到街道（OpenFreeMap 底圖）；除了西北五省區，其餘地區（華北、東北、華東、華中、華南、西南，共 28 個省級單位）另外標出聯外道路、普速鐵路、高鐵與車站。

- 點地圖往下鑽：全國 → 省 → 地級 → 區縣。按 Esc、點麵包屑或點空白處往上一層。
- 拖曳平移，滾輪或雙指縮放，雙擊放大。
- 搜尋框可找省、市、區縣、鄉鎮街道，打繁體或簡體都可以。
- 「繁／简」切換地名字體（預設繁體，逐字轉換）。
- 左下「圖層」可開關行政區上色、聯外道路、普速鐵路、高鐵、車站。
- 網址 `#代碼` 可直接連到某個單位，例如 `#110108` 是北京市海淀區。

## 檔案

| 路徑 | 內容 |
|---|---|
| `public/china-map/index.html`、`app.js`、`app.css` | 頁面，純靜態，不需要建置。地圖用 MapLibre GL JS 4.7.1（unpkg，有 SRI），底圖是 OpenFreeMap 的 positron／dark 樣式；行政區、道路、鐵路是自己的 GeoJSON 圖層疊在上面。 |
| `public/china-map/data/geo.json` | TopoJSON（WGS84 經緯度）：區縣（`counties`）、由區縣合併的地級（`prefs`）、省級（`provs`）、全國外框（`nation`）、臺灣輪廓（`tw`，頁面不使用），以及標籤點（`cpt`、`ppt`、`vpt`）。 |
| `public/china-map/data/admin.json` | 名稱與上下級關係（`prov`、`pref`、`cnty`），以及簡轉繁的逐字對照（`t`）和整詞例外（`tx`）。 |
| `public/china-map/data/towns.json` | 各區縣代碼 → 鄉級單位名稱。頁面先畫地圖，這份檔案隨後在背景載入。 |
| `public/china-map/data/transport/` | 華中、華南的道路與鐵路（見下文〈交通資料〉）。 |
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

`bash china-map/tools/osm.sh`（可加 `WORK=/some/dir` 沿用下載）從 [download.openstreetmap.fr](https://download.openstreetmap.fr/extracts/asia/china/) 下載華北（北京、天津、河北、山西、內蒙古）、東北（遼寧、吉林、黑龍江）、華東（上海、江蘇、浙江、安徽、福建、江西、山東）、華中（河南、湖北、湖南）、華南（廣東、廣西、海南、香港、澳門）、西南（重慶、四川、貴州、雲南、西藏）的 OpenStreetMap 檔（共約 1.6 GB，以 md5 驗證），用 `osm_extract.py`（pyosmium 4.0.2）取出：

| 類別 | OSM 條件 | 檔案 |
|---|---|---|
| 聯外道路 | `highway=motorway`（高速，`k=m`）、`trunk`（`k=t`）、`primary`（`k=p`），`r` 為路線編號（G4、S1…） | 縮放 5–9：`overview/`，只有高速與國道（G 字頭）幹線，簡化到 800 m，4° 一塊；縮放 9 以上：`roads/`，三類全收、簡化到 10 m，1° 一塊 |
| 鐵路 | `railway=rail`，排除有 `service=*`（側線、站場）與 `usage=industrial/military/tourism/test` 的軌道；`highspeed=yes` 或 `maxspeed` ≥ 250 視為高鐵（`k=hsr`），其餘為普速（`k=rail`） | `rail/`，簡化到 30 m，4° 一塊，縮放 4.5 以上載入 |
| 車站 | `railway=station`，排除地鐵、輕軌、單軌、電車；離高鐵線 120 m 內的標為高鐵站（`k=sh`），其餘 `k=sr` | `stations/`，4° 一塊，縮放 5.5 以上載入 |

圖塊檔名是 `<經度>_<緯度>.json`（西南角）。`index.json` 列出各圖層每一塊的實際範圍，頁面只載入畫面內、且已達該圖層縮放門檻的圖塊，全國視圖不載入任何交通資料。交通資料共約 180 MB（壓縮後約 50 MB）。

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
