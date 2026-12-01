# T12 新北市公車支援＋跨城市路線查詢

**目標**：同時收集、分析、展示臺北市（TPE）與新北市（NTPC）的公車資料，並提供跨城市的路線即時到站查詢。

**相依**：T01–T10

**會動到的檔案**：幾乎所有模組（`src/tbp/` 全部、`web/`、`tests/`、`scripts/`、`docs/`、`CLAUDE.md`、`README.md`）；新增 `src/tbp/catalog.py`、`src/tbp/query.py`、`src/tbp/render.py`、`scripts/make_fixtures.py`、`scripts/migrate_add_city.py`、`tests/fixtures/ntpc/`。

## 背景（已實測，2026-12-01）
- 臺北 `https://tcgbusfs.blob.core.windows.net/blobbus/`、新北 `.../ntpcbus/`，檔名、JSON 結構、欄位、代碼都相同，約 20 秒更新。
- 新北約 1,700 台車、Route 1,118 列（1,018 個附屬路線、638 條主路線）、Stop 約 3.3 萬筆。
- 差異與坑：新北無 BOM；兩邊 `EssentialInfo.Location.name` 都是「台北市」（城市只能看網址）；ID 不保證跨城市唯一（所有鍵都要含 city）；路線名稱不跨城市、聯營路線只在其中一城市；新北 Route 沒有 genus；未記載的 CarType（臺北 6、新北 5）；RouteID 雙重意義相同；GetRoute 每列是「附屬路線 × 業者」會重複。

## 規格
0. **測試樣本**：`tests/fixtures/tpe/`（原樣本搬移）、`tests/fixtures/ntpc/`（`scripts/make_fixtures.py` 產生，無 BOM，含 GetPathDetail）。測試裡另外手工組「同一 pathAttributeId 兩個業者」與「兩城市同 car_id」的資料。
1. **設定與 models**：`City` enum（TPE 臺北市、NTPC 新北市）；`Settings.cities`（`TBP_CITIES=TPE,NTPC`）、`city_base_urls`，`base_url` 保留為 TPE 的別名。
2. **Feed client**：`fetch(city, feed)`，Last-Modified 快取 key 為 (city, feed)；`parse_feed(city, feed, raw, fetched_at)`；`FeedSnapshot.city`；quarantine 檔名含 city。
3. **儲存**：lake 路徑 `<table>/city=<CITY>/date=YYYY-MM-DD/`（含 derived、static、fetch_log）；所有表加 `city`；views 讀兩層 hive partition。靜態表 `routes`（唯一鍵 (city, id)、`providers` 清單）、`sub_routes`（唯一鍵 (city, path_attribute_id)）、`sub_route_map` 從 sub_routes 產生，其他 view 都加 city。
4. **收集器**：每輪 cities × 3 個動態 feed 全部並行；一個城市失敗不影響另一個；deduper key 加 city；健康 log 依城市分開。
5. **衍生資料與報告**：所有 join、`PARTITION BY`、去重加 city；`report --city`，表格有城市欄位。
6. **跨城市路線查詢**（`src/tbp/query.py`）：`search_routes(q, cities=None)`（完全相同 → 開頭相同 → 包含；全形轉半形、去空白、台＝臺）；`route_eta(city, route_id)`（依去返程、站序排序；預估分鐘數或狀態文字；pgp；線上車輛與最近一筆 BusEvent 的站名）；不依賴收集器。CLI `tbp query`，其他子指令加 `--city`。
7. **API**：`/routes?q=&city=`；`/routes/{city}/{route_id}/stops|eta`（舊路徑 404 並說明新路徑）；`/live/buses.geojson` 加 `city` 與 `?city=`；live poller 兩城市都抓；`/stats/headways` 支援 city。
8. **前端**：搜尋兩城市、顯示城市標籤、新 API 路徑；初始中心 [121.50, 25.03]、zoom 11；頁尾「臺北市公共運輸處（臺北市、新北市公車動態資訊）」。
9. **既有資料搬移**：`scripts/migrate_add_city.py`，預設 dry-run，`--apply` 才執行；收集器在寫時中止；搬移後重跑 sync-static 與既有日期的 derive。
10. **文件**：DESIGN §2/§5/§8、CLAUDE.md、README、DATA_DICTIONARY。

## 驗收條件
- [x] 兩城市所有 fixture 都能解析，invalid_count == 0（含有 BOM／無 BOM）
- [x] 測試：兩城市同 car_id 被視為兩台車（去重、compact、derive）
- [x] 測試：新北全部回 500 時臺北照常寫入，fetch_log 有新北的 error 紀錄
- [x] 測試：同一 pathAttributeId 兩列（不同業者）→ sub_routes 一列、routes.providers 兩家
- [x] 測試：search_routes 的台／臺互通、全形數字、排序規則
- [x] 測試：route_eta 依去返程、站序排列，特殊值轉中文
- [x] 所有 lake 路徑都有 city= 層級；views 可以查到兩城市資料
- [ ] migration：dry-run 輸出合理；apply 後總筆數與搬移前相同（使用者確認後才 apply）
- [x] 手動驗證（連網）：`tbp query 藍38`、`tbp query 307` 顯示即時到站；`tbp collect --duration 120` 後兩城市都有資料；地圖上兩城市的車都看得到
- [x] pytest、ruff check、ruff format --check、mypy src 全部通過

## 不要做
- 不要用 EssentialInfo 判斷城市。
- 不要擴充雙北以外的城市（之後可改接 TDX）。
