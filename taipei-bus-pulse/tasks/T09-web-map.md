# T09 即時地圖前端

**目標**：一個不用 build 的單頁地圖，顯示公車即時位置和路線預估到站。

**相依**：T08

**會動到的檔案**：`web/index.html`、`web/app.js`、`web/style.css`、`web/config.js`

## 規格
1. 純 HTML + ES modules，MapLibre GL JS 從 CDN 載入（固定版本號）。
2. 底圖：免費、可商用、免金鑰的 OSM 系 style，並標示出處。地圖初始中心 [121.54, 25.05]，zoom 12。
3. `config.js`：`API_BASE`，預設同源；部署到 GitHub Pages 時可以改成 API 網址。
4. 功能：
   - 每 20 秒抓 `/live/buses.geojson` 更新圖層（`setData`，不要重建圖層）。
   - 公車用箭頭 icon，依 `azimuth` 旋轉；`bus_status != 0` 用不同顏色。
   - 點公車 → popup：路線名稱、車牌、速度、資料時間（幾秒前）。
   - 左側面板：搜尋路線（`/routes`，前端模糊比對名稱）→ 選取後只顯示該路線的車，畫出去程 / 返程站點連線，列出各站預估到站（`/routes/{id}/eta`，每 20 秒更新）。
   - 右上角顯示：目前車輛數、資料更新時間、API 健康狀態。
5. 手機版可用（面板可收合）。
6. 頁尾：「資料來源：臺北市政府公共運輸處｜政府資料開放授權條款第 1 版」。
7. 介面文字用繁體中文。

## 驗收條件
- [ ] `uv run tbp serve` 後打開 http://localhost:8000 看得到公車移動（主代理手動驗證，需連網）
- [ ] 選路線後只顯示該路線，站點連線和 ETA 列表正確
- [ ] API 失敗時顯示錯誤提示，恢復後自動繼續更新
- [ ] 瀏覽器 console 沒有錯誤
- [ ] 窄螢幕（375px 寬）可以操作

## 不要做
- 不要引入 React / Vue / bundler。
