# kioo

一個 repo 裡放了幾個各自獨立的小網站，一起發布在 GitHub Pages：**https://kio0420.github.io/kioo/**

- [網站一覽](#網站一覽)
- [目錄結構](#目錄結構)
- [快速開始](#快速開始)
- [各網站說明](#各網站說明)
- [部署與 CI](#部署與-ci)
- [安全性與隱私](#安全性與隱私)
- [授權與第三方素材](#授權與第三方素材)

## 網站一覽

| 網站 | 網址 | 原始碼 | 技術 | 詳細說明 |
|---|---|---|---|---|
| 站台總覽 | [/kioo/](https://kio0420.github.io/kioo/) | `index.html`、`src/pages/hub.ts` | Vite + TypeScript | — |
| 十二向度：政治光譜自省 | [/kioo/axes.html](https://kio0420.github.io/kioo/axes.html) | `src/`、`data/` | Vite + TypeScript | [docs/axes.md](docs/axes.md) |
| 星語塔羅 | [/kioo/tarot/](https://kio0420.github.io/kioo/tarot/) | `public/tarot/` | 純靜態 JS | [public/tarot/README.md](public/tarot/README.md) |
| 星象日報：每日星座運勢 | [/kioo/horoscope/](https://kio0420.github.io/kioo/horoscope/) | `public/horoscope/` | 純靜態 JS（astronomy-engine 算行星位置） | [public/horoscope/README.md](public/horoscope/README.md) |
| 2026 九合一選舉地圖（含「議員選區分析」分頁：[/kioo/election-map/#議員/](https://kio0420.github.io/kioo/election-map/#%E8%AD%B0%E5%93%A1/)） | [/kioo/election-map/](https://kio0420.github.io/kioo/election-map/) | `public/election-map/`（議員分頁的程式與資料在 `council/`） | 純靜態 + Python 資料處理（議員分頁） | 本頁〈[選舉網站](#選舉網站)〉、[council/README.md](council/README.md) |
| 總統大選地圖 1996–2024 | [/kioo/president-map/](https://kio0420.github.io/kioo/president-map/) | `public/president-map/`（資料由 `president-map/build.py` 產生） | 純靜態 + Python 資料處理 | [president-map/README.md](president-map/README.md) |
| 2026 美國期中選舉地圖 | [/kioo/us-election-map/](https://kio0420.github.io/kioo/us-election-map/) | `election-map/`（發布檔在 `public/us-election-map/`） | Python 產生單一 HTML | [election-map/README.md](election-map/README.md) |
| 臺北公車脈動 | [/kioo/taipei-bus-pulse/](https://kio0420.github.io/kioo/taipei-bus-pulse/) | `taipei-bus-pulse/` | Python（收集、分析、API）+ 地圖 | [taipei-bus-pulse/README.md](taipei-bus-pulse/README.md) |
| 中國行政區劃地圖（Beta 測試版：[/kioo/china-map-beta/](https://kio0420.github.io/kioo/china-map-beta/)） | [/kioo/china-map/](https://kio0420.github.io/kioo/china-map/) | `public/china-map/`（資料產生腳本在 `china-map/tools/`） | 純靜態 JS + MapLibre（OpenFreeMap 底圖） | [china-map/README.md](china-map/README.md) |
| 古典世界歷史地圖 | [/kioo/ancient-world/](https://kio0420.github.io/kioo/ancient-world/) | `public/ancient-world/`（轉換腳本 `scripts/ancient-world-basemaps.mjs`） | 純靜態 JS + Leaflet | [docs/ancient-world.md](docs/ancient-world.md) |
| 政府模擬器（開發中） | [/kioo/government-sim/](https://kio0420.github.io/kioo/government-sim/) | `government-sim/` | Vite + TypeScript | [government-sim/README.md](government-sim/README.md) |
| 洗錢偵測沙盒（開發中） | [/kioo/aml-sandbox/](https://kio0420.github.io/kioo/aml-sandbox/) | `aml-sandbox/` | Vite + TypeScript（命令列用 Node 直接執行） | [aml-sandbox/README.md](aml-sandbox/README.md) |
| 策略遊戲 Mod 工作台（開發中） | [/kioo/mod-workbench/](https://kio0420.github.io/kioo/mod-workbench/) | `mod-workbench/` | Vite + TypeScript + WebGL2 | [mod-workbench/README.md](mod-workbench/README.md) |
| 台灣交通百年互動地圖（Beta） | [/kioo/taiwan-transport-atlas/](https://kio0420.github.io/kioo/taiwan-transport-atlas/) | `taiwan-transport-atlas/` | Vite + TypeScript + MapLibre GL JS | [taiwan-transport-atlas/SPEC.md](taiwan-transport-atlas/SPEC.md) |
| 立法院觀測站（測試版） | [/kioo/legislative/](https://kio0420.github.io/kioo/legislative/) | `public/legislative/`（資料管線在 `legislative/`） | 純靜態 JS + Python 資料管線（GitHub Actions 每天跑） | [legislative/README.md](legislative/README.md) |
| 組閣拼圖（開發中，只有德國一關） | [/kioo/coalition-puzzle/](https://kio0420.github.io/kioo/coalition-puzzle/) | `coalition-puzzle/` | Vite + TypeScript + SVG | [coalition-puzzle/SPEC.md](coalition-puzzle/SPEC.md) |
| 燃燒書庫：等著開工的專案設計書 | [/kioo/library/](https://kio0420.github.io/kioo/library/) | `public/library/` | 純靜態 JS | [public/library/README.md](public/library/README.md) |

站台總覽也列出放在其他 repo 的專案：[台灣選舉資料平台](https://kio0420.github.io/taiwan-election-lab/)（[taiwan-election-lab](https://github.com/kio0420/taiwan-election-lab)）、[平行台北](https://kio0420.github.io/parallel-taipei/)（[parallel-taipei](https://github.com/kio0420/parallel-taipei)），以及網站還沒上線、先連到原始碼的 [程式兵推聯賽](https://github.com/kio0420/code-wargame-league)、[歷史重跑一萬次](https://github.com/kio0420/history-10000) 和 [程式碼去識別化](https://github.com/kio0420/coderedact)（本機命令列工具）。這些卡片在 `src/ui/sites.ts` 標成 `out`。

## 目錄結構

```
kioo/
├── index.html, axes.html, quiz.html, …   站台總覽與十二向度的頁面（Vite 入口）
├── src/                  十二向度：engine（計分、抽題）與 ui（頁面）
├── data/                 十二向度：題目、軸、意識形態、人物資料
├── docs/                 十二向度的開發說明與資料格式；古典世界歷史地圖說明
├── public/               建置時原封不動複製到 dist/
│   ├── tarot/                星語塔羅
│   ├── horoscope/            星象日報：每日星座運勢（data/ 由 tools/build-data.js 產生）
│   ├── election-map/         九合一選舉地圖（臺灣；議員分頁由 council/ 在組裝時加入）
│   ├── president-map/        總統大選地圖 1996–2024（頁面與 data/ 開票資料）
│   ├── china-map/            中國行政區劃地圖（頁面與產生好的資料）
│   ├── china-map-beta/       中國行政區劃地圖的 Beta 測試版（共用 china-map/data/）
│   ├── library/              燃燒書庫（書單 books.json、設計書全文 books/、封面 covers/）
│   ├── ancient-world/        古典世界歷史地圖（頁面與 data/ 資料）
│   └── us-election-map/      美國期中選舉地圖的發布檔（由 election-map/ 產生，不要直接改）
├── election-map/         美國期中選舉地圖的原始碼、資料與產生腳本
├── president-map/        總統大選地圖的資料產生腳本與驗證報告
├── council/              九合一地圖的「議員選區分析」分頁（資料處理腳本、前端、產生的資料；index.html 是舊網址的轉址頁）
├── china-map/tools/      中國行政區劃地圖的資料產生腳本
├── taipei-bus-pulse/     臺北公車脈動（獨立的 Python 專案，Pages 只發布 web/）
├── government-sim/       政府模擬器（Vite 入口 government-sim/index.html）
├── aml-sandbox/          洗錢偵測沙盒（Vite 入口 aml-sandbox/index.html；core/ 也給命令列用）
├── mod-workbench/        策略遊戲 Mod 工作台（Vite 入口 mod-workbench/index.html）
├── legislative/          立法院觀測站的資料管線（發布檔在 public/legislative/）
├── taiwan-transport-atlas/  台灣交通百年互動地圖（Vite 入口 taiwan-transport-atlas/index.html）
├── scripts/              十二向度資料腳本、網站組裝與瀏覽器冒煙測試
├── CLAUDE.md, .claude/skills/   Claude Code 的規則與 skill（ponytail、ponytail-review、design-md、impeccable-lite），不會發布到網站
└── .github/              CI、部署與 Dependabot 設定
```

> **名稱容易混淆**：`election-map/` 是**美國**選舉地圖的原始碼；`public/election-map/` 是**臺灣**九合一選舉地圖。美國地圖發布後的網址是 `/us-election-map/`。

## 快速開始

### 需要的工具

| 工具 | 版本 | 用在 |
|---|---|---|
| Node.js | 22.12 以上 | 十二向度的開發、測試與建置；組裝整個網站 |
| Python | 3.12 以上 | 議員資料重建、美國地圖產生、公車脈動 |
| [uv](https://docs.astral.sh/uv/) | 0.11 | 公車脈動（`taipei-bus-pulse/`） |
| Docker Engine | 28 以上（選用） | 用 Docker 部署公車脈動 |

塔羅與九合一選舉地圖是純靜態檔案，直接修改即可，不需要任何工具。

### 常用指令

在 repo 根目錄執行：

```bash
npm ci                          # 安裝相依套件
npm run dev                     # 十二向度的開發伺服器
npm test                        # 單元測試（Vitest）
node scripts/validate-data.mjs  # 十二向度資料檢查
npm run build                   # 型別檢查 + 建置到 dist/（含 public/ 的所有網站）
bash scripts/assemble-site.sh   # 再把議員網站與公車地圖加進 dist/，得到和線上相同的完整網站
python3 -m http.server -d dist 8000   # 在 http://localhost:8000/ 預覽完整網站
```

瀏覽器冒煙測試（CI 也會跑；需要 Playwright）：

```bash
npm install --no-save playwright@1.63.0 && npx playwright install chromium
node scripts/smoke-sites.cjs dist
```

各子專案自己的指令（重建資料、執行測試、部署）請看各自的 README。

## 各網站說明

### 十二向度：政治光譜自省

12 軸政治觀點的自我反思測驗，分完整版（288 題）、快速版、迷你版。結果網址本身就包含分數，可直接分享。題目與意識形態座標來自 12axes（MIT）。

這是自我反思工具，不是經過驗證的心理測量工具。程式結構、計分方式與設計決定見 [docs/axes.md](docs/axes.md)。

**台灣版**：288 題中有 78 題改寫成台灣情境（替換美國中心題與近乎共識的題目、移除重複題、修正方向），其餘不變，計分與三種版本相同。入口：<https://kio0420.github.io/kioo/taiwan.html>，題庫為 [`data/questions-tw.json`](data/questions-tw.json)；網址參數 `ed=tw`（例如 `quiz.html?mode=quick&ed=tw`），未帶參數一律是原版。引擎（`src/engine/`）沒有改動。

### 星語塔羅

繁體中文塔羅網站：占卜、牌義圖鑑、學習測驗與占卜紀錄（存在瀏覽器，可匯出／匯入 JSON）。不經過 Vite 處理，建置時原封不動複製。說明見 [public/tarot/README.md](public/tarot/README.md)。

### 選舉網站

- **2026 九合一選舉地圖**（`public/election-map/`）：115 年地方選舉與公投第 22 案的全台互動地圖，單一 HTML 檔加上 `data.json`、`geo.json`。頁面上方有兩個分頁：
  - **全國地圖**（網址 `#縣市/鄉鎮`）：縣市長、鄉鎮市區長、議員最大黨、藍綠得票差、公投與投票率圖層。
  - **議員選區分析**（網址 `#議員/縣市/選區/號次/分頁`）：原本的「議員選舉分析」網站併入成為這個分頁。程式在 `council/web/`，用中選會的投開票所明細以 Python 產生各縣市、選區、村里的資料（`council/data/`）；`scripts/assemble-site.sh` 把兩者複製到 `election-map/council/`，頁面在切到這個分頁時才載入。樣式放在 shadow DOM 裡，和地圖的樣式互不影響。說明與重建方式見 [council/README.md](council/README.md)。
  - 舊網址 `/council/#縣市/選區/號次/分頁` 會轉到 `/election-map/#議員/縣市/選區/號次/分頁`（`council/index.html`）。
  - **歷屆資料**：頁面上方的「年份」可切換 2026、2022、2018、2014、2009／2010。歷屆在網址的縣市前加年份（`#2022/臺北市`、`#議員/2018/臺北市/…`）；全國地圖讀 `public/election-map/history/{年份}.json`，議員分頁讀 `council/data/history/{年份}/`，都由 `council/scripts/build_history.py` 從中選會選舉資料庫的開票檔產生（重建方式見 [council/README.md](council/README.md#歷屆資料)）。
  - 注意：`config/districts.csv` 的應選席次目前全部空白，補齊前網站不會顯示當選結果。
- **總統大選地圖 1996–2024**（`public/president-map/`）：8 屆總統副總統選舉，從全國、縣市、鄉鎮市區看到村里與每個投開票所（網址 `#年份/縣市/鄉鎮/村里`）。開票資料由 `president-map/build.py` 從中選會選舉資料庫的開票檔產生；村里地圖和九合一地圖共用 `council/data/geo/`（部署後在 `election-map/council/data/geo/`）。說明與重建方式見 [president-map/README.md](president-map/README.md)。
- **2026 美國期中選舉地圖**（`election-map/`）：參眾兩院、州長的賽前預測與開票結果，以及 1960–2024 年歷屆結果。改完原始碼或資料後，執行 `python3 -I election-map/build.py` 與 `bash election-map/publish_site.sh` 更新發布檔。說明見 [election-map/README.md](election-map/README.md)。

### 中國行政區劃地圖

省、地、縣三級邊界加上鄉級名單的互動地圖，放大可看街道，並有全國聯外道路、鐵路與高鐵。純靜態（`public/china-map/`），資料是預先產生好的 `data/`。行政區資料用 `bash china-map/tools/build.sh` 重新產生（需要 Node.js、pip 與 npm、PyPI 的網路連線），交通資料用 `bash china-map/tools/osm.sh`（另需連到 download.openstreetmap.fr）。資料來源與已知限制見 [china-map/README.md](china-map/README.md)。

### 古典世界歷史地圖

西元前 500 年～西元 2025 年的世界歷史地圖，用時間軸看各政權疆域變化，網址可帶年份（`?year=-221`）。純靜態（`public/ancient-world/`），資料與程式分離：政權在 `data/polities.json`（1500 年以後的在 `data/polities-*.json`，用到才載入）、事件在 `data/events.json`。疆域取自 historical-basemaps 快照（GPL-3.0）與 Seshat Cliopatria（CC BY 4.0），兩者都沒有的部分是手繪區塊。各政權的政體與歷任統治者在 `data/rulers.json`；逐月 beta 版在 `public/ancient-world-beta/`（[/kioo/ancient-world-beta/](https://kio0420.github.io/kioo/ancient-world-beta/)）。新增政權、事件與換成 historical-basemaps 資料的方法見 [docs/ancient-world.md](docs/ancient-world.md)。

### 臺北公車脈動

收集雙北公車的即時動態，存成 Parquet + DuckDB 做歷史分析，並提供 API 與即時地圖。GitHub Pages 上的地圖預設直接讀取開放資料，不需要伺服器。安裝、部署與研究用法見 [taipei-bus-pulse/README.md](taipei-bus-pulse/README.md)。

## 部署與 CI

推送到 `main` 時，`.github/workflows/deploy.yml` 會先跑完所有檢查，全部通過才發布：

```mermaid
flowchart LR
  push[推送到 main] --> ci[ci.yml]
  push --> tbp[tbp-ci.yml]
  ci --> build[建置並組裝網站]
  tbp --> build
  build --> deploy[發布到 GitHub Pages]
```

| 工作流程 | 檢查內容 |
|---|---|
| `ci.yml` | 十二向度的資料檢查、單元測試與建置；各靜態網站的 JS／Python 語法；美國選舉地圖能從原始碼重現發布檔；公車地圖的發布設定；議員設定檔完整度（只警告）；組裝後整個網站的瀏覽器冒煙測試 |
| `tbp-ci.yml` | 公車脈動的 ruff、mypy、pytest，以及 Docker 映像建置 |
| `deploy.yml` | 先執行上面兩個，再以 `scripts/assemble-site.sh` 組裝網站並發布；只有 `main` 分支會發布 |

另外：

- Pull request 會跑 `ci.yml`；動到 `taipei-bus-pulse/` 時也會跑 `tbp-ci.yml`。
- 所有 GitHub Actions 都固定到 commit SHA；Dependabot（`.github/dependabot.yml`）每週開 PR 更新 Actions、npm、uv 與 Docker 映像。
- 公車地圖要改用自架的 API 時，在 repo 的 Actions variables 設定 `TBP_API_BASE`（必須是 https 網址）。

## 安全性與隱私

- 所有網站都在同一個網域 `kio0420.github.io` 底下，瀏覽器的 localStorage 是共用的：一個網站出現 XSS，就能讀到其他網站存的資料（例如塔羅占卜紀錄、未完成的測驗作答）。
- 因此每個網站都有 Content-Security-Policy，資料插入 HTML 前都會跳脫；新增頁面或功能時請維持這個原則。
- 存在瀏覽器的資料：十二向度只存未完成的作答（7 天後自動刪除），塔羅存占卜紀錄與學習進度。兩者都不會上傳。

## 授權與第三方素材

本 repo 的原始碼採 MIT 授權（`LICENSE`；`taipei-bus-pulse/` 另有自己的 `LICENSE`）。各網站使用的第三方資料、圖資與圖片，以及授權說明的位置如下：

| 網站 | 第三方素材 | 授權說明位置 |
|---|---|---|
| 十二向度 | 12axes 的題目與意識形態資料（MIT） | `LICENSE` 末段、`NOTICE`、網站「授權與來源」頁 |
| 星語塔羅 | 1909 年萊德偉特牌面（公有領域）；哈伯星雲照片 NGC 6751（NASA/ESA，CC BY 4.0） | `public/tarot/img/cards/CREDITS.md`、`public/tarot/img/deco/CREDITS.md`、網站頁尾 |
| 星象日報 | astronomy-engine 2.1.19（MIT） | `public/horoscope/vendor/astronomy.browser.min.js` 檔案開頭 |
| 九合一選舉地圖 | 中選會開票資料與選舉資料庫；taiwan-atlas 鄉鎮市區界線與村里界（MIT，源自內政部國土測繪中心開放資料，政府資料開放授權條款第 1 版） | 兩個分頁各自的頁尾、`council/README.md` |
| 美國期中選舉地圖 | FiveThirtyEight、MIT Election Data + Science Lab 等歷屆結果；us-atlas 州界（ISC）；人口普查局 TIGER/Line 選區（公有領域）與 rgao/redistricting_tracker | 網站頁尾、`election-map/data/district-map-sources.json` |
| 臺北公車脈動 | 臺北市公共運輸處公車動態資料（政府資料開放授權條款第 1 版）；OpenFreeMap 底圖與 OpenStreetMap 資料；MapLibre GL JS（BSD-3-Clause） | 網站頁尾、`taipei-bus-pulse/README.md` |
| 中國行政區劃地圖 | OpenStreetMap 道路、鐵路、車站（ODbL）；OpenFreeMap 底圖；MapLibre GL JS（BSD-3-Clause）；echarts-china-counties 區縣邊界（MIT，邊界源自高德地圖，限非商業、公開免費使用）；cn-atlas 地級與省級輪廓（ISC，源自 shengshixian.com）；china-division 區劃代碼與鄉級名單（MIT，源自國家統計局）；opencc-js 繁簡轉換（建置時使用，Apache-2.0） | 網站頁尾、`china-map/README.md` |
| 台灣交通百年地圖 | 鐵路線、車站（內政部國土測繪中心，政府資料開放授權條款第 1 版）；taiwan-atlas 海岸線（MIT）；早期路線依中研院人社中心老地圖描繪（CC BY-NC，圖磚未收錄）；MapLibre GL JS（BSD-3-Clause） | 網站「收錄範圍與資料來源」、`taiwan-transport-atlas/data/*/README.md` |
| 古典世界歷史地圖 | aourednik/historical-basemaps 疆域（GPL-3.0，`public/ancient-world/data/polities.json` 衍生自此，依 GPL-3.0 散布）；Natural Earth 海陸輪廓（公有領域，經 world-atlas 1:50m 取得）；Leaflet（BSD-2-Clause） | 網站頁尾、`docs/ancient-world.md` |
| 古典世界歷史地圖 | Seshat Cliopatria 疆域（Seshat Global History Databank，CC BY 4.0，簡化後併入 `public/ancient-world/data/polities.json`） | 網站頁尾、`docs/ancient-world.md` |
| Claude Code skill（不發布） | [ponytail](https://github.com/DietrichGebert/ponytail) 5.x 的兩份 SKILL.md（MIT，commit `c018488`，未修改）；[awesome-design-md](https://github.com/VoltAgent/awesome-design-md) 的六份設計分析（MIT，commit `990a5dc`，刪去執行外部套件的行）；[impeccable](https://github.com/pbakaus/impeccable) 的六份檢查規則（Apache-2.0，commit `6e77654`，移除引擎與 hooks 相關內容） | `.claude/skills/*/LICENSE` |

字型使用 Google Fonts（SIL Open Font License），不需在頁面署名。新增第三方素材時，請把來源與授權補進上表與對應的說明位置。
