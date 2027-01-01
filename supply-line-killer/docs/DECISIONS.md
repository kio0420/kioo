# 設計決策紀錄（DECISIONS）

## D01：專案位置與整合方式
- **決定**：建於 `kio0420/kioo/supply-line-killer/` 子資料夾，納入根目錄 Vite build、Vitest 測試與 GitHub Actions CI。
- **理由**：與同 repo 的 `battle-rashomon`、`government-sim` 保持一致的部署與測試流程，同時保留獨立 `SPEC.md`、`CLAUDE.md`、`docs/`、`schemas/`、`content/`、`core/` 結構。

## D02：核心自耗參數採用 `burnPerKmKg`（kg/km）
- **決定**：核心引擎統一以 `burnPerKmKg`（每公里自耗，單位 `kg/km`）計算往返自耗與極限距離。
- **理由**：馬車與挑夫是「每日消耗 ÷ 每日里程」，卡車是「每公里油耗」，兩者都能無損轉換為 `kg/km`，使核心引擎只維護一條公式、不出現運具或戰役分支。

## D03：超過極限距離時的質量守恆定義
- **決定**：當 $d \ge D_{\max}$ 時，`netDeliveryPerTripKg = 0`，`actualSelfBurnKg = payloadKg`，`theoreticalRoundTripBurnKg = 2 * d * b`。
- **理由**：同時保留「理論往返需求超過載重多少（診斷用）」與「實際帶出載重的守恆（`actualSelfBurnKg + netDeliveryPerTripKg === payloadKg`）」。

## D04：視覺設計參考
- **決定**：依 `design-md` skill 選用 `clickhouse.md` 作為視覺起點（深黑底 `#0a0a0a`、高對比白色排版、亮黃 `#faff69` 關鍵數值與狀態標示、細線 `#2a2a2a` 卡片分區），搭配繁體中文無襯線與等寬數字字型（`Noto Sans TC` + `IBM Plex Mono`）。
- **理由**：深色數據面板讓 Canvas 上雙色補給車隊（貨物 vs. 自耗）與極限距離警戒虛線的視覺對比最清晰，避免流於試算表。
