# 歷史 what-if 推演（/ancient-world/whatif.html）

古典世界歷史地圖的附加頁面：選一個年份、國家和角色，在真實歷史的時間點做決定，由使用者自己設定的 AI 模型
推演後果和各方反應，一回合一回合進行。純靜態，沒有後端：網頁直接呼叫使用者設定的 OpenAI 相容 API
（預設是本機 LM Studio 的 `http://localhost:1234/v1`）。

```
public/ancient-world/
├── whatif.html      頁面（CSP 寫在 meta；connect-src 放寬到 http: https:，因為 AI 網址由使用者設定）
├── whatif.js        介面：設定一局、呼叫模型（串流）、顯示回合、存檔
├── whatif-core.js   純邏輯：參考資料、提示詞、回覆解析、SSE 解析、匯出（Node 可測）
└── whatif.css       樣式（顏色與按鈕沿用 app.css）
scripts/ancient-world-whatif.test.mjs   whatif-core.js 的單元測試（node --test）
```

政權與事件直接讀地圖的 `data/polities.json`、`data/events.json`（1500 年以後的 `data/polities-*.json` 在背景載入，用 `mergePolities` 併進來；網址帶 1500 年以後的年份時，等它載完才選國家），規則和地圖一樣（`start <= 年份 <= end`
且該年落在某一段有 `geometry` 的 `periods`）。地圖資料延伸到更多年份時，推演頁不用改：年份範圍、國家清單、
參考資料都從資料算出來。

## 本機試玩（LM Studio）

1. LM Studio 載入模型（例如 Qwen），Developer 分頁按 **Start Server**，並在伺服器設定打開 **Enable CORS**。
2. 在 repo 根目錄執行 `python3 -m http.server -d public 8000`，開 <http://localhost:8000/ancient-world/whatif.html>。
3. 右側「AI 模型設定」按「測試連線」，確認看得到模型（模型名稱留空會用伺服器上第一個非 embedding 的模型）。
4. 點一個範例（例如「白登之圍前夕」）或自己選年份、國家、角色，按「開始推演」。

線上版（GitHub Pages，https）也可以連本機的 LM Studio：Chrome 會詢問是否允許網站存取本機網路，按允許即可。
Safari 等瀏覽器會擋 https 網頁連 http 位址，這時用上面的本機方式開。模型在另一台電腦時，把 API 網址改成那台
電腦的位址，並在 LM Studio 打開 Serve on Local Network（這時也要用 http 開頁面）。

API 金鑰欄是給需要金鑰的服務用的，只存在瀏覽器的 localStorage，不會寫進 repo。

## 一回合怎麼進行

- **系統提示詞**（`buildSystemPrompt`）：這局的設定（年份與選填的月份、國家、角色、起始情境、寫實程度，以及
  `data/rulers*.json` 查到的這一年政體與元首，並提醒模型元首不一定是實際掌權的人）、參考資料
  （玩家國家的簡介、外框距離 8 度以內的鄰國最多 10 個、同年面積最大的其他大國 5 個、之前 80 年內的事件、
  之後 120 年內的事件），推演規則，以及固定的回覆格式。簡介裡關於地圖資料本身的句子（快照、Cliopatria、
  未查證…）會先拿掉。「之後的事件」標明是玩家不知道的、只供模型判斷沒有介入時的走向。
- **回覆格式**：`【年份】【經過】【各方反應】【局勢】【狀態】【選項】【摘要】`。`parseResponse` 也接受簡體標題、
  Markdown 標題和粗體；完全沒照格式時頁面顯示原文。`【年份】` 用 `parseYear` 解析（`-200`、`前200`、
  `西元前200年冬` 都可以），地圖跟著顯示該年份的真實疆域（只供對照）。
- **上下文長度**：最後幾回合（預設 3，可調）送全文，更早的回合只送【摘要】和玩家的決定（`buildMessages`）。
- **思考模型**：`<think>…</think>` 或串流裡的 `reasoning_content` 會顯示在可收合的「模型思考中」，不進紀錄，
  也不送回模型。勾選「關閉思考」會在玩家訊息後加 `/no_think`（Qwen3 系列有效）。思考用完每回合上限
  （`finish_reason: length`）而沒有內容時，會提示調高上限。
- **紀錄**：存在 localStorage（`aw-whatif-game`），重新整理後可以繼續；可以復原上一回合、重新產生、匯出 Markdown。

## 網址

`whatif.html?year=-200&polity=western_han` 開好年份並選好政權（id 不存在就忽略），可以再加 `&month=3`
（1～12）指定起始月份。地圖頁的彈出視窗有「以這一年的○○開始 what-if 推演」連結；逐月 beta 版的連結
會一起帶當時的月份。

角色欄空白時，預設扮演那一年（有月份就是那個月）在位的元首，例如 1995 年的日本是「明仁（天皇）」；
查不到元首的政權才預設「君主」。統治者資料用 `rulers.js` 在背景載入，載完會更新角色欄的提示和參考資料。

## 測試

- `node --test scripts/ancient-world-whatif.test.mjs`：年份解析、回覆解析、SSE 切塊、訊息組裝、用真實地圖資料
  算鄰國與提示詞。
- `scripts/smoke-sites.cjs`（CI）：在瀏覽器裡對假的 OpenAI 相容 API（`/mock-llm/v1`）玩兩回合，檢查選項、
  處境、復原、重新整理後繼續、模型輸出不會被當成 HTML。

## 還沒做的

- 推演裡的疆域變化不會畫在地圖上（地圖只顯示真實歷史）。
- 人物清單：角色是自由輸入，沒有「這一年有哪些人物」的資料。
- 一次只能有一局存檔。
