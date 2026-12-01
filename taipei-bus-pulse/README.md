# taipei-bus-pulse 臺北公車脈動

持續收集臺北市公車動態資料（GPS 位置、進出站事件、預估到站時間），建立可分析的歷史資料庫，並提供即時地圖。

> 狀態：設計完成，實作中。設計細節見 [docs/DESIGN.md](docs/DESIGN.md)。

## 能做什麼
- 每 20 秒收集一次全臺北市約 2,000 多台公車的即時狀態
- 推算每台車的實際到站時間、班距、站間速度
- 評估官方「預估到站時間」的準確度
- 即時地圖顯示公車位置

## 快速開始（實作完成後）
```bash
uv sync
uv run tbp sync-static     # 同步路線、站牌
uv run tbp collect         # 開始收集（Ctrl+C 結束）
uv run tbp serve           # 啟動 API 與地圖 http://localhost:8000
```

## 資料來源與授權
- 資料：臺北市政府公共運輸處公車動態資訊，依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用。
- 程式碼：MIT License。
