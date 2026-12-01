# 測試樣本

從 `https://tcgbusfs.blob.core.windows.net/` 抓取的真實資料，只保留前幾筆。
格式與官方檔案相同：gzip + JSON `{"EssentialInfo": ..., "BusInfo": [...]}`。

| 資料夾 | 城市 | 來源路徑 | 抓取時間（臺北） | 編碼 |
|---|---|---|---|---|
| `tpe/` | 臺北市 | `blobbus/` | 2026-12-01 09:04 | UTF-8 **有 BOM** |
| `ntpc/` | 新北市 | `ntpcbus/` | 2026-12-01 10:23 | UTF-8 **無 BOM** |

兩邊的 `EssentialInfo.Location.name` 都寫「台北市」：城市只能由資料夾（抓取網址）決定。

| 檔案 | tpe 筆數 | ntpc 筆數 |
|---|---|---|
| GetBusData.sample.gz | 30 | 30 |
| GetBusEvent.sample.gz | 30 | 30 |
| GetEstimateTime.sample.gz | 50 | 50 |
| GetRoute.sample.gz | 5 | 8 |
| GetStop.sample.gz | 30 | 30 |
| GetPathDetail.sample.gz | — | 30 |

- `tpe/` 是原本的樣本，只是搬了資料夾，內容沒變。
- `ntpc/` 由 `scripts/make_fixtures.py` 產生（`uv run python scripts/make_fixtures.py`）；重新產生會換成當下的資料，相關測試的期望值可能要跟著調整。
- 因為只是節錄，不同檔案之間的 ID 不一定對得上。需要測 join、「同一 pathAttributeId 兩個業者」或「兩城市同 car_id」的情境，請在測試裡自己組資料。
- 不要修改這些檔案；需要新樣本就另外加檔案。
