# 進度紀錄（PROGRESS）

## M0：一條線（完成）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T01 | 公式、單位與共用參數 | 完成 | `docs/RULES.md`、`docs/DECISIONS.md` |
| T02 | 三場戰役的運具、消耗、里程 | 完成 | `content/sources.json`、`docs/PARAMETERS.md`、`content/campaigns/*.json` |
| T03 | repo、CI、schema | 完成 | `.claude/agents/*.md`、`schemas/*.schema.json`、接入根目錄 `vite.config.ts` / `tsconfig.json` 與測試 |
| T04 | 補給核心 | 完成 | `core/types.ts`、`core/supply.ts`、`core/index.ts`、`tests/supply.test.ts`、`tests/purity.test.ts` |
| T05 | 車隊動畫與 M0 介面 | 完成 | `index.html`、`src/convoy-canvas.ts`、`src/curve-chart.ts`、`src/main.ts`、`src/style.css` |

## M1：三場戰役（完成）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T06 | 就地取得、中繼站、連鎖短缺 | 完成 | `core/simulation.ts`、`core/types.ts`、`docs/RULES.md` §5、`tests/simulation.test.ts` |
| T07 | 拿破崙戰役 | 完成 | `content/campaigns/1812-russia.json`（前進耗竭→莫斯科停留→撤退崩潰） |
| T08 | 北非與英帕爾 | 完成 | `content/campaigns/1941-north-africa.json`、`1944-imphal.json`；全程未改核心程式 |
| T09 | 三場共同檢驗 | 完成 | `tests/calibration.test.ts`、`docs/CALIBRATION.md`（同一套公式，誤差公開） |
| UI | M1 逐日戰役模擬介面 | 完成 | `src/sim-chart.ts`、`src/convoy-canvas.ts`（中繼站＋剩餘存糧條）、`src/main.ts` |

## M2：遊戲化與發布（完成）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T10 | 目標與關卡 | 完成 | `core/scenarios.ts`、`content/scenarios.json`（4 個作戰後勤困境關卡）、`src/main.ts` 關卡挑戰模式 |
| T11 | 隨機策略 5,000 次 | 完成 | `tests/fuzz-exploit.test.ts`、`docs/FUZZ_REPORT.md`（隨機通過率 0.16%–0.48%，零漏洞、零 NaN） |
| T12 | 說明頁 | 完成 | `src/guide-view.ts`（反後勤決定論、人命代價平實呈現、T09 公開誤差、12 筆來源表） |
| T13 | 單位、連結檢查 | 完成 | `tests/audit.test.ts`（SI 單位、HTTPS URL 唯一性與關卡引用檢查） |
