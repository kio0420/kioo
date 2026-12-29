# 架構與設計決策紀錄（`docs/DECISIONS.md`）

## ADR-001：允許二手權威著作轉引，以 `source_tier` 透明標示
- **背景**：部分戰役（如古寧頭 1949、八二三空戰 1958、諾門罕 1939）的原始戰報尚未完整數位化公開，若嚴格限制僅能線上直連一級掃描件，將大幅限縮戰役選擇。
- **決策**：優先採用 `primary` 一級原始檔案；無法線上取得原件時，允許引用權威史學著作轉引的當時紀錄，標記為 `secondary_quoted` 並強制記錄原件名稱與著作頁碼，於介面明確顯示徽章。

## ADR-002：跨專案共用 `source_id` 命名格式
- **背景**：未來將展開《中途島五分鐘》《古寧頭 56 小時》專案，需要能共用同一套史料編號而不撞號。
- **決策**：由本專案率先制定全局格式 `SRC-<BATTLE>-<GROUP>-<NNN>`（如 `SRC-MIDWAY-USN-001`、`SRC-GUNINGTOU-ROC-001`），取代局部流水號 `S021`。

## ADR-003：四層資料模型與中立 `topic` 命名
- **背景**：單一數值 `claim` 模型不足以支撐「左右原文短摘對齊」與「後來研究對照」，且 `topic: "own_aircraft_lost"` 會與 `subject` / `claimed_by` 語意打架。
- **決策**：拆分為 `sources`、`events`、`excerpts`、`claims`、`assessments`；`topic` 全面採用中立事件名，立場方向由 `subject === claimed_by` 推導。

## ADR-004：結構化 `scope` 與 `comparison_group_id` 雙重驗證
- **背景**：自由文字 `scope` 無法由 CI 與前端可靠判定「範圍是否相同」。
- **決策**：`scope` 改為含 `time_window_utc`、`qualifier`、`includes`、`excludes`、`note` 的結構化物件，並搭配 `comparison_group_id` 執行自動可比性檢查。

## ADR-005：前端與驗證技術選型
- **背景**：成品要求不含 AI/LLM、資料為 Git 內 JSON、純靜態網站。
- **決策**：採用 **Vite + TypeScript + Vanilla CSS** 建置靜態網站，搭配 **Node.js (Ajv / 自訂規則) CI 驗證腳本** 與 **Vitest** 單元測試。不引入重型 UI 框架或 Tailwind，維持檔案館紙本風格與極低維護成本。

## ADR-006：「膨脹規律」先做初版納入 M2
- **背景**：v1.0 僅收錄三場戰役，樣本不足以做跨國統計（且規格禁止跨戰役國家統計）。
- **決策**：將「膨脹規律」以初版形式納入 M2（T12），嚴格限定依**事件與數字類型**（如空戰擊落 vs 艦船沉沒、夜戰 vs 日戰）歸納三場案例，並明確標註樣本數限制。
