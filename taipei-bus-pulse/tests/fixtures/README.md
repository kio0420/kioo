# 測試樣本

2026-12-01 09:04（臺北時間）從 `https://tcgbusfs.blob.core.windows.net/blobbus/` 抓取的真實資料，只保留前幾筆。
格式與官方檔案相同：gzip + UTF-8 with BOM + `{"EssentialInfo": ..., "BusInfo": [...]}`。

| 檔案 | 筆數 |
|---|---|
| GetBusData.sample.gz | 30 |
| GetBusEvent.sample.gz | 30 |
| GetEstimateTime.sample.gz | 50 |
| GetRoute.sample.gz | 5 |
| GetStop.sample.gz | 30 |

注意：因為只是節錄，不同檔案之間的 ID 不一定對得上。需要測 join 的情境請在測試裡自己組合成資料。
不要修改這些檔案。
