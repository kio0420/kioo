# taipei-bus-pulse 設計文件

> 持續收集臺北市公車動態資料，存成可分析的歷史資料庫，並提供即時地圖。
> 同時支援「研究分析」（歷史資料、統計）與「專題作品」（即時展示）兩種用途。

---

## 1. 目標與範圍

### 要做的
1. **收集器（Collector）**：每 20 秒抓取公車 GPS、進出站事件、預估到站時間，去重後長期保存。
2. **靜態資料同步**：路線、站牌每天更新一次，作為查詢和對照的基礎。
3. **歷史資料庫**：用 Parquet 檔儲存，DuckDB 查詢。單機就能分析數億筆資料，不需要架資料庫伺服器。
4. **衍生資料**：從原始事件推算「實際到站紀錄」、班距、行駛速度、預估到站準確度。
5. **分析報告**：幾個可以直接回答研究問題的 CLI 指令或 notebook。
6. **即時地圖**：FastAPI 提供 GeoJSON，前端用 MapLibre 顯示公車即時位置。

### 不做的（第一版）
- 不做使用者帳號、不做推播。
- 不把資料 commit 進 git（資料量太大，見 §6）。
- 不做雙北以外的城市（之後可以改接 TDX 擴充）。

### 可以回答的研究問題（範例）
| 問題 | 需要的資料 |
|---|---|
| 「預估到站時間」準不準？哪些路線、時段誤差最大？ | EstimateTime 快照 + BusEvent 實際到站 |
| 公車脫班、串車（bus bunching）有多常見？ | BusEvent 推算的實際班距 |
| 尖峰時段哪些路段最慢？ | BusData 的 GPS 速度 + 站間行駛時間 |
| 實際班距和公告班距差多少？ | 實際班距 vs Route.peakHeadway / offPeakHeadway |

---

## 2. 資料來源（已實測，2026-12-01）

Base URL：`https://tcgbusfs.blob.core.windows.net/blobbus/`
免註冊、免金鑰。授權：政府資料開放授權條款第 1 版（使用時須標示出處）。

| Feed | 檔名 | 類型 | 實測筆數 | 更新頻率 | 用途 |
|---|---|---|---|---|---|
| BusData | GetBusData.gz | 動態 | ~2,300 | 約 20 秒 | 公車 GPS 位置、速度、方位角 |
| BusEvent | GetBusEvent.gz | 動態 | ~2,100 | 約 20 秒 | 進站 / 離站事件（含 StopID） |
| EstimateTime | GetEstimateTime.gz | 動態 | ~29,000 | 約 20 秒 | 每個（路線, 站）的預估到站秒數 |
| Route | GetRoute.gz | 靜態 | ~790 | 每日 | 路線、附屬路線、首末班、班距 |
| Stop | GetStop.gz | 靜態 | ~28,800 | 每日 | 站牌、站序、座標 |
| StopLocation / PathDetail / TimeTable 等 | 見官方 API 文件 | 靜態 | — | 每日 | 需要時再接 |

### 檔案格式
- gzip 壓縮的 JSON，**編碼是 UTF-8 with BOM**，要用 `utf-8-sig` 解碼。
- 結構固定為：
  ```json
  {
    "EssentialInfo": {"Location": {...}, "UpdateTime": "2026/12/01 09:04:00", "CoordinateSystem": "WGS84"},
    "BusInfo": [ {...}, {...} ]
  }
  ```
- `EssentialInfo.UpdateTime` 格式是 `YYYY/MM/DD HH:MM:SS`；每筆資料的 `DataTime` 格式是 `YYYY-MM-DD HH:MM:SS`。兩者都是臺北時間（Asia/Taipei），沒有時區標記。
- 多數數值欄位是**字串**（例如 `"Longitude": "121.566565"`、`"GoBack": "1"`），要自己轉型。
- HTTP 回應有 `Last-Modified` header，可以用 `If-Modified-Since` 避免重複下載。

### ⚠️ 最重要的坑：RouteID 有兩種意思
實測對照結果：
- **BusData / BusEvent 的 `RouteID`** 是**附屬路線 ID**，對應 `Route.pathAttributeId`（398 個裡有 395 個對得上）。
- **EstimateTime 的 `RouteID`** 是**主路線 ID**，對應 `Route.Id`（416/416 全部對得上）。
- `Stop.routeId` 也是主路線 ID。

所以把公車位置和預估到站、站牌做 join 時，要先經過 `Route` 表把 `pathAttributeId` 轉成 `Id`。

### 欄位代碼
| 欄位 | 值 |
|---|---|
| GoBack（BusData/BusEvent） | 0 去程、1 返程、2 未知 |
| GoBack（EstimateTime） | 0 去程、1 返程、2 尚未發車、3 末班已駛離 |
| DutyStatus | 0 正常、1 開始營運、2 結束營運 |
| BusStatus | 0 正常、1 車禍、2 故障、3 塞車、4 緊急求援、5 加油、99 非營運狀態 |
| CarType | 0 一般、1 低底盤、2 大復康巴士、3 狗狗友善專車 |
| CarOnStop（BusEvent） | 0 離站、1 進站 |
| EstimateTime 特殊值 | -1 尚未發車、-2 交管不停靠、-3 末班車已過、-4 今日未營運 |
| Stop.pgp | -1 只能下車、0 可上下車、1 只能上車 |

---

## 3. 系統架構

```
                  ┌────────────────────────────────────────────┐
 tcgbusfs blob ──▶│ collector (asyncio, 每 20s)                 │
  (gz JSON)       │  fetch → decode → validate → dedupe → buffer│
                  └──────────────┬─────────────────────────────┘
                                 │ 每 5 分鐘 flush
                                 ▼
                  data/lake/<feed>/date=YYYY-MM-DD/part-HHMMSS.parquet
                                 │ 每日 compact
                                 ▼
                  data/lake/<feed>/date=YYYY-MM-DD/data.parquet
                                 │
        ┌────────────────────────┼─────────────────────────┐
        ▼                        ▼                         ▼
  static sync (每日)       derive jobs (每日)           api (FastAPI)
  route / stop → DuckDB    arrivals, headways,         /live/buses.geojson
                           eta_accuracy                /routes, /stops
                                 │                         │
                                 ▼                         ▼
                      analysis CLI / notebooks      web/ (MapLibre)
```

### 技術選擇
| 項目 | 選擇 | 理由 |
|---|---|---|
| 語言 | Python 3.12 | 資料分析生態完整 |
| 套件管理 | uv | 快、lockfile 可重現 |
| HTTP | httpx（async） | 支援 conditional GET、timeout |
| 資料驗證 | pydantic v2 | 字串轉型、代碼轉 enum |
| 儲存 | Parquet（pyarrow）+ DuckDB | 單機分析快，不用架伺服器；檔案可以直接給別人 |
| 排程 | collector 自己的 asyncio loop；靜態同步和衍生資料用 CLI + cron / systemd timer | 簡單，不需要 Airflow |
| API | FastAPI | 自動產生文件 |
| 前端 | 單一靜態頁 + MapLibre GL JS | 不需要 build 工具，可放 GitHub Pages（指向 API） |
| 品質 | ruff、mypy、pytest | |
| CI | GitHub Actions | lint + test；**不用來跑收集器**（cron 最短 5 分鐘，且不適合長時間執行） |

---

## 4. 專案結構

```
taipei-bus-pulse/
├── CLAUDE.md                  # 給 Claude Code 的專案規則（必讀）
├── README.md
├── pyproject.toml
├── uv.lock
├── .github/workflows/ci.yml
├── docs/
│   ├── DESIGN.md              # 本文件
│   └── DATA_DICTIONARY.md     # 衍生表的欄位定義（T06 產出）
├── tasks/                     # 每個子任務一個檔案，交給子代理
├── src/tbp/
│   ├── __init__.py
│   ├── config.py              # 設定（pydantic-settings，讀環境變數）
│   ├── feeds/
│   │   ├── client.py          # 下載 + 解壓 + 解碼 + conditional GET
│   │   └── models.py          # pydantic models + enums
│   ├── storage/
│   │   ├── lake.py            # 寫入 / 合併 Parquet
│   │   └── db.py              # DuckDB 連線、views
│   ├── collector/
│   │   ├── dedupe.py
│   │   └── runner.py          # 主迴圈
│   ├── static_sync.py
│   ├── derive/
│   │   ├── arrivals.py
│   │   ├── headways.py
│   │   └── eta_accuracy.py
│   ├── analysis/reports.py
│   ├── api/app.py
│   └── cli.py                 # typer：tbp collect / sync-static / compact / derive / report / serve
├── web/index.html             # MapLibre 即時地圖
├── tests/
│   ├── fixtures/*.sample.gz   # 真實資料節錄（2026-12-01）
│   └── ...
├── deploy/
│   ├── Dockerfile
│   ├── docker-compose.yml
│   └── systemd/
└── data/                      # .gitignore，不進版控
```

---

## 5. 資料模型

### 5.1 原始資料表（lake）

每個動態 feed 都多加三個欄位：
- `fetched_at`（timestamptz, UTC）：我們下載的時間
- `feed_update_time`（timestamp, Asia/Taipei）：`EssentialInfo.UpdateTime`
- `date`（partition key, 依臺北時間）

**bus_positions**（BusData）
`car_id int64, bus_id str, provider_id int32, station_id int32, sub_route_id int32, go_back int8, duty_status int8, bus_status int8, car_type int8, lon float64, lat float64, speed_kmh float32, azimuth int16, data_time timestamp`

**bus_events**（BusEvent）
`car_id, bus_id, provider_id, sub_route_id, go_back, stop_id int32, car_on_stop int8, duty_status, bus_status, car_type, data_time`

**eta_snapshots**（EstimateTime）
`route_id int32, stop_id int32, go_back int8, eta_seconds int32 (null 代表特殊值), eta_code int8 (特殊值 -1~-4，正常為 0)`

### 5.2 去重規則
| Feed | 唯一鍵 | 說明 |
|---|---|---|
| bus_positions | (car_id, data_time) | 車機沒有回報新資料時，同一筆會一直出現 |
| bus_events | (car_id, stop_id, car_on_stop, data_time) | |
| eta_snapshots | 不去重，改成**只存變化**：(route_id, stop_id, go_back) 的 eta 跟上一次相比，差距超過 30 秒或狀態改變才存 | 否則一天會有約 1.3 億筆 |

去重狀態放在記憶體（上一輪的 key set / 上一次的值）；重啟後第一輪可能會有少量重複，衍生資料計算時再用 `DISTINCT` 處理。

### 5.3 靜態資料（DuckDB 表，每日覆寫，同時保留每日快照到 lake）
- `routes`：Id、pathAttributeId、nameZh、departureZh、destinationZh、首末班、peakHeadway、offPeakHeadway、providerName…
- `stops`：Id、routeId、goBack、seqNo、nameZh、lon、lat、stopLocationId、pgp
- `sub_route_map`（view）：`pathAttributeId → Id`，就是 §2 的 RouteID 對照

### 5.4 衍生資料
**stop_arrivals**：每台車每次停靠一筆
`date, route_id, sub_route_id, go_back, stop_id, seq_no, car_id, arrive_time, depart_time, dwell_seconds`
做法：BusEvent 依 (car_id, stop_id) 排序，配對 car_on_stop=1（進站）和下一筆 0（離站）。

**headways**：同一 (route_id, go_back, stop_id) 相鄰兩班車的 arrive_time 差，標記 `is_bunching`（< 公告班距的 25%）和 `is_gap`（> 公告班距的 200%）。

**eta_accuracy**：對每筆 stop_arrival，往回找到站前 1/3/5/10 分鐘那時的 eta 快照，算 `error_seconds = (snapshot_time + eta_seconds) - arrive_time`。

**segment_speeds**：相鄰兩站的 arrive_time 差 + 站間距離（Stop 座標 haversine）→ 平均速度，依小時彙總。

---

## 6. 資料量估計與保存策略

| 表 | 每日筆數（估計） | Parquet 每日大小（估計） |
|---|---|---|
| bus_positions | 去重後約 300～500 萬 | ~50–100 MB |
| bus_events | 約 100～200 萬 | ~20–40 MB |
| eta_snapshots（只存變化） | 約 500～1,500 萬 | ~100–200 MB |

一個月約 5–10 GB。這是估計值，T04 完成並跑一天之後要用實際數字更新這張表。

- 資料不進 git；`data/` 加進 `.gitignore`。
- 想分享資料集的話，用 GitHub Releases 上傳壓縮後的每月 Parquet，或放 Hugging Face Datasets。
- 預設保留原始資料 90 天，可以用設定調整。

---

## 7. 收集器的行為規範（禮貌抓取）

- 輪詢間隔預設 20 秒，可設定，**不得低於 15 秒**。
- 用 `If-Modified-Since`；收到 304 就跳過。
- 單次 timeout 20 秒；失敗用指數退避（1, 2, 4, 8… 最多 60 秒），持續失敗只記 log，不讓程式崩潰。
- 三個動態 feed 並行抓取，但每個 feed 同時只有一個請求。
- 設定明確的 User-Agent，例如 `taipei-bus-pulse/0.1 (+GitHub repo 網址)`。
- 收到 SIGTERM / SIGINT 時要先 flush buffer 再結束。
- 每 5 分鐘輸出一行健康狀態 log：各 feed 成功次數、304 次數、失敗次數、寫入筆數。

---

## 8. API 與前端

### API（FastAPI）
| Endpoint | 說明 |
|---|---|
| `GET /health` | 收集器最後成功時間、延遲 |
| `GET /live/buses.geojson?route=` | 最新一輪公車位置（記憶體快取，直接讀 feed 或讀最新 part） |
| `GET /routes` | 路線清單（名稱、起訖） |
| `GET /routes/{route_id}/stops` | 站序、座標，去返程分開 |
| `GET /routes/{route_id}/eta` | 各站最新預估到站 |
| `GET /stats/headways?route_id=&date=` | 歷史班距統計 |

### 前端（web/index.html）
- 底圖：OpenStreetMap 系的免費 tile（標示出處）。
- 公車點依方位角旋轉，顏色代表 BusStatus。
- 選路線 → 畫出站點連線、顯示各站預估到站。
- 每 20 秒更新。
- 頁尾標示資料來源：臺北市政府公共運輸處，政府資料開放授權條款第 1 版。

---

## 9. 部署

- **開發**：本機 `uv run tbp collect`。
- **長期收集**：一台小 VM（1 vCPU / 1 GB RAM 就夠）或家裡的電腦。用 docker-compose 跑三個服務：`collector`、`api`、`scheduler`（cron：每日 03:00 同步靜態資料、04:00 compact、05:00 derive）。
- **GitHub Actions**：只跑 lint / test。不要拿 Actions 當收集器。

---

## 10. 里程碑

| 里程碑 | 內容 | 對應任務 |
|---|---|---|
| M1 能收資料 | 收集器穩定跑 24 小時，資料寫進 Parquet | T01–T05 |
| M2 能分析 | 推算出實際到站、班距、ETA 準確度，產出第一份報告 | T06–T07 |
| M3 能展示 | 即時地圖上線 | T08–T09 |
| M4 能交付 | Docker 部署、README、資料字典完成 | T10 |
| 選做 | 公車車上擁擠度資料、TDX 擴充到新北 | T11 |

---

## 11. 已知風險

| 風險 | 對策 |
|---|---|
| 官方改格式或網址 | pydantic 驗證失敗時記 log 並把原始檔存到 `data/quarantine/`，不中斷其他 feed |
| BusEvent 漏報進站或離站 | arrivals 推算時允許只有單邊事件，dwell 設為 null |
| 跨日班次（深夜車） | partition 依 data_time 的臺北日期；衍生計算時多讀前一天最後 2 小時 |
| 收集器中斷造成資料缺口 | 記錄每輪 fetch 結果到 `fetch_log` 表，分析時可以排除缺口時段 |
