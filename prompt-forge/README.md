# PromptForge

純靜態的繪圖 Prompt 工作台（中英詞庫組裝、權重、互斥防呆、多模型語法）。規格見專案的 SPEC（T01–T06）。

規格 T01–T06 完成。網址 `kio0420.github.io/kioo/prompt-forge/`（由 `scripts/assemble-site.sh` 打包發布，noindex、不在網站首頁）。

```bash
npm ci --ignore-scripts
npm test        # Vitest
npm run build   # tsc + vite build，輸出 dist/（base: './'）
```

- `src/types/prompt.ts`：詞庫、模型、批次匯入、參考圖型別（SPEC §3）
- `src/engine/conflictEngine.ts`：互斥群組＋雙向 `conflictsWith`；點選時自動替換，回傳被換掉的詞條與上一步（復原用）
- `src/engine/weightFormatter.ts`：權重 0.5～1.8 步進 0.1 消除浮點誤差；A1111 括號、FLUX 副詞、MJ `::` 語法
- `src/engine/promptCompiler.ts`：Tag 流（分類順序或手動順序、去重、畫質詞位置）、自然語句模板（Oxford comma）、MJ 的 `--no` 與 `--ar`；不支援負向的模型只回空字串，不動勾選狀態
- `src/engine/randomizer.ts`：保留鎖定詞條、過濾衝突候選詞的抽卡，一次 3～5 組不重複變體；可給種子重現

- `src/engine/batchImporter.ts`：TXT（`[分類]` 區塊、`|` 或 Tab 分欄、註解）、RFC 4180 CSV／TSV、貼上 Excel 自動判斷、JSON 備份；中英表頭寬鬆對照、中文分類名正規化、重複偵測，`planImport` 決定略過或覆蓋
- `src/engine/xlsxReader.ts`：用 JSZip 讀 .xlsx 第一個工作表的儲存格文字，再走和 CSV 同一套表頭對照（不用 SheetJS）
- `src/engine/templateExporter.ts`：UTF-8 BOM 的 CSV 範本、TXT 範本、自訂詞庫匯出 CSV／JSON（CSV 儲存格開頭是 `= + - @` 時加單引號，避免 Excel 當公式執行，匯入時拿掉）

- `src/data/`：9 大分類、163 筆中英詞條（含互斥群組與單邊宣告的衝突）、4 組負向模組包、5 組模型設定、5 組風格範本；`index.ts` 轉成正式型別，內容由 `tests/dataIntegrity.test.ts` 檢查（零重複 ID、零無效分類、零斷鏈，範本內詞條不互斥）

- `src/engine/pngMetadataReader.ts`：讀 PNG 的 tEXt／zTXt／iTXt，取出 A1111 的 `parameters` 或 ComfyUI 的 `prompt`；非 PNG 或壞檔回傳 `undefined`，解壓超過 1 MB 的文字丟掉
- `src/services/imageStorage.ts`：IndexedDB（`promptforge_media_db` / `reference_images`）存參考圖 Blob；新增（只收 PNG／JPEG／WebP／GIF、20 MB 以內）、備註與標籤、綁定 Prompt 快照、排序、刪除、清空、容量統計。測試用 fake-indexeddb

- `src/store/usePromptStore.ts`：Zustand 狀態（已選詞、權重、鎖定、排序、模型、負向勾選、自訂詞庫），存進 localStorage（`promptforge_state_v1`）；互斥替換、清空、套用範本與變體都能單步復原
- `src/components/`：HeaderBar（模型、風格範本、批次抽卡）、VocabBrowser（分類、搜尋、只看自訂、快速新增、衝突提示點）、ActiveTokenBar（權重、鎖定、拖拽或按鈕排序、臨時詞）、OutputPanel（正負向輸出、複製、模型建議參數）、ToastBanner（替換提示與復原）、BatchVariantModal（一次 3～5 組）、BatchImportModal（拖放或選檔、貼上 Excel 表格、預覽統計、略過或覆蓋重複、範本下載、已匯入詞庫的啟用／匯出／刪除）、ReferenceImagePanel（拖放、選檔、Ctrl+V、主圖與格狀、放大、備註與標籤、綁定與還原 Prompt、PNG 參數；寬螢幕是右欄，窄螢幕是右側抽屜）

瀏覽器檢查（CI 的 smoke job 會跑）：`npm run build && node scripts/browser-check.mjs dist`（需要 playwright 與 Chromium）

`engine/` 不引入 React 或 DOM。
