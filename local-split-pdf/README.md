# LocalSplit PDF

純前端、零後端的 PDF 切割工具。規格見專案的 SPEC（Milestone 1–4）。

目前進度：Milestone 2（核心、ZIP 打包、Web Worker 與 React Hook，尚無介面）。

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

瀏覽器檢查（CI 的 smoke job 會跑）：

```bash
LSP_CHECK=1 npm run build -- --outDir dist-check
node scripts/browser-check.mjs dist-check   # 需要 playwright 與 Chromium
```
