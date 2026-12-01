# T04 收集器

**目標**：長時間穩定執行的收集迴圈，抓三個動態 feed、去重、定期寫成 Parquet。

**相依**：T02

**會動到的檔案**：`src/tbp/collector/`、`src/tbp/storage/lake.py`（只新增寫入函式）、`src/tbp/cli.py`（只實作 `collect`）、`tests/collector/`

## 規格

### 去重（collector/dedupe.py）
依 DESIGN §5.2：
- `PositionDeduper`：記住上一輪看過的 `(car_id, data_time)`，只放行新的。
- `EventDeduper`：key 為 `(car_id, stop_id, car_on_stop, data_time)`。
- `EtaChangeFilter`：記住每個 `(route_id, stop_id, go_back)` 上次存的 `(eta_seconds, eta_code)`；`eta_code` 改變、或 `|Δeta| > 30 秒`、或距離上次存已超過 5 分鐘，才放行。
- 每種 deduper 的記憶體要有上限（例如只保留最近 2 輪的 key），避免無限成長。

### 寫入（storage/lake.py）
- `append_records(feed_table: str, rows: list[dict], fetched_at)`：寫成 `data/lake/<table>/date=YYYY-MM-DD/part-<HHMMSS>-<uuid8>.parquet`，zstd 壓縮。
- 表名：`bus_positions`、`bus_events`、`eta_snapshots`。欄位依 DESIGN §5.1，加上 `fetched_at`（UTC）、`feed_update_time`。
- 用 pyarrow schema 固定型別，每次寫入都用同一個 schema。
- `date` 依 `data_time`（eta 用 `feed_update_time`）的**臺北日期**決定；一次 flush 跨日時要拆成兩個檔案。

### 主迴圈（collector/runner.py）
1. 每 `poll_interval_s` 秒，三個 feed 用 `asyncio.gather` 並行抓。
2. 抓到的資料經過 deduper 後放進記憶體 buffer。
3. 每 `flush_interval_s` 秒或 buffer 超過 200,000 筆時 flush 到 Parquet。
4. 每輪結果寫一筆到 `fetch_log`（也是 Parquet，`data/lake/fetch_log/...`）：`fetched_at, feed, status(ok/not_modified/error), records_in, records_kept, latency_ms, feed_update_time`。
5. SIGINT / SIGTERM：停止新的抓取，flush 後結束。
6. 每 5 分鐘一行健康 log（見 DESIGN §7）。
7. 任何單一 feed 的錯誤都不能讓迴圈停止。
8. 迴圈的計時用「下一次的預定時間」，不要用 `sleep(interval)` 累積漂移。

### CLI
`uv run tbp collect [--duration 600]`（`--duration` 秒數後自動結束，方便測試；不給就一直跑）。

## 驗收條件
- [ ] 單元測試：三種 deduper 的行為（包含 eta 的 30 秒門檻和 5 分鐘強制存）
- [ ] 整合測試：用 respx mock，第一輪回 fixture、第二輪回同一份 fixture、第三輪回 304；跑完 flush 後 bus_positions 的筆數等於 fixture 去重後的筆數（第二輪沒有新增）
- [ ] 整合測試：模擬 SIGINT 後 buffer 有被寫出
- [ ] 一個 feed 持續回 500 時，另外兩個仍正常寫入，fetch_log 有 error 紀錄
- [ ] 跨日 flush 會產生兩個 date partition
- [ ] **手動驗證（主代理執行，需連網）**：`uv run tbp collect --duration 300`，結束後用 DuckDB 讀 `data/lake/bus_positions/**/*.parquet` 有資料；把筆數和檔案大小寫進完成報告，用來更新 DESIGN §6
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要做 compaction（T05）。
- 不要用 threading；全部用 asyncio。
