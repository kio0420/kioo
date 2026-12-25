# 進度

## M0：營級核心

| 任務 | 狀態 | 說明 |
|---|---|---|
| T01 能力定義、公式、等級標準與資料結構 | 完成（2026-12-25 kioo 確認） | docs/MODEL.md；兩人評分 85/90 相同、其餘差一級 |
| T02 四種營級編制的公開資料 | 初稿完成 | docs/research/T02-battalions.md；抽查 10 個來源，內容都對得上。人數多為 null；ATP 7-100.3 圖 2-10 至 2-12 未讀到 |
| T03 repo 與 CI、schema 檔 | 完成（PR #196，2026-12-25 合併） | schema/、tools/、tests/；CI 在 .github/workflows/ci.yml 的 static job |
| T04 編制計算 | 完成，待合併 | core/formation.ts；tests/formation.test.ts 17 個測試（範圍值、null、缺員、層級）；CI 在 test job |
| T05 72 小時模擬 | 未開始 | 注意 MODEL.md 8.2 第 3 點：彈藥共用存量的分配順序 |
| T06 兩個情境 | 未開始 | 城鎮固守草案在 content/scenarios/city-hold.json |
| T07 審查連鎖效果 | 未開始 | |

## 待決定（T02 留下的）

- BTG 要不要依兩種來源做兩個版本（Finabel 與 RUSI 的組成寫法不同）。
- 各編制 `year` 用資料年份還是改制年份。
- 美軍 CAB 的前進支援連（旅支援營配屬）算不算進營。
- 國軍聯兵營調整版（反裝甲排移為旅直屬）目前只有媒體報導，建議 `planned`、`low`。
