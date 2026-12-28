# 縣市議員選區分析（council）

2026 九合一選舉地圖（`public/election-map/`）的「議員選區分析」分頁。純靜態前端（CSS／ES modules，無建置步驟、無後端、無外部函式庫），讀取 `data/` 內由 `scripts/build.py` 產生的 JSON，提供：
A 候選人個人、B 同選區比較、C 政黨層級、D 選區整體 四個分頁。狀態存在網址 hash（`#議員/縣市/選區/號次/分頁`），可直接分享連結。

原本獨立的 `/council/` 網站已併入九合一選舉地圖；`index.html` 現在只是轉址頁，把舊網址 `/council/#縣市/選區/號次/分頁` 轉到 `/election-map/#議員/縣市/選區/號次/分頁`。

## 怎麼接到九合一地圖頁

- `scripts/assemble-site.sh` 把 `web/` 與 `data/` 複製到網站的 `election-map/council/`。
- 地圖頁在網址切到 `#議員/…` 時才 `import('./council/web/app.js')`，呼叫 `mount(元素)`：本分頁的控制項、內容與頁尾放在該元素的 shadow DOM 裡，`style.css` 也只在裡面生效，和地圖頁的樣式互不影響。
- `web/data.js` 以模組自己的位置找 `../data/`，不依賴頁面網址。

## 本機開啟

在 repo 根目錄組出完整網站再開（地圖頁與本分頁都會在）：

```
npm ci && npm run build && bash scripts/assemble-site.sh
python3 -m http.server -d dist 8000
# 瀏覽 http://localhost:8000/election-map/#議員/
```

直接用 `file://` 開啟無法運作（瀏覽器禁止 fetch 本機 JSON），請務必經由 http 伺服器。

## 重建資料

把原始 zip 放到 `raw/source.zip` 後，在 `council/` 目錄：

```
pip install xlrd openpyxl
npm install
python3 -I scripts/build.py raw/source.zip
```

- 解壓時會擋下路徑跳出解壓目錄的項目（Zip Slip）與超過大小上限的項目（壓縮炸彈）；解壓結果以 zip 的 SHA-256 判斷是否需要重新解壓。
- 缺少圖資時會以 `npm ci --ignore-scripts` 依 lockfile 安裝，不執行套件的安裝腳本。
- `config/districts.csv` 未完成時會印出警告；加上 `--strict` 則在寫入任何輸出前停止。只檢查設定檔：`python3 -I scripts/build.py --check-config`。

輸出格式見 `DATA_SCHEMA.md`；驗證報告在 `reports/validation.md`、`reports/unmatched_summary.md`。

## 歷屆資料

2022、2018、2014、2009／2010 的全國地圖與議員分頁資料由 `scripts/build_history.py` 產生，來源是中選會選舉資料庫的開票檔（voteData 的 CSV；可用 GitHub 上 kiang/db.cec.gov.tw 的整理檔，或中選會的 votedata.zip，只讀需要的資料夾）。原始檔不放進版控。在 repo 根目錄：

```
python3 -I council/scripts/build_history.py <voteData 目錄或 votedata.zip> [--rounds 2009-2010,2014,2018,2022]
```

- 輸出：`public/election-map/history/{年份}.json`（全國地圖，格式同 `data.json`，`ref` 為 null）、`council/data/history/{年份}/`（議員分頁，格式同 `data/`，見 `DATA_SCHEMA.md`）、`reports/history_{年份}.md`（加總驗證與村里對應）。
- 縣市與鄉鎮市區一律換成現行名稱（例：2009 年的桃園縣、中壢市換成桃園市、中壢區），當年名稱放在 `was`。村里對到 2021 年的村里圖資；當年村里名稱或範圍不同而對不到的列在各年份的 `unmatched.csv`，地圖上以斜線表示。
- 歷屆的應選席次與當選人依中選會公告（`elected`），不用名次推估。2022 年嘉義市長採 12 月 18 日的重行選舉。
- 不需要 xlrd、openpyxl。

## 設定 config/districts.csv

欄位：`縣市,選區,類型,應選席次,推斷依據`。
- `應選席次`：填整數後重跑 build，前端才會顯示當選／落選與當選線；留白顯示「席次未設定」。**目前 221 個選區全部空白**，需依中選會公告補齊。
- 當選與否是依得票名次推估：資料沒有性別，無法計算婦女保障名額（應選 4 席以上須有婦女當選）；同票卡在當選線上的候選人標示「同票待抽籤」。網站上也有同樣的說明，實際當選以中選會公告為準。
- `類型`：`一般`、`平地原住民`、`山地原住民`、`原住民(待確認平地/山地)`。build 只依「與一般選區共用投開票所」推斷是否為原住民選區，無法分辨平地／山地，請人工改成 `平地原住民` 或 `山地原住民`。
- 重跑 build 不會覆蓋已編輯的列。

## 得票更正 config/corrections.csv

原始 Excel 與中選會選舉資料庫網站不同時，縣市長的得票在這裡逐筆更正並附依據，重跑 build 會自動套用；原得票對不上原始檔時會停止。
目前只有臺北市第 929 投開票所：4 號與 5 號的 353 票互換。`public/election-map/data.json` 不由 `build.py` 產生，須另外同步修改。

## 檔案結構

```
index.html          舊網址 /council/ 的轉址頁
web/app.js          mount()（shadow DOM）、路由（#議員/… hash）、下拉選單、分頁切換
web/data.js         資料載入／快取、圖資 bbox 解析、村里單元對應
web/map.js          SVG 地圖（縮放、tooltip、點選、圖例）
web/charts.js       散佈圖、當選線長條
web/tables.js       可排序／篩選表格（預設最多 300 列）
web/common.js       地圖區塊、側欄、徽章
web/tabA.js … tabD.js  各分頁
web/style.css       樣式（含深色模式；只在 shadow DOM 裡生效）
data/ config/ scripts/ reports/   資料、設定、建置腳本、報告
```

## 注意事項

- **原住民選區**：其投開票所與一般選區重疊，前端不併入一般選區地圖或加總；政黨層級預設僅含一般選區，須勾選「納入原住民選區」。其類型是推斷的（見 config），需人工確認。
- **圖資為 2021 年版**（taiwan-atlas），與現行村里有併／分／更名差異；無法對應的村里列於 `data/unmatched.csv`（地圖上以斜線表示「無資料」）。
- 合併投開票所涵蓋多個村里時，這些村里併為一個地圖單元（表格以「、」連接名稱）。
- C 分頁的跨層級比較：預設僅含一般選區議員票，原住民選民的議員票不在其中，而縣市長票含全部選民，故原住民人口較多的村里差距會有偏差。
- 地圖僅顯示該黨有提名候選人的選區之村里；無候選人者不視為 0 票。
