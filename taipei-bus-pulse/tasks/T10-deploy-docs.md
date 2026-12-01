# T10 部署與文件

**目標**：讓別人（或未來的自己）可以一個指令把整套系統跑起來。

**相依**：T01–T09

**會動到的檔案**：`deploy/`、`README.md`、`docs/DESIGN.md`（只更新 §6 的實際數字和「已知風險」）、`.github/workflows/`

## 規格
1. `deploy/Dockerfile`：多階段建置，基底 `python:3.12-slim`，用 uv 安裝，非 root 使用者執行，`data/` 用 volume。
2. `deploy/docker-compose.yml`：
   - `collector`：`tbp collect`，`restart: unless-stopped`
   - `api`：`tbp serve`，port 8000，`TBP_API_LIVE_POLL=false`（改讀 collector 最新的資料，或保留自己抓——在 README 說明取捨後擇一）
   - `scheduler`：用 supercronic 或簡單的 shell loop 執行：03:00 `sync-static`、04:00 `compact --prune`、05:00 `derive`
   - 共用 `./data` volume；時區 `TZ=Asia/Taipei`
3. `deploy/systemd/`：不用 Docker 時的 `tbp-collector.service`、`tbp-api.service`、`tbp-daily.timer` + `.service` 範例。
4. GitHub Actions：新增 `pages.yml`，把 `web/` 部署到 GitHub Pages（API 位址用 repo variable 注入 `config.js`）。
5. README 完整版：
   - 專案介紹、截圖位置（留 placeholder）
   - 安裝、快速開始、Docker 部署、systemd 部署
   - 資料說明：連到 DESIGN §2、DATA_DICTIONARY
   - 研究用法：怎麼用 DuckDB / notebook 查資料，三個範例 SQL
   - 資料量與硬碟需求（用 T04 實測的數字）
   - 資料來源與授權
6. 更新 DESIGN §6：用實際收集 24 小時後的數字取代估計值（如果還沒有 24 小時的資料，就用 T04 的 5 分鐘實測數字推估並註明）。

## 驗收條件
- [ ] `docker compose -f deploy/docker-compose.yml up --build` 能起來，`/health` 回 200
- [ ] `docker compose down` 後 collector 有正常 flush（log 可以看到）
- [ ] README 每一個指令都實際執行過
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要加入雲端供應商專屬的設定（Terraform、k8s 等）。
