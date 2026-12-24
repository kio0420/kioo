# 輕軌、機場捷運與 YouBike 資料來源（測試版與伽瑪版路線規劃）

這裡的檔案是 `scripts/build_transit_extra.py` 的輸入，產生兩個檔案，放在 `web-gamma/`：

- `web-gamma/rail-extra.json`：淡海輕軌（綠山線、藍海線）、安坑輕軌、桃園機場捷運（普通車、直達車），格式和 `mrt-trtc.json` 相同。測試版（2026-12-23 起）也發布這一份，給路線規劃和捷運站搜尋用
- `web-gamma/youbike-stations.json`：臺北市和新北市的 YouBike 2.0 站點（代號、名稱、座標、車柱數）。測試版（2026-12-23 起）也發布這一份，給路線規劃的「可騎 YouBike」用

```sh
python3 -I taipei-bus-pulse/scripts/build_transit_extra.py          # 重新產生
python3 -I taipei-bus-pulse/scripts/build_transit_extra.py --check  # 檢查提交的檔案是否最新（CI 會跑）
```

開發環境連不到這些開放資料網站，所以原始檔由 GitHub Actions 的 `tbp-transit-data.yml` 執行 `scripts/fetch_transit_extra.py` 下載後提交到這裡。`fetch-log.json` 記錄每次下載的網址、狀態和大小。

| 檔案 | 來源 | 授權 |
| --- | --- | --- |
| `youbike-tpe.json` | 臺北市政府交通局 YouBike 2.0 即時資料（`tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json`） | 政府資料開放授權條款第 1 版 |
| `youbike-ntpc.csv` | 新北市政府交通局 YouBike 2.0 站點資料（新北市資料開放平臺，資料集 `010e5b15-3823-4b20-b401-b1cf000550c5`） | 政府資料開放授權條款第 1 版 |
| `osm-rail-extra.json` | OpenStreetMap（Overpass API）：上述路線的車站名稱、站號（`ref`）、座標和路線站序 | ODbL，© OpenStreetMap 貢獻者 |

## 假設與估計

官方時刻表在交通部 TDX 平臺，但 TDX 需要會員金鑰（沒有金鑰會回「Valid API Key Required」）。註冊 TDX 是帳號擁有者自己的步驟；在 repo 加上 `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` 兩個 secrets 後，下載腳本會一起抓 TDX 資料，之後可以改用官方時刻表。在那之前，行車時間、班距和營運時間都是依營運公司公布的資訊估計，資料檔標示 `headways_estimated` 和 `times_estimated`，頁面結果會註明：

- **淡海輕軌**：綠山線 V01 紅樹林–V11 崁頂；藍海線 V01–V09 再到 V28 台北海洋大學、V27 沙崙、V26 淡水漁人碼頭（藍海線的實際營運區間可能不同，這是假設）。行車以時速 20 公里（含停站）、軌道長度以直線距離乘 1.15 計。兩線合計班距：平日 06:00–06:30 約 10.5 分、06:30–08:30 約 5 分、08:30–17:00 約 10.5 分、17:00–20:00 約 7.5 分、20:00–23:00 約 9 分、23:00 後約 13 分；假日 09:00 前約 13 分、之後約 9.5 分。每條線各取合計班距的兩倍。
- **安坑輕軌**：K01 雙城–K09 十四張，全天約 15 分一班；平日尖峰另有 K06–K09 區間車約 15 分一班。行車速度同淡海輕軌。
- **機場捷運**：普通車 A1 台北車站–A22 老街溪，全程約 82 分、約 15 分一班、06:08–23:38；直達車停 A1、A3、A8、A12、A13，全程約 37 分、約 15 分一班、05:30–23:00。直達車延駛到環北站的班次沒有納入。每站停靠 25 秒。
- **YouBike**：只收「營運中」的站點。騎乘以時速 12 公里、直線距離加三成估算，借車、還車各算 1 分鐘。臺北市站點在頁面上會讀即時車輛數（沒車的站不當起點、滿位的站不當終點）；新北市沒有可直接讀取的即時資料，只用站點位置。
- **還沒有納入**：三鶯線（OpenStreetMap 已有站點，之後可以用同樣方式加入）。

更新資料時，重新執行 `tbp-transit-data.yml`（或在分支上改動下載腳本觸發），再跑 `build_transit_extra.py` 並確認 `node --test taipei-bus-pulse/web-gamma/planner-transit-extra.test.mjs` 通過。
