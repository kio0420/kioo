# 專案進度（PROGRESS.md）

> 狀態：**M0、M1、M2（T01–T14）全數完成並通過驗收**

## M0：基準模型（✅ 已完成 T01–T06）

| 編號 | 任務 | 負責 | 狀態 | 產出與驗收 |
|---|---|---|---|---|
| T01 | 勝敗、歸屬、比較的統計規則 | Neon（主代理） | ✅ 完成 | `docs/RULES.md`（4 大規則、5 場真實戰役範例、3 戰全勝虛構將領對照） |
| T02 | 資料授權與欄位盤點 | Flash（`researcher`） | ✅ 完成 | `docs/DATA_AUDIT.md`（CDB13 CC0 1.0、660 場實測、偏差與缺值盤點） |
| T03 | repo、CI、文件骨架、資料下載 | Flash Lite（`clerk`） | ✅ 完成 | `scripts/download_data.sh`、`data/checksums.sha256`、`.github/workflows/ci.yml` |
| T04 | 清理 CDB90 與將領消歧 | Flash（`builder`） | ✅ 完成 | `src/clean_cdb90.py`、`data/processed/*`（5 passed） |
| T05 | 期望勝率模型與校準圖 | Flash（`builder`） | ✅ 完成 | `src/train_model.py`、`data/model/*`、`docs/figures/calibration.png`（4 passed） |
| T06 | 審查模型 | Neon（主代理） | ✅ 完成 | `docs/MODEL_REVIEW.md`（誠實揭露 Full 未穩定勝過 Simple） |

## M1：30 份履歷（✅ 已完成 T07–T10）

| 編號 | 任務 | 負責 | 狀態 | 產出與驗收 |
|---|---|---|---|---|
| T07 | 選人標準與 30 人名單 | Neon（主代理）＋使用者確認 | ✅ 完成 | `docs/ROSTER.md`（全員已故、11 位非歐美戰區、10 位負分／敗將） |
| T08 | 30 份履歷資料與合併 | Flash（`researcher` 5 批）＋`clerk` 合併 | ✅ 完成 | `data/bios/Q*.json`、`src/merge_bios.py`、`data/site/commanders_bundle.json`（2 passed） |
| T09 | 審查爭議與罪行欄 | Neon（主代理） | ✅ 完成 | `docs/T09_AUDIT_REVIEW.md`（30/30 100% 核對，0 斷鏈，標準一致不淡化） |
| T10 | 人事卡、點圖、比較頁 | Flash（`builder`）＋Neon 接手 UI | ✅ 完成 | `web/`（Vite + React + TS，舊式人事卡、互動點圖、比較護欄） |

## M2：探索與發布（✅ 已完成 T11–T14）

| 編號 | 任務 | 負責 | 狀態 | 產出與驗收 |
|---|---|---|---|---|
| T11 | 假設滑桿 | Neon（主代理接手） | ✅ 完成 | `web/src/components/AssumptionSliders.tsx`、`recomputeCommanderWithAssumptions`（18 前端測試全過） |
| T12 | 穩健性測試與判讀 | Neon（主代理） | ✅ 完成 | `src/robustness.py`、`data/model/robustness.json`、`docs/ROBUSTNESS.md`、`tests/test_robustness.py` |
| T13 | 方法說明頁 | Neon（主代理） | ✅ 完成 | `web/src/components/MethodologyView.tsx`、`docs/METHODOLOGY.md` |
| T14 | 譯名、連結、錯字與品質總檢 | Neon（主代理） | ✅ 完成 | `src/audit_quality.py`（30 份履歷、26 份 UI／文件、22 份程式 0 問題） |
