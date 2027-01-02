# 憲法工坊

你是制憲者。選好條文、說服各派簽字，然後放手讓這個國家跑 40 年，看你的憲法是救了它，還是害了它。規格見 [SPEC.md](SPEC.md)。

目前做到 M4：14 個欄位、六部真實憲法、制憲會議、12 場危機、40 年播放、十二種收場、驗屍報告與兩部憲法對照。網頁在 `index.html`，本機用 `npm run dev` 開 `/constitution-workshop/`。

| 路徑 | 內容 |
|---|---|
| `docs/RULES.md` | 規則書：合憲判斷、制裁、制憲會議、12 張危機卡、40 年 |
| `docs/PLAYTEST-M0.md` | 兩部憲法、四場危機的推演與三個問題的答案（T04） |
| `docs/paper-exercise/playtest.py` | 推演用的驗算稿，不是正式程式 |
| `content/` | 行動目錄、基本規範、14 個欄位共 41 個選項、五派、國情、參數 |
| `research/` | 研究主張與資料授權，每筆附來源（T02） |
| `core/` | 規則引擎，固定種子，不讀檔。對外介面在 `api.ts` |
| `web/`、`index.html` | 編輯桌、權力圖、播放與驗屍報告 |
| `docs/BALANCE.md` | 10,000 部隨機憲法的平衡測試（T13） |
| `content/presets/` | 六部真實憲法，每欄有條號、連結、摘要、簡化了什麼（T14） |
| `docs/COMPARE.md` | 模型和研究不符的地方（T15） |
| `docs/SENSITIVITY.md` | 哪些數值會翻轉結論（T16） |
| `docs/REVIEW-T07.md` | M0 的極端組合審查 |
| `schema/`、`tools/`、`tests/` | 格式與檢查，沒填漏洞的條文過不了（T03） |

在 repo 根目錄執行：

```bash
node constitution-workshop/tools/validate.mjs
node constitution-workshop/tools/check-factions.mjs
node --test constitution-workshop/tests/*.test.* constitution-workshop/web/*.test.ts
```

所有數字都是遊戲設定值，不能拿來證明哪一種制度比較好。
