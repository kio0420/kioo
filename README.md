# kioo

這個 repo 發布在 GitHub Pages（https://kio0420.github.io/kioo/），包含六個各自獨立的靜態網站：

| 網站 | 網址 | 說明 |
|---|---|---|
| 站台總覽 | https://kio0420.github.io/kioo/ | 根目錄首頁，列出下面六個網站 |
| 十二向度：政治光譜自省 | https://kio0420.github.io/kioo/axes.html | 12 軸政治觀點自我反思測驗 |
| 星語塔羅 | https://kio0420.github.io/kioo/tarot/ | 繁體中文塔羅網站 |
| 2026 九合一選舉地圖 | https://kio0420.github.io/kioo/election-map/ | 九合一選舉與公投第 22 案的全台互動地圖 |
| 議員選舉分析 | https://kio0420.github.io/kioo/council/ | 縣市議員選舉分析 |
| 2026 美國期中選舉地圖 | https://kio0420.github.io/kioo/us-election-map/ | 美國參眾兩院、州長的賽前預測與開票結果，以及 1960–2024 歷屆結果 |
| 臺北公車脈動 | https://kio0420.github.io/kioo/taipei-bus-pulse/ | 雙北（臺北市、新北市）公車即時位置地圖、路線站序與預估到站 |

原始碼位置：十二向度在 repo 根目錄（`src/`、`data/`）；星語塔羅在 `public/tarot/`；選舉地圖在 `public/election-map/`；議員選舉分析在 `council/`；美國期中選舉地圖的原始碼與資料在 `election-map/`，發布用的成品在 `public/us-election-map/`（由 `election-map/publish_site.sh` 產生）；臺北公車脈動是獨立的 Python 專案，在 `taipei-bus-pulse/`（說明見該目錄的 README），GitHub Pages 只發布其中的 `web/` 地圖。`.github/workflows/deploy.yml` 會先跑完所有 CI（`ci.yml`：資料驗證、單元測試、建置、各靜態網站語法檢查、美國選舉地圖可重現性、瀏覽器冒煙測試；`tbp-ci.yml`：公車專案的 lint、型別、測試與 Docker 建置），全部通過才把網站組裝（`scripts/assemble-site.sh`）並發布到 GitHub Pages；只有 main 分支會發布。

---

## 十二向度：政治光譜自省

一個純靜態的 12 軸政治傾向自我反思測驗（繁體中文，可切換英文原文）。
題目與意識形態座標來自開源的 12axes 專案（politicaltests.github.io，MIT），其上游為 9axes 與 8values；詳見 `LICENSE`、`NOTICE` 與網站的「授權與來源」頁。

測驗首頁是 `axes.html`（網址 `https://kio0420.github.io/kioo/axes.html`）；根目錄 `index.html` 現在是站台總覽。`quiz.html`、`result.html`、`method.html`、`credits.html` 路徑不變，既有的分享結果連結仍可使用。

**名稱由來**：「十二向度」是把政治觀點拆成 12 個向度（軸），分屬四大類：政府體制（3 軸）、外交與軍事（2 軸）、經濟（3 軸）、社會與文化（4 軸），每個向度有兩端。「政治光譜自省」是指反思自己在各光譜上大致落在哪裡，而不是替人貼標籤或做診斷。網站的 `axes.html` 與 `method.html` 也有同樣的說明。

> 這是自我反思工具，不是經過驗證的心理測量工具。題目由英文翻譯，原始脈絡為美國政治；快速版與迷你版的結果波動較大。

### 開發

```bash
npm install
npm run dev      # 開發伺服器
npm test         # Vitest 單元測試
npm run build    # 型別檢查 + 產生 dist/（可部署到任何靜態主機）
```

### 結構

- `src/engine/`：純函式（抽題、鏡像、計分、標籤、類型、RMS 配對、網址編碼），不碰 DOM。
- `src/ui/`、`src/pages/`：頁面與元件，只呼叫 engine。
- `data/`：`questions.json`（288 題）、`axes.json`、`ideologies.json`（38 種）、`figures.json`（人物估計值）。
- `data/i18n/zh-TW/`：翻譯原始檔；修改後執行 `node scripts/merge-translations.mjs` 合併。
- `scripts/extract-12axes.mjs`：從上游原始檔重新產生資料；`scripts/validate-data.mjs`：資料完整性檢查。
- `docs/data-contract.md`：資料格式。

### 設計決定

- **等級組合**（`src/engine/config.ts` 的 `MODE_CONFIG`，可調）：快速版用等級 2、3、4、6、8（沿用原版 12axes 快速版的抽題索引 1、2、3、5、7）；迷你版用 2、4、6（快速版的子集，同一端強烈＋溫和題、另一端中等題）。鏡像把等級 l 換成 9−l，每次剛好 6 軸（一半）鏡像。
- **外交座標**：原版把意識形態的 `dipl` 跟貿易軸比較；本站依規格改為跟「國際主義 vs 民族主義」比較。
- **完整版計分**：原版完整版未正規化（50 + 總和），本站一律使用 50 + 50 × 總和 ÷ (2 × 題數)。
- **分數精度**：各軸分數四捨五入到 0.1，與結果網址的精度一致，確保分享網址能還原出完全相同的標籤、類型、結果句與配對。
- **軸方向**：依題目內容判定（上游 CHEATSHEET 對部分軸的端點順序與題目相反，未採用）。

## 其他網站

### 星語塔羅

`public/tarot/` 是另一個獨立的純靜態網站（繁體中文塔羅占卜），不經過 Vite 處理：建置時會原封不動複製到 `dist/tarot/`，部署後的網址是 `https://kio0420.github.io/kioo/tarot/`。說明見 `public/tarot/README.md`。

### 選舉網站

- `public/election-map/`：115 年九合一選舉＋公投第 22 案的全台互動地圖（純靜態），建置時複製到 `dist/election-map/`，網址 `https://kio0420.github.io/kioo/election-map/`。
- `council/`：議員選舉分析網站（Python 資料處理＋純靜態前端，說明見 `council/README.md`）。部署時由 `.github/workflows/deploy.yml` 把 `council/index.html`、`council/web/`、`council/data/`（不含 `data/long/`）複製到 `dist/council/`，網址 `https://kio0420.github.io/kioo/council/`。

## 授權與第三方素材

本 repo 的原始碼採 MIT 授權（`LICENSE`；`taipei-bus-pulse/` 另有自己的 `LICENSE`）。各網站使用的第三方資料、圖資與圖片，以及授權說明的位置如下：

| 網站 | 第三方素材 | 授權說明位置 |
|---|---|---|
| 十二向度 | 12axes 的題目與意識形態資料（MIT） | `LICENSE` 末段、`NOTICE`、網站「授權與來源」頁 |
| 星語塔羅 | 1909 年萊德偉特牌面（公有領域）；哈伯星雲照片 NGC 6751（NASA/ESA，CC BY 4.0） | `public/tarot/img/cards/CREDITS.md`、`public/tarot/img/deco/CREDITS.md`、網站頁尾 |
| 九合一選舉地圖 | 中選會開票資料；taiwan-atlas 鄉鎮市區界線（MIT，源自內政部國土測繪中心開放資料，政府資料開放授權條款第 1 版） | 網站頁尾 |
| 議員選舉分析 | 中選會選舉資料庫；taiwan-atlas 村里界（MIT，源自內政部國土測繪中心開放資料，政府資料開放授權條款第 1 版） | 網站頁尾、`council/README.md` |
| 美國期中選舉地圖 | FiveThirtyEight、MIT Election Data + Science Lab 等歷屆結果；us-atlas 州界（ISC）；人口普查局 TIGER/Line 選區（公有領域）與 rgao/redistricting_tracker | 網站頁尾、`election-map/data/district-map-sources.json` |
| 臺北公車脈動 | 臺北市公共運輸處公車動態資料（政府資料開放授權條款第 1 版）；OpenFreeMap 底圖與 OpenStreetMap 資料；MapLibre GL JS（BSD-3-Clause） | 網站頁尾、`taipei-bus-pulse/README.md` |

字型使用 Google Fonts（SIL Open Font License），不需在頁面署名。新增第三方素材時，請把來源與授權補進上表與對應的說明位置。
