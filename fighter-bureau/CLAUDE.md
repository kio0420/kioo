# 戰機設計局：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案（SPEC.md 建議獨立 repo，kioo 選擇放在這裡）。請在這個資料夾開 Claude Code，`.claude/agents/` 的三個子代理才會被讀到。

- 先讀 SPEC.md、docs/RULES.md、docs/DECISIONS.md、docs/PROGRESS.md。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 7 節派工。
- 一次只做一個里程碑，完成後停下來等 kioo 確認。
- 史實都要有 source_id；查不到就填 null，不可憑記憶補。
- 來源互相矛盾時全部保留，不取平均，也不只留一個。
- 不為歷史人物編造發言。
- 核心禁止系統時間與 Math.random，相同種子與決策必須得到相同結果。
- 內部一律用公制，變數名稱帶單位。
- 每筆性能都要有重量、高度、燃油與測試單位。
- 只處理 1936 至 1945 年的活塞戰機，不加入現代武器。
- 合併與上線都要等 kioo 說。
