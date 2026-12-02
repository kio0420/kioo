# 古典世界歷史地圖（/ancient-world/）

西元前 500～前 200 年的世界歷史地圖。純靜態：`public/ancient-world/` 底下的 HTML + JS + JSON，
Leaflet 由 CDN（unpkg，固定版本與 SRI）載入，沒有建置步驟。

```
public/ancient-world/
├── index.html            頁面（CSP 寫在 meta）
├── app.js                地圖、時間軸、圖例的程式
├── app.css               樣式（與 china-map 同一套配色，支援深色模式）
└── data/
    ├── polities.json     政權與各時期疆域   ← 平常只改這兩個檔
    ├── events.json       事件
    └── land.geojson      海陸輪廓（Natural Earth 1:50m，裁切簡化，公有領域）
scripts/
├── ancient-world-basemaps.mjs          historical-basemaps 快照 → polities.json 的轉換腳本
└── ancient-world-basemaps.config.json  快照檔名與「快照名稱 ↔ 政權 id」對照
```

本機預覽：`python3 -m http.server -d public 8000`，開 <http://localhost:8000/ancient-world/?year=-334>。

## 網址

`?year=-221` 直接開在西元前 221 年。超出 -500～-200 會夾到邊界；不是數字就用 -500。
拖動時間軸時網址會跟著更新（`history.replaceState`，不會塞滿上一頁紀錄）。

## 新增一個政權

在 `data/polities.json` 的陣列裡加一筆（順序不重要，圖上大的區塊會自動放在下層）：

```json
{
  "id": "bactria",
  "name_zh": "希臘—巴克特里亞王國",
  "name_en": "Greco-Bactrian Kingdom",
  "type": "state",
  "start": -256,
  "end": -120,
  "capital": "巴克特拉",
  "color": "#117a65",
  "certainty": "medium",
  "note": "簡介……",
  "periods": [
    { "start": -256, "end": -200, "geometry": { "type": "Polygon", "coordinates": [[[66,36],[70,37],[69,39],[65,38],[66,36]]] } }
  ]
}
```

規則：

- **年份一律用負數**表示西元前（前 256 年寫 `-256`）。`start`、`end` 都含當年。
- 圖上只顯示 `start <= 年份 <= end` 的政權，並取該年份所在的那一段 `periods` 的 `geometry`。
- 同一政權疆域改變時，**在 `periods` 裡多切一段**，不要拆成另一個政權。各段依年份排序、不可重疊。
  某段沒有 `geometry` 或年份沒有被任何一段涵蓋時，那幾年不顯示。
- `geometry` 是 GeoJSON 的 geometry 物件（Polygon、MultiPolygon，或 Point 會畫成小圓點），座標順序是 `[經度, 緯度]`。
  可以用 <https://geojson.io> 畫好後複製 `geometry` 那一段。
- `type`：`state`（國家）或 `culture`（非國家的文化範圍，畫成斜線＋虛線框）。
- `certainty`：`high`、`medium`、`low`。`low` 畫成虛線框、半透明。
- `color`：`#rrggbb`，每個政權固定一個顏色。

選填欄位：

| 欄位 | 位置 | 用途 |
|---|---|---|
| `subtype` | 政權 | 名稱旁的小標籤，例如 `"城邦"` |
| `years_note` | 政權 | 彈出視窗的「存續」改顯示這段文字。用在存續期間超出本圖範圍的政權：這時 `start` 寫 `-500`、`end` 寫 `-200`，圖例會顯示「…」 |
| `capital` | 某一段 period | 這段時期的首都（覆蓋政權的 `capital`） |
| `certainty` | 某一段 period | 這段時期的確定程度（覆蓋政權的 `certainty`） |
| `note` | 某一段 period | 這段時期的說明，顯示在彈出視窗下方 |

資料有問題（缺 id、id 重複、start > end、periods 重疊或超出政權年份、顏色格式錯誤）時，
瀏覽器的開發者工具 Console 會出現中文警告，說明是第幾筆、哪裡不對。

## 新增一個事件

在 `data/events.json` 加一筆，順序不重要（程式會依年份排序）：

```json
{ "year": -260, "title_zh": "長平之戰", "note": "秦將白起大破趙軍。" }
```

時間軸上會多一個紅點，「上一事件／下一事件」也會停在這一年。同一年可以有多個事件。

## 換成 historical-basemaps 的真實疆域

來源：[aourednik/historical-basemaps](https://github.com/aourednik/historical-basemaps)，**GPL-3.0**。
本時期可用的快照（2026-12 查證，commit `2bc211e`）：

| 年份 | 檔名 | 本圖用到的名稱（`NAME` 欄位） |
|---|---|---|
| -500 | `geojson/world_bc500.geojson` | Achaemenid Empire、Greek city-states、Rome、Carthaginian Empire、Magadha、Zhou states |
| -400 | `geojson/world_bc400.geojson` | Achaemenid Empire、Greek city-states、Roman Republic、Carthaginian Empire、Magadha、Zhou states |
| -323 | `geojson/world_bc323.geojson` | Empire of Alexander、Greek city-states、Rome、Carthaginian Empire、Magadha、Qin、Zhou states |
| -300 | `geojson/world_bc300.geojson` | Seleucid Kingdom、Ptolemaic Kingdom、Kingdom of Lysimachus、Mauryan Empire、Roman Republic、Carthaginian Empire、Qin、Zhou states |
| -200 | `geojson/world_bc200.geojson` | Seleucid Kingdom、Ptolemaic Kingdom、Macedon and Hellenic League、Mauryan Empire、Rome、Carthage、Han Empire |

快照中所有邊界的 `BORDERPRECISION` 都是 1（approximate）。雅典與斯巴達只有合併的「Greek city-states」，
戰國六國只有合併的「Zhou states」，無法拆開，轉換時保留手繪的區塊。

```bash
git clone --depth 1 https://github.com/aourednik/historical-basemaps /tmp/hb
node scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson --list -323       # 看某個快照有哪些名稱
node scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson --out /tmp/polities.basemaps.json
```

腳本讀現有的 `polities.json`（名稱、年份、顏色、簡介都沿用），只替換 `periods`：

- 疆域**只取自快照**：每個快照從它的年份用到下一個快照的前一年，再以政權的 `start`/`end` 截斷。
- 其他切點只能來自設定檔裡你給的年份：名稱的 `from`/`to`（例如亞歷山大帝國只用在 -323），或 `breaks`。
- 沒有快照涵蓋的年份，沿用原本手繪的那幾段，並在報告中列出。
- 產生的每一段都標 `certainty: "low"`，除非設定檔的 `certainty` 另外指定（例如 `{"-300": "medium"}`）。

確認報告與畫面都沒問題後，再把輸出檔換成 `public/ancient-world/data/polities.json`。
**輸出衍生自 GPL-3.0 資料**：發布時要維持該授權並在頁尾註明來源（頁尾已預留文字，換上後把「尚未採用」改掉），
也要把來源補進根目錄 README 的〈授權與第三方素材〉表。

## 目前版本的限制

- 疆域是手繪的粗略多邊形，只為確認邏輯；再裁切到現代海岸線。
- 海岸線是現代的（古代的海岸、河口、湖泊不同）。
- `la_tene`（拉坦諾文化）是為了測試「文化範圍」樣式而加的，可以刪除。
