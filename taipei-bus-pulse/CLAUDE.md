# CLAUDE.md — taipei-bus-pulse

開始任何工作前，先讀 `docs/DESIGN.md`。各子任務的規格在 `tasks/`。

## 專案摘要
收集臺北市公車動態（GPS、進出站事件、預估到站），存成 Parquet + DuckDB，做歷史分析和即時地圖。
資料來源：`https://tcgbusfs.blob.core.windows.net/blobbus/`（免金鑰）。

## 指令
- 安裝：`uv sync`
- 測試：`uv run pytest`
- Lint / 格式：`uv run ruff check . && uv run ruff format --check .`
- 型別：`uv run mypy src`
- CLI：`uv run tbp --help`

每個任務完成前，以上四項都必須通過。

## 程式規範
- Python 3.12，套件放在 `src/tbp/`，全部加 type hints。
- 識別字、程式註解用英文；文件（docs/、README）用繁體中文。
- 設定一律從 `tbp.config.Settings`（pydantic-settings，前綴 `TBP_`）讀取，不要寫死路徑或間隔。
- log 用標準 `logging`，不要用 `print`。
- 時間：內部用 timezone-aware datetime。feed 裡的時間是**臺北時間但沒有時區標記**，解析時要補上 `Asia/Taipei`；寫入 Parquet 時存 UTC，另外存一個臺北日期的 `date` 欄位做 partition。
- 新增相依套件前，先確認確實需要；用 `uv add`。

## 資料的坑（一定要遵守）
1. gz 解壓後用 **`utf-8-sig`** 解碼（有 BOM）。
2. JSON 結構固定是 `{"EssentialInfo": {...}, "BusInfo": [...]}`。
3. 多數數值是字串，要在 pydantic model 裡轉型。
4. **RouteID 有兩種意思**：
   - BusData / BusEvent 的 `RouteID` = `Route.pathAttributeId`（附屬路線）
   - EstimateTime 的 `RouteID` 和 `Stop.routeId` = `Route.Id`（主路線）
   - 程式裡分別命名為 `sub_route_id` 和 `route_id`，絕對不要混用。
5. EstimateTime 的 -1 / -2 / -3 / -4 是狀態碼，不是秒數。存成 `eta_seconds = null` + `eta_code`。
6. 兩個 GoBack 的代碼定義不同（見 DESIGN §2）。

## 禁止事項
- 輪詢間隔不得低於 15 秒。
- 測試**不得**連網：用 `tests/fixtures/*.sample.gz`（2026-12-01 的真實資料節錄），HTTP 用 `respx` mock。
- 不要 commit `data/` 底下的任何檔案。
- 不要修改 `tests/fixtures/` 的既有樣本；需要新樣本就另外加檔案。

## 給子代理
- 只修改你的任務檔「會動到的檔案」列出的範圍；需要動到其他模組的公開介面時，在完成報告裡說明。
- 完成時回報：改了哪些檔案、驗收條件逐條的結果、還沒解決的問題。
