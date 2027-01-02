# 組閣拼圖：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案。三個子代理（clerk、builder、researcher）用 repo 根目錄的 `.claude/agents/`。

- 先讀 SPEC.md、docs/RULES.md、docs/DECISIONS.md、docs/PROGRESS.md。docs/RULES.md 是唯一規則來源。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 10 節派工。
- 畫面與資料禁止使用「目前」「現在」，一律寫日期。
- 拒絕關係沒有來源與有效期間就不可加入。
- 法定席次、當選席次、在任人數是三個不同欄位。
- 對所有政黨使用相同的標準與用詞，不加評語。
- 不得出現真實政治人物的發言或肖像。`excerpt` 只供查核，不可上畫面。
- 改快照後，在 repo 根目錄跑 `node coalition-puzzle/tools/validate.mjs`、德國快照有改時跑 `node coalition-puzzle/tools/combos.ts de-2025 > coalition-puzzle/docs/COMBOS-DE-2025.md`、`node --test coalition-puzzle/tests/*.test.ts coalition-puzzle/tests/*.test.mjs`。
