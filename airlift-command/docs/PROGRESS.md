# 進度

## M0：共用核心與駝峰單趟（全部完成）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T01 | 定稿共用單位、飛機 schema、駝峰飛行公式 | 完成 | `docs/MODEL.md`、`docs/CALIBRATION.md` |
| T02 | 四種史實機性能資料與雙戰役基礎史料 | 完成 | `research/aircraft-ww2.json`、`research/campaigns-baseline.json` |
| T03 | repo、CI、schema 與共用模組骨架 | 完成 | `tsconfig.json`、`schema/*.schema.json`、`tools/validate.mjs`、`core/shared/` |
| T04 | 駝峰三條航線地形剖面 | 完成 | `tools/build-hump-routes.mjs`、`content/hump-routes.json`、`docs/TERRAIN.md` |
| T05 | 駝峰分段飛行與單發失效計算 | 完成 | `core/hump/flight.ts`（含 T06 審查載重油耗與重度結冰升限修正）、`tests/hump-flight.test.ts` |
| T06 | 駝峰剖面圖與載重滑桿＋物理合理性審查 | 完成 | `index.html`、`web/`、`docs/REVIEW-T06.md` |

## M1：共用排班引擎與駝峰月度指揮（全部完成，待 kioo 確認後進入 M2）

| 編號 | 任務 | 狀態 | 產出 |
|---|---|---|---|
| T07 | 共用天氣產生器（連續性與季節差異） | 完成 | `core/shared/weather.ts`（Markov 連續天氣與季節分布）、`tests/m1-shared-ops.test.ts` |
| T08 | 共用疲勞、維修與事故風險模型 | 完成 | `core/shared/operations.ts`（可用機守恆、維修積欠延遲爆發、無免費噸數）、`tests/m1-shared-ops.test.ts` |
| T09 | 駝峰各時期機隊與基地資料 | 完成 | `content/hump-periods.json`（1943/7、1944/7 校準；1943/12、1945/7 檢驗，明確列出假設） |
| T10 | 駝峰校準與檢驗 | 完成 | `core/hump/campaign.ts`、`tools/calibrate-hump.ts`、`docs/CALIBRATION.md`（四期誤差 −9.6% 至 +5.3%，檢驗後未調參） |
| T11 | 駝峰月度指揮畫面 | 完成 | `index.html`、`web/main.ts`（新增「月度指揮」分頁、31 日趨勢圖、四項並列結算與平實逐日紀錄） |
