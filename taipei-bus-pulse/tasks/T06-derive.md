# T06 衍生資料：實際到站、班距、預估準確度、站間速度

**目標**：從原始事件推算出可以直接做研究的乾淨表格。

**相依**：T05

**會動到的檔案**：`src/tbp/derive/`、`src/tbp/cli.py`（只實作 `derive`）、`docs/DATA_DICTIONARY.md`、`tests/derive/`

## 規格
優先用 DuckDB SQL（window functions）實作，輸出寫到 `data/lake/derived/<table>/date=YYYY-MM-DD/data.parquet`。每個函式介面：`build_<table>(con, date) -> int`（回傳寫入筆數）。

### 1. stop_arrivals（derive/arrivals.py）
- 來源：`bus_events` join `sub_route_map`（取得 route_id）join `stops`（取得 seq_no）。
- 依 `(car_id, stop_id)` 與時間排序，把 `car_on_stop=1`（進站）配上之後 10 分鐘內第一筆 `car_on_stop=0`（離站）。
- 欄位見 DESIGN §5.4；只有進站或只有離站時，另一邊為 NULL。
- 同一台車在 2 分鐘內對同一站重複的進站事件，只取第一筆。
- 要讀前一天 22:00 之後的資料，處理跨日班次；輸出只保留 arrive_time 落在目標日期的列。

### 2. headways（derive/headways.py）
- 同 `(route_id, go_back, stop_id)` 依 arrive_time 排序，相鄰兩車的時間差 = headway_s。
- 依時段對照公告班距：07–09、17–19 為尖峰用 `peak_headway`，其他用 `off_peak_headway`（週末同樣規則，第一版先不區分假日）。
- 標記 `is_bunching`（< 公告的 25%）、`is_gap`（> 公告的 200%）；公告班距是 NULL 時兩者也為 NULL。

### 3. eta_accuracy（derive/eta_accuracy.py）
- 對每筆 stop_arrival，找 `eta_snapshots` 中同 `(route_id, stop_id, go_back)`、在到站前 1、3、5、10 分鐘（±30 秒）**最接近**的那筆快照（只取 `eta_code = 0`）。
- `predicted_arrival = feed_update_time + eta_seconds`，`error_s = predicted_arrival - arrive_time`（正值 = 實際比預估早到）。
- 用 DuckDB `ASOF JOIN` 實作。
- 欄位：`date, route_id, stop_id, go_back, arrive_time, horizon_min, eta_seconds, error_s`。

### 4. segment_speeds（derive/segments.py）
- 同一台車連續兩站（seq_no 相差 1）的 `depart_time → next arrive_time`，配上 `route_stops.dist_from_prev_m`，算 `speed_kmh`。
- 過濾不合理值：時間 ≤ 0、速度 > 80 km/h。
- 另外輸出依 `(route_id, go_back, from_stop, to_stop, hour)` 彙總的中位數。

### docs/DATA_DICTIONARY.md
四張表的每個欄位：名稱、型別、意義、計算方式、已知限制。

### CLI
`uv run tbp derive [--date YYYY-MM-DD] [--only arrivals,headways,...]`，預設處理昨天。

## 驗收條件
- [ ] 用手工建立的小型合成資料測試（在 test 裡產生，不用真實大檔）：
  - 進站 / 離站正確配對，dwell 秒數正確
  - 只有進站事件時 depart_time 為 NULL
  - 2 分鐘內重複進站只算一次
  - 跨日班次（23:58 進、00:01 離）在隔天的 date 中正確出現
  - headway 和 bunching 標記正確
  - eta_accuracy 能找到正確的 horizon 快照，error_s 正負號正確
  - 速度過濾生效
- [ ] 每張表重跑同一天結果相同
- [ ] DATA_DICTIONARY.md 完成
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要做圖表或報告（T07）。
