# 總統大選地圖 1996–2024

網址：<https://kio0420.github.io/kioo/president-map/>

8 屆中華民國總統副總統選舉（1996、2000、2004、2008、2012、2016、2020、2024）的開票地圖。
從全國、縣市、鄉鎮市區一路點到村里，再看每個投開票所的得票。

- 頁面：`public/president-map/index.html`（單一 HTML，沒有建置步驟）
- 資料：`public/president-map/data/`（由本資料夾的 `build.py` 產生，不要手改）
- 驗證報告：`president-map/reports/{年}.md`

## 網址

`#年份/縣市/鄉鎮市區/村里`，例如 `#2004/新北市/三峽區`、`#2024/臺北市/大安區/龍淵里`。
不寫年份時顯示最新一屆；縣市、鄉鎮一律用現行名稱。

## 地圖圖資

- 縣市與鄉鎮市區：`public/election-map/geo.json`（和九合一選舉地圖共用）。
- 村里：`council/data/geo/{縣市}.json`（2021 年村里界線，和議員選區分析共用）。
  `scripts/assemble-site.sh` 把它複製到 `dist/election-map/council/data/geo/`，頁面從 `../election-map/council/data/geo/` 讀取，
  所以村里地圖只在組裝好的網站（`dist/`）上看得到，`npm run dev` 看不到。

## 重建資料

原始資料是中選會「選舉資料庫」的 voteData（GitHub 上 [kiang/db.cec.gov.tw](https://github.com/kiang/db.cec.gov.tw) 有整理好的副本）。
只需要 8 個總統選舉資料夾，不必下載整包：

```sh
git clone --filter=blob:none --sparse https://github.com/kiang/db.cec.gov.tw.git /tmp/cec
cd /tmp/cec && git config core.quotepath off
git sparse-checkout set "voteData/9任總統" "voteData/2000年10任總統" "voteData/2004   11任總統" \
  "voteData/2008 12任總統" "voteData/20120114-總統及立委/總統" "voteData/2016總統立委/總統" \
  "voteData/2020總統立委/總統" "voteData/2024總統立委/總統"
cd -   # 回到 repo 根目錄
python3 -I president-map/build.py /tmp/cec/voteData            # 全部 8 屆
python3 -I president-map/build.py /tmp/cec/voteData --years 2024
```

程式沿用 `council/scripts/` 的讀檔與名稱對應（`build_history.py`、`lib_elec.py`），只用 Python 標準函式庫。

## 產出格式

- `data/index.json`：`{years: [{year, term, date, winner}]}`
- `data/{年}.json`：`cands`（號次、總統、副總統、政黨、是否當選）、`total`（全國）、
  `counties.{縣市}.total` 與 `counties.{縣市}.towns.{鄉鎮}`。每一層都有 `votes`（依 `cands` 順序）、`valid`、`invalid`、`cast`、`electors`、`nStations`；
  當年名稱和現行名稱不同時加 `was`（例如 `臺北縣`、`三峽鎮`、`中區、西區`）。
- `data/{年}/{縣市}.json`：
  - `stations`：每個投開票所（欄位式：`town`、`village`、`st`、`unit`、`votes`、`valid`、`invalid`、`cast`、`electors`）。
  - `villages`：地圖單元（村里，或共用投開票所而合併的幾個村里）的合計，`members` 列出成員村里。
  - `unitOf`：2021 年村里圖的 `鄉鎮|村里` → 地圖單元；`noData`：當年沒有開票資料的現行村里；
    `unmatched`：當年有開票資料、但對不上現行村里的地圖單元；`off`：投開票所加總和採用合計不同的鄉鎮。

## 處理規則

- **名稱**：縣市依現行名稱（臺北縣→新北市、桃園縣→桃園市，臺中、臺南、高雄的縣市合併），鄉鎮市→區、
  臺南市中區＋西區→中西區、高雄縣三民鄉→那瑪夏區。村里只做三種確定的對應，而且在同一鄉鎮內必須唯一：村↔里、
  私用區罕用字、常見異體字（舘／館、双／雙、磘／窯、峯／峰、豊／豐、廍／部、坂／板等）。其他對不上的村里（後來合併、分割或改名）
  列在表中但不上地圖。
- **合計**：每個鄉鎮比對三種數字：投開票所加總（S）、村里合計列（V）、鄉鎮合計列（T）。
  S＝T 用 S；S＝V≠T（鄉鎮合計列錯）用 S；V＝T≠S（投開票所列錯）鄉鎮用 T、村里用村里合計列，並標記這個鄉鎮；
  三者都不同則鄉鎮用 T、村里用投開票所。最後確認全國加總等於檔案中的全國合計列（8 屆都相同）。
- **中選會檔案的已知問題**：
  - 2000：高雄市小港區、彰化縣彰化市的鄉鎮合計列錯誤，改用投開票所加總。
  - 2004：桃園縣 10 個鄉鎮的合計列錯位（數字對應到別的鄉鎮），改用投開票所加總；
    臺東縣除臺東市以外的 15 個鄉鎮，投開票所列與村里、鄉鎮合計不一致，鄉鎮與村里依合計，投開票所明細僅供參考。
    少數投開票所的村里代碼在資料庫中查不到名稱，以「（代碼 N）」表示。
  - 2000 年陳水扁的全國得票在資料庫中是 4,977,697 票，中選會當年公告為 4,977,737 票，本站依資料庫。
