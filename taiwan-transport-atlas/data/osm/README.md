# data/osm：OpenStreetMap 資料

授權：[Open Database License（ODbL）](https://opendatacommons.org/licenses/odbl/)
姓名標示：© OpenStreetMap 貢獻者

本資料夾的檔案都屬 ODbL，**不可**搬到 `data/ogdl` 或 `data/traced`。由這裡切出的線段混有政府資料的座標，整個檔案一律以 ODbL 釋出。等級只能是 B 或 C。

## 原始檔

| 檔案 | 筆數 | OSM 資料時間（UTC） | 內容 |
|---|---|---|---|
| `disused-rail.geojson` | 2,315 | 2026-12-28 12:24 | 全台已拆除、停用的鐵路（含鐵馬道） |
| `nanhui-rail.geojson` | 55 | 2026-12-28 | 南迴線中央山脈段的現行鐵路，補官方圖資的隧道缺口 |
| `light-rail.geojson` | 251 | 2026-12-28 12:34 | 高雄、淡海、安坑輕軌的正線（官方圖資不完整） |
| `disused-road.geojson` | 37 | 2026-12-29 01:05–01:20 | 已廢止、封閉或改線的省道：台9丁線和仁—大清水、台8線谷關—德基（青山上線）、西螺大橋（今縣道145） |

其他檔案是 `etl/cut_lines.py` 切出的線段，檔名就是線段 id。

## 重新產生

用 [Overpass API](https://overpass-api.de/) 執行查詢，把回傳的 JSON 交給 `etl/convert_osm.py`。OSM 會一直更新，重抓的結果可能不同。

```text
// disused-rail
[out:json][timeout:80];(way["railway"~"^(abandoned|disused|razed|dismantled)$"](21.8,119.9,25.4,122.1);way["abandoned:railway"](21.8,119.9,25.4,122.1);way["disused:railway"](21.8,119.9,25.4,122.1);way["razed:railway"](21.8,119.9,25.4,122.1);way["historic:railway"](21.8,119.9,25.4,122.1););out tags geom;

// nanhui-rail
[out:json][timeout:40];way["railway"="rail"](22.48,120.94,22.64,121.02);out tags geom;

// light-rail
[out:json][timeout:90];(way["railway"="light_rail"][!"service"](22.55,120.25,22.70,120.36);way["railway"="light_rail"][!"service"](24.92,121.40,25.23,121.56););out body geom;

// disused-road（三次查詢的 elements 合成一個 JSON；第二次去掉 highway=primary）
[out:json][timeout:45];way[highway][old_ref="9丁"](24.215,121.685,24.25,121.72);out geom tags;
[out:json][timeout:45];way[highway][ref="8"](24.19,121.05,24.27,121.18);out geom tags;
[out:json][timeout:40];way[highway][name~"西螺大橋"](23.78,120.42,23.86,120.50);out geom tags;
```

```bash
python3 -I taiwan-transport-atlas/etl/convert_osm.py taiwan-transport-atlas/data/osm/light-rail.geojson <回傳的 JSON>
python3 -I taiwan-transport-atlas/etl/cut_lines.py taiwan-transport-atlas/data
```
