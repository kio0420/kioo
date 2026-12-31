# 憲法工坊

你是制憲者。選好條文、說服各派簽字，然後放手讓這個國家跑 40 年，看你的憲法是救了它，還是害了它。規格見 [SPEC.md](SPEC.md)。

目前做到 M0（六個欄位、四場危機的規則、研究與引擎）。**還沒有網頁。**

| 路徑 | 內容 |
|---|---|
| `docs/RULES.md` | 規則書：合憲判斷、制裁、四張危機卡（T01） |
| `docs/PLAYTEST-M0.md` | 兩部憲法、四場危機的推演與三個問題的答案（T04） |
| `docs/paper-exercise/playtest.py` | 推演用的驗算稿，不是正式程式 |
| `content/` | 行動目錄、基本規範、六個欄位共 18 個選項 |
| `research/` | 研究主張與資料授權，每筆附來源（T02） |
| `core/` | 規則引擎，固定種子，不讀檔（T05、T06） |
| `schema/`、`tools/`、`tests/` | 格式與檢查，沒填漏洞的條文過不了（T03） |

在 repo 根目錄執行：

```bash
node constitution-workshop/tools/validate.mjs
node --test constitution-workshop/tests/*.test.mjs
```

所有數字都是遊戲設定值，不能拿來證明哪一種制度比較好。
