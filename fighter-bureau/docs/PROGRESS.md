# 進度

## M0：計算器（全部完成）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T01 | 公式、單位與簡化範圍 | 完成 | `docs/RULES.md`、`docs/DECISIONS.md` |
| T02 | 六種真實機型的原始資料 | 完成 | `research/historical-fighters.json` |
| T03 | repo、CI、schema | 完成 | `tsconfig.json`、`schema/*.schema.json`、`tools/validate.mjs`、`.github/workflows/ci.yml` |
| T04 | 重量與性能計算 | 完成 | `core/physics.ts`、`tests/performance.test.ts` |
| T05 | 用四種機型校準、兩種檢驗 | 完成 | `tools/calibrate.ts`、`docs/CALIBRATION.md` |

## M1：設計桌（全部完成，待 kioo 確認後進入 M2）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T06 | 三視圖與曲線 | 完成 | `index.html`、`web/main.ts`、`web/style.css`（參數化 SVG 三視圖、對手帶狀範圍極速曲線、重量螺旋雪球，已接入 `vite.config.ts`） |
| T07 | 增壓器與高度 | 完成 | `core/engines.ts`（單級單速／單級雙速／兩級雙速／渦輪增壓）、`core/physics.ts` 雙峰功率曲線 |
| T08 | 任務需求與檢驗 | 完成 | `core/missions.ts`（攔截／護航／前線支援三任務檢驗，不給總分只列不合格原因）、`tests/m1-missions.test.ts`（證明無單一設計三任務都第一） |
