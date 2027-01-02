# 進度

## M0 紙上原型（2027-01-02）

| 任務 | 狀態 | 檔案 |
|---|---|---|
| T01 規則書 | v0.3（v0.1、v0.2 保留） | docs/RULES.md、docs/RULES-v0.1.md、docs/RULES-v0.2.md |
| T02 史實種子與軌距 | 完成：46 源、114 說法、13 處矛盾；4 項不到兩源；抽查 20 筆內容 0 錯，3 筆原文位置已改 | research/seeds.json、research/seeds-notes.md、research/SPOTCHECK.md、docs/HISTORY.md |
| T03 推演 | 三輪：v0.1 六回合（17 個漏洞 → v0.2）、v0.2 三方重玩六回合、1903 四回合戰爭（14 個新問題 → v0.3） | docs/PLAYTEST-M0.md、docs/PLAYTEST-M0-log.txt |

子代理：這個環境只能跑 Opus，.claude/agents/ 三個檔保留 SPEC 的 model 行。T02 由 researcher 角色的子代理做，抽查由另外兩個子代理做。

未驗證：v0.3 的和平時期 6 回合；過境貨流（F15）沒觸發過；保路運動、違約、贖回沒觸發過。

## M1 核心引擎（2027-01-02）

| 任務 | 狀態 | 檔案 |
|---|---|---|
| T04 CI、schema 驗證 | 完成：`tools/validate.ts` 驗兩個劇本；CI 的 test job 加一步 | core/schema.ts、content/、tsconfig.json |
| T05 路網與運力 | 完成：運力、換裝點、雙軌距、斷線、過境貨流、路段收入 | core/network.ts、tests/network.test.ts |
| T06 借款與財政 | 完成：所有錢都經過帳本；200 局隨機對局國庫都等於帳本加總 | core/finance.ts、tests/finance.test.ts |
| T07 路權、主權、民怨 | 完成：贖回分、主權門檻、保路運動門檻的邊界都有測試 | core/sovereignty.ts、tests/sovereignty.test.ts |
| T08 戰爭與和約 | 完成：300 局隨機對局沒有一場超過 4 回合 | core/war.ts、tests/war.test.ts |
| T09 整合與回合順序 | 完成：100 局隨機對局重播後雜湊相同 | core/game.ts、tests/game.test.ts |

隨機對局用 `tools/randomplay.ts`，只挑合法行動，不是電腦對手（電腦對手是 M2 的 T12、T13）。
還沒做：網頁、電腦對手、40 節點滿洲地圖（M2 的 T10）。

## M2 滿洲戰區（2027-01-02）

| 任務 | 狀態 | 檔案 |
|---|---|---|
| T10 節點與路段、里程 | 完成：44 個節點、50 條路段；41 段里程有來源，其餘是直線估計或遊戲假設並標明；21 個節點座標還沒核對來源 | content/manchuria/scenario.json、research/map-research.json、research/map-notes.md |
| T11 起始狀態與勝利條件 | 完成：從 1896 年中東鐵路合同與中俄密約之後開始；計分數值寫在劇本裡 | docs/MANCHURIA.md、tests/manchuria.test.ts |
| T12 電腦對手效用函數 | 完成：寫成規格 | docs/AI.md、ai/utility.ts |
| T13 電腦對手實作 | 完成：1,000 局裡最慢一回合見 docs/BALANCE.md；同一種子的電腦對局完全相同；不偷看對手國庫與祕密協議 | ai/bot.ts、tests/ai.test.ts |
| T14 1,000 局統計 | 完成 | sim/batch.ts、sim/results/m2-1000.json、docs/BALANCE.md |
| T15 平衡調整 | 完成：三方勝率都在 20% 至 45%；規則書改為 v0.5（H1–H6） | docs/RULES.md §13、docs/BALANCE.md §8 |

還沒做：網頁（M3）。平衡還有五個下一輪的問題，見 docs/BALANCE.md §9。

## M3 可玩的網頁（2027-01-02）

| 任務 | 狀態 | 檔案 |
|---|---|---|
| T16 地圖與操作 | 完成：SVG 地圖，經營者用顏色加「俄、日、清」字，軌距用線型分（實線、長虛線、短虛線、白點雙軌距），色弱也分得出；路段與節點可以用鍵盤選 | web/src/map.ts、web/src/app.ts |
| T17 帳本與還款表 | 完成：每筆收支列出原因；未來 10 回合還款表和引擎用同一個公式，測試比對過下一回合實際付款 | web/src/schedule.ts、tests/web.test.ts |
| T18 百科 | 完成：40 條（33 條史實、7 條遊戲設計）；史實條目每條都有來源，主張編號查得到；Opus 逐條對過來源與規則書，改了 8 處 | content/manchuria/encyclopedia.json、research/encyclopedia-sources.json |
| T19 報紙 | 完成：3 份虛構報紙（哈爾濱、東京、上海），每回合從引擎紀錄挑最多 4 則 | web/src/news.ts |
| T20 新聞範本 | 完成：50 則；Opus 抽查後改寫 11 則會在別的交戰組合下說錯話的範本，和約範本加上敗方條件 | content/manchuria/news.json |
| T21 存檔與教學 | 完成：存檔存呼叫紀錄，讀檔重播並比對雜湊；教學 8 步，玩家扮演俄國玩 6 回合 | web/src/save.ts、content/tutorial/tutorial.json |

打包：`node rails-of-empire/tools/build-web.ts [輸出資料夾]`，不用任何套件。CI 的 smoke job 用 Chromium 照教學玩到結算、開滿洲戰區後重新整理再繼續、檢查手機寬度，全程不能有對外請求（web/scripts/browser-check.mjs）。
2027-01-02 依 kioo 的指示上線並放進首頁：scripts/assemble-site.sh 打包到 dist/rails-of-empire/，首頁模擬類加一張卡（標 Beta）；網頁仍是 noindex。

在這台機器上沒辦法下載瀏覽器，畫面是用模擬的瀏覽器（jsdom）玩完教學與一整局滿洲戰區檢查的，沒有用眼睛看過；CI 的 Chromium 檢查會留截圖。
