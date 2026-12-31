# 1948 抉擇：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案。請在這個資料夾開 Claude Code，`.claude/agents/` 的三個子代理才會被讀到。

- 先讀 SPEC.md、docs/RULES.md、docs/DECISIONS.md、docs/PROGRESS.md。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 7 節派工。
- 一次只做一個里程碑，完成後停下來等 kioo 確認。
- 史實都要有 source_id；查不到就填 null，不可憑記憶補。
- 來源互相矛盾時全部保留，不取平均，也不只留一個。
- 不為歷史人物編造發言。
- 核心禁止系統時間與 Math.random，相同種子與決策必須得到相同結果。
- 介面與電腦邏輯不得讀取真實狀態，這要有測試。
- 不得指稱任何真實人物為間諜；只能寫「某來源主張」。
- 虛構戰報必須標明虛構，不可冒充史料。
- 兩岸對戰役的稱呼一律並列。
- 改史料後跑 `node china-1948/tools/validate.mjs` 和 `node --test china-1948/tests/*.test.mjs`（在 repo 根目錄）。
- 合併與上線都要等 kioo 說。
