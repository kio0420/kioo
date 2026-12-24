# 古典世界歷史地圖（/ancient-world/）

西元前 500 年～西元 2000 年的世界歷史地圖。純靜態：`public/ancient-world/` 底下的 HTML + JS + JSON，
Leaflet 由 CDN（unpkg，固定版本與 SRI）載入，沒有建置步驟。

```
public/ancient-world/
├── index.html            頁面（CSP 寫在 meta）
├── atlas.js              地圖、圖例、簡介、分檔載入、時代色帶、此時戰爭、側欄收合（逐年版與逐月 beta 共用）
├── app.js                逐年的時間軸（逐月 beta 的在 ../ancient-world-beta/app.js）
├── app.css               樣式（與 china-map 同一套配色，支援深色模式）
├── chrono.css            深藍＋金色＋羊皮紙地圖版面，蓋在 app.css 上；主頁、逐月 beta、what-if 推演頁都載入
├── chrono.js             新版面的側欄功能（圖層開關、時代說明、當前視角），主頁與逐月 beta 共用
└── data/
    ├── polities.json     政權與各時期疆域（到 1500 年）   ← 平常只改這兩個檔
    ├── polities-1501-1800.json, polities-1801-2000.json
    │                     1500 年以後的疆域，由 ancient-world-split.py 產生；年份走到那段才下載
    ├── events.json       事件
    └── land.geojson      海陸輪廓（Natural Earth 1:50m，全球（南緯 60 度以北），簡化，公有領域）
scripts/
├── ancient-world-basemaps.mjs          historical-basemaps 快照＋Cliopatria → polities.json 的轉換腳本
├── ancient-world-carve.py              第二步：把成員政權的範圍從較大的區塊扣掉，避免重疊
├── ancient-world-basemaps.config.json  快照檔名與「快照名稱 ↔ 政權 id」對照
├── ancient-world-merge-after.py        只把某年以後的輸出併進現有資料（1500 年以前已 carve 過，不能重跑）
└── ancient-world-split.py              把完整資料分成上面三個檔，或合回一個檔
```

**改了資料或程式後**，把 `app.js` 與 `../ancient-world-beta/app.js` 開頭的 `VERSION`（資料檔都用它當 `?v=`） 和兩頁 `index.html` 裡 `atlas.js?v=`、`app.js?v=`、`app.css?v=`（另有 `chrono.css?v=`、`chrono.js?v=`）改成新的字串（例如當天日期，同一天第二次改就加字母，如 `20261215b`），瀏覽器才會重新下載，不會混用快取裡的舊檔（GitHub Pages 會讓瀏覽器快取檔案約 10 分鐘）。

本機預覽：`python3 -m http.server -d public 8000`，開 <http://localhost:8000/ancient-world/?year=-334>。

用同一份資料的 what-if 推演頁（`whatif.html`，接本機 LM Studio 等 AI 模型）見 [ancient-world-whatif.md](ancient-world-whatif.md)。

## 網址

`?year=-221` 直接開在西元前 221 年，`?year=79` 是西元 79 年。超出 -500～2000 會夾到邊界；不是數字就用 -500。網址的年份在 1500 年以後時，會先下載那一段的檔案再畫。

**沒有西元 0 年**：-1（前 1 年）的下一年是 1（西元 1 年）。滑桿、播放、輸入框遇到 0 都會跳過。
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

- **西元前用負數**（前 256 年寫 `-256`），西元用正數（西元 25 年寫 `25`），不要用 0。`start`、`end` 都含當年。
- `end` 可以超出本圖範圍（例如東漢寫 `220`），圖例與彈出視窗會照實顯示。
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
| `years_note` | 政權 | 彈出視窗的「存續」改顯示這段文字。開始年份不明或早於本圖時，`start` 寫 `-500`（結束晚於本圖時寫實際年份，圖例照寫），圖例會顯示「…」 |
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
| -100 | `geojson/world_bc100.geojson` | Roman Republic、Seleucid Kingdom、Ptolemaic Kingdom、Parthia、Han Empire、Xiongnu、Numidia；另有 Mauryan Empire、Kushan Empire（見下） |
| -1 | `geojson/world_bc1.geojson` | Roman Empire、Parthian Empire、Han、Xiongnu |
| 100 | `geojson/world_100.geojson` | Roman Empire、Parthian Empire、Han、Kushan Empire、Southern Xiongnu |
| 200 | `geojson/world_200.geojson` | Roman Empire、Parthian Empire、Han、Magadha、Saka Kingdom、Chola |
| 300 | `geojson/world_300.geojson` | Rome (Diocletianus／Galerius／Maximian／Constantinus)、Parthian Empire（實為薩珊）、Jin、Han Zhao、Gupta Empire |
| 400 | `geojson/world_400.geojson` | Western／Eastern Roman Empire、Persia、Hunnic Empire、Jin、Sixteen Kingdoms、Northern Liang、Ruanruan、Gupta Empire |
| 500 | `geojson/world_500.geojson` | Eastern Roman Empire、Sasanian Empire、Jin Empire（實為南齊）、Toba Wei、Ruanruan、Gupta Empire、Visigoths、Ostrogoths、Vandals、Burgundians、Suebi、Franks、南印度諸國 |

快照中所有邊界的 `BORDERPRECISION` 都是 1（approximate）。
`world_bc100` 有兩個時代錯置：「Mauryan Empire」（孔雀王朝約前 185 年已亡）與「Kushan Empire」（貴霜約西元 30 年才建立），設定檔用 `from`/`to` 排除，不會用在孔雀王朝與貴霜（但這塊「Mauryan Empire」用作巽伽王朝的疆域，見〈目前的資料狀態〉）。雅典與斯巴達只有合併的「Greek city-states」，戰國六國（前 500、前 400 年連秦）只有合併的「Zhou states」，無法拆開，
本圖照快照顯示為「希臘城邦」與「周諸國」兩個區塊，各國史事寫在說明裡。

```bash
git clone --depth 1 https://github.com/aourednik/historical-basemaps /tmp/hb
node scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson --list -323       # 看某個快照有哪些名稱
node scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson --out /tmp/polities.basemaps.json
```

腳本讀現有的 `polities.json`（名稱、年份、顏色、簡介都沿用），只替換 `periods`：

- 疆域**只取自快照**：每個快照從它的年份用到下一個快照的前一年，再以政權的 `start`/`end` 截斷。設定檔的 `pinnedOnlyAfter`（目前 500）以後的快照（`world_1000`～`world_1500`）只給用 `snapshots: [年份]` 指名的名稱使用；其他名稱的最後一個快照是 `world_500`，只用在 500 年，501 年以後只用 Cliopatria。
- 輸出只保留到 `--max-year`（預設 1500）年。
- 名稱加 `snapshots: [年份]` 時，只從那幾個快照取，可以是較早或較晚的快照（用於快照之間沒有資料的政權，例如統一後的秦、南越最初幾年）。
- 其他切點只能來自設定檔裡你給的年份：名稱的 `from`/`to`（例如亞歷山大帝國只用在 -323），或 `breaks`。
  快照本身的年份也必須在名稱的 `from`/`to` 內，才會被採用。
- 沒有快照涵蓋的年份，沿用原本手繪的那幾段，並在報告中列出。
- 產生的每一段都標 `certainty: "low"`，除非設定檔的 `certainty` 另外指定（例如 `{"-300": "medium"}`）。

確認報告與畫面都沒問題後，再把輸出檔換成 `public/ancient-world/data/polities.json`。
**輸出衍生自 GPL-3.0 資料**：發布時要維持該授權並在頁尾註明來源（頁尾已預留文字，換上後把「尚未採用」改掉），
也要把來源補進根目錄 README 的〈授權與第三方素材〉表。

## 加入 Seshat Cliopatria 的疆域

來源：[Seshat-Global-History-Databank/cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria)，**CC BY 4.0**（與 GPL-3.0 相容，頁尾與 README 已註明出處）。
它是逐年變化的政權疆域資料（每列有 Name、FromYear、ToYear），比 historical-basemaps 的快照密，也涵蓋快照沒有分開的國家。

```bash
GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 https://github.com/Seshat-Global-History-Databank/cliopatria /tmp/cliopatria
# 依 repo 說明取得並解壓 cliopatria.geojson（約 177 MB）
node --max-old-space-size=6144 scripts/ancient-world-basemaps.mjs \
  --src /tmp/hb/geojson --clio /path/to/cliopatria.geojson --out /tmp/polities.json
```

設定檔裡每個政權可以加：

- `"clio": ["Cliopatria 的 Name", {"name": "...", "from": 年, "to": 年}]`：該政權在 -500～1500 年之間（`--clio-max` 預設 1500）、Cliopatria 有資料的年份，改用這些列的範圍（同一年有多列就合併成一個 MultiPolygon），每次有列開始或結束就切一段。
  這些段標 `certainty: "medium"`（可用 `clioCertainty` 改），簡介註明 Cliopatria 名稱與資料年份。其他年份仍用快照或手繪。
- 物件寫法還可以加 `"certainty": "low"`（這幾段的確定程度），以及 `"rowYear": 年`：借用 Cliopatria 在 `rowYear` 那一年的列，畫在 `from`～`to` 年（用於 Cliopatria 取樣年份之間的空檔，例如唐 618～622 借 623 年的範圍）。
- `"yieldTo": [政權 id 或 {"id": ..., "from": 年, "to": 年}]`：合併顯示的區塊（周諸國、五胡十六國、印度北部／南部諸王國、塞種）在這些成員政權有疆域的年份不畫，避免重疊。若全部年份都被成員取代，這個區塊會從輸出移除（報告中列出）。
- 幾何以 Douglas-Peucker 簡化（`--simplify`，預設 0.02°）。

輸出後再跑 `python3 scripts/ancient-world-carve.py public/ancient-world/data/polities.json`（需要 shapely）。設定檔裡 `"carve": [政權 id 或 {"id": ..., "from": 年, "to": 年}]` 的政權，會逐年扣掉這些成員政權的範圍，例如東漢扣掉公孫述的成家、唐末 907 年扣掉當年建立的後梁與十國。

2026-12 第一次大補充：用 Cliopatria 對照現有政權，新增約 170 個政權（春秋戰國各國、楚漢十八諸侯、三國與十六國各國、朝鮮半島、東南亞、南阿拉伯、高加索、安納托利亞與希臘化諸國、印度十六雄國與南印度諸王國、日耳曼各部等），並替多數既有政權補上逐年範圍。
新政權的年份與簡介多依英文維基百科，查不到的標「依 Cliopatria 資料年份，未查證」。
事件同時增加到 90 個（年份依英文維基百科；新羅、高句麗建國用傳統年份）。

2026-12 第二次補充：
- 北印度、貴霜、笈多補上缺漏年份的疆域（甘婆王朝、北印度諸王國、羯陵伽等）。
- 楚漢、新朝、三國不再用合併區塊：楚漢分成西楚、漢與十八諸侯（臨江、燕、魏、趙等），新朝末年分成成家、隗囂、竇融、劉永、張步、彭寵、盧芳等，三國分成魏、蜀、吳。
- 原本標「未查證」的 43 處逐一對照英文維基百科：27 處已查證並修正年份，16 處仍有一部分年份查不到，簡介只在那一段標明未查證。
- 延伸到西元 1000 年：新增約 160 個政權（南北朝後期、隋唐、五代十國、遼、北宋、吐蕃、南詔與大理、突厥與回鶻諸汗國、高麗、渤海、日本、越南、真臘與吳哥、室利佛逝、戒日王與印度各王朝、正統哈里發與倭馬亞、阿拔斯及其分立王朝、法蒂瑪、哥多華、拜占庭、保加利亞、可薩、基輔羅斯、阿瓦爾、匈牙利、加洛林與東西法蘭克、義大利各國、英格蘭七國與英格蘭、蘇格蘭、威爾斯、伊比利半島北部諸國、斯堪地那維亞等），年份依英文維基百科查核（簡介標「英文維基百科」）。501～1000 年的疆域全部取自 Cliopatria；Cliopatria 取樣年份與建國、滅亡年份之間 12 年以內的空檔，借用最近一列的範圍，標為低確定度。事件增加到 501～1000 年。

2026-12 第三次補充：延伸到西元 1500 年。
- 新增約 190 個政權：金、南宋、西夏、西遼、蒙古帝國、元、明、北元與瓦剌、金帳汗國與其後的喀山、克里米亞、阿斯特拉罕、西伯利亞、諾蓋，伊兒汗國及其後各政權，察合台汗國、蒙兀兒斯坦、帖木兒帝國、哈薩克汗國；朝鮮、鎌倉／室町幕府與戰國、琉球、大越；德里蘇丹國各王朝、巴赫曼尼與其分出的蘇丹國、毗奢耶那伽羅、孟加拉等印度各國與斯里蘭卡；滿者伯夷、麻六甲、阿瑜陀耶、瀾滄、緬甸各國等東南亞；塞爾柱、羅姆、鄂圖曼與安納托利亞各侯國、十字軍國家、尼西亞、特拉比松、喬治亞、阿尤布、馬木路克；北非的穆拉比特、穆瓦希德、馬林、哈夫斯；伊比利的塔伊法、格拉納達、卡斯提亞、亞拉岡、葡萄牙；北海帝國、安茹帝國、卡爾馬聯合、立陶宛、條頓騎士團、諾夫哥羅德、莫斯科、第二保加利亞、塞爾維亞、瓦拉幾亞、哈布斯堡、瑞士、勃艮第、熱那亞、米蘭、佛羅倫斯等。既有、延續到 1000 年以後的政權（約 65 個）自動接上 Cliopatria 1001～1500 年的範圍。
- 地圖範圍擴大到美洲與非洲南部（`land.geojson` 改為全球，`maxBounds` 放寬），預設視角仍在歐亞非。美洲加入奧爾梅克、薩波特克、馬雅、特奧蒂瓦坎、古典期韋拉克魯斯、托爾特克、古普韋布洛人、奇穆、庫斯科、印加、阿茲特克、塔拉斯坎、米斯特克、易洛魁（前 500 年起有 Cliopatria 資料的年份都畫）；撒哈拉以南非洲加入馬利、桑海、加涅姆—博爾努、札格維、衣索比亞、伊法特、阿達爾、剛果，Cliopatria 沒有的辛巴威、貝南、奧約、莫諾莫塔帕、豪薩、莫西、斯瓦希里城邦、米斯特克、薩波特克（薩奇拉）改用 historical-basemaps 快照（設定檔 `snapshots: [年份]`）。historical-basemaps 1279～1400 年的「Mixtec Empire」位置在米卻肯一帶，與史實不符，沒有採用。
- 年份依英文維基百科查核（簡介標「英文維基百科」）；建國年代不明的（豪薩、莫西、奧約等）在「存續」說明。拜占庭 1206～1261 年不畫（Cliopatria 這段的「Byzantine Empire」位置不對），改畫尼西亞等流亡政權；1262～1278 年用 Cliopatria 的「Nicaean Empire」列。
- 1001～1500 年的重疊以 `carve` 逐一處理：改朝換代那一年由新政權取得土地，被征服的政權保留最後一年。
- 事件增加 53 個（1001～1500 年）。資料檔：`polities.json` 由約 9.4 MB（gzip 約 664 KB）增為約 14.6 MB（gzip 約 1.05 MB），`land.geojson` 由 142 KB 增為 367 KB。

2026-12-15 補齊缺漏：加入 44 個 Seshat Cliopatria 有疆域、但本圖原本沒有的政權，年份依英文維基百科，Cliopatria 資料起訖與史實不同時在「存續」說明「本圖畫有資料的年份」：
- 西非：塔克魯爾、索索；阿拉伯與伊拉克：納賈赫、馬赫迪、蘇萊希、烏蓋勒、烏尤尼、烏斯富爾、賈爾萬、賈布爾、阿拉維（塔巴里斯坦）。
- 安納托利亞：哈米德、特克、卡拉西、拉馬丹貝伊國；巴爾幹：亞該亞親王國、帖撒羅尼迦王國、杜克利亞、阿爾巴尼亞諸公國、多布羅加、維丁。
- 義大利與神聖羅馬帝國：比薩、阿博雷亞（薩丁尼亞）、薩伏依、勃蘭登堡、薩克森、巴伐利亞（1180 年後）、奧博特里特人。
- 羅斯與波蘭：斯摩稜斯克、梁贊、切爾尼戈夫、波洛茨克、馬佐夫舍、卡西莫夫汗國。
- 南亞與東南亞：卡德加、旃陀羅（孟加拉）、多羅磨國、馬打蘭、卡胡里班、戎牙路（爪哇）、敏象、卑謬（緬甸）、吉打、井里汶。
- 與既有政權的重疊用 `carve` 處理：波蘭分裂時期扣除馬佐夫舍；神聖羅馬帝國扣除巴伐利亞與勃蘭登堡；交接年份依「新政權取得土地、被征服者保留最後一年」。
- 只補到 1500 年；1501 年以後隨地圖延伸到 2000 年再處理。Cliopatria 也沒有的地區（安地斯的莫切、納斯卡、蒂瓦納庫，北美的卡霍基亞，西非的諾克、伊費等）沒有可靠的開放疆域資料，沒有畫。

2026-12 第四次補充：延伸到西元 2000 年。
- 新增約 520 個政權，涵蓋 1501～2000 年：清、蒙兀兒、薩法維、俄羅斯帝國、西班牙與葡萄牙帝國、荷蘭、英國、普魯士與德意志各邦、拿破崙時期的各國、拉丁美洲各國、殖民地（英屬印度、法屬西非等）、兩次世界大戰前後的新國家，到 2000 年的各國。既有、延續到 1500 年以後的政權（明、鄂圖曼、朝鮮、葡萄牙等）接上 Cliopatria 1501 年以後的範圍。
- 新政權的起訖年份原本是通行的年份；2026-12-15 已全部對照 Wikidata（成立／解散日期，以英文維基百科條目名稱對應）與英文維基百科資訊框，見下面〈1501～2000 年的查證〉。地圖上畫的範圍以 Cliopatria 的列為準。
- 新政權只畫 1501 年以後：像拉古薩這類 1500 年以前就存在、但 1500 年以前還沒加進本圖的，1500 年以前的疆域沒有畫。上面〈補齊缺漏〉加入、延續到 1500 年以後的 9 個政權（拉馬丹、薩伏依、薩克森、巴伐利亞、梁贊、卡西莫夫、卑謬、吉打、井里汶）沿用同一個 id，1501 年以後的疆域接在後面；薩克森與巴伐利亞延到 1871 年的王國時期。
- Cliopatria 沒有的撒哈拉以南非洲諸國（盧巴、達荷美、布干達、布尼奧羅、盧安達）與美洲原住民的文化範圍（馬普切、科曼奇、切羅基、阿帕契），用 historical-basemaps 的 world_1530、world_1600、world_1650、world_1700、world_1715、world_1783、world_1800、world_1815、world_1880 快照，標為低確定度；貝南、奧約、莫諾莫塔帕、豪薩、莫西也接上這些快照。
- 1501～2000 年的重疊後來用 `scripts/ancient-world-carve-late.py` 處理，見下面〈1501～2000 年的查證〉。
- 資料變大很多（完整約 39 MB，gzip 約 4 MB），所以分檔：`polities.json` 只放到 1500 年（約 14.6 MB，gzip 約 1.05 MB，和之前一樣），`polities-1501-1800.json` 約 9.2 MB（gzip 約 0.53 MB），`polities-1801-2000.json` 約 15.6 MB（gzip 約 2.6 MB）。地圖在年份走到（或播放時接近）那一段才下載，下載中地圖下方顯示「正在載入…」；what-if 頁先用 1500 年以前的資料，再在背景載入後面兩個檔。
- 事件增加 47 個（1501～2000 年）。

### 1501～2000 年的查證（2026-12-15）

- 年份：621 個 1501 年以後有疆域的政權，用英文名稱對應 Wikidata 項目（917 個直接對應、其餘經維基百科重新導向），比對成立（P571／P580）與解散（P576／P582）年份；有差異的 240 個再讀英文維基百科資訊框逐一判斷。521 個政權的「存續」改寫成註明出處（「Wikidata Q…」或「英文維基百科」），改正 11 個年份錯誤：喀什米爾蘇丹國（迄 1589）、白羊王朝（迄 1508）、古里亞（起 1463）、明格列利亞（1463～1867）、薩姆茨赫（起 1266）、戈瓦（起 1320）、布蘭巴甘（1478～1768）、馬京達瑙（1515～1899）、卡納蒂克（起 1692）、七島共和國（迄 1807，疆域也截到 1807）、新格拉納達聯合省（起 1811）。
- 仍未能查證、只標「依 Cliopatria 資料年份」或「大略年份」的：瓜亞基爾、比薩拉比亞、卡皮薩、頓河哥薩克、蘇卡達納、桑巴留、門帕瓦（Cliopatria 年份），土默特、喀爾喀、馬普切、科曼奇、切羅基、阿帕契、法國殖民地、峇里、古戴（大略年份）。定義不同的（如夏威夷、蘇聯、比屬剛果、丹麥－挪威、荷蘭共和國、柔佛、第一沙烏地國等）在簡介說明本圖採用的年份。
- 重疊：`python3 scripts/ancient-world-carve-late.py --in full.json --out full.json`（預設從 1501 年起、重疊面積大於 0.02 平方度才處理）。同一年兩個國家重疊時，重疊部分較小的一方保留土地（通常是被包圍的小國或新獨立的國家），從另一方逐年扣掉；文化範圍不扣。處理前 577 對、處理後 0 對。1500 年以前的資料不受影響。

### 1500 年以後的資料怎麼產生

1500 年以前的疆域已用 `carve` 修過重疊，重跑轉換腳本會把這些修正蓋掉，所以只把 1500 年以後的部分換成新的輸出：

```bash
python3 scripts/ancient-world-split.py join --dir public/ancient-world/data --out /tmp/base.json
node --max-old-space-size=8000 scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson \
  --clio /path/to/cliopatria.geojson --base /tmp/base.json --out /tmp/conv.json \
  --clio-max 2000 --max-year 2000 --simplify 0.05 --digits 2
python3 scripts/ancient-world-merge-after.py --base /tmp/base.json --conv /tmp/conv.json \
  --after 1500 --out /tmp/merged.json --skip-late mixtec
python3 scripts/ancient-world-split.py split --in /tmp/merged.json --dir public/ancient-world/data --cuts 1500,1800
```

`merge-after` 保留 base 裡 1500 年以前的各段，接上轉換輸出 1501 年以後的各段（`--skip-late` 的政權不接，米斯特克 1500 年以後的快照位置不對）。改分檔的年份時，`app.js` 的 `CHUNKS` 與 `whatif-core.js` 的 `POLITY_CHUNKS` 要一起改。

其他可考慮的開放資料（尚未採用）：[AWMC geodata](https://github.com/AWMC/geodata)（ODbL，羅馬、波斯、亞歷山大帝國等少數年份的學術手繪範圍，可用來對照）；OpenHistoricalMap（CC0，古代資料稀少）；CHGIS（中國，非開放授權）。

### 2001～2025 年（2026-12-21 第五次補充）

- 地圖的最後一年改為 2025 年（`atlas.js` 的 `MAX`、兩頁的滑桿與年份框），新增分檔 `polities-2001-2025.json`（約 0.7 MB，gzip 約 0.18 MB），`app.js`／beta 共用的 `CHUNK_DEFS` 與 `whatif-core.js` 的 `POLITY_CHUNKS` 都加上它。1500～2000 年的各段疆域沒有改動，只有政權的 `end`、簡介等欄位一起更新。
- 疆域取自 Cliopatria。它在 2000 年以後只有 2000、2006、2014、2024 年四組列，之間的年份沿用前一組；2025 年沒有資料，沿用 2024 年的範圍（簡介註明「2025 年沿用 2024 年的範圍」）。
- 2000 年仍存在的政權延到 2025 年；塔利班止於 2001 年（2021 年後畫在「阿富汗」，政體改為伊斯蘭酋長國），伊奇克里亞止於 2000 年（之後車臣併回俄羅斯），南斯拉夫聯盟（塞爾維亞與蒙特內哥羅）畫到 2005 年。
- 新增 7 個政權：塞爾維亞、蒙特內哥羅（2006）、南蘇丹（2011，2011～2013 年借用 Cliopatria 2014 年的列）、東帝汶（2002，2002～2005 年借用 2006 年的列）、加薩走廊（哈瑪斯控制，2007）、敘利亞政府以外的武裝勢力控制區（Cliopatria 的「Syrian Mujahideen」，2014 年起）、俄羅斯占領的烏克蘭領土（2014 年起）。尼泊爾、利比亞、伊拉克、荷屬加勒比接上 Cliopatria 2014 年起的新名稱。Cliopatria 把伊拉克 2006～2013 年畫在美國的列裡，本圖改借伊拉克 2014 年的列，並從美國扣掉。
- 俄羅斯占領的烏克蘭領土是依英文維基百科的地圖大略手繪（低確定度）：2014～2021 年為克里米亞加上 2015 年明斯克協議後頓巴斯的停火線以東，2022～2025 年為大約 2023～2025 年的戰線以東、以南（2022 年初曾占領的基輔、哈爾科夫一帶與赫爾松市沒有畫）。國際上多數國家不承認俄羅斯的吞併，簡介有說明；克里米亞也從俄羅斯 2014 年起的範圍扣掉。
- 重疊：`python3 scripts/ancient-world-carve-late.py full.json --from 2001`，處理 20 處（例如南蘇丹 2011～2013 年從蘇丹扣掉、東帝汶從印尼扣掉）。
- 統治者：2000 年仍存在的政權依 Wikidata 元首職位任職紀錄（1985 年以後）接到 2025 年，原本只到 2000 年的在位者改為實際卸任日期；仍在任的寫到 `2025`。Wikidata 不全或有誤的（阿富汗、利比亞、尼泊爾、英國與英聯邦王國、日本、泰國、盧森堡等，以及 2025 年的幾次換人）依維基百科人工補上；瑞士只收聯邦主席，越南只收國家主席。`rulers-1501-2000.json` 改名 `rulers-1501-2025.json`。
- 事件增加 36 個（2001～2025 年，都有月日）；戰爭增加 30 場（阿富汗、伊拉克、敘利亞、俄烏、加薩、蘇丹、緬甸等，仍在進行的畫到 2025 年，見 `scripts/ancient-world-wars/overrides.py`）。

重新產生時，把 2000 年仍存在的政權的 `end` 改成 2025，轉換時用 `--clio-max 2025 --max-year 2025`，`merge-after` 用 `--after 2000`，再用 `scripts/ancient-world-after-2000.py` 把 2024 年結束的段延到 2025、加上手繪的占領區，然後 `carve-late --from 2001`，最後 `split --cuts 1500,1800,2000`。

## 統治者、政體與逐月 beta 版

- `data/rulers.json`（1500 年以前就有的政權）與 `data/rulers-1501-2025.json`（1501 年以後才出現的政權）：每個政權的政體（`gov`，字串或 `[[起, 迄, 說明], …]` 依年份分段）、君主稱號（`title`）、出處（`src`）與在位者（`rulers`，每筆 `[名字, 即位, 結束]`，日期寫成 `年`、`年-月` 或 `年-月-日`，西元前用負數）。只有年份的紀錄算整年在位；中國等以農曆記的日期用英文維基百科換算後的西曆。後一個檔和 `polities-1501-1800.json` 等分檔一起下載，不影響首次載入（兩檔 gzip 各約 55 KB）。
- 1,139 個政權都有政體，515 個政權列出統治者（約 7,000 位）。
- 原有的 133 個政權名單依英文維基百科各國君主列表，`src` 寫英文列表名；寫「依通行年表」的是維基頁面取不到時依一般年表整理，可信度較低。
- 2026-12-15 新增 268 個政權的名單（246 個存續到 1501 年以後；22 個在 1500 年以前就結束，如西哥德、東哥特、蘇維匯、阿斯圖里亞斯、諾曼第、英格蘭七國的幾國、斯里蘭卡各王朝、曷薩拉）：取自 Wikidata 的元首職位任職紀錄（P1906 元首職位、P35 國家元首，或管轄區為該國的君主／總統職位），只收有任期開始日期的紀錄，名字依 zh-tw、zh（轉成繁體）、zh-hant、zh-hk、英文的順序取，沒有中文名的保留英文；任期涵蓋政權存續不到約 35% 的不收。`src` 寫「Wikidata（Q…）」。清、普魯士、卡扎爾、巴勒維、阿夫沙爾、杜蘭尼、阮朝、後金、太平天國、錫克、海德拉巴、埃及（穆罕默德．阿里王朝）、義大利與保加利亞的國王、英國、西班牙、希臘等 Wikidata 不全的，依維基百科人工整理（`src` 寫「維基百科（人工整理）」，部分只到年份）。Wikidata 的紀錄本身有缺漏，名單可能不完整。
- 1501 年以後的政體（512 個）依政權性質整理：殖民地寫「殖民地（宗主國統治）」，共和國與王國依英文維基百科；蘇聯、蒙古、古巴、南斯拉夫、中華民國、東歐各國、義大利、西班牙、葡萄牙、希臘、奧地利、愛爾蘭等政體改變過的分段寫。
- `rulers.js`（`window.AWRulers`）是主地圖與 beta 版共用的查詢程式：`load` 可呼叫多次合併資料；`govAt`、`rulersAt(id, 年, 月?)`、`startsIn`。主地圖的彈出視窗多了「政體」與當年君主，右側清單也列出當年君主（最多兩位）。
- 實際掌權者與政府首長（2026-12-22）：`rulers*.json` 每個政權可以多一個 `power` 欄位，每筆 `[名字, 起, 迄, 職稱, 政黨]`（政黨選填，日期格式同 `rulers`）。彈出視窗在君主下面依職稱分列（例如「首相 邱吉爾（保守黨）」「執權 北條時賴」），右側清單照舊只列君主，但搜尋框也找得到掌權者。推演頁會把它們交給 AI。`rulers.js` 多了 `powerAt`、`powerGroups`、`label`。
  - 來源：97 個政權約 2,200 筆。約 70 個君主制國家的政府首長取自 Wikidata（P39 任職紀錄＋P102 政黨），只留政體為君主制的年份，政黨取任期內有效、且當時已成立的那一個，判斷不了就不寫；名字沒有中文的保留原文（約兩成）。名義君主時代的實權者（西漢、東漢、曹魏、東晉、南北朝的權臣與太后臨朝，清的攝政與慈禧，高麗武臣政權，日本的蘇我氏、攝關、院政、鎌倉的將軍與執權、室町與江戶的將軍、織豐，法蘭克宮相，阿拔斯的布益與塞爾柱，後黎朝的鄭主，馬拉塔的佩什瓦，尼泊爾拉納家族，俄羅斯帝國大臣會議主席，霍爾蒂等）依維基百科與通行年表人工整理在 `scripts/ancient-world-power/manual.json`，多半只到年份。
  - 同時修正：比利時的政體原本誤標成聯邦共和國；江戶幕府與馬拉塔的「君主」原本列的是將軍和佩什瓦，現在君主改列天皇與查特拉帕蒂，將軍和佩什瓦移到 `power`；蒙特內哥羅（1852～1918）補上政體與君主；室町時代補上後奈良、正親町天皇；鄭主補上名單。
  - 重建：`python3 scripts/ancient-world-power.py wikidata`（Wikidata 查詢服務限速時每次約等一分鐘），再 `python3 scripts/ancient-world-power.py apply`。要改人工資料就改 `manual.json` 後只跑 `apply`。
- 2026-12-15 第二輪補齊（前 500～2000 年）：
  - 名單只到 1500 年左右的長壽政權，依 Wikidata 任職紀錄接到滅亡：明、朝鮮、鄂圖曼、葡萄牙、匈牙利、波希米亞、立陶宛、法蘭西王國、神聖羅馬帝國、蘇格蘭、英格蘭、卡斯提爾王冠、衣索比亞等 20 國（`src` 加註「1500 年後依 Wikidata 任職紀錄補齊」）。法國 1559～1792 年、阿茲特克末代兩王、南非 1910～1961 年的英國君主為人工補上。
  - 新增 114 國的名單：教宗國、摩洛哥阿拉維王朝、亞齊、突尼斯、阮主、外西凡尼亞、伊梅列季、不丹等取自 Wikidata；東周王室、秦（前 500～前 247 年）、楚、齊、趙、魏、韓、燕、吳、越、楚漢之際諸王、南越、五胡十六國數國、南詔、楊吳、馬楚、南唐、後蜀、西遼、準噶爾、和碩特、帕加馬、比提尼亞、哈斯蒙尼王朝、蒲甘、滿者伯夷、毗奢耶那伽羅等依《史記》與維基百科人工整理（多數只到年份）。
  - 英、西、葡、法、丹、荷的海外殖民地，名單直接取本圖宗主國的名單，`src` 寫「本圖…的統治者名單」。
  - 120 個沒有簡介的政權補上一句簡介（多為獨立年月日），84 個英文首都名改成中文。
  - 新增 68 個 1500～2000 年的大事，全部有月日。
- 逐月 beta 版在 `public/ancient-world-beta/`（網址 `/kioo/ancient-world-beta/?year=1066&month=12`），讀主地圖的 `data/`，範圍和主地圖一樣到 2000 年，1501 年以後的疆域與統治者也是走到那段才下載：時間軸以月為單位，「上一變化／下一變化」跳到下一個有日期的大事或即位。疆域仍是逐年資料，同一年內不會變。大事的月、日在 `data/event-dates.json`（以年份＋中文標題對應 `events.json`，182 個能確定月份的事件，其中 104 個在 1501 年以後），其他事件列在「本年大事」。版面與逐年版相同（地圖下方的時間軸、時代色帶、角落年份框、此時戰爭、可收合與可篩選的側欄），共用 `atlas.js`；步進鈕多了前後 1 個月。「此時戰爭」依 `wars.json` 的起訖年月判斷該月是否進行中，只有年份的以整年計；戰役有月份的只在那個月標成當月戰役。

## 目前的資料狀態

`polities.json` 已用轉換腳本改成 historical-basemaps 的疆域（**GPL-3.0**，此檔依 GPL-3.0 散布）。
秦統一後（前 221～前 207）、楚漢相爭（前 206～前 203）與西漢最初兩年（前 202～前 201）沒有快照，用前 300 年快照的「Qin」加「Zhou states」表示（設定檔的 `snapshots: [-300]`）。
新朝（9～23）、更始（24）與東漢 25～99 年也沒有快照，沿用前 1 年快照的「Han」（`snapshots: [-1]`）；更始這塊只表示新朝舊地，不是實際控制範圍。
南越前 204～前 201 年早於第一個有「Nan-Yue」的快照，借用前 200 年快照的範圍（`snapshots: [-200]`）。
巽伽王朝（前 185～前 73）快照沒有這個名稱；`world_bc100` 仍把恆河流域到中印度標為「Mauryan Empire」，那年實際是巽伽在位，所以整段借用這塊（`snapshots: [-100]`），範圍可能大於巽伽實際控制的地區。
西元 100～500 年（2026-12 擴充，年份依英文維基百科查核）：
- 羅馬帝國到 394 年；395 年起分為西羅馬（400 年快照用到 476 年）與東羅馬。`world_500` 的「Western Roman Empire」在不列顛，是 476 年以後的殘餘，不採用。
- 三國（221～279）分成魏、蜀、吳（範圍取自 Cliopatria）；西晉 280～316 用 300 年快照的「Jin」；五胡十六國 304～316 只有「Han Zhao」，317～438 用 400 年快照的「Sixteen Kingdoms」＋「Northern Liang」；東晉、劉宋、南齊（～499）用 400 年快照的「Jin」，南齊 500 年用快照的「Jin Empire」；北魏 439～499 用 400 年的華北各國，500 年用「Toba Wei」。
- 薩珊 224～299 沿用 200 年快照的帕提亞範圍，300 年快照的「Parthian Empire」當作薩珊。
- 匈人帝國只有 400 年快照（含標為其附屬的東哥德人、格皮德人、高加索阿蘭人）；日耳曼諸王國（西哥德、東哥德、汪達爾、勃艮第、蘇維匯、法蘭克）只用 500 年快照，建國到 499 年不顯示（400 年快照的同名民族在建國前、位置不同）。
- 貴霜 200～375、笈多 240～299、柔然 330～399、伐卡陀迦 500 年以前沒有快照，不顯示。
- 未加入：亞美尼亞、高句麗／百濟／新羅、倭（大和）、阿克蘇姆、希木葉爾、麥羅埃等（快照有，但本圖之前也沒有畫這些地區的政權）。

快照沒有涵蓋的年份或政權仍是手繪區塊：
貴霜 30～99 年、
阿契美尼德與馬其頓在快照之間的逐年變化等。點擊區塊可看每段疆域的來源（備註寫著快照檔名的就是快照資料）。

政權起訖年份以英文維基百科資訊框為準（2026-12 查核），差異如下，**未改動**：
孔雀王朝起始維基為約前 321 年（本圖前 322 年，依原始需求「約前 322」）；秦亡維基為前 206 年（本圖依中文史學慣例前 207 年）。法蘭克王國維基資訊框為約 509 年起（本圖以 481 年克洛維即位起算，因 500 年快照已有法蘭克王國）。
已依維基修正：希臘—巴克特里亞止於約前 120 年；努米底亞止於前 25 年。

## 目前版本的限制

- 海岸線是現代的（古代的海岸、河口、湖泊不同）。
- 楚漢十八諸侯與新朝末年群雄的範圍來自 Cliopatria 或粗略的手繪區塊，只是大概的位置。
- 501～1500 年主要用 Cliopatria，撒哈拉以南非洲與墨西哥南部部分政權用 historical-basemaps 1000～1500 年的快照（每個快照沿用到下一個，邊界只在快照年份準確）；兩者都沒有的地區（例如北美密西西比文化、安地斯的蒂瓦納庫與瓦里、部分小國）不畫；政權改名、併吞的年份以 Cliopatria 的取樣年份為準，可能與史書差幾年。
- 2001～2025 年：Cliopatria 只有 2000、2006、2014、2024 年四組資料，國界在這之間不會逐年變化（例如科索沃 2006 年起分開畫、南蘇丹 2011～2013 年是借用的範圍）；2025 年沿用 2024 年；俄羅斯占領的烏克蘭領土只是大略位置。
- 1501～2000 年：新政權的年份沒有逐一查證；疆域只畫 Cliopatria 有列的年份（例如波羅的海三國大致只有 1919～1939 與 1992 年以後），之間的年份不畫；19 世紀以後的殖民地範圍是大略的。
- 北印度前 100～前 2 年的範圍是借用的：甘婆王朝用 Cliopatria，北印度諸王國與羯陵伽借用前 1 年快照的範圍，都只是大概；馬圖拉一帶在前 91～前 28 年仍沒有資料。
- 快照把恆河流域與南印度的多個王國各合併成一塊「Hindu kingdoms」，本圖照用，名為北印度諸王國、南印度諸王國（轉換設定用 `bbox` 分開南北）。

### 海陸底圖重建（2026-12-16）

- 舊的 `land.geojson` 在北緯約 65、69、71 度與南緯約 16.5 度有接縫留下的細長「橋」，放大到北方時會畫出橫跨整張地圖的淺色帶。改用 Natural Earth 1:50m `ne_50m_land` 重建：去掉南緯 60 度以南的部分，Douglas-Peucker 簡化（容差 0.03 度），座標取到小數點後 2 位，去掉面積很小的島與湖；檔案約 350 KB。
