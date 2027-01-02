# 路線政治模擬器

你有一筆預算、一張地圖和四年後的選舉。決定車站設在哪裡，然後看著自己的決定在二十年後變成政績或蚊子站。

成品不含 AI 或 LLM，結果由公式、規則與固定種子的亂數決定。完整設計見 [SPEC.md](SPEC.md)。

## 目前進度（M0）

| 任務 | 內容 | 狀態 |
|---|---|---|
| T01 | 模型定稿與紙上推演 | 定稿 v0.2：[docs/MODEL.md](docs/MODEL.md) |
| T02 | 劇本 A（高鐵苗栗、彰化、雲林三站）資料與口徑 | [research/scenario-a.json](research/scenario-a.json)、[筆記](research/scenario-a-notes.md) |
| T03 | 劇本 B 候選路線的資料完整度 | [比較表](research/scenario-b-compare.md)、[資料](research/scenario-b-candidates.json) |
| T04 | 資料夾、CI、JSON Schema 驗證 | 完成 |
| T05–T07 | 運量、程序財務徵收、民意團體選舉 | `core/`，28 個測試 |
| T08 | 校準劇本 A | [docs/CALIBRATION.md](docs/CALIBRATION.md)，檢驗誤差約 50%，結算只顯示方向 |
| T09 | 文字版 | `cli/play.ts` |

還沒有網頁。

## 玩

在 repo 根目錄：

```sh
node route-politics-sim/cli/play.ts                  # 自己玩
node route-politics-sim/cli/play.ts --bot 討好地方    # 看機器策略玩：最低成本、最大運量、討好地方、拖延、隨機
node route-politics-sim/cli/play.ts --save a.json    # 結束時存檔；--load a.json 重播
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

之後的里程碑會加上 `web/`。

## 檢查

在 repo 根目錄：

```sh
node route-politics-sim/tools/validate.mjs
node --test route-politics-sim/tests/*.test.mjs
node --test route-politics-sim/tests/*.test.ts
node route-politics-sim/tools/calibrate.ts --check
```
