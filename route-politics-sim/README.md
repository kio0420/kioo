# 路線政治模擬器

你有一筆預算、一張地圖和四年後的選舉。決定車站設在哪裡，然後看著自己的決定在二十年後變成政績或蚊子站。

成品不含 AI 或 LLM，結果由公式、規則與固定種子的亂數決定。完整設計見 [SPEC.md](SPEC.md)。

## 目前進度（M0、M1、M2）

| 任務 | 內容 | 狀態 |
|---|---|---|
| T01 | 模型定稿與紙上推演 | 定稿 v0.2：[docs/MODEL.md](docs/MODEL.md) |
| T02 | 劇本 A（高鐵苗栗、彰化、雲林三站）資料與口徑 | [research/scenario-a.json](research/scenario-a.json)、[筆記](research/scenario-a-notes.md) |
| T03 | 劇本 B 候選路線的資料完整度 | [比較表](research/scenario-b-compare.md)、[資料](research/scenario-b-candidates.json) |
| T04 | 資料夾、CI、JSON Schema 驗證 | 完成 |
| T05–T07 | 運量、程序財務徵收、民意團體選舉 | `core/`，28 個測試 |
| T08 | 校準劇本 A | [docs/CALIBRATION.md](docs/CALIBRATION.md)，檢驗誤差約 50%，結算只顯示方向 |
| T09 | 文字版 | `cli/play.ts` |
| T10 | 地圖：劇本三縣與相鄰縣 129 個鄉鎮 | `content/map.json`，由 `tools/build-map.mjs` 產生 |
| T11 | 規劃桌與時間列 | `web/` |
| T12 | 會議室、報告櫃、結算，數字都能點開看算法 | `web/`、`core/explain.ts` |
| T13 | 20 個事件，6 個有來源，其餘標明虛構 | `content/events/` |
| T14 | 教學：只有彰化一站、12 回合 | `core/tutorial.ts` |
| T15 | 事件擴充到 80 個 | `content/events/` |
| T16 | 劇本 B：高雄紅橘線，資料、捷運運量模型、校準 | [docs/CALIBRATION-B.md](docs/CALIBRATION-B.md)，2011、2019 年檢驗誤差約 10% |
| T17、T18 | 五種機器策略各跑 1,000 局，沒有一種四面都最好 | [docs/BALANCE.md](docs/BALANCE.md) |
| T19 | 錯字、用語、連結檢查 | `tools/lint-text.mjs` |
| 劇本 B 網頁版 | 高雄地圖、施工期通勤時間 | `content/map-b.json`、`web/` |

網頁版還沒上線，也不在首頁。

## 玩

網頁版（在 repo 根目錄）：

```sh
npm --prefix route-politics-sim/web ci --ignore-scripts
npm --prefix route-politics-sim/web run dev
```

存檔只存種子與每回合的決定，存在瀏覽器，也可以匯出成 JSON。

文字版，在 repo 根目錄：

```sh
node route-politics-sim/cli/play.ts                  # 自己玩
node route-politics-sim/cli/play.ts --bot 討好地方    # 看機器策略玩：最低成本、最大運量、討好地方、拖延、隨機
node route-politics-sim/cli/play.ts --save a.json    # 結束時存檔；--load a.json 重播
node route-politics-sim/cli/play.ts --scenario b     # 劇本 B：高雄紅橘線（網頁版按「開新局（劇本 B）」）
```

## 資料夾

| 路徑 | 內容 |
|---|---|
| `docs/` | 模型（MODEL.md）、進度（PROGRESS.md） |
| `research/` | 研究資料，每個數字都有來源、原文位置與口徑 |
| `content/` | 參數（params.json）與事件（events/），全部是 JSON |
| `schema/` | JSON Schema |
| `tools/validate.mjs` | 檢查 schema、來源對應、參數範圍、事件規則 |
| `tests/` | 檢查工具的測試 |

| `core/` | 純 TypeScript 模擬核心，不碰畫面、時間與網路 |
| `cli/` | 文字版 |
| `tools/calibrate.ts` | 產生 docs/CALIBRATION.md |
| `tools/calibrate-b.ts` | 校準劇本 B，產生 docs/CALIBRATION-B.md |
| `tools/balance.ts` | 機器策略 1,000 局，產生 docs/BALANCE.md |
| `tools/lint-text.mjs` | 錯字、用語、連結檢查 |
| `tools/build-map.mjs` | 從選舉地圖的鄉鎮界線切出 `content/map.json` |
| `web/` | 網頁版（React + Vite），地圖用 SVG 畫，不用圖磚，離線可用 |

## 檢查

在 repo 根目錄：

```sh
node route-politics-sim/tools/validate.mjs
node --test route-politics-sim/tests/*.test.mjs
node --test route-politics-sim/tests/*.test.ts
node route-politics-sim/tools/calibrate.ts --check
node route-politics-sim/tools/calibrate-b.ts --check
node route-politics-sim/tools/balance.ts --check
node route-politics-sim/tools/lint-text.mjs
node route-politics-sim/tools/build-map.mjs --check
npm --prefix route-politics-sim/web test
```
