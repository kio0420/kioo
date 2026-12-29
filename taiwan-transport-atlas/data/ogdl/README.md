# data/ogdl：政府資料開放授權資料

授權：政府資料開放授權條款第 1 版
提供機關：內政部國土測繪中心

## 檔案

| 檔案 | 狀態 | 說明 |
|---|---|---|
| `tra-stations.geojson` | 已產生 | 臺鐵車站，268 筆，WGS84（EPSG:4326） |
| `tra-lines.geojson` | 已產生 | 鐵路線，980 筆、約 1,628 公里，WGS84 |
| `hsr-lines.geojson` | 已產生 | 高鐵線，56 筆，WGS84 |
| `metro-topo.geojson` | 已產生 | 捷運與輕軌線（地形圖），181 筆，WGS84；用於 `metro-lines` 沒有的輕軌 |
| `metro-lines.geojson` | 已產生 | 捷運路線，413 筆，WGS84；不含輕軌 |
| `metro-stations.geojson` | 已產生 | 捷運車站出入口與站點，804 筆，WGS84 |
| `topo-tunnels.geojson` | 已產生 | 隧道（地形圖），800 筆，WGS84；補鐵路圖層在隧道的缺段，含公路隧道 |
| `roads.geojson` | 已產生 | 國道與 D16 收錄的省道中線，4,392 筆，WGS84；不含匝道，簡化到約 5 公尺 |
| `road-junctions.geojson` | 已產生 | 交流道位置（同名匝道範圍的中心），供切線段用 |
| 其他 `<線段 id>.geojson` | 已產生 | 由 `etl/cut_lines.py` 從上列檔案切出的線段。多數是 A 級，等級與依據見 `data/events/` |
| `basemap.geojson` | 已產生 | 網頁底圖：現代海岸線（本島，簡化到約 100 公尺）與 16 個現代地名，由 `etl/build_basemap.py` 產生 |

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

## 來源：公路 `roads.geojson`、`road-junctions.geojson`

- 資料集：[國道及省道(含快速公路以上等級)道路中線（73232）](https://data.gov.tw/dataset/73232)
- 下載網址：https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/03D452C9-B893-4C58-A872-A9D73B58F27F/resource/36B0295C-2568-47BB-941D-B80DC5FBDE1E/download
- 下載日期：2026-12-29；原檔內檔名：`ROAD_國省道(含快速公路)_1151110`（SHP，EPSG:3826）
- zip 的 sha256：`3ef1ce96d3fe1bfa75d343c4b5bc0ae3a47ccc14b7a969f8555be192436f29b9`
- 筆數：原檔 58,339 筆，採用 19,879 筆，依編號、別名、橋隧名合併成 4,392 筆
- 欄位：`num`（公路編號）、`num1`（共線的第二編號）、`alias`（公路別名）、`bridge`（橋梁或隧道名）

```bash
python3 -I taiwan-transport-atlas/etl/convert_road.py <zip 路徑> taiwan-transport-atlas/data/ogdl
```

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
- 南迴線與北迴線有缺段（多為隧道）。`cut_lines.py` 用隧道圖層補，南迴線中央山脈段再用 OSM 補。

```bash
python3 -I taiwan-transport-atlas/etl/convert_topo.py taiwan-transport-atlas/data/ogdl/tra-lines.geojson \
  115-1=<zip> 114-2=<zip> 114=<zip> 113=<zip> 112=<zip> 111-2=<zip> 110=<zip>
```

同一批 zip 也可以取出其他圖層（2026-12-28 重新下載，sha256 與上表相同）。`HSRrdL` 產生 `hsr-lines.geojson`，`MRTrdL` 產生 `metro-topo.geojson`，`TunnelL` 產生 `topo-tunnels.geojson`：

```bash
python3 -I taiwan-transport-atlas/etl/convert_topo.py 圖層=HSRrdL taiwan-transport-atlas/data/ogdl/hsr-lines.geojson 115-1=<zip> …（同上）
```

## 來源：捷運

| 輸出 | 資料集 | 原檔 | zip 的 sha256 |
|---|---|---|---|
| `metro-lines.geojson` | [捷運路線（73222）](https://data.gov.tw/dataset/73222) | `MRT_1151110`，413 筆 | `d73849c259b6aa63edfba40ae92f935c26753497354934e707dbbf5796a3980c` |
| `metro-stations.geojson` | [捷運車站（73233）](https://data.gov.tw/dataset/73233) | `MARK_捷運車站_1151110`，804 筆 | `2c899d452fe145bbe5dc3578c7b497b815c74211b4af0669e1f865b2365b6e68` |

下載日期 2026-12-28，原檔 EPSG:3826。用 `convert_ogdl.py` 的 `metro-lines`、`metro-stations` 模式轉換。

原定的資料集 73220「臺灣鐵路」下載到的是捷運檔，沒有採用。`convert_ogdl.py lines` 保留，等該資料集修正後可用。
