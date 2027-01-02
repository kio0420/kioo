# 鐵路與帝國

1896 至 1914 年滿洲的鐵路、借款與路權策略遊戲。M0 紙上原型、M1 核心引擎、M2 滿洲戰區（完整地圖、電腦對手、1,000 局平衡測試）、M3 可玩的網頁已完成，網址 https://kio0420.github.io/kioo/rails-of-empire/（列在 kioo 首頁的模擬類，noindex）。

- 規格：SPEC.md
- 規則書：docs/RULES.md（v0.5）
- 引擎：core/（在 repo 根目錄跑 `node --test rails-of-empire/tests/*.test.ts`）
- 劇本：content/manchuria（44 節點、1896–1914，見 docs/MANCHURIA.md）、content/tutorial（12 節點教學）、content/war1903（戰爭推演）
- 電腦對手：ai/（規格 docs/AI.md）
- 網頁：web/（打包：`node rails-of-empire/tools/build-web.ts /tmp/roe-web`，再用任何靜態伺服器開那個資料夾；報紙範本與百科在 content/manchuria/）
- 批次對戰：`node rails-of-empire/sim/batch.ts 1000 2`（局數、推演深度），結果見 docs/BALANCE.md
- 推演紀錄：docs/PLAYTEST-M0.md
- 史實查證：docs/HISTORY.md、research/

遊戲數值不是史實統計。史實來源的授權見各來源；未來地圖資料若用 CShapes 2.0，須為非商業並相同方式分享（CC BY-NC-SA 4.0）。
