# 站牌快照種子

`build_pages.py --stop-snapshots` 在部署時為每個城市產生 `stops-<CITY>.json`（地圖在即時 GetStop 檔壞掉時改用的站牌快照）。來源依序是：

1. 即時的 GetStop 檔；
2. 網站上目前已發布的快照（來源壞掉時不會蓋掉好的那份）；
3. 這個資料夾裡的種子（只在前兩者都不能用時才用）。

種子取自 2026-12-01 的官方 GetStop（臺北 11:01、新北 10:46 版，臺北市公共運輸處，政府資料開放授權條款第 1 版），格式是 `{"update_time": ..., "stops": [[id, route_id, go_back, seq_no, name_zh, lon, lat], ...]}` 再 gzip。
2026-12-03 10:01 起臺北的 GetStop 曾被官方換成錯誤頁面，這份種子讓第一次部署也有可用的快照。一般不需要更新。
