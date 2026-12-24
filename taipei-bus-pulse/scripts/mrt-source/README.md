# 臺北捷運資料來源（伽瑪版路線規劃）

這裡的 CSV 是 `scripts/build_mrt.py` 的輸入，產生 `web-gamma/mrt-trtc.json`：

```sh
python3 -I taipei-bus-pulse/scripts/build_mrt.py          # 重新產生
python3 -I taipei-bus-pulse/scripts/build_mrt.py --check  # 檢查提交的檔案是否最新（CI 會跑）
```

資料都是臺北大眾捷運股份有限公司在政府資料開放平臺公布的開放資料，依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)使用，不需要帳號或 API 金鑰：

| 檔案 | 資料集 | 內容 |
| --- | --- | --- |
| `s2s.csv` | [資料集 128420](https://data.gov.tw/dataset/128420) | 各營運模式（例如「南港展覽館-頂埔」）相鄰兩站的行駛秒數和停站秒數，資料日期 2026-08-30 |
| `exits.csv` | [資料集 128428](https://data.gov.tw/dataset/128428) | 各站出入口經緯度，車站位置用該站所有出入口的平均 |
| `headways.csv` | [資料集 131736](https://data.gov.tw/dataset/131736) | 各 RouteID 平日、假日各時段的班距（分鐘） |
| `transfers.csv` | [資料集 128417](https://data.gov.tw/dataset/128417) | 各轉乘站站內轉乘的步行分鐘數 |
| `ridership.json` | [資料集 128506](https://data.gov.tw/dataset/128506) | 最新一個月「每日分時各站 OD 流量」彙整成每站每小時平均進站、出站人次（平日、假日分開），由 `.github/workflows/tbp-mrt-ridership.yml` 執行 `scripts/fetch_mrt_ridership.py` 下載整理（原始檔一個月約 300 MB，不進 repo） |

伽瑪版的捷運站資訊卡另外讀 `web-gamma/mrt-stations.json`（各站出入口和是否為無障礙出入口、每小時人次），由 `scripts/build_mrt_station.py` 從 `exits.csv` 和 `ridership.json` 產生（`--check` 由 CI 檢查）。每月更新人次：在分支上手動執行 `tbp-mrt-ridership.yml`，它會把新的 `ridership.json` 和 `mrt-stations.json` 提交到那個分支，再開 PR。

檔案內容照原始 CSV 保留（欄位、順序都沒改）。開發環境連不到 data.taipei，這次是用網頁擷取工具下載後存檔，再逐項檢查：每個營運模式的站序首尾相接、重複的區間時間一致、119 個車站都有出入口座標、站間速度在合理範圍（時速 15 到 90 公里）、車站位置和另一份公開站點清單相差 400 公尺內（十四張站相差約 660 公尺，以官方出入口為準）。

## 假設

- **營運模式對應 RouteID**：班距檔只有 RouteID（例如 `R-2`），沒有起訖站名，對應關係寫在 `build_mrt.py` 的 `SERVICES`，依各 RouteID 的區間和營運時段判斷（例如 `R-3` 是新北投支線、`G-3` 是小碧潭支線）。
- **環狀線班距**：班距檔沒有環狀線，暫用全天 10 分鐘，資料檔標示 `headways_estimated`，頁面結果會註明是估計值。
- **營運時間**：首末班以起站 06:00 到 24:00 計（班距檔的 OperationTime），各站依行駛時間往後推。
- **站內轉乘**：轉乘檔有的站用公布時間；沒有的站，同一條線不同營運模式算 1 分鐘、不同線 3 分鐘。新埔和新埔民生兩站以轉乘通道相連，用轉乘檔的時間。
- **淡海輕軌、安坑輕軌、機場捷運**：不在這份資料，另見 `../transit-source/README.md`（`scripts/build_transit_extra.py` 產生 `web-gamma/rail-extra.json`）。

更新資料時，換掉這裡的 CSV、修改 `build_mrt.py` 的資料日期（`updated`）後重新產生，並確認 `node --test taipei-bus-pulse/web-gamma/planner-mrt.test.mjs` 通過。
