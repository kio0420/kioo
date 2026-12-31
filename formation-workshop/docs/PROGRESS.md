# 進度

## M0：營級核心

| 任務 | 狀態 | 說明 |
|---|---|---|
| T01 能力定義、公式、等級標準與資料結構 | 完成（2026-12-25 kioo 確認） | docs/MODEL.md；兩人評分 85/90 相同、其餘差一級 |
| T02 四種營級編制的公開資料 | 初稿完成 | docs/research/T02-battalions.md；抽查 10 個來源，內容都對得上。人數多為 null；ATP 7-100.3 圖 2-10 至 2-12 未讀到 |
| T03 repo 與 CI、schema 檔 | 完成（PR #196，2026-12-25 合併） | schema/、tools/、tests/；CI 在 .github/workflows/ci.yml 的 static job |
| T04 編制計算 | 完成 | core/formation.ts；tests/formation.test.ts 17 個測試（範圍值、null、缺員、層級）；CI 在 test job |
| T05 72 小時模擬 | 完成 | core/sim.ts；tests/sim.test.ts 10 個測試（固定種子、範圍值、借用、exposure 優先分配、與 MODEL.md 7.2 吻合） |
| T06 兩個情境 | 完成 | content/scenarios/city-hold.json（final）與 long-march.json（final，長距離機動）；通過 validate.mjs 與地名檢查 |
| T07 審查連鎖效果 | 完成 | docs/REVIEW-T07.md 與 tests/sim.test.ts；全戰車、全步兵、什麼都帶在雙情境皆各有明顯弱點 |

## M1：拼裝桌

| 任務 | 狀態 | 說明 |
|---|---|---|
| T08 拼裝介面 | 完成 | index.html、web/main.ts、web/style.css；按鈕步進器與鍵盤可用，不依賴拖曳，含 9 能力雷達圖與即時警告 |
| T09 短缺時間軸與第一張骨牌 | 完成 | 9 條 × 72 小時熱圖、點選檢視任意小時詳情、第一張骨牌原因句與 core/sim.ts 一致 |
| T10 並排比較與分享網址 | 完成 | core/share.ts、tests/share.test.ts；最多 3 個同層級編制同種子並排，混用旅級擋下；網址只存零件代號與數量 |
| T11 其餘四個情境 | 完成 | river-crossing、drone-swarm、no-resupply-72h、mission-shift 全數通過 validate.mjs（共 6 情境） |

## M2：平衡與發布

| 任務 | 狀態 | 說明 |
|---|---|---|
| T12 隨機產生 5,000 個編制跑全部情境 | 完成 | tools/bench.ts（30,000 場模擬，0 異常）；分布表見 docs/BALANCE-M2.md |
| T13 平衡調整 | 完成 | 強化 drone-swarm、river-crossing、no-resupply-72h 主考題權重；六情境全進前 10% 由 23 組降為 0 組 |
| T14 編制設計理由 | 完成 | content/sources.json（13 筆公開來源）、web/real-formations.ts 與「真實編制與設計理由」分頁；員額未公開者僅展示不模擬 |
| T15 敏感度分析 | 完成 | tools/bench.ts 與 docs/BALANCE-M2.md；列出會翻轉結論的 kPair 與 theta |
| T16 用語、連結、無障礙檢查 | 完成 | 鍵盤 tablist／stepper／aria-label、CSP 相容、validate.mjs 與全站 npm run build 通過 |

## 待決定（T02 留下的）

- BTG 要不要依兩種來源做兩個版本（Finabel 與 RUSI 的組成寫法不同）。
- 各編制 `year` 用資料年份還是改制年份。
- 美軍 CAB 的前進支援連（旅支援營配屬）算不算進營。
- 國軍聯兵營調整版（反裝甲排移為旅直屬）目前只有媒體報導，建議 `planned`、`low`。
