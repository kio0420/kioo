# 路線政治模擬器：工作規則

這個資料夾是 kio0420/kioo 裡的一個子專案。請在這個資料夾開 Claude Code，`.claude/agents/` 的三個子代理才會被讀到。

- 先讀 SPEC.md、docs/MODEL.md、docs/CALIBRATION.md、docs/PROGRESS.md。
- 你是總負責。標「Opus 必做」的自己做，其餘依 SPEC.md 第 11 節派工。
- 一次只做一個里程碑，完成後停下來等 kioo 確認。T01 的模型要 kioo 看懂並確認後，才開始寫模擬程式。
- core 禁止使用系統時間、Math.random、網路與畫面元件。相同種子與決策必須得到相同結果。
- 參數只能放在 content/params.json，每個都要標來源或「假設」。
- 研究資料查不到就填 null，不可憑記憶補；來源互相矛盾時全部保留。
- 運量口徑固定用交通部的日均進站人次，不混用進出合計。
- 不得出現真實政治人物姓名，只寫職務與利益團體。不寫黨名。
- 事件的每個選項都要有代價。沒有來源的事件標 fictional: true。
- 改變公式要提高模型版本並重跑校準。
- 改資料或內容後跑 `node route-politics-sim/tools/validate.mjs`、`node --test route-politics-sim/tests/*.test.mjs`、`node --test route-politics-sim/tests/*.test.ts`（在 repo 根目錄）。
- 改公式、參數或劇本後跑 `node route-politics-sim/tools/calibrate.ts --write`、`calibrate-b.ts --write`、`balance.ts --write` 重新產生 docs/CALIBRATION.md、CALIBRATION-B.md、BALANCE.md，CI 會檢查它們和程式一致。calibrate-b 也會把劇本 B 的校準值寫回 params.json。
- 劇本 B 自己的參數用 `b_` 開頭，劇本檔的 `params` 寫哪個參數改用哪個；捷運運量的參數用 `m_` 開頭。
- 網頁在 `web/`，直接引用上一層的 core 與 content，不複製。改網頁後跑 `npm --prefix route-politics-sim/web test` 與 `run build`。
- 網頁的算法說明放在 core/explain.ts。遊戲進行中不可顯示真實運量與真實經費，只在結算顯示。
- 地圖由 `node route-politics-sim/tools/build-map.mjs` 產生 content/map.json；改劇本的地區或車站後重跑。
- 合併與上線都要等 kioo 說。
