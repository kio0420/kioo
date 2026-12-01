# 資料字典：衍生資料表

由 `uv run tbp derive --date YYYY-MM-DD` 產生，每天一個檔案：
`data/lake/derived/<表名>/city=<TPE|NTPC>/date=YYYY-MM-DD/data.parquet`（每個城市各一個檔案）。

共通規則：

- 每張表都有 **`city`**（VARCHAR，`TPE` 臺北市 / `NTPC` 新北市），也是第一層 hive partition。所有 join、`PARTITION BY`、去重都含 city；查詢跨城市資料時也要把 city 放進 GROUP BY 或 join 條件，因為 car_id、route_id、stop_id 不保證跨城市唯一。
- 所有時間欄位都是 **UTC 的 timestamptz**；DuckDB 連線設 `SET TimeZone = 'Asia/Taipei'` 就會以臺北時間顯示。
- `date` 是 hive partition 欄位（臺北日期），不在檔案裡，用 `read_parquet(..., hive_partitioning = true)` 或 `register_lake_views()` 建立的 view 讀取時才會出現。
- `route_id` 一律是**主路線**（`Route.Id`）；`sub_route_id` 是**附屬路線**（`Route.pathAttributeId`，即 BusData / BusEvent 的 RouteID）。
- `go_back`：0 去程、1 返程、2 未知（BusEvent 的代碼表）。
- 重跑同一天會整個覆寫該天的檔案，結果相同。

---

## stop_arrivals：實際到站紀錄

每台車每次停靠一站一筆。來源：`bus_events` + `sub_route_map` + `stops`。

| 欄位 | 型別 | 意義 | 計算方式 |
|---|---|---|---|
| city | VARCHAR | 城市 | 來源 feed 的城市 |
| route_id | INTEGER | 主路線 ID | `(city, sub_route_id)` 經 `sub_route_map` 轉換；對不到時為 NULL |
| sub_route_id | INTEGER | 附屬路線 ID | BusEvent.RouteID |
| go_back | TINYINT | 去返程 | BusEvent.GoBack |
| stop_id | INTEGER | 站牌 ID | BusEvent.StopID |
| seq_no | SMALLINT | 站序 | `stops.seq_no`（以站牌 ID 對照） |
| car_id | BIGINT | 車機 ID | BusEvent.CarID |
| bus_id | VARCHAR | 車牌 | BusEvent.BusID |
| arrive_time | TIMESTAMPTZ | 進站時間 | `car_on_stop = 1` 事件的 `data_time` |
| depart_time | TIMESTAMPTZ | 離站時間 | 進站後 10 分鐘內、下一次進站之前，第一筆 `car_on_stop = 0` |
| dwell_seconds | INTEGER | 停靠秒數 | `depart_time - arrive_time` |
| date | DATE | 臺北日期 | `coalesce(arrive_time, depart_time)` 的臺北日期 |

已知限制：

- 同一台車對同一站在 2 分鐘內的重複進站事件只算第一筆。
- 只有進站（漏報離站）時 `depart_time`、`dwell_seconds` 為 NULL；只有離站（前 10 分鐘內沒有進站）時 `arrive_time` 為 NULL，這種列的日期依離站時間決定。
- 為了處理跨日班次，會讀前一天 22:00 以後與隔天 00:10 以前的事件；輸出只保留落在目標日期的列。
- 少數附屬路線在 `Route` 裡找不到（2026-12-01 實測 5 分鐘資料中有 6 個 sub_route_id 對不到），這些列的 `route_id`、`seq_no` 為 NULL。

## headways：班距

同一 `(city, route_id, go_back, stop_id)` 相鄰兩班車的到站間隔。來源：`stop_arrivals`（含前一天，讓當天第一班也有前車）。

| 欄位 | 型別 | 意義 | 計算方式 |
|---|---|---|---|
| city | VARCHAR | 城市 | |
| route_id、go_back、stop_id、seq_no | | 同 stop_arrivals | |
| car_id | BIGINT | 這一班的車 | |
| prev_car_id | BIGINT | 前一班的車 | |
| arrive_time | TIMESTAMPTZ | 這一班到站 | |
| prev_arrive_time | TIMESTAMPTZ | 前一班到站 | |
| headway_s | INTEGER | 班距（秒） | `arrive_time - prev_arrive_time` |
| hour | TINYINT | 臺北時間的小時 | `arrive_time` |
| is_peak | BOOLEAN | 是否尖峰 | 07–09 時、17–19 時（hour ∈ 7, 8, 17, 18）；第一版不分平假日 |
| scheduled_headway_s | INTEGER | 公告班距（秒） | 尖峰用 `peak_headway`，否則 `off_peak_headway`，× 60 |
| is_bunching | BOOLEAN | 串車 | `headway_s < 0.25 × scheduled_headway_s`；公告班距為 NULL 時為 NULL |
| is_gap | BOOLEAN | 脫班 | `headway_s > 2 × scheduled_headway_s`；公告班距為 NULL 時為 NULL |

已知限制：

- 公告班距 `"0715"` 代表 7–15 分鐘，取中位數 11 分鐘；空白（約 70% 路線）時無法判斷串車 / 脫班。
- 間隔超過 3 小時（例如夜間停駛）的兩班不算班距。
- **重複車機**：實測有同一輛車用兩個 CarID 回報的情況，因此不同車在同一站 20 秒內的到站只取第一筆。真正同時到站的兩輛車也會被合併（低估極端串車）。
- 收集時間很短時（例如只有幾分鐘），只觀察得到短班距，串車比例會被高估。

## eta_accuracy：預估到站準確度

對每筆有 `arrive_time` 的 stop_arrival，取到站前 1、3、5、10 分鐘「當時顯示的 ETA」來比較。來源：`stop_arrivals` + `eta_snapshots`（DuckDB `ASOF JOIN`）。

| 欄位 | 型別 | 意義 | 計算方式 |
|---|---|---|---|
| city | VARCHAR | 城市 | |
| route_id、stop_id、go_back | | 同 stop_arrivals | |
| arrive_time | TIMESTAMPTZ | 實際到站 | |
| horizon_min | TINYINT | 到站前幾分鐘 | 1、3、5、10 |
| snapshot_time | TIMESTAMPTZ | 採用的 ETA 快照時間 | `arrive_time - horizon` 當下或之前最近一筆的 `feed_update_time` |
| eta_seconds | INTEGER | 當時顯示的 ETA 秒數 | |
| predicted_arrival | TIMESTAMPTZ | 預估到站時刻 | `snapshot_time + eta_seconds` |
| error_s | INTEGER | 誤差（秒） | `predicted_arrival - arrive_time`；**正值 = 公車比預估早到** |

已知限制：

- ETA 只存變化（見 DESIGN §5.2、§12），所以「當時的 ETA」= 之前最近一筆；超過 330 秒的舊紀錄代表收集中斷，不採用。
- 最近一筆的 `eta_code ≠ 0`（尚未發車等）時，這個 horizon 不輸出。
- 以 `(city, route_id, stop_id)` 配對，不看 GoBack（EstimateTime 的 GoBack 代碼表不同，且站牌 ID 已分方向）。
- ETA 是「下一班車」的預估，不一定是後來到站的那一台；同一站短時間內來兩台車時，誤差會偏大。

## segment_speeds：站間速度

同一台車連續兩站（`seq_no` 差 1）的行駛速度。來源：`stop_arrivals` + `route_stops.dist_from_prev_m`。

| 欄位 | 型別 | 意義 | 計算方式 |
|---|---|---|---|
| city | VARCHAR | 城市 | |
| route_id、go_back、car_id | | | |
| from_stop_id、to_stop_id | INTEGER | 起、迄站 | |
| from_seq_no | SMALLINT | 起站站序 | |
| depart_time | TIMESTAMPTZ | 起站離站 | |
| arrive_time | TIMESTAMPTZ | 迄站進站 | |
| hour | TINYINT | 臺北時間的小時 | `depart_time` |
| travel_s | INTEGER | 行駛秒數 | `arrive_time - depart_time` |
| dist_m | DOUBLE | 站間距離（公尺） | 兩站座標的 haversine 直線距離 |
| speed_kmh | DOUBLE | 速度 | `dist_m / travel_s × 3.6` |

已知限制：

- 距離是直線距離，彎曲路段的速度會被低估。
- 過濾：`travel_s ≤ 0`、速度 > 80 km/h、行駛超過 30 分鐘的列不輸出；起站沒有離站時間時也不輸出。

### segment_speeds_hourly

`segment_speeds` 依 `(city, route_id, go_back, from_stop_id, to_stop_id, hour)` 彙總：`n`（樣本數）、`median_speed_kmh`、`median_travel_s`。

---

## 原始資料表與靜態表（摘要）

原始表 `bus_positions`、`bus_events`、`eta_snapshots`、`fetch_log` 的欄位見 DESIGN §5.1，都以 `city` 為第一欄。靜態表：

| 表 | 唯一鍵 | 主要欄位 |
|---|---|---|
| routes | (city, id) | name_zh、departure_zh、destination_zh、`providers`（業者清單）、首末班、peak_headway、off_peak_headway、sub_route_count |
| sub_routes | (city, path_attribute_id) | route_id、name_zh、path_attribute_name、起訖、providers、班距 |
| stops | (city, id) | route_id、go_back、seq_no、name_zh、lon、lat、pgp |
| sub_route_map（view） | (city, sub_route_id) | route_id、name_zh |
