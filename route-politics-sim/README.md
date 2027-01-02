# 路線政治模擬器

你有一筆預算、一張地圖和四年後的選舉。決定車站設在哪裡，然後看著自己的決定在二十年後變成政績或蚊子站。

成品不含 AI 或 LLM，結果由公式、規則與固定種子的亂數決定。完整設計見 [SPEC.md](SPEC.md)。

## 目前進度（M0）

| 任務 | 內容 | 狀態 |
|---|---|---|
| T01 | 模型定稿與紙上推演 | 草稿：[docs/MODEL.md](docs/MODEL.md)，等 kioo 確認 |
| T02 | 劇本 A（高鐵苗栗、彰化、雲林三站）資料與口徑 | [research/scenario-a.json](research/scenario-a.json)、[筆記](research/scenario-a-notes.md) |
| T03 | 劇本 B 候選路線的資料完整度 | [比較表](research/scenario-b-compare.md)、[資料](research/scenario-b-candidates.json) |
| T04 | 資料夾、CI、JSON Schema 驗證 | 完成 |

還沒有模擬程式，也還沒有網頁。

## 資料夾

| 路徑 | 內容 |
|---|---|
| `docs/` | 模型（MODEL.md）、進度（PROGRESS.md） |
| `research/` | 研究資料，每個數字都有來源、原文位置與口徑 |
| `content/` | 參數（params.json）與事件（events/），全部是 JSON |
| `schema/` | JSON Schema |
| `tools/validate.mjs` | 檢查 schema、來源對應、參數範圍、事件規則 |
| `tests/` | 檢查工具的測試 |

之後的里程碑會加上 `core/`（純 TypeScript 模擬核心）、`cli/` 和 `web/`。

## 檢查

在 repo 根目錄：

```sh
node route-politics-sim/tools/validate.mjs
node --test route-politics-sim/tests/*.test.mjs
```
