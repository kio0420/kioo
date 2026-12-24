# 燃燒書庫

等著開工的專案設計書，一個專案一本書。網址：<https://kio0420.github.io/kioo/library/>

- 點封面：翻開讀全文，可複製「第一則指令」。網址 `#<id>` 直接打開那本書。
- 選一本：下載 `<id>-SPEC.md`。選多本：下載 `kioo-library.zip`，每本放在 `<id>/SPEC.md`。
- 純靜態，不需要建置；ZIP 在瀏覽器裡產生，不會記錄或上傳任何資料。

## 新增一本書

1. 設計書全文存成 `books/<id>.md`（`id` 用小寫英文、數字與連字號）。
2. 畫一張 200×290 的封面 `covers/<id>.svg`，不用寫書名，書名由網頁疊上去。
3. 在 `books.json` 加一筆：

| 欄位 | 內容 |
|---|---|
| `id`、`title`、`genre`、`line` | 代號、書名、類型、一句話說明 |
| `cover` | 封面上的書名，一個字串一行，接起來要等於 `title` |
| `style` | `top`：書名橫排在上方；`side`：書名直排在右側 |
| `text` | 封面書名的顏色 |
| `tone`、`on` | 翻開後側欄的底色與字色 |
| `tasks`、`milestones` | 任務數與里程碑數，要和設計書一致 |

4. 執行 `node --test scripts/library.test.mjs` 檢查。

網頁的 Markdown 只支援標題（三級）、段落、清單、表格、引言、程式碼區塊、粗體、行內程式碼與 http(s) 連結。
