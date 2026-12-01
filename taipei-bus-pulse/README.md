# taipei-bus-pulse 臺北公車脈動

持續收集臺北市公車動態資料（GPS 位置、進出站事件、預估到站時間），建立可以分析的歷史資料庫，並提供即時地圖。

**即時地圖：<https://kio0420.github.io/kioo/taipei-bus-pulse/>**（GitHub Pages，瀏覽器直接讀取開放資料，不需要伺服器）

<!-- 截圖：之後放 docs/screenshot.png -->

## 能做什麼

- 每 20 秒收集一次全臺北市約 2,200 台公車的即時狀態，去重後存成 Parquet
- 推算每台車的實際到站時間、停靠秒數、班距、站間速度
- 評估官方「預估到站時間」的準確度（到站前 1／3／5／10 分鐘）
- 一個指令產生研究報告（Markdown、CSV、圖表）
- 即時地圖：公車位置與方向、路線站序、各站預估到站

設計細節見 [docs/DESIGN.md](docs/DESIGN.md)，衍生資料欄位見 [docs/DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md)。

## 安裝

需要 Python 3.12 與 [uv](https://docs.astral.sh/uv/)。

```bash
cd taipei-bus-pulse
uv sync
```

## 快速開始

```bash
uv run tbp sync-static              # 同步路線、站牌（每天一次即可）
uv run tbp collect --duration 300   # 收集 5 分鐘；不加 --duration 就一直跑，Ctrl+C 結束（會先寫出緩衝）
uv run tbp serve                    # API 與地圖：http://localhost:8000 ，API 文件：http://localhost:8000/docs
```

隔天以後：

```bash
uv run tbp compact --prune          # 把昨天以前的小檔合併成每天一檔，並刪除超過 90 天的原始資料
uv run tbp derive                   # 產生昨天的衍生資料（--date 2026-12-01 指定日期）
uv run tbp report --from 2026-12-01 --to 2026-12-07 --out reports/
```

`tbp derive --only arrivals,headways` 可以只跑部分步驟；`tbp report --route 307` 只看一條路線。

所有設定都用環境變數（前綴 `TBP_`）或 `.env` 檔調整，例如：

| 變數 | 預設 | 說明 |
|---|---|---|
| `TBP_DATA_DIR` | `data` | 資料目錄 |
| `TBP_POLL_INTERVAL_S` | `20` | 輪詢間隔（不得低於 15） |
| `TBP_FLUSH_INTERVAL_S` | `300` | 收集器寫檔間隔 |
| `TBP_RETENTION_DAYS` | `90` | `compact --prune` 保留天數 |
| `TBP_API_LIVE_POLL` | `true` | API 是否自己抓即時資料 |
| `TBP_API_CORS_ORIGINS` | `["*"]` | API 允許的來源 |

## Docker 部署

```bash
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml logs -f
docker compose -f deploy/docker-compose.yml down
```

三個服務共用專案根目錄的 `./data`，時區 `Asia/Taipei`：

| 服務 | 做什麼 |
|---|---|
| `collector` | `tbp collect`；停止時（SIGTERM）會先寫出緩衝再結束 |
| `api` | `tbp serve`，port 8000，同時提供地圖 |
| `scheduler` | 第一次啟動時同步靜態資料；之後每天 03:00 `sync-static`、04:00 `compact --prune`、05:00 `derive` |

**API 的即時資料為什麼自己抓**：collector 每 5 分鐘才寫一次檔，如果 API 讀 collector 的檔案，地圖最多會延遲 5 分鐘；API 自己每 20 秒抓兩個小檔（BusData、EstimateTime，合計約 220 KB）就能保持即時，代價是對資料來源多一倍請求。所以 compose 設定 `TBP_API_LIVE_POLL=true`。

遇到 Docker Hub 拉取次數限制時，可以改用鏡像站：

```bash
PYTHON_IMAGE=mirror.gcr.io/library/python:3.12-slim docker compose -f deploy/docker-compose.yml up -d --build
```

## systemd 部署（不用 Docker）

範例在 `deploy/systemd/`，假設程式放在 `/opt/taipei-bus-pulse`、資料放在 `/var/lib/tbp`、以 `tbp` 使用者執行：

```bash
sudo useradd --system --home /var/lib/tbp --create-home tbp
sudo git clone https://github.com/kio0420/kioo /opt/kioo
sudo ln -s /opt/kioo/taipei-bus-pulse /opt/taipei-bus-pulse
cd /opt/taipei-bus-pulse && sudo uv sync --no-dev
sudo cp deploy/systemd/*.service deploy/systemd/*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tbp-collector tbp-api tbp-daily.timer
```

`tbp-daily.timer` 每天 03:00 依序執行 `sync-static`、`compact --prune`、`derive`。

## GitHub Pages 上的地圖

`web/` 是不需要 build 的單頁地圖（MapLibre GL JS）。kioo repo 的 `.github/workflows/deploy.yml` 會把它發布到 `https://kio0420.github.io/kioo/taipei-bus-pulse/`，並產生 `config.js`：

- 沒有設定 repo variable `TBP_API_BASE`（預設）：`DATA_MODE = "direct"`，瀏覽器直接下載 tcgbusfs 的開放資料（伺服器有開 CORS）並在本機解壓、解析。
- 設定了 `TBP_API_BASE`（例如 `https://bus.example.org`，在 repo 的 Settings → Secrets and variables → Actions → Variables 新增）：改用你的 `tbp serve`。

## 資料說明

- 來源：`https://tcgbusfs.blob.core.windows.net/blobbus/`，免金鑰。各 feed 的欄位、代碼、RouteID 的兩種意思見 [DESIGN §2](docs/DESIGN.md#2-資料來源已實測2026-12-01)。
- 原始資料表：`bus_positions`、`bus_events`、`eta_snapshots`、`fetch_log`（DESIGN §5）。
- 衍生資料表：`stop_arrivals`、`headways`、`eta_accuracy`、`segment_speeds`（[DATA_DICTIONARY](docs/DATA_DICTIONARY.md)）。

## 研究用法

用 DuckDB（Python、CLI 或 notebook）直接查 Parquet。`notebooks/01_explore.ipynb` 是範例（`uv sync --extra notebook && uv run jupyter lab`）。

```python
from tbp.config import Settings
from tbp.storage import db

con = db.memory_connect()  # 記憶體中的 DuckDB，不會鎖住 tbp.duckdb
db.register_lake_views(con, Settings().lake_dir)
con.sql("SELECT count(*) FROM bus_positions_enriched").show()
```

範例 SQL：

```sql
-- 1. 到站前 5 分鐘，ETA 誤差最大的路線（樣本數 ≥ 30）
SELECT r.name_zh, count(*) AS n, avg(abs(error_s)) AS mae_s
FROM eta_accuracy e JOIN route_names r USING (route_id)
WHERE horizon_min = 5
GROUP BY 1 HAVING count(*) >= 30 ORDER BY mae_s DESC LIMIT 10;

-- 2. 307 各時段的實際班距與串車比例
SELECT hour, count(*) AS n, median(headway_s) / 60 AS median_min,
       avg(CAST(is_bunching AS DOUBLE)) AS bunching_rate
FROM headways JOIN route_names USING (route_id)
WHERE name_zh = '307' GROUP BY hour ORDER BY hour;

-- 3. 尖峰時段最慢的站間路段
SELECT r.name_zh, f.stop_name AS from_stop, t.stop_name AS to_stop,
       count(*) AS n, median(speed_kmh) AS kmh
FROM segment_speeds s
JOIN route_names r USING (route_id)
JOIN route_stops f ON f.stop_id = s.from_stop_id AND f.route_id = s.route_id
JOIN route_stops t ON t.stop_id = s.to_stop_id AND t.route_id = s.route_id
WHERE s.hour IN (7, 8, 17, 18)
GROUP BY ALL HAVING count(*) >= 30 ORDER BY kmh LIMIT 20;
```

要開啟 `data/tbp.duckdb`（`sync-static` 寫入的路線、站牌表）時請用唯讀模式，避免和排程衝突：`duckdb.connect("data/tbp.duckdb", read_only=True)`。

## 資料量與硬碟需求

2026-12-01 早上尖峰實測 5 分鐘、外推一天的**上限**（詳見 DESIGN §6）：

| 表 | 每日筆數 | 每日大小 |
|---|---|---|
| bus_positions | 約 950 萬 | 約 160 MB |
| bus_events | 約 330 萬 | 約 36 MB |
| eta_snapshots | 約 4,200～4,750 萬 | 約 160 MB |

合計每日約 250–360 MB，一個月約 8–11 GB；保留 90 天約需 25–35 GB。收集器本身 1 vCPU / 1 GB RAM 就夠。

## 開發

```bash
uv run pytest
uv run ruff check . && uv run ruff format --check .
uv run mypy src
```

測試不連網：用 `tests/fixtures/*.sample.gz`（2026-12-01 的真實資料節錄），HTTP 用 respx mock。CI 在 kioo repo 根目錄的 `.github/workflows/tbp-ci.yml`。

## 資料來源與授權

- 資料：臺北市政府公共運輸處公車動態資訊，依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用。使用時須標示出處。
- 地圖底圖：© [OpenFreeMap](https://openfreemap.org)、© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors。
- 程式碼：MIT License（見 [LICENSE](LICENSE)）。
