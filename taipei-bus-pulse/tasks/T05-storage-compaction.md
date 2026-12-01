# T05 儲存合併與查詢 views

**目標**：把收集器產生的大量小檔合併成每日一檔，並讓 DuckDB 能直接用 SQL 查歷史資料。

**相依**：T03、T04

**會動到的檔案**：`src/tbp/storage/lake.py`（新增函式）、`src/tbp/storage/db.py`（新增函式）、`src/tbp/cli.py`（只實作 `compact`）、`tests/storage/`

## 規格
1. `compact(table, date)`：
   - 讀 `date=YYYY-MM-DD/part-*.parquet`，依該表的唯一鍵（DESIGN §5.2；eta_snapshots 用全欄位）`DISTINCT`，依 `data_time` 排序，寫成 `data.parquet`（zstd，row group 約 128MB）。
   - 寫入用「先寫暫存檔 → rename」確保原子性，成功後才刪除 part 檔。
   - **不能合併今天的資料**（收集器還在寫）；預設合併「昨天以前所有還有 part 檔的日期」。
2. `prune(retention_days)`：刪除超過保留天數的 partition（static 快照不刪）。
3. `db.register_lake_views(con)`：建立 views，讓查詢不用寫路徑：
   ```sql
   CREATE OR REPLACE VIEW bus_positions AS
   SELECT * FROM read_parquet('data/lake/bus_positions/*/*.parquet', hive_partitioning = true);
   ```
   `bus_events`、`eta_snapshots`、`fetch_log` 同理。另外建 `bus_positions_enriched`：join `sub_route_map` 補上 `route_id` 與路線名稱。
4. CLI：`uv run tbp compact [--date YYYY-MM-DD] [--prune]`。

## 驗收條件
- [ ] 測試：建立 3 個有重複資料的 part 檔 → compact 後只剩 `data.parquet`，筆數正確
- [ ] 測試：compact 中途拋錯時，part 檔不會被刪
- [ ] 測試：今天的 partition 不會被 compact
- [ ] `register_lake_views` 之後 `SELECT count(*) FROM bus_positions_enriched` 可以執行
- [ ] compact 同一天兩次結果相同
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要改收集器的寫入格式；有需要的話在完成報告中提出。
