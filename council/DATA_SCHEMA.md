# 資料輸出格式（DATA_SCHEMA）

所有資料由 `python3 -I scripts/build.py raw/source.zip`（在 `council/` 目錄執行）產生，可重複執行。
JSON 皆為壓縮格式（無縮排）、UTF-8；CSV 為 UTF-8 with BOM（可直接用 Excel 開啟）。

## 通用約定

- **名稱正規化**：行政區、村里名稱一律「去除所有空白、台→臺」。縣市名亦同（`臺北市`）。政黨與候選人名稱不改（例：`台灣民眾黨` 保持原樣）。
- **所號 `st`**：字串，去前導零（`"0001"` → `"1"`）。
- **站碼 (station key)** = `行政區|所號`；**村里碼 (village key)** = `行政區|村里`。
- **政黨**：`無`、`無黨籍及未經政黨推薦` 一律為 `無黨籍`。
- **欄式 (columnar)**：物件的每個欄位是等長陣列，第 i 個元素屬於同一列。`votes` 例外：`votes[i]` 是第 i 列「各候選人得票」的陣列，順序同 `cands`。
- 票數皆為整數（JSON number）。得票率、投票率、排名由前端自行計算：投票率 = cast / electors；得票率 = 得票 / valid。
- **合併投開票所與地圖單元 (unit)**：少數投開票所涵蓋多個村里，原始村里名以頓號連接（如 `崁頂村、八仙村`），票數無法拆分。build 將名稱依 `、` 拆開，並以 union-find 把「共用任一投開票所」的村里併成一個**地圖單元**。單元名 = 成員村里依筆畫/碼點排序後以 `、` 連接（單一村里則就是村里名，所以原有 key 不變）；單元碼 = `行政區|單元名`。所有「村里」層級聚合（`villages`）都以單元為單位，並附 `members`（成員村里陣列）。stations 的 `village` 為原始（可能是合併）名稱，`unit` 為其所屬單元名。
- **計票檔缺字修正**：若同站碼的公投村里名與計票不同、公投名各部分皆存在於圖資而計票名並非，則改用公投拼法；逐站記錄於 `reports/name_fixes.csv`（縣市,行政區,所號,計票名稱,公投名稱）。無其他名稱猜測。
- 「應選席次」與原住民「平地/山地」無法由檔案得知：由 `config/districts.csv` 提供，未填 `seats = null`，前端請顯示「未設定」。

## config/districts.csv（人工維護）

欄位：`縣市,選區,類型,應選席次,推斷依據`。
- `類型` 允許：`一般`、`平地原住民`、`山地原住民`、`原住民(待確認平地/山地)`（全形括號會被正規化；留空視為待確認）。
- `應選席次` 空白或整數。
- 重跑 build 只會補上缺少的列，不覆蓋使用者已編輯的列。非法值會讓 build 直接報錯。
- 原住民選區是由「與一般選區共用投開票所」推斷（依選區編號遞增貪婪法，詳見 reports/validation.md），預設類型為 `原住民(待確認平地/山地)`。

## data/index.json

```
{
  "counties": [{
    "code": "65000", "name": "新北市", "nStations": 2728,
    "files": {"county":"新北市/_county.json", "geo":"geo/新北市.json", "long":"long/新北市.csv", "cross":"long/新北市_cross.csv"},
    "districts": [{"id":"第5選舉區", "type":"一般", "seats":null, "towns":["板橋區"],
                   "nCands":12, "nStations":360, "valid":296663, "electors":455639}]
  }],                       // 依縣市代碼排序；districts 依選區編號排序（含原住民選區）
  "parties": [{"name":"無黨籍","nCands":591}, ...]   // 議員+縣市長候選人數，降冪
}
```
`towns` 為該選區的行政區（依檔案順序）。`valid`、`electors` 來自行政區合計列加總。路徑皆相對於 `data/`。

## data/{縣市}/{選區}.json（例：`data/新北市/第5選舉區.json`）

```
{
  "county":"新北市", "id":"第5選舉區",
  "type":"一般",                 // 取自 config（見上）
  "typeInferred":"一般"|"原住民", // 檔案推斷結果
  "seats": null | int,
  "cands":[{"no":6,"name":"林子宇","party":"台灣民眾黨"}, ...],     // 順序 = votes 欄位順序
  "stations":{ "town":[], "village":[], "unit":[], "st":[], "votes":[[..per cand..],..],
               "valid":[], "invalid":[], "cast":[], "electors":[] },   // 每列一個投開票所（檔案順序）
  "villages":{ "town":[], "village":[] /*單元名*/, "members":[[..]], "nStations":[], "votes":[[..]], "valid":[], "invalid":[], "cast":[], "electors":[] },
                                  // 由 stations 依 (行政區,單元) 聚合；里內排名請用此欄（以單元計）
  "towns":   { "town":[], "nStations":[], "votes":[[..]], "valid":[], "invalid":[], "cast":[], "electors":[] },
                                  // 來自檔案「行政區合計列」（僅含該選區涵蓋的範圍）
  "total":   { "votes":[..], "valid":0, "invalid":0, "cast":0, "electors":0, "nStations":0 }  // towns 合計
}
```
valid=A有效票數、invalid=B無效票數、cast=C投票數、electors=G選舉人數。
長表（每站每候選人一列）可由 stations 展開：對每個 i、每個 j → (town[i], village[i], st[i], cands[j], votes[i][j], valid[i], invalid[i], electors[i])；同內容的 CSV 見下。

## data/{縣市}/_county.json

```
{
  "code":"65000", "name":"新北市",
  "mayor": { "cands":[{no,name,party}], "stations":{同上}, "villages":{同上}, "towns":{同上}, "total":{同上} },
  "referendum": {   // 全國性公民投票第22案
    "stations":{ "town":[], "village":[], "unit":[], "st":[], "agree":[], "disagree":[], "valid":[], "invalid":[], "cast":[], "electors":[] },
    "villages":{ "town":[], "village":[], "members":[[..]], "nStations":[], "agree":[], "disagree":[], "valid":[], "invalid":[], "cast":[], "electors":[] },
    "towns":   { "town":[], "nStations":[], "agree":[], "disagree":[], "valid":[], "invalid":[], "cast":[], "electors":[] },
    "total":   { "agree":0, "disagree":0, "valid":0, "invalid":0, "cast":0, "electors":0, "nStations":0 }
  }
}
```
縣市長 `electors` 為選舉人數；公投 `electors` 為投票權人數。跨層級對接用站碼（議員/縣市長/公投 2728/2728/2728 全部吻合，見 validation.md）或村里碼（注意各檔對同一村里的名稱偶有不同，例如罕用字缺漏，見下）。

## data/long/{縣市}.csv（投開票所層級長表，含原住民選區；由 build.py 產生，已列入 .gitignore，不納入版控）

`縣市,選區,選區類型,行政區,村里,所號,號次,候選人,政黨,得票,有效票,無效票,選舉人數`（每站每候選人一列；選區類型取自 config）。

## data/long/{縣市}_cross.csv（站碼對接寬表，每站一列；由 build.py 產生，不納入版控）

`縣市,行政區,村里,村里單元,所號,議員一般選區,議員原住民選區,有議員一般,有縣市長,有公投,議員一般_有效票,議員一般_{政黨}…,議員原住民_有效票,議員原住民_{政黨}…,縣市長_有效票,縣市長_{政黨}…,公投同意,公投不同意,公投有效票,公投無效票,公投選舉人數`
- 「一般」= config 類型為 `一般` 的選區；「原住民」= 其餘類型（平地/山地票數會相加，欄位 `議員原住民選區` 列出該站所屬選區，多個以 `/` 分隔）。
- 政黨欄位依該縣市該來源總得票降冪；該站不在該來源時欄位為空字串，在但無票為 0。
- `村里` 取第一個有該站的來源（一般議員 > 原住民議員 > 縣市長 > 公投）的名稱。

## data/geo/{縣市}.json（村里圖）

```
{ "county":"新北市", "viewBox":"0 0 800 H",
  "villages": {"板橋區|和平里": "M..l..z", ...},   // key = 村里碼（已 台→臺、去空白）
  "towns":    {"板橋區": "..."},                     // 以 topojson.merge 合併的行政區外框
  "outline":  "...",                                 // 縣市外框
  "noData":   ["行政區|村里", ...],                 // 圖資有、選舉資料無（請畫灰色）
  "unitOf":   {"行政區|村里(圖資)": "行政區|單元名"} } // 僅列屬於合併單元的圖資村里；不在此表者單元碼即自身
```
- 圖資：taiwan-atlas 2021 版 `villages-10t.json`（MOI 村里界），投影為 cos(緯度中心) 縮放的等距圓柱，寬 800，座標 0.1 精度，path 用相對座標（`M x y l dx dy …z`），可直接放進 SVG `<path d>`。
- 上色方式：對每個圖資村里 key，若在 `unitOf` 中則取其單元碼，否則用自身 key，再到 villages 資料以 `行政區|village`（單元名）查值；同單元的所有成員多邊形套同一個值（不另產合併路徑）。選舉資料個別村里（拆開後）圖資沒有者，與圖資有、選舉無者，列於 `data/unmatched.csv`（`縣市,行政區,村里,來源,投開票所數,備註`；備註如「合併投開票所的一部分」「疑似缺字」），摘要見 `reports/unmatched_summary.md`。
- 圖資為 2021 年版本，與 115 年村里有出入（併/分里、更名），故仍有少量未吻合；依規定不做其他名稱對照。

## data/history/{年份}/（歷屆，由 scripts/build_history.py 產生）

年份為 `2022`、`2018`、`2014`、`2009-2010`。檔案格式與上面相同，差異：

- `index.json` 多 `round`、`label`、`note`；各縣市多 `geoMatch`（村里對到圖資的比例）。
- 選區檔多 `official: true` 與 `elected`（與 `cands` 同順序的布林陣列，中選會公告的當選註記）；`seats` 為當選人數。
- `_county.json` 沒有 `referendum`（歷屆沒有公投）。
- 村里圖資共用 `data/geo/`；各年份的 `noData`、`unitOf` 放在 `geomap/{縣市}.json`，前端載入時覆蓋圖資檔裡的同名欄位。
- `unmatched.csv` 格式同 `data/unmatched.csv`。

## 報告

- `reports/validation.md`：加總驗證、原住民推斷、站碼對接涵蓋、圖資比對、測試案例。
- `reports/unmatched_summary.md`：各縣市村里圖資未吻合數。
