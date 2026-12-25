# 編制工坊

給你固定的人數，自己拼一個營或旅，再丟進 72 小時的情境，看它最先缺的是步兵、彈藥、油料，還是能做決定的參謀。

**遊戲等級，非實測。** 只用公開資料；組件數值是抽象的遊戲設計，不代表真實戰力，也不預測任何戰爭的勝負。

目前在 M0（營級核心），還沒有網頁，也沒有放上總覽頁。

| 路徑 | 內容 |
|---|---|
| `SPEC.md` | 設計書 |
| `docs/MODEL.md` | 能力評分方法、公式、schema 定稿（T01） |
| `docs/research/T02-battalions.md` | 四種營級編制的公開資料整理（T02） |
| `docs/paper-exercise/` | T01 紙上推演用的 Python 驗算程式（不是正式程式）：在這個資料夾執行 `python3 -I report.py p3.json` |
| `schema/` | JSON Schema（T03） |
| `content/` | 組件、編制、情境、來源、並排比較 |
| `core/formation.ts` | 編制計算：總人數、可下車步兵、指揮負擔、營旅比較檢查（T04） |
| `tools/validate.mjs` | CI 用的內容檢查 |
| `tests/` | 檢查程式本身的測試 |

在 repo 根目錄執行：

```bash
node formation-workshop/tools/validate.mjs
node --test formation-workshop/tests/*.test.mjs
node --test formation-workshop/tests/*.test.ts
npx tsc -p formation-workshop/tsconfig.json   # 需要先 npm ci
```
