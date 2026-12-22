# 星語塔羅

純前端的繁體中文塔羅網站，不需要安裝或建置，直接用瀏覽器開啟 `index.html` 即可。

## 功能
- **每日一牌**（首頁下方的橫式小卡）：用「YYYY-MM-DD + 站台鹽值」雜湊出種子，再用 mulberry32 抽牌和正逆位，所以同一天結果固定。翻開後會記到 localStorage，「我的紀錄」也看得到。
- **塔羅占卜**：8 種牌陣（單張牌、是非題、時間之流、身心靈、二選一、五張十字、關係牌陣、凱爾特十字）。流程從提問開始：選問題類型（感情、事業、綜合），寫下問題或點一個範例，再依文字規則推薦牌陣（`js/recommend.js`，不連網；規則由上往下比對第一個符合的），隨時可以按「更換牌陣」從全部 8 種自己選，自己選過就不再自動更換，直到點範例或選「依問題推薦」。推薦只影響下一次洗牌，不會清掉桌面上的結果。可以選是否包含逆位；是非題用逆位代表「否」，所以固定包含逆位。翻完牌後會顯示整體能量統計。抽牌是一段小儀式：先洗牌並提示默念問題（可以跳過動畫），再從展開成扇形的 22 張牌中親手選牌（也可以按「替我抽完」），選中的牌會飛到牌陣位置；翻牌可以用滑鼠或鍵盤（Tab 選牌、Enter／空白鍵翻開），解讀隨翻牌逐段出現。牌面朝下時頁面上不會有牌名或牌圖，翻開當下才填入。手機版的凱爾特十字改成左右滑動、一次看一張。系統設定「減少動態效果」時，洗牌、飛牌和金光動畫都會略過。
- **牌義圖鑑**：78 張牌的正逆位牌義、關鍵字，以及感情和事業解讀，可以篩選和搜尋。每張牌都有自己的網址（`#card/<id>`），例如 `index.html#card/major-13`。
- **我的紀錄**：每次占卜翻完牌後會自動存檔，可以寫筆記、刪除、匯出或匯入 JSON。無痕模式下沒辦法長期保存，會改存在記憶體並提醒使用者。
- **學習測驗**：有「看牌選關鍵字」、「看關鍵字猜牌」、混合和閃卡四種模式，用簡化的間隔重複安排出題，答錯的牌會比較常出現，並顯示正確率和學習進度。
- **分享結果圖片**：用 canvas 畫出牌陣和牌義。裝置支援 Web Share API 就直接分享，不支援就下載 PNG。
- **牌面圖片**：使用 1909 年 Pamela Colman Smith 繪製的萊德偉特原版（公有領域），來源與授權寫在 `img/cards/CREDITS.md`。找不到某張圖時，會自動改用 CSS 繪製的牌面。分享圖片時，如果網頁是用 `file://` 開啟，瀏覽器不允許把本機圖片畫進 canvas 後再匯出，所以會自動改用向量牌面；用網頁伺服器開啟時，分享圖才會帶有牌圖。
- **主題**：預設是深色夜空，可以切換淺色或跟隨系統，設定會記住，載入頁面時不會先閃一下其他主題。

## localStorage 鍵值
| 鍵 | 內容 |
|---|---|
| `tarot.readings` | 占卜紀錄陣列 `{id, time, spreadId, spreadName, question, topic, cards[{position, cardId, reversed}], note}` |
| `tarot.daily` | 每日一牌 `{ "YYYY-MM-DD": {cardId, reversed, revealedAt} }` |
| `tarot.quiz` | 測驗進度與每張牌的權重 |
| `tarot.theme` | `"light"` 或 `"system"`（沒有這個鍵就是預設的深色；舊版存的 `"dark"` 也當深色） |

## 檔案結構
```
index.html
css/style.css
css/quiz.css
css/cards.css                       牌圖樣式
img/cards/                          78 張牌圖與 CREDITS.md
img/deco/                           裝飾圖與 CREDITS.md
js/data/major.js                    大阿爾克那
js/data/minor-wands-cups.js         權杖、聖杯
js/data/minor-swords-pentacles.js   寶劍、錢幣
js/store.js                         localStorage 包裝（無痕模式不會出錯）
js/spreads.js                       牌陣定義（新增牌陣只要在這裡加一筆）
js/recommend.js                     牌陣推薦規則與範例問題（測試：scripts/tarot-recommend.test.mjs）
js/app.js                           介面、占卜（洗牌、扇形選牌、翻牌）、每日一牌、主題、牌義網址
js/journal.js                       我的紀錄
js/quiz.js                          學習測驗
js/share.js                         分享結果圖片
FEATURES.md                         延伸功能調研與後續建議
```
