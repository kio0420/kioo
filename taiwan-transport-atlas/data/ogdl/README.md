# data/ogdl：政府資料開放授權資料

授權：政府資料開放授權條款第 1 版
提供機關：內政部國土測繪中心

## 檔案

| 檔案 | 狀態 | 說明 |
|---|---|---|
| `tra-stations.geojson` | 已產生 | 臺鐵車站，268 筆，WGS84（EPSG:4326） |
| `tra-lines.geojson` | **缺** | 臺鐵路線，尚未取得正確檔案，見下方「缺漏」 |

## 來源：臺鐵車站

- 資料集名稱：臺鐵車站
- 資料集編號：73226
- 資料集網頁：https://data.gov.tw/dataset/73226
- 下載網址：https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/50508007-F7C7-482B-9959-D178561A0945/resource/2ED44D5D-F4A4-4BC6-A15D-6BB696C60E5F/download
- 下載日期：2026-12-24
- 原檔內檔名：`MARK_臺鐵車站_1151110`（SHP，座標系統 EPSG:3826）
- 原 zip 的 sha256：`a41dc62827adea8275dd0ce3718de93a42678134a033784be9dddc5a71429ccf`
- 筆數：原檔 268 筆，輸出 268 筆（不刪除任何一筆，含 19 筆阿里山林業鐵路車站）

輸出欄位：`MARKID`、`MARKTYPE1`、`MARKTYPE2`、`MARKNAME1`、`MARKNAME2`、`UPD_YYYYMM`。
已去掉 `ADDRESS`、`TEL`、`EPSGCode`、`OBJECTID`。空值寫 `null`。

## 重新產生

先把上列下載網址存成 zip（例如存到暫存目錄），再於 repo 根目錄執行：

```bash
python3 -I taiwan-transport-atlas/etl/convert_ogdl.py stations <車站 zip 路徑> taiwan-transport-atlas/data/ogdl/tra-stations.geojson
```

執行需要 `etl/requirements.txt` 內的套件。同一份輸入重跑，輸出位元組相同。

## 缺漏：臺鐵路線 `tra-lines.geojson`

資料集 73220（臺鐵路線）的下載檔實際裝的是捷運資料（欄位 `MRTID`、`MRTSYS`，413 筆），與資料集 73222 是同一個檔。臺鐵路線所需的欄位 `RAILID`、`RAILNAME`、`RAILTYPE` 在目前取得的檔案中都不存在。因此路線檔尚未產生，待取得正確的臺鐵路線 SHP 後再補。
