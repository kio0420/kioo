# LocalSplit PDF

純前端、零後端的 PDF 切割工具。規格見專案的 SPEC（Milestone 1–4）。

目前進度：Milestone 1（`src/core/` 純 TypeScript 核心與測試，尚無介面）。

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
