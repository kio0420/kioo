# 編制工坊：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案。請在這個資料夾開 Claude Code，`.claude/agents/` 的三個子代理才會被讀到。

- 先讀 SPEC.md、docs/MODEL.md、docs/DECISIONS.md、docs/PROGRESS.md。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 10 節派工。
- 營與旅不可直接比較，程式必須擋下。
- 只使用公開來源。查不到員額就存 null，不可推估後當成事實。
- 員額為 null 的編制只展示、不模擬。虛構零件必須標 `basis: game`，id 以 `g-` 開頭。
- 可下車步兵一律用算的，不可存成欄位。
- 能力是 0 至 5 的抽象等級，代表每 100 人的能力，依 docs/MODEL.md 第 2 節評分，不得加入真實武器性能。
- 不得加入真實地點、部署或國家勝負。
- 每個編制都要有年份與可信度。
- 改資料後跑 `node formation-workshop/tools/validate.mjs` 和 `node --test formation-workshop/tests/*.test.mjs`（在 repo 根目錄）。
- 合併與上線都要等 kioo 說。
