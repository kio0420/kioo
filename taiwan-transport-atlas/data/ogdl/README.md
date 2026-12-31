# data/ogdl：政府資料開放授權資料

授權：政府資料開放授權條款第 1 版
提供機關：內政部國土測繪中心

## 檔案

| 檔案 | 狀態 | 說明 |
|---|---|---|
| `tra-stations.geojson` | 已產生 | 臺鐵車站，268 筆，WGS84（EPSG:4326） |
| `tra-lines.geojson` | 已產生 | 鐵路線，980 筆、約 1,628 公里，WGS84 |
| `hsr-lines.geojson` | 已產生 | 高鐵，56 筆，南港至左營，WGS84。來源與下方「鐵路線」相同的七份地形圖，圖層 `HSRrdL` |
| `metro-lines.geojson` | 已產生 | 捷運路線，413 筆，WGS84。含聯絡線、機廠線、貓空纜車與興建中的桃園綠線（`STATUS` 為 1），使用時要篩選；沒有淡海、安坑與高雄輕軌 |
| `metro-stations.geojson` | 已產生 | 捷運車站與出入口標記，804 筆，WGS84 |
| `tra-gaps.geojson` | 已產生 | 補足 `tra-lines.geojson` 的 193 筆：各年度圖的 `TunnelL`（隧道）圖層中的鐵路隧道，以及兩個新版漏畫鐵路的圖幅（95182SE、95174NW）的 108 年版。由 `etl/fill_gaps.py` 產生 |
| 其餘 `<線段 id>.geojson` | 已產生 | 由 `etl/cut_lines.py` 從 `tra-lines.geojson` 與 `tra-gaps.geojson` 切出，頂點都是官方圖資原值 |
| `basemap.geojson` | 已產生 | 網頁底圖：現代海岸線（本島，簡化到約 100 公尺）與 23 個現代地名，由 `etl/build_basemap.py` 產生 |

## 來源：海岸線

- [taiwan-atlas](https://github.com/dkaoster/taiwan-atlas) 2021.9.20 的 `nation-10t.json`（MIT），源自內政部國土測繪中心[直轄市、縣市界線（7442）](https://data.gov.tw/dataset/7442)
- 檔案 sha256：`29f3cafbb3f6f6aab2e15aef7bd71d11f7e9bab3da172f18d1bd23530fe4f902`
- 2026-12-28 直接向 7442 的下載點取檔時被拒（403），所以改用這個整理版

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

## 來源：鐵路線 `tra-lines.geojson`

- 資料：經建版地形圖數值資料檔（二萬五千分之一，SHP）的 `RailrdL` 圖層
- 資料集：[112–116 年（176020）](https://data.gov.tw/dataset/176020)、[107–111 年（176794）](https://data.gov.tw/dataset/176794)
- 下載：[國土測繪圖資服務雲](https://maps.nlsc.gov.tw/)「下載專區」，2026-12-24
- 地形圖每年只更新部分圖幅，所以由新到舊拼接，每個圖幅採用最新年度，共 271 個圖幅

| `edition` | 檔案 | zip 的 sha256 |
|---|---|---|
| `115-1` | 115年第1期經建版地形圖數值資料檔（比例尺二萬五千分之一） | `83b4679a36d109ab60d5da3b0bf8719625bd97fd14d83b858a94e761437ff972` |
| `114-2` | 114年第2期經建版地形圖數值資料檔（比例尺二萬五千分之一） | `da69898ddb69ecc3a2940127cb55ffc2a261e3caca79dc8a599643caa56a3dce` |
| `114` | 114年經建版地形圖數值資料檔（比例尺二萬五千分之一） | `0ade4f601aaa30998524ecfee1f831c8ef7c62b76329528d0f168fac4eeb42c0` |
| `113` | 113年經建版地形圖數值資料檔（比例尺二萬五千分之一） | `44cda68785a5bf81e995089d35ce7090d7206d360ac9814f42a85a9ad4d41969` |
| `112` | 112年經建版地形圖數值資料檔（比例尺二萬五千分之一） | `09b812ca51ba08604a84cab040fd2778c83cea9830f9dbffa006fe705cdeeba0` |
| `111-2` | 111年第2期經建版地形圖數值資料檔（比例尺二萬五千分之一） | `92a632dca855f73e97263d2111f8367d06cef10c27e671b899a856e6a4522a6f` |
| `110` | 110年經建版地形圖數值資料檔（比例尺二萬五千分之一） | `3c100fa478b315064fd07bec86861734cda22c3df73930cbad266a80f6aa9f9e` |

欄位：`name`（原 `rrn`，多數空白）、`exs`、`loc`、`rgc`、`topo_code`（原檔代碼）、`sheet`（圖幅）、`edition`（年度）。

注意：
- **保留原檔全部線段**，因此包含糖鐵、阿里山林鐵與少數輕軌；使用時要自行篩選。高鐵與捷運在別的圖層，不在此檔。
- 圖幅交界的線段會被切斷。
- 南迴線與北迴線有缺段（多為隧道），見 `docs/DATA_GAPS.md`。

```bash
python3 -I taiwan-transport-atlas/etl/convert_topo.py taiwan-transport-atlas/data/ogdl/tra-lines.geojson \
  115-1=<zip> 114-2=<zip> 114=<zip> 113=<zip> 112=<zip> 111-2=<zip> 110=<zip>
```

原定的資料集 73220「臺灣鐵路」下載到的是捷運檔，沒有採用。`convert_ogdl.py lines` 保留，等該資料集修正後可用。

高鐵用同一組檔案，加上 `--layer HSRrdL`：

```bash
python3 -I taiwan-transport-atlas/etl/convert_topo.py --layer HSRrdL taiwan-transport-atlas/data/ogdl/hsr-lines.geojson 115-1=<zip> …（同上）
python3 -I taiwan-transport-atlas/etl/fill_gaps.py taiwan-transport-atlas/data/ogdl/tra-gaps.geojson 115=<115-1 的 zip> 114-2=<zip> …（同上，115 年第 1 期寫成 115）
python3 -I taiwan-transport-atlas/etl/cut_lines.py taiwan-transport-atlas/data/ogdl
```

## 來源：捷運

| 檔案 | 資料集 | 原檔內檔名 | 下載日期 | zip 的 sha256 |
|---|---|---|---|---|
| `metro-lines.geojson` | [捷運（73222）](https://data.gov.tw/dataset/73222) | `MRT_1151110` | 2026-12-24 | `d73849c259b6aa63edfba40ae92f935c26753497354934e707dbbf5796a3980c` |
| `metro-stations.geojson` | [捷運車站（73233）](https://data.gov.tw/dataset/73233) | `MARK_捷運車站_1151110` | 2026-12-31 | `2c899d452fe145bbe5dc3578c7b497b815c74211b4af0669e1f865b2365b6e68` |

```bash
python3 -I taiwan-transport-atlas/etl/convert_ogdl.py metro <捷運 zip> taiwan-transport-atlas/data/ogdl/metro-lines.geojson
python3 -I taiwan-transport-atlas/etl/convert_ogdl.py metro-stations <捷運車站 zip> taiwan-transport-atlas/data/ogdl/metro-stations.geojson
```
