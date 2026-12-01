# T08 API

**目標**：提供即時與歷史資料的 HTTP API，給前端地圖使用。

**相依**：T05（歷史 endpoint 另外需要 T06 的 headways；T06 還沒完成時，該 endpoint 先回 503）

**會動到的檔案**：`src/tbp/api/`、`src/tbp/cli.py`（只實作 `serve`）、`tests/api/`

## 規格
1. FastAPI app，endpoints 依 DESIGN §8。
2. **即時資料不依賴收集器**：API 內建一個背景 task，每 20 秒用 FeedClient 抓 BusData、EstimateTime，存在記憶體（共用 If-Modified-Since）。這樣只跑 `serve` 也能展示。可以用設定 `TBP_API_LIVE_POLL=false` 關掉。
3. `/live/buses.geojson`：
   - FeatureCollection，每台車一個 Point；properties：`bus_id, route_id, route_name, sub_route_id, go_back, speed_kmh, azimuth, bus_status, data_time, age_s`。
   - 只回 `duty_status != 2`、且 `data_time` 在 5 分鐘內的車。
   - `?route=<route_id>` 篩選。
   - route_id 和 route_name 經由 `sub_route_map` 轉換。
4. `/routes`、`/routes/{route_id}/stops`（依 go_back 分組、依 seq_no 排序，附座標）、`/routes/{route_id}/eta`（最新快照，特殊值轉成文字：「尚未發車」等）。
5. `/stats/headways?route_id=&date=`：讀 derived headways 的彙總。
6. `/health`：live poller 最後成功時間、lake 最新 partition 日期。
7. 靜態檔：把 `web/` 掛在 `/`。
8. CORS：允許設定的 origins（預設 `*`，方便 GitHub Pages 前端連線）。
9. 回應加 `Cache-Control: max-age=10`（live）/ `max-age=3600`（靜態路線）。
10. CLI：`uv run tbp serve [--host 0.0.0.0] [--port 8000]`。

## 驗收條件
- [ ] 用 FastAPI TestClient + fixtures（live poller 用 mock 的 FeedClient）測每個 endpoint
- [ ] `/live/buses.geojson` 是合法 GeoJSON（座標順序 [lon, lat]）
- [ ] 超過 5 分鐘的舊資料不會回傳
- [ ] ETA 特殊值轉成中文狀態
- [ ] OpenAPI 文件 `/docs` 可以打開
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要寫前端（T09）。
