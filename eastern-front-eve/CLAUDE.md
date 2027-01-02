# 東線戰前推演：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案。請在這個資料夾開 Claude Code，`.claude/agents/` 的三個子代理才會被讀到。

- 先讀 SPEC.md、docs/RULES.md、docs/DECISIONS.md、docs/PROGRESS.md。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 7 節派工。
- 一次只做一個里程碑，完成後停下來等 kioo 確認。
- 史實都要有 source_id；查不到就填 null，不可憑記憶補。
- 來源互相矛盾時全部保留，不取平均，也不只留一個。
- 不為歷史人物編造發言。
- 核心禁止系統時間與 Math.random，相同種子與決策必須得到相同結果。
- 敵方與德軍邏輯只能讀取 evidence，不得讀取真實部署，必須有測試保證。
- 對手的程式一律放在 `core/<劇本>/enemy*.ts`，只能匯入 `core/shared/` 與其他 `enemy*.ts`（有測試）。
- 證據的處理順序不得影響最後權重。
- 庫斯克的「取消攻勢」是正式選項，不是失敗；兵力數字要註明包含哪些部隊。
- 不得加入納粹標誌，也不加入任何現代資訊操弄內容。
- 改史料後跑 `node eastern-front-eve/tools/validate.mjs` 和 `node --test eastern-front-eve/tests/*.test.*`（在 repo 根目錄）。
- 合併與上線都要等 kioo 說。
