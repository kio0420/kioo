# PromptForge

純靜態的繪圖 Prompt 工作台（中英詞庫組裝、權重、互斥防呆、多模型語法）。規格見專案的 SPEC（T01–T06）。

目前進度：T01（專案骨架、型別、四個核心引擎與測試）。還沒有介面、不發布、不在網站首頁。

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

`engine/` 不引入 React 或 DOM。
