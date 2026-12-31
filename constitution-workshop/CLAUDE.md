# 憲法工坊：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案。請在這個資料夾開 Claude Code，`.claude/agents/` 的三個子代理才會被讀到。

- 先讀 SPEC.md、docs/RULES.md、docs/DECISIONS.md、docs/PROGRESS.md。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 11 節派工。
- docs/RULES.md 是唯一規則來源。
- 每個條文選項都要有好處、代價與漏洞。
- 驗屍報告的數字必須來自實際重跑，不可寫死。
- 不可寫成某種政體必勝或必敗。
- 民主品質、治理能力、憲法壽命分開顯示，不可合併成總分。
- 不收錄憲法譯文全文，只記條號、摘要與連結。
- 武力奪權只有機率與結果，不描述做法。
- 核心禁止系統時間與 Math.random。
- 改條文或研究資料後跑 `node constitution-workshop/tools/validate.mjs` 和 `node --test constitution-workshop/tests/*.test.mjs`（在 repo 根目錄）。
- 合併與上線都要等 kioo 說。
