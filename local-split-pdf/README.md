# LocalSplit PDF

純前端、零後端的 PDF 切割工具。規格見專案的 SPEC（Milestone 1–4）。

目前進度：Milestone 3（完整介面）。合併後網址為 `kio0420.github.io/kioo/local-split-pdf/`，未列在網站首頁、設為 noindex。

```bash
npm ci --ignore-scripts
npm test        # Vitest
npm run build   # tsc + vite build，輸出 dist/
```

- `src/types/pdf.ts`：資料模型與 Worker 通訊型別
- `src/core/naming.ts`：檔名清理與格式化
- `src/core/planner.ts`：等分、每 N 頁、自訂區間
- `src/core/pdfExecutor.ts`：用 pdf-lib 依區間產生子 PDF
- `src/core/sizeSplitter.ts`：按容量上限切割（倍增探測 + 二分搜尋，單頁超標獨立輸出）
- `src/core/zipPacker.ts`：JSZip 以 STORE 打包，中文檔名用 UTF-8
- `src/worker/split.worker.ts`、`runRequest.ts`：Worker 入口與工作內容，回報讀取、切割、打包進度
- `src/hooks/splitterClient.ts`：Worker 生命週期、取消（terminate 後重建）、Transferable 移交
- `src/hooks/usePdfSplitter.ts`、`urlBag.ts`：給介面用的 Hook，重新載入、重新切割、卸載時釋放 Blob URL

- `src/components/`：DropZone、ModeSelector、PlanPreview、ProgressBar、ResultList；`model.ts` 是預覽與格式化的純函式

瀏覽器檢查（CI 的 smoke job 會跑；含 220 頁、約 43 MB PDF 的等分 2、3 份與按 5、10 MB 切割，下載 ZIP 逐頁核對）：

```bash
LSP_CHECK=1 npm run build -- --outDir dist-check
node scripts/browser-check.mjs dist-check   # 需要 playwright 與 Chromium
```
