# 中國行政區劃地圖

網址：https://kio0420.github.io/kioo/china-map/

中國省級、地級、縣級三層邊界的互動地圖。點任一區縣，側欄會列出它所轄的鄉、鎮、街道（約 41,000 個）。

- 點地圖往下鑽：全國 → 省 → 地級 → 區縣。按 Esc、點麵包屑或點空白處往上一層。
- 拖曳平移，滾輪或雙指縮放，雙擊放大。
- 搜尋框可找省、市、區縣、鄉鎮街道，打繁體或簡體都可以。
- 「繁／简」切換地名字體（預設繁體，逐字轉換）。
- 網址 `#代碼` 可直接連到某個單位，例如 `#110108` 是北京市海淀區。

## 檔案

| 路徑 | 內容 |
|---|---|
| `public/china-map/index.html`、`app.js`、`app.css` | 頁面，純靜態，不需要建置。地圖用 Canvas 自己畫，沒有外部函式庫。 |
| `public/china-map/data/geo.json` | TopoJSON：區縣（`counties`）、由區縣合併的地級（`prefs`）、省級（`provs`）、全國外框（`nation`）、臺灣輪廓（`tw`），以及標籤點（`cpt`、`ppt`、`vpt`）。座標已投影成 Albers 等積圓錐（公尺，中央經線 105°E，標準緯線 25°N、47°N）。 |
| `public/china-map/data/admin.json` | 名稱與上下級關係（`prov`、`pref`、`cnty`），以及簡轉繁的逐字對照（`t`）和整詞例外（`tx`）。 |
| `public/china-map/data/towns.json` | 各區縣代碼 → 鄉級單位名稱。頁面先畫地圖，這份檔案隨後在背景載入。 |
| `china-map/tools/` | 產生上面三份資料的腳本。 |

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

## 已知限制

- **最細只到縣級邊界。** 鄉鎮街道沒有公開、可自由使用的邊界資料，所以只列名單，不畫範圍。
- 區縣邊界是 2016–2018 年前後的劃分，之後的撤併在地圖上仍是舊界，並標為「舊邊界」。2023 年代碼表中有、地圖上沒有邊界的單位，在清單裡以灰字列出。
- 邊界經過簡化，只適合瀏覽，不適合量測或法律用途。
- 港澳列到分區，其下沒有鄉級劃分。臺灣在來源資料中沒有區縣邊界，只畫出輪廓、不能點選。
- 地名依官方簡體字，繁體是轉換結果，少數字可能與當地慣用寫法不同。

## 授權

區縣邊界源自高德地圖，依 echarts-china-counties 的說明，限於公開、免費存取的用途，不得商用。cn-atlas 為 ISC（資料源自 shengshixian.com），china-division 為 MIT（資料源自國家統計局）。本目錄的程式碼依 repo 的 MIT 授權。
