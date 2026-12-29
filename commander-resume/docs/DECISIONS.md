# 設計決策紀錄（DECISIONS.md）

## 2026-12-29（M0 / T01–T03）

### D01：平台與模型分工轉換（Claude Code → Antigravity / Gemini）
- **決定**：主代理（Neon）負責原本 Opus 必做任務與總驗收；`builder` 與 `researcher` 子代理使用 `flash`（對應 Sonnet）；`clerk` 子代理使用 `flash_lite`（對應 Haiku）。
- **理由**：符合使用者指令，同時維持「自動檢查抓不抓得到」的分工原則與成本控管。

### D02：先盤點（T02）後定規則（T01）
- **決定**：先由 `clerk` 下載固定 commit（`dc787be`）的 CDB13 並由 `researcher` 實測欄位與授權，再由主代理撰寫 `docs/RULES.md`。
- **效益**：提前發現 `battles.parent` 有 36 場子戰役、`commanders.uri` 有 48 筆已知誤連、年份上限實為 1982 年（非 1973 年），避免後續 ETL 踩雷。

### D03：「不分（Draw）」採 Fractional Logit（平手計 0.5）
- **決定**：保留原始 `wina ∈ {1, 0, -1}`，建模時映至 `{1.0, 0.5, 0.0}` 並採 Quasi-Binomial GLM（logit link）。
- **理由**：避免丟失 6.52%（43 場）平手戰役，同時維持與前端假設滑桿（純 JS `sigmoid(w·x)`）相容。

### D04：假設滑桿採「離線匯出係數＋前端純 JS 即時重算」
- **決定**：Python 離線輸出每場戰役特徵與基準模型係數 JSON，Vite 前端以純 JS 重算期望勝率與不確定區間。
- **理由**：兼顧「零後端、零 AI 服務」與「拖動滑桿即時伸縮」兩項 SPEC 需求。

### D05：授權狀態與 HCED 處置
- **決定**：CDB13 衍生資料確認為 **CC0 1.0 Universal**，可直接匯入使用；HCED（CC BY 4.0）因 `sage.figshare.com` 在本環境回傳 HTTP 403 暫無法下載，M0 先以 CDB13 建立基準模型，M1 前再視需要決定是否手動補入 HCED 或僅以公開二手資料補充非歐美履歷（不強行併入基準模型）。

### D06：T06 模型審查定案（誠實承認 Full 未穩定勝過 Simple）
- **實測**：5-fold OOF 上 Full 與 Simple（只看兵力比）Brier 幾乎打平（0.2146 vs 0.2148），Simple 校準斜率更佳（0.96 vs 0.75）；時間切分（>=1940）Simple 四項指標全勝。
- **決定**：在網站與方法說明中明確揭露此事；主介面仍保留 Full Model 係數以支援假設滑桿（T11），並提供切換 Simple Baseline 的對照功能。M1 選人（T07）須留意 CDB90 二戰師級交戰過密的顆粒度偏差。
