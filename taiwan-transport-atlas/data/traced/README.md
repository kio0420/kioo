# data/traced：依老地圖描繪的線段

每個檔案一個線段，檔名就是線段 id，座標為 WGS84。等級與依據寫在 `data/events/` 的 `geometry_grade`、`geometry_basis`。

**狀態：2026-12-28 經使用者目視確認。**

## 依據的地圖

圖磚由中央研究院人社中心 GIS 專題中心提供（[WMTS 服務](https://gis.sinica.edu.tw/tileserver/)），CC BY-NC，姓名標示、非商業。只作為描繪依據，圖磚沒有存進 repo。

| 圖層 | 圖名 | 年代 | 比例尺 | 用途 |
|---|---|---|---|---|
| `JM20K_1904` | 日治臺灣堡圖（明治版） | 1904 | 1:20,000 | 主要描繪依據 |
| `JM50K_1924_new` | 日治五萬分一地形圖（陸地測量部） | 1924 | 1:50,000 | 海線、大甲溪段、1904 年尚未完工的區間 |
| `JM200K_1897`、`JM200K_1897_new` | 日治臺灣假製二十萬分一圖 | 1897 | 1:200,000 | 核對清代鐵路走向；圖面偏移可達數百公尺，不直接描繪 |

## 屬性

- `maps`：該線段用到的地圖。
- `uses_official_line`：`true` 表示只有改線處是描繪的，其餘頂點取自 `data/ogdl/tra-lines.geojson`（政府資料開放授權條款第 1 版，內政部國土測繪中心）。這些檔案因此同時有兩種來源，等級一律不列 A。

## 等級

- B：線位直接畫在大比例尺老地圖上，或舊路基在圖上清楚可見而且有文字佐證。
- C：線位有一部分是推估，或以改良後的鐵路代替，畫虛線。

誤差：圖面對位與手工描點約數十公尺，個別地點可能更大，不可當作精確位置使用。

## 檢視與修正

```bash
npm pack leaflet@1.9.4 && tar xzf leaflet-1.9.4.tgz      # 在暫存目錄執行
python3 -I taiwan-transport-atlas/etl/review.py build <package/dist 路徑> <輸出.html>
python3 -I taiwan-transport-atlas/etl/review.py apply <下載的修正.json>
```

`build` 產生單一網頁，可以在瀏覽器疊老地圖拖動頂點；`apply` 把網頁匯出的修正寫回本資料夾，並印出備註。
