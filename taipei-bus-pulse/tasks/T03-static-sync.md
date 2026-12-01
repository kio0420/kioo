# T03 靜態資料同步

**目標**：每天把路線和站牌同步進 DuckDB，並建立 RouteID 對照表。

**相依**：T02

**會動到的檔案**：`src/tbp/static_sync.py`、`src/tbp/storage/db.py`（只新增函式，不刪改既有內容）、`src/tbp/cli.py`（只實作 `sync-static` 子指令）、`tests/test_static_sync.py`

## 規格
1. `storage/db.py`：`connect(settings) -> duckdb.DuckDBPyConnection`，資料庫檔在 `data/tbp.duckdb`。
2. `static_sync.run(settings)`：
   - 用 FeedClient 抓 `GetRoute`、`GetStop`（靜態 feed 不用 If-Modified-Since 也可以）。
   - 在同一個 transaction 裡覆寫 `routes`、`stops` 兩張表。
   - 同時把當天快照寫成 `data/lake/static/routes/date=YYYY-MM-DD/data.parquet`、`.../stops/...`（之後可以追溯路線變更）。
   - 建立 view：
     ```sql
     CREATE OR REPLACE VIEW sub_route_map AS
     SELECT path_attribute_id AS sub_route_id, id AS route_id, name_zh FROM routes;
     ```
   - 建立 view `route_stops`：stops join routes，依 `route_id, go_back, seq_no` 排序，並算出 `dist_from_prev_m`（與前一站的 haversine 距離，DuckDB SQL 或 Python 皆可）。
3. 同步完成後輸出摘要 log：路線數、站牌數、sub_route_id 對不到 route 的數量。
4. CLI：`uv run tbp sync-static`。

## 驗收條件
- [ ] 用 fixtures（respx mock）跑完後，`routes`、`stops` 有資料
- [ ] `sub_route_map` 可以把 fixture 裡 BusData 的 sub_route_id 轉成 route_id（能對到的那些）
- [ ] 重跑兩次結果一樣（idempotent），不會重複資料
- [ ] `route_stops.dist_from_prev_m` 第一站為 NULL，其餘 > 0
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要處理動態 feed。
