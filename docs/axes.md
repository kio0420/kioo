# 十二向度：政治光譜自省（開發說明）

一個純靜態的 12 軸政治傾向自我反思測驗（繁體中文，可切換英文原文），網址 https://kio0420.github.io/kioo/axes.html 。

題目與意識形態座標來自開源的 12axes 專案（politicaltests.github.io，MIT），其上游為 9axes 與 8values；詳見根目錄的 `LICENSE`、`NOTICE` 與網站的「授權與來源」頁。

> 這是自我反思工具，不是經過驗證的心理測量工具。題目由英文翻譯，原始脈絡為美國政治；快速版與迷你版的結果波動較大。

## 名稱由來

「十二向度」是把政治觀點拆成 12 個向度（軸），分屬四大類：政府體制（3 軸）、外交與軍事（2 軸）、經濟（3 軸）、社會與文化（4 軸），每個向度有兩端。「政治光譜自省」是指反思自己在各光譜上大致落在哪裡，而不是替人貼標籤或做診斷。網站的 `axes.html` 與 `method.html` 也有同樣的說明。

## 頁面

| 檔案 | 內容 |
|---|---|
| `axes.html` | 測驗首頁：介紹、選擇版本、繼續或刪除未完成的作答 |
| `quiz.html?mode=full\|quick\|mini` | 作答 |
| `result.html?m=…&r=…` | 結果；網址本身就包含 12 軸分數，可直接分享 |
| `method.html` | 計分方法與限制 |
| `credits.html` | 授權與來源 |

根目錄的 `index.html` 是整個站台的總覽，不屬於這個測驗。各頁路徑維持不變，既有的分享結果連結仍可使用。

## 程式結構

| 路徑 | 內容 |
|---|---|
| `src/engine/` | 純函式（抽題、鏡像、計分、標籤、類型、RMS 配對、網址編碼），不碰 DOM |
| `src/ui/`、`src/pages/` | 頁面與元件，只呼叫 engine |
| `src/ui/storage.ts` | localStorage 存取；未完成的作答會驗證格式，7 天沒有繼續就刪除 |
| `data/` | `questions.json`（288 題）、`axes.json`、`ideologies.json`（38 種）、`figures.json`（人物估計值） |
| `data/i18n/zh-TW/` | 翻譯原始檔；修改後執行 `node scripts/merge-translations.mjs` 合併 |
| `scripts/extract-12axes.mjs` | 從上游原始檔重新產生資料 |
| `scripts/validate-data.mjs` | 資料完整性檢查（也檢查資料字串不含 `<`、`>`） |
| `docs/data-contract.md` | 資料格式 |

建置時，`vite.config.ts` 會在每個頁面加上 Content-Security-Policy 與 referrer 的 meta 標籤（開發伺服器不加）。

## 設計決定

- **等級組合**（`src/engine/config.ts` 的 `MODE_CONFIG`，可調）：快速版用等級 2、3、4、6、8（沿用原版 12axes 快速版的抽題索引 1、2、3、5、7）；迷你版用 2、4、6（快速版的子集，同一端強烈＋溫和題、另一端中等題）。鏡像把等級 l 換成 9−l，每次剛好 6 軸（一半）鏡像。
- **外交座標**：原版把意識形態的 `dipl` 跟貿易軸比較；本站依規格改為跟「國際主義 vs 民族主義」比較。
- **完整版計分**：原版完整版未正規化（50 + 總和），本站一律使用 50 + 50 × 總和 ÷ (2 × 題數)。
- **分數精度**：各軸分數四捨五入到 0.1，與結果網址的精度一致，確保分享網址能還原出完全相同的標籤、類型、結果句與配對。
- **軸方向**：依題目內容判定（上游 CHEATSHEET 對部分軸的端點順序與題目相反，未採用）。
