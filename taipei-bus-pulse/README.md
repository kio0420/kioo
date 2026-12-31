# taipei-bus-pulse 臺北公車脈動

持續收集**雙北（臺北市、新北市）**公車動態資料（GPS 位置、進出站事件、預估到站時間），建立可以分析的歷史資料庫，並提供即時地圖與跨城市路線查詢。

**即時地圖：<https://kio0420.github.io/kioo/taipei-bus-pulse/>**（GitHub Pages，瀏覽器直接讀取開放資料，不需要伺服器）

<!-- 截圖：之後放 docs/screenshot.png -->

## 能做什麼

- 每 20 秒收集一次臺北市約 2,200 台、新北市約 1,700 台公車的即時狀態，去重後存成 Parquet
- `tbp query 307`：同時搜尋兩城市的路線，顯示各站即時預估到站與線上車輛（不需要收集器）
- 推算每台車的實際到站時間、停靠秒數、班距、站間速度
- 評估官方「預估到站時間」的準確度（到站前 1／3／5／10 分鐘）
- 一個指令產生研究報告（Markdown、CSV、圖表）
- 即時地圖：雙北公車位置與方向、路線站序、各站預估到站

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

**雙北**：預設兩個城市都處理。每個子指令都可以加 `--city TPE` 或 `--city NTPC`（可重複）只處理其中一個，例如 `tbp collect --city NTPC`、`tbp report --city TPE --from ... --to ...`；也可以用環境變數 `TBP_CITIES=TPE,NTPC` 設定預設值。

## 查詢路線即時到站（`tbp query`）

同時搜尋臺北市和新北市的路線（跨市聯營路線只會出現在其中一個城市，例如 307 在臺北市、藍38 在新北市），直接抓即時資料，不需要先跑收集器：

```bash
uv run tbp query 藍38                       # 新北市藍38：去程、返程各站預估到站 + 目前線上的車
uv run tbp query 307 --go-back 0            # 只看去程
uv run tbp query 紅 --list                  # 列出所有名稱含「紅」的路線（附城市、起訖站、業者）
uv run tbp query --city NTPC --route-id 16487
```

- 比對順序：完全相同 → 開頭相同 → 包含；全形／半形、空白、「臺」「台」都視為相同。
- 有多個結果、而且沒有唯一的完全相同名稱時，會列出清單和每條路線的 `--city … --route-id …` 查詢指令。
- 預估到站顯示「N 分」「進站中」或狀態（尚未發車、交管不停靠、末班車已過、今日未營運），另附上下車限制（只能下車／只能上車）。
- 路線、站牌優先讀 `data/lake/static` 的最新快照（`sync-static` 產生），沒有快照時直接抓 GetRoute / GetStop。
- `sync-static` 會檢查新資料：筆數為 0、無效紀錄超過 20%，或比上一份快照少一半以上時，拒絕寫入並回報錯誤，避免官方資料出錯時清空路線。確認官方資料確實大幅變動時，可以加 `--force` 強制寫入。
- `derive`、`compact` 處理大量資料時，DuckDB 會把超出記憶體的部分暫存到 `<資料目錄>/.duckdb_tmp`。一整天的預估到站約 4,500 萬筆，建議主機至少有 2 GB RAM，並在資料目錄保留數 GB 的空間。

所有設定都用環境變數（前綴 `TBP_`）或 `.env` 檔調整，例如：

| 變數 | 預設 | 說明 |
|---|---|---|
| `TBP_CITIES` | `TPE,NTPC` | 要處理的城市 |
| `TBP_DATA_DIR` | `data` | 資料目錄 |
| `TBP_POLL_INTERVAL_S` | `20` | 輪詢間隔（不得低於 15） |
| `TBP_FLUSH_INTERVAL_S` | `300` | 收集器寫檔間隔 |
| `TBP_RETENTION_DAYS` | `90` | `compact --prune` 保留天數，必須 ≥ 1；不論設定多少，今天和昨天的分區都不會被刪除 |
| `TBP_API_LIVE_POLL` | `true` | API 是否自己抓即時資料 |
| `TBP_API_CORS_ORIGINS` | `["*"]` | API 允許的來源 |
| `TBP_MAX_FEED_BYTES` | `20000000` | 單一資料檔下載的大小上限（實際最大約 1.5 MB） |
| `TBP_MAX_FEED_DECODED_BYTES` | `100000000` | 解壓後的大小上限（實際最大約 10.5 MB），防止壓縮炸彈 |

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
| `api` | `tbp serve`，同時提供地圖；只開在本機的 `127.0.0.1:8000`，對外請見〈對外公開 API〉 |
| `scheduler` | 第一次啟動時同步靜態資料；之後每天 03:00 `sync-static`、04:00 `compact --prune`、05:00 `derive` |

**API 的即時資料為什麼自己抓**：collector 每 5 分鐘才寫一次檔，如果 API 讀 collector 的檔案，地圖最多會延遲 5 分鐘；API 自己每 20 秒抓每個城市的 BusData、EstimateTime、BusEvent（雙北合計約 500 KB）就能保持即時，代價是對資料來源多一倍請求。所以 compose 設定 `TBP_API_LIVE_POLL=true`。

基底映像（Python、uv）都固定到精確版本和 digest，每次建置結果相同；Dependabot 會開 PR 更新。遇到 Docker Hub 拉取次數限制時，在 Docker daemon 設定鏡像站（`/etc/docker/daemon.json` 加上 `"registry-mirrors": ["https://mirror.gcr.io"]`，再重啟 Docker），固定的 digest 照樣適用。

**需要 Docker Engine 28 以上**：API 只發布在 `127.0.0.1:8000`，但 28 之前的版本在某些網路設定下，同一個區網的主機可能繞過 nginx 直接連進容器。無法升級時，請在主機防火牆擋掉從非 `lo` 介面進來、目的地是 `127.0.0.0/8` 的封包。

API 容器以唯讀方式掛載資料目錄（`../data:/app/data:ro`）：API 只讀不寫，就算被入侵也無法刪改收集到的資料。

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

`tbp-api` 只監聽 `127.0.0.1:8000`，對外請見下一節。三個 unit 都有開 systemd 沙箱（`ProtectHome`、`PrivateDevices`、`SystemCallFilter=@system-service` 等），`tbp-api` 對 `/var/lib/tbp` 只有讀取權限；可以用 `systemd-analyze security tbp-api.service` 檢查，目前分數是 1.5。

## 對外公開 API

`tbp serve` 沒有 TLS，也沒有請求頻率限制，所以 Docker 和 systemd 的範例都只開在本機（`127.0.0.1:8000`）。要讓別人連線時，在前面放一個反向代理。GitHub Pages 是 HTTPS，瀏覽器會擋掉 HTTPS 頁面對 HTTP API 的請求，所以設定 `TBP_API_BASE` 時本來就需要 HTTPS。

`deploy/nginx/tbp.conf` 是 nginx 的範例，內容包括：

- HTTP 轉 HTTPS，憑證用 Let's Encrypt（`certbot --nginx -d 你的網域`）。
- 每個 IP 每秒 5 個請求（可瞬間多到 30 個）、同時最多 20 條連線，超過回 429。地圖正常使用遠低於這個量。
- 只接受 `GET`、`HEAD`、`OPTIONS`，其他方法回 405。

```bash
sudo cp deploy/nginx/tbp.conf /etc/nginx/conf.d/tbp.conf   # 先把 bus.example.org 換成你的網域
sudo certbot --nginx -d bus.example.org
sudo nginx -t && sudo systemctl reload nginx
```

其他注意事項：

- `/health` 是公開的，`last_error` 只顯示時間、出錯的步驟和錯誤類型（例如 `09:05:00 GetBusData: FeedFetchError`）。完整的錯誤訊息只寫在伺服器 log。
- `TBP_API_CORS_ORIGINS` 預設 `["*"]`：API 只提供公開資料、只接受 GET，也不使用 cookie，允許任何網站讀取沒有安全疑慮。想限制只給自己的地圖用，可以設成 `["https://kio0420.github.io"]`（直接開 API 本身提供的地圖是同源，不受影響）。

## GitHub Pages 上的地圖

`web/` 是不需要 build 的單頁地圖（MapLibre GL JS，2026-12-17 起含路線規劃和歷史統計頁）。kioo repo 的 `.github/workflows/deploy.yml` 會把它發布到 `https://kio0420.github.io/kioo/taipei-bus-pulse/`，並產生 `config.js`：

- 沒有設定 repo variable `TBP_API_BASE`（預設）：`DATA_MODE = "direct"`，瀏覽器直接下載 tcgbusfs 的開放資料（伺服器有開 CORS）並在本機解壓、解析。
- 設定了 `TBP_API_BASE`（例如 `https://bus.example.org`，在 repo 的 Settings → Secrets and variables → Actions → Variables 新增）：改用你的 `tbp serve`。

### 三個版本（2026-12-17 起）

| 版本 | 資料夾 | 網址 | 內容 |
|---|---|---|---|
| 正式版 | `web/` | `taipei-bus-pulse/` | 即時地圖（點地圖選站牌、今天表定和車型、路線健檢連結、捷運站資訊卡）、路線規劃（公車、捷運、輕軌、機場捷運、YouBike，最多轉乘兩次，用實測分段車速，含路線卡片、慢的時候、可及性地圖）、等時圈、歷史統計頁、資料分析頁（含路線健檢、班距、等車）、常用站牌、到站提醒、異常警示 |
| 測試版 | `web-beta/` | `taipei-bus-pulse-beta/` | 目前和正式版相同 |
| 伽瑪版 | `web-gamma/` | `taipei-bus-pulse-gamma/` | 新功能先在這裡試 |

2026-12-17 把原本測試版的內容搬進正式版、伽瑪版的內容搬進測試版；2026-12-23 再把測試版（新版面、資料分析頁、等時圈、分段車速、常用站牌、到站提醒、異常警示）搬進正式版，正式版和測試版只差標題上的「測試版」字樣，資料分析頁也讀同一份 `web-gamma/analysis/`。2026-12-24 把測試版的資料分析頁新增部分和路線規劃搬進正式版，2026-12-26 再把地圖頁那批（點地圖選站牌、今天表定和車型、捷運站資訊卡和站名搜尋、路線名稱下的路線健檢連結）搬進正式版，正式版和測試版又只差標題上的「測試版」字樣（`tests/test_build_pages.py` 會檢查）。三份檔案只差標題上的「測試版／伽瑪版」字樣（`tests/test_build_pages.py` 會檢查測試版和伽瑪版一致）。三個版本都發布同一份統計資料（`web-beta/stats-data/` 的樣本和 GitHub Actions 的自動取樣）；測試版和伽瑪版的資料分析頁都讀 `web-gamma/analysis/`（由 `.github/workflows/tbp-analysis.yml` 產生）。`scripts/build_mrt.py` 會同時寫入三份的 `mrt-trtc.json`。常用站牌和到站提醒存在瀏覽器裡，三個版本共用同一份。下面兩節記錄的是各功能當初在測試版、伽瑪版加入時的說明。

### 測試版與歷史統計頁（`web-beta/`）

`web-beta/` 是正式版地圖的備份複本，新功能先在這裡試，正式版 `web/` 不受影響。發布在 `https://kio0420.github.io/kioo/taipei-bus-pulse-beta/`，比正式版多了：

- **路線沿道路畫**：官方資料只有站牌座標（GetPathDetail 也沒有座標），正式版只能站到站畫直線。測試版用收集到的 GPS 軌跡描出每兩站之間實際走的路（`stats-data/shapes-<城市>.json`，每段取 GPS 點最多的一趟，偏離或繞路太多的丟掉），沒有軌跡的路段仍畫直線。收集越久，涵蓋的路段越多。
- **平滑移動**：官方約 20 秒才更新一次位置。測試版讓每台車在兩次更新之間，從畫面上的位置平滑移動到最新位置（選了路線時沿路線形狀走），不會停 20 秒再瞬間跳過去；代價是顯示位置最多落後最新資料約 20 秒。右上角可以關掉。距離超過 1.5 公里的跳動（換班次、GPS 漂移）直接跳過去。
- **歷史統計頁**（`stats.html`）：

| 區塊 | 內容 | 來源 |
|---|---|---|
| 總覽 | 各城市到站紀錄、車輛、路線數、預估誤差、班距、車速；每日趨勢 | 四張衍生表 |
| 預估準確度 | 到站前 1／3／5／10 分鐘的誤差、依時段、誤差最大的路線 | `eta_accuracy` |
| 班距穩定度 | 依時段的班距與串車比例、最不穩定的路線（實際 vs 公告班距） | `headways` |
| 塞車地圖 | 每段站間的車速，依時段上色（有軌跡的沿道路畫），可拖動或播放 | `segment_speeds` + 軌跡 |
| 車輛分布 | 每個約 400 公尺格子在各時段有幾輛公車經過；總覽另有各時段在線車輛數 | `bus_positions` |
| 單一路線 | 輸入路線看班距、預估誤差、每日變化、最慢路段 | 四張衍生表 |
| 雙北比較 | 兩城市指標並排 | 四張衍生表 |
| 資料品質 | 每天每種資料的抓取成功率、延遲、超過 2 分鐘的缺口 | `fetch_log` |

統計頁不需要伺服器，讀的是 `web-beta/stats-data/` 裡的 JSON。這些檔案由**收集資料的主機**產生：

```bash
uv run tbp derive --date 2026-12-10          # 每天凌晨排程已經會做
uv run tbp export-stats --from 2026-12-04 --to 2026-12-10 --out web-beta/stats-data \
    --note "（選填）顯示在頁面上的說明"
```

再把 `web-beta/stats-data/` commit 到 repo，下次部署就會更新統計頁。每個數字都附樣本數，樣本少於 30 的會以淡色或空心點標示；排行榜只列樣本數 30 以上的路線。`build_pages.py --beta` 會檢查這些 JSON，壞掉或缺少時跳過（頁面顯示「尚無統計資料」），不會讓部署失敗。

#### GitHub Actions 每日定時取樣（`.github/workflows/tbp-sample.yml`）

不用自己的主機也能讓統計頁每天更新：GitHub Actions 每天（含週末）在三個時段收集資料，傍晚整理並重新部署。平日與假日分開統計。

| 時間（臺北，每天） | 做什麼 |
|---|---|
| 06:55 啟動 | 收集到 09:30（早上通勤尖峰） |
| 11:55 啟動 | 收集到 13:00（離峰對照） |
| 16:55 啟動 | 收集到 19:30（下班尖峰） |
| 19:30 收完後自動接著 | 合併當天三段 → `derive` → 保留最近 10 個平日與 4 個假日 → 平日、假日各跑一次 `export-stats --days` → 重新部署 |

- **由外部排程啟動**：GitHub 內建排程實測會晚 13–17 小時，固定時段完全收不到，所以改由 Claude 排程任務在 06:55、11:55、16:55 用 `workflow_dispatch` 啟動收集，傍晚那段收完會自己接著啟動 `publish`（`collect` 的 minutes 留空，就會收到該時段結束；啟動後幾秒內開始）。GitHub 排程只保留一個備援：每天 05:13 `publish`，晚到也沒關係。同一時間只會有一個 `collect`。
- 換成別的排程工具也可以，只要在上述時間呼叫：

```bash
gh api -X POST repos/kio0420/kioo/actions/workflows/tbp-sample.yml/dispatches -f ref=main -f 'inputs[task]=collect' -f 'inputs[minutes]='
gh api -X POST repos/kio0420/kioo/actions/workflows/tbp-sample.yml/dispatches -f ref=main -f 'inputs[task]=publish'
```

- 不在時段內啟動的 `collect` 會直接跳過（剩不到 5 分鐘也跳過）；19:30 以後的 `publish` 會把當天一起整理並存進歷史。
- **原始資料不進 repo**：每段收集結果存成 workflow artifact（`tbp-raw-<日期>-<時段>`，保留 6 天）；整理後只留統計需要的表（`bus_positions`、`fetch_log`、衍生表、最新一份站牌路線）存成 `tbp-history`（保留 8 天，每天更新），約每個取樣日 100 MB。
- 匯出的 JSON 存成 `tbp-stats` artifact；`deploy.yml` 部署時會抓最新一份（只認 main 上產生的），通過同樣的檢查後放在網站的 `stats-data/`。repo 裡的樣本（`web-beta/stats-data/`）一律另外發布在 `stats-data-sample/`：統計頁上方可以切換「GitHub 自動取樣」和「手動樣本」（`stats.html?data=sample`），測試版地圖的路線形狀則合併兩份（新的優先）。還沒有自動取樣時兩者相同，不顯示切換。
- **平日、假日分開**：週一至週五匯出到網站的 `stats-data/`，週六、週日匯出到 `stats-data-weekend/`（`tbp export-stats --days weekday|weekend`；國定假日沒有另外區分）。統計頁上方可以在「平日取樣／假日取樣／手動樣本」之間切換（`?data=weekend`、`?data=sample`）；還沒有平日資料時，預設顯示手動樣本。
- **全天取樣**：用自己的電腦 24 小時收集（`tbp collect` 不加 `--duration`），再 `compact`、逐日 `derive`、`export-stats --days weekday|weekend --out ...`，把平日的 JSON 放進 `web-beta/stats-data-fullday/`、假日的放進 `web-beta/stats-data-fullday-weekend/` commit。部署時正式版、測試版、伽瑪版都原樣發布同名資料夾，統計頁多「全天平日」（`?data=fullday`）和「全天假日」（`?data=fullday-weekend`）兩個選項，地圖也會用它們的路線形狀。目前是 2026-12-17～12-31（平日 10 天，其中 12/31 只到上午；假日 12/26、12/27）。
- **臺北市車輛偵測器**（`.github/workflows/taipei-vd.yml`）：每次取樣開始時同時啟動，在同樣的時段保存[偵測器每 5 分鐘的車流量](https://data.gov.tw/dataset/128709)（政府資料開放授權條款第 1 版），原檔存成 artifact `taipei-vd-<日期>-<時段>`，保留 90 天。給平行台北校準用，不影響公車取樣，也不上網站。
- 手動執行：GitHub 上 Actions →「taipei-bus-pulse daily sampling」→ Run workflow。`collect` 立刻收集指定分鐘數；`publish` 立刻重新整理，勾選 `include_today` 可以把今天已收的資料也算進去預覽（這次結果不會存進 `tbp-history`）。
- 程式在 `scripts/actions_stats.py`（只用標準函式庫，加上 `gh` 與 `tbp`）。

### 伽瑪版（`web-gamma/`）

`web-gamma/` 是測試版經過測試後的修正版，發布在 `https://kio0420.github.io/kioo/taipei-bus-pulse-gamma/`；正式版 `web/` 不受影響。統計資料和測試版用同一份（`build_pages.py --gamma`）。

**2026-12-16 起，下面這些伽瑪版的修正和新功能都已搬進測試版 `web-beta/`**（含捷運規劃、`stats-clean.js`、`mrt-trtc.json` 和單元測試），兩份只差標題上的「測試版／伽瑪版」字樣。`scripts/build_mrt.py` 會同時寫入兩份的 `mrt-trtc.json`。以後的改動請兩份一起改，或決定保留哪一份。

**2026-12-21 起只在伽瑪版（測試中）：路線健檢**。資料分析頁最上面新增「路線健檢」：輸入一條路線，一次看它各方向、各取樣時段的實際和公告班距、平均等車、最慢一成班次的乘車時間是平常幾倍、串車比例和沿路串車圖，上面用幾句白話列出最值得注意的地方（班距比公告慢很多、從哪一站開始容易串車、塞車時多慢、官方預估差多少）。數字都來自分析頁既有的結果檔（`headway.json`、`bunching.json`、`trip-range.json`、`own-eta.json`；`own-eta.json` 現在列出全部路線，不只最好和最差各 15 條），整理和白話句子在 `web-gamma/route-card.js`（測試 `route-card.test.mjs`）。地圖選路線後，路線名稱下方有連到這條路線健檢的連結（`analysis.html#route=城市:路線ID`）。只有取樣時段內資料夠多的路線才列得出來。

**2026-12-22 起只在伽瑪版（測試中）：今天表定和公車車型**。地圖選路線後，路線名稱下面多一行「今天表定」：這個方向今天的首末班和尖峰、離峰班距（來自 `GetRoute`，週六日用假日的時間）。點開會再下載兩個官方檔案（`GetTimeTable`、`GetSemiTimeTable`，免金鑰，各約 200 KB 和 20 KB）：有固定發車時刻的路線列出接下來四班和末班，有分時段班距的列出各時段每幾分一班。這兩個檔只有起點發車時間、不分去返程，所以按附屬路線（例如 307 的兩個分支）列出；2026-12-22 實測臺北 416 條路線裡 357 條今天有固定時刻、118 條有分時段班距，307、藍38 這類大路線只有分時段班距。點地圖上的公車，視窗多一行車型（低底盤公車、大復康巴士、一般公車、狗狗友善公車，來自 `GetBusData` 的 `CarType`；官方沒有說明的代碼 5、6 不顯示）。整理在 `web-gamma/bus-schedule.js`（測試 `bus-schedule.test.mjs`）。

**2026-12-21 起只在伽瑪版（測試中）：本地 AI 白話摘要**。`scripts/llm_summary.py` 在自己電腦上執行，用本機的小模型（9B、14B 都可以）把分析結果寫成三到五句白話，存成 `web-gamma/analysis/summary.json`；伽瑪版資料分析頁有這個檔案時，會在最上面顯示「白話摘要」，沒有就不顯示。

- 數字都由程式先挑好（班距和公告比、平均等車、官方和自己的預估誤差、串車、塞車時乘車多慢），模型只負責寫成句子，不讓它計算。
- 寫完會檢查：摘要裡每個數字都必須是給它的數字，也不能有簡體字；不通過就把問題告訴模型重寫一次，再不通過就不寫檔。
- GitHub Actions 沒有 GPU，也連不到你的電腦，所以這一步只能在你自己的電腦上跑；網頁也不會直接連你的電腦。

用法（LM Studio：載入模型，到 Developer 按 Start Server；Python 3.8 以上就能跑，不需要 uv。Windows PowerShell 用 `python`、路徑用 `\`，舊版 PowerShell 不支援 `&&`，最後三個 git 指令要分行執行）：

```
cd taipei-bus-pulse
python3 scripts/llm_summary.py --dry-run     # 先看要給模型的數字
python3 scripts/llm_summary.py               # 預設 http://localhost:1234/v1、第一個載入的模型
python3 scripts/llm_summary.py --base http://localhost:11434/v1 --model qwen3:14b   # Ollama
git add web-gamma/analysis/summary.json && git commit -m "伽瑪版：更新白話摘要" && git push
```

預設讀線上伽瑪版的最新分析結果（`--analysis 資料夾` 可改讀本機的）。推上 main 後網站會重新部署。分析每天會更新，摘要要你重跑才會更新；摘要比下面的數字舊時，頁面會註明。會思考的模型（輸出 `<think>`）會先自動去掉思考內容；如果回來是空的，把 `--max-tokens` 調大。

**2026-12-22 起只在伽瑪版（測試中）：捷運站資訊卡**。在地圖頁的搜尋框打站名（例如「台北車站」「古亭」「紅樹林」），捷運、輕軌和機場捷運的站會列在公車路線上面；點下去會打開這一站的資訊卡：經過的路線、每個方向現在約幾分一班和首末班（依起站營運時間和站間行駛時間推算，不是即時）、這一站平常在這個時段擠不擠和整天各時段的進出站人次（臺北捷運最新一個月的平均）、出入口（標出無障礙出入口，點了地圖會移過去，地圖上也會標出各出口）、旁邊 350 公尺內臺北市 YouBike 的即時可借可還數。資料都是不用金鑰的開放資料（`mrt-trtc.json`、`rail-extra.json`、`mrt-stations.json`、臺北市 YouBike 即時資料）；捷運即時到站和車廂擁擠度要向臺北捷運申請會員，所以沒有。程式在 `web-gamma/mrt-station.js`（測試 `mrt-station.test.mjs`）和 `web-gamma/mrt-card.js`。

伽瑪版（現在也是測試版）和原本測試版的差別：

- **地圖載不出來時仍可使用**：MapLibre（unpkg）、WebGL 或底圖載入失敗時，地圖中央顯示原因，路線搜尋、站序和預估到站照常運作；選路線、更新資料不再等地圖載入。
- **路線規劃**：統計頁的車速是站間直線距離算出來的，而乘車距離已經乘上繞路係數 1.2，伽瑪版把車速也換算成同一基準，不再重複多算約 20%；不在取樣時段的時間改用最接近的取樣時段車速（不再跳回 18 km/h）；週末優先用假日取樣。
- **路線規劃（營運時間與候車）**：讀 GetRoute 的首末班車和尖離峰班距（假日沒填時沿用平日）。不在營運時間的路線不列出（凌晨不再推薦公車，首班車 30 分鐘內會顯示「等首班車」），候車時間用班距的一半估算；即時到站顯示末班駛離、今日未營運或交管不停靠時也不列出。即時到站兩段都套用（原本只有第一段）。
- **路線規劃（出發時間）**：可以選「現在出發」或自訂日期時間；自訂時間只依時刻表估算，不套用即時到站，車速也用那個時段和平日／假日的取樣。結果顯示預計抵達時間。
- **路線規劃（結果整理）**：同樣上下車站、乘車時間差 3 分鐘內的路線合成一個選項（「搭 212、600、299 任一班」），候車時間用合併後的班次估算，不再一條路線佔一個選項。排序仍是轉乘一次多算 5 分鐘，頁面上會說明；總時間最短的選項如果不是第一個，標示「最快」。
- **路線規劃（步行）**：起終點在 30 公尺內直接說明不必搭車；2 公里內列出「直接走過去」的選項，比走路還慢的公車選項不列出。
- **路線規劃（站名搜尋）**：「西門」這類名稱會先找到「捷運西門站」；離地圖中心 12 公里以外的同名站排到後面（「市政府」不再先出現基隆）；兩個城市資料都有的同一站、馬路兩側 300 公尺內的同名站合成一筆；建議清單顯示城市、距離和經過的路線數。地圖載不出來時改以臺北車站為中心排序，並隱藏「在地圖上點選」。
- **路線規劃（資料缺漏與效能）**：某個城市的路線或站牌資料載入失敗、或改用備份站牌時，結果下方會說明。規劃只算一次再套一次即時資料（原本三次），轉乘搜尋只看終點附近站牌的上游站，一般起訖點約快十倍。
- **路線規劃（捷運與轉乘兩次）**：臺北捷運（文湖、淡水信義、松山新店、中和新蘆、板南、環狀線）也納入規劃，可以搭捷運直達、公車和捷運互轉，最多轉乘兩次（例如公車→捷運→公車）；第二次轉乘要比轉乘較少的方案快 5 分鐘以上才列出。捷運的乘車時間用臺北捷運公司公布的站間行駛和停站時間，候車用各營運模式的班距一半，站內轉乘用公布的轉乘步行時間（沒有資料的站，同線 1 分、不同線 3 分），進站和出站各多算 2 分和 1 分；營運時間以 06:00 到 24:00 計。環狀線的班距資料沒有公布，暫用 10 分鐘估計，結果下方會註明。捷運段在結果上以路線顏色標示，地圖上以站與站之間的直線畫出。資料檔 `web-beta/mrt-trtc.json`、`web-gamma/mrt-trtc.json` 由 `scripts/build_mrt.py` 從 `scripts/mrt-source/` 的開放資料產生後提交，網頁不需要新的資料來源（說明見 `scripts/mrt-source/README.md`）。淡海輕軌、安坑輕軌、機場捷運還沒有納入。
- **歷史統計**（`stats-clean.js`，只套用在 GitHub Actions 自動取樣，不套用在手動樣本）：
  - 只顯示取樣時段內的小時（7、8、9、12、17、18、19 點），排除每個時段開頭 5 分鐘的暖機小時和時段外的小時，也就排除了大部分跨越兩個時段之間空檔量到的班距；
  - 抓取次數太少的日子（例如 12/10 的手動測試）不列入每日趨勢；
  - 「收集缺口」只列取樣時段內的缺口，並顯示日期；
  - 總覽的班距、串車、脫班和「最不穩定的路線」改用保留的時段重新計算；「誤差最大的路線」只列樣本 200 筆以上的路線。
- **介面**：手機版統計頁的資料集切換改成一列可橫向捲動；開啟 `stats.html#headway` 這類連結會在內容載入後才捲動；寬螢幕上圖表不會無限放大。

根本的修正應該在資料處理端（`scripts/actions_stats.py` 不收 `manual-*` 的取樣、`tbp derive` 算班距時跳過收集缺口），那樣所有版本的數字都會一起變；測試版和伽瑪版目前是在頁面上先排除。

### 每天摘要長期保存（`tbp-daily`）

GitHub Actions 的滾動歷史（`tbp-history`）只留最近 10 個平日和 4 個假日，兩週前的衍生資料表就沒了。`.github/workflows/tbp-daily.yml` 在每次取樣跑完後檢查有沒有新的歷史；有的話用 `scripts/daily_archive.py` 下載上一份摘要封存、補上還沒有的日子（`tbp daily-summary`），再整份重新上傳成 artifact `tbp-daily`。每天重新上傳一次，90 天的保存期限就跟著重算，所以封存會一直累積；已經封存的日子不會被改或刪，新封存少了任何一天就停下來、不上傳。

每天一個資料夾（只有彙總，沒有原始資料）：

| 檔案 | 內容 |
|---|---|
| `<日期>/summary.json` | 整天依城市 × 時段（早上、中午、傍晚）：資料量（到站筆數、車數、第一筆和最後一筆時間，看得出哪個時段沒收到）、班距與平均等車、串車比例、有公告班距的路線和公告比、官方預估各提前時間的誤差、車速中位數和最慢一成 |
| `<日期>/routes.parquet` | 同樣的數字，依路線方向 × 時段 |
| `<日期>/segments.parquet` | 每段站間 × 時段的行駛時間中位數和最慢一成（該時段至少 2 趟），用來找每天都慢的路段 |
| `<日期>/dwell.parquet` | 每個路線方向、站序 × 時段的停站秒數：中位數、最慢一成、平均（至少 2 筆有進站也有離站的紀錄，超過 10 分鐘的不算）。起訖站多半是休息時間，不是上下車。2026-12-23 新增；當時已不在滾動歷史裡的日子沒有這個檔 |
| `<日期>/weather.json` | 那天的逐時天氣，臺北（臺北車站）和新北（板橋車站）各一個點：氣溫、降雨量、天氣代碼、風速，以及每個時段的雨量、下雨的小時數（≥ 0.1 mm）和平均氣溫。來源是 [Open-Meteo](https://open-meteo.com/) 歷史預報（免金鑰，CC BY 4.0），是天氣模式的值，不是雨量站實測。降雨量是前一小時的累計，所以早上時段算 08、09、10 點三小時（最後一小時多算了 09:30–10:00）。抓不到的日子先沒有這個檔，下次執行再補；已經封存的日子也會補上 |
| `index.json` | 封存裡有哪些日子 |

規則和資料分析頁相同：班距只算同一天同一時段內的兩班車；串車是班距短於 max(60 秒, 公告班距或當天該時段班距中位數的四分之一)。封存目前不上網站，之後的趨勢、元旦、下雨等分析從這裡讀。本機要看的話，到 Actions 的 `taipei-bus-pulse daily summaries` 下載 `tbp-daily`，或在有 lake 的電腦上執行 `uv run tbp daily-summary --out daily-archive`。

## 資料說明

- 來源：臺北市 `https://tcgbusfs.blob.core.windows.net/blobbus/`、新北市 `https://tcgbusfs.blob.core.windows.net/ntpcbus/`，免金鑰、格式相同。各 feed 的欄位、代碼、RouteID 的兩種意思、兩城市的差異（BOM、城市判斷、ID、GetRoute 重複列）見 [DESIGN §2](docs/DESIGN.md#2-資料來源已實測2026-12-01)。
- 所有表都有 `city` 欄位（`TPE` / `NTPC`），lake 路徑是 `data/lake/<表>/city=<城市>/date=YYYY-MM-DD/`。跨城市查詢時，join 與 GROUP BY 都要帶 city：car_id、route_id、stop_id 不保證跨城市唯一。
- 靜態表：`routes`（每條主路線一列，`providers` 是業者清單）、`sub_routes`（每個附屬路線一列）、`stops`，以及 view `sub_route_map`、`route_names`、`route_stops`。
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
-- join 一律帶 city：route_id、stop_id 不保證跨城市唯一
-- 1. 到站前 5 分鐘，ETA 誤差最大的路線（樣本數 ≥ 30），兩城市一起排
SELECT e.city, r.name_zh, count(*) AS n, avg(abs(error_s)) AS mae_s
FROM eta_accuracy e JOIN route_names r USING (city, route_id)
WHERE horizon_min = 5
GROUP BY ALL HAVING count(*) >= 30 ORDER BY mae_s DESC LIMIT 10;

-- 2. 307（臺北市）各時段的實際班距與串車比例
SELECT hour, count(*) AS n, median(headway_s) / 60 AS median_min,
       avg(CAST(is_bunching AS DOUBLE)) AS bunching_rate
FROM headways JOIN route_names USING (city, route_id)
WHERE city = 'TPE' AND name_zh = '307' GROUP BY hour ORDER BY hour;

-- 3. 尖峰時段最慢的站間路段
SELECT s.city, r.name_zh, f.stop_name AS from_stop, t.stop_name AS to_stop,
       count(*) AS n, median(speed_kmh) AS kmh
FROM segment_speeds s
JOIN route_names r USING (city, route_id)
JOIN route_stops f ON f.city = s.city AND f.stop_id = s.from_stop_id AND f.route_id = s.route_id
JOIN route_stops t ON t.city = s.city AND t.stop_id = s.to_stop_id AND t.route_id = s.route_id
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

以上是**臺北市**的量。2026-12-01 10:46 兩城市同時收集 2 分鐘的實測，新北市的資料量和臺北市差不多（bus_positions 約 0.86 倍、bus_events 約 0.81 倍、eta_snapshots 約 1.10 倍），所以**雙北合計約為上表的 2 倍：每日約 500–700 MB，一個月約 16–22 GB，保留 90 天約需 50–65 GB**。收集器本身 1 vCPU / 1 GB RAM 就夠。

## 從舊版（只有臺北）升級：搬移既有資料

T12 之前的 lake 沒有 `city=` 這一層。升級後先執行搬移腳本（預設只列出要搬的檔案與筆數，不會改任何東西）：

```bash
uv run python scripts/migrate_add_city.py              # dry run
uv run python scripts/migrate_add_city.py --apply      # 先停掉收集器再執行
```

`--apply` 會把 `data/lake/<表>/date=…/` 搬到 `data/lake/<表>/city=TPE/date=…/` 並在檔案裡補上 `city='TPE'`（原始表、fetch_log、derived、static 快照都包含；舊的 `static/routes` 會轉成新的 `routes` + `sub_routes`），比對搬移前後的筆數，最後重跑 `sync-static` 和原本已有衍生資料的日期的 `derive`。最新的 part 檔在 1 分鐘內有修改（收集器還在跑）時會中止。

## 開發

```bash
uv run pytest
uv run ruff check . && uv run ruff format --check .
uv run mypy src
```

測試不連網：用 `tests/fixtures/*.sample.gz`（2026-12-01 的真實資料節錄），HTTP 用 respx mock。CI 在 kioo repo 根目錄的 `.github/workflows/tbp-ci.yml`。

## 資料來源與授權

- 資料：臺北市公共運輸處（臺北市、新北市公車動態資訊），依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用。使用時須標示出處。
- 地圖底圖：© [OpenFreeMap](https://openfreemap.org)、© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors。
- 程式碼：MIT License（見 [LICENSE](LICENSE)）。

#### 路線規劃

測試版地圖左上的「路線規劃」可以像 Google 地圖一樣規劃公車行程：起點和終點可以在地圖上點選、用目前位置，或輸入站名（兩城市的站名都會建議）。規劃邏輯在 `web-beta/planner.js`（純函式，`web-beta/planner.test.mjs` 用 `node --test` 測試），畫面在 `web-beta/planner-ui.js`。

- 步行：直線距離 × 1.25，時速 4.8 公里；起訖點 600 公尺內的站牌（各取最近 25 站）才會被考慮。
- 搭乘：找出同一路線、同一方向上「上車站序小於下車站序」的直達方案，以及轉乘一次（下車站到下一條路線的站牌 250 公尺內，可跨城市）的方案。乘車時間 = 站間直線距離 × 1.2 ÷ 速度 + 每個中間站 20 秒；速度用統計資料目前時段的公車平均時速，沒有就用 18 公里/小時。2026-12-27 起改成：每個中間站加上該路線實測的停站時間（`analysis/trip-range.json` 的 `dwell`，依平日／假日和取樣時段；沒有資料的用同城市平均，雙北約 40 秒；還沒有這個欄位時仍用 20 秒），國道上「虛擬站不停靠」的站不算停站，也不能上下車；假日缺實測車速的路段改用平日的實測車速，4 公里以上沒有實測的長路段至少以時速 45 公里計。分析頁的 `calib` 是這個模型和實際 GPS 行駛時間的對照：舊的「每站 20 秒」比實際少算約 26–35%，改用實測停站後差 3–8%。另外，雙北公車資料沒有公路客運（例如 1813、9006）和基隆市公車，起訖點在基隆一帶或直線距離 20 公里以上時，結果上方會提醒可能有更快的走法。
- 候車：前幾名方案會抓即時預估到站（`GetEstimateTime`），有資料時標示「即時」，否則以 6 分鐘預估；轉乘候車一律預估。
- 排序：總時間（轉乘多算 5 分鐘，所以直達優先），再比步行距離；最多列出 5 個不重複的路線組合。點選方案會把行駛路線（有軌跡時沿道路）、虛線步行和上下車站畫在地圖上。

限制：只有公車、最多轉乘一次；步行不是真實路網；乘車時間是估算，不是時刻表，也不處理末班車或尚未發車的班次。
