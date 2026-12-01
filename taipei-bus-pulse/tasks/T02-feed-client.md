# T02 Feed client 與資料模型

**目標**：一個可靠的下載器，加上把原始 JSON 轉成乾淨、有型別的資料模型。之後所有任務都用這裡的 models。

**相依**：T01

**會動到的檔案**：`src/tbp/feeds/__init__.py`、`src/tbp/feeds/client.py`、`src/tbp/feeds/models.py`、`tests/feeds/`

## 規格

### models.py
1. Enums（`IntEnum`）：`GoBack`（0/1/2）、`EtaGoBack`（0/1/2/3）、`DutyStatus`、`BusStatus`（含 99）、`CarType`、`CarOnStop`、`EtaCode`（OK=0, NOT_DEPARTED=-1, NO_STOP=-2, LAST_PASSED=-3, NOT_OPERATING=-4）、`Pgp`。
   遇到未知代碼不要讓整筆失敗：用 validator 把未知值轉成 `None` 並記 warning（每種未知值只記一次）。
2. `FeedName` enum：`BUS_DATA="GetBusData"`、`BUS_EVENT="GetBusEvent"`、`ESTIMATE_TIME="GetEstimateTime"`、`ROUTE="GetRoute"`、`STOP="GetStop"`。
3. Pydantic models（欄位名用 snake_case，用 `alias` 對應原始欄位）：
   - `BusPosition`：`sub_route_id`（← RouteID，**注意命名**）、`car_id`、`bus_id`、`provider_id`、`station_id`、`go_back`、`duty_status`、`bus_status`、`car_type`、`lon`、`lat`、`speed_kmh`、`azimuth`、`data_time`
   - `BusEvent`：同上但沒有座標/速度/方位，多 `stop_id`、`car_on_stop`
   - `EtaRecord`：`route_id`（← RouteID，主路線）、`stop_id`、`go_back: EtaGoBack`、`eta_seconds: int | None`、`eta_code: EtaCode`
   - `RouteInfo`：`id`、`path_attribute_id`、`name_zh`、`name_en`、`provider_id`、`provider_name`、`departure_zh`、`destination_zh`、`go_first_bus_time`、`go_last_bus_time`、`back_first_bus_time`、`back_last_bus_time`、`peak_headway`、`off_peak_headway`、`distance_km`、`route_type`；其他欄位用 `model_config = ConfigDict(extra="ignore")`
   - `StopInfo`：`id`、`route_id`、`go_back`、`seq_no`、`name_zh`、`name_en`、`lon`、`lat`、`stop_location_id`、`pgp`、`address`
   - `FeedSnapshot[T]`（generic）：`feed`、`update_time: datetime`（Asia/Taipei aware）、`fetched_at: datetime`（UTC）、`records: list[T]`、`invalid_count: int`
4. 時間解析：`UpdateTime` 格式 `%Y/%m/%d %H:%M:%S`，`DataTime` 格式 `%Y-%m-%d %H:%M:%S`，都補上 `ZoneInfo("Asia/Taipei")`。
5. 班距欄位可能是 `hhmm` 或 `mm` 或空字串，寫一個 `parse_headway_minutes()` 處理，回傳 `int | None`（範圍不合理就回 None）。

### client.py
1. `class FeedClient`（async context manager），內部一個 `httpx.AsyncClient`，帶 User-Agent、timeout。
2. `async def fetch(feed: FeedName) -> FeedSnapshot | None`：
   - 記住每個 feed 上次的 `Last-Modified`，送 `If-Modified-Since`；304 回傳 `None`。
   - gzip 解壓 → `utf-8-sig` 解碼 → `json.loads`。
   - 逐筆 validate；失敗的筆數計入 `invalid_count`，不拋錯。
   - 整份格式錯誤（沒有 `BusInfo`、JSON 壞掉）時，把原始 bytes 存到 `data/quarantine/<feed>-<timestamp>.gz`，然後拋 `FeedFormatError`。
3. 純函式 `parse_feed(feed, raw_bytes, fetched_at) -> FeedSnapshot`，讓測試和其他模組不用網路就能解析。
4. 重試：網路錯誤或 5xx 用指數退避重試 3 次（1s, 2s, 4s）；仍失敗就拋 `FeedFetchError`。

## 驗收條件
- [ ] 用 `tests/fixtures/*.sample.gz` 解析 5 種 feed 都成功，`invalid_count == 0`
- [ ] 測試確認 BusPosition 的 `sub_route_id` 來自 RouteID，EtaRecord 的 `route_id` 來自 RouteID（各寫一個明確的 test）
- [ ] `EstimateTime="-3"` → `eta_seconds is None` 且 `eta_code == EtaCode.LAST_PASSED`
- [ ] 所有時間都是 timezone-aware
- [ ] 用 respx 測：304 回傳 None、第二次請求帶 If-Modified-Since、5xx 會重試、壞掉的 JSON 會進 quarantine
- [ ] 未知的 BusStatus（例如 "7"）不會讓整筆失敗
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要寫儲存或排程邏輯。
