# 2026 期中選舉地圖

互動式美國選舉地圖，分參議院、眾議院、州長三個分頁。點「驢子」或「大象」會只顯示該黨具優勢的州，點地圖上的州會放大成該州的眾議院選區圖（每個選區依評級上色），並顯示候選人、民調和評級。

- 線上版（Claude Artifact）：https://claude.ai/artifact/K3UGnGZZZr4GfxXZW7G187
- 本機：2026 預測可直接用瀏覽器開啟 `index.html`；要切換到 2020–2024 年需透過伺服器開啟（例如在此資料夾執行 `python3 -m http.server`）

## 檔案

| 路徑 | 用途 |
|---|---|
| `template.html` | 頁面原始碼（樣式與程式） |
| `data/senate.json` `data/governor.json` `data/house.json` | 民調與評級資料 |
| `data/districts.json` | 435 個眾議院選區的評級、現任者與候選人（Likely/Lean/拉鋸取自 Cook，穩固席次依選區政黨傾向判定） |
| `data/results.json` | 實際開票結果層（見下方「實際結果」） |
| `data/district-map-sources.json` | 各州選區邊界的來源與採用的 2026 選區圖 |
| `geo/states-paths.json` | 各州 SVG 路徑，由 `tools/topo2svg.py` 從 us-atlas 的 `states-albers-10m.json` 轉出 |
| `geo/districts-paths.json` | 各州選區 SVG 路徑，由 `tools/districts2svg.mjs` 投影、`tools/thinpaths.py` 精簡 |
| `build.py` | 把模板、地圖與資料組成 `index.html`，並在 `seed/` 產生資料庫寫入批次 |
| `data/history/` | 2020–2024 選後結果：總統、參議院、州長（含奇數年州長選舉）、眾議院各選區 |
| `build_history.py` | 把歷史結果與當年選區圖組成 `history/<年>.json`，頁面切換年份時才載入 |
| `independents.py` | 無黨籍勝選者的處理（兩支 build_history 腳本共用）：勝者放在 `other`、評級為 `Other`（第三勢力色），`dem`／`rep` 只放兩黨候選人，參議員依所屬黨團判斷是否翻盤。直接執行可修正既有的 `history/*.json`（`python3 -I independents.py`，重複執行不會再改動） |
| `build_history_538.py` | 從 FiveThirtyEight election-results 的四個 CSV 產生 2000–2018 的 `history/<年>.json`（執行：`python3 build_history_538.py <CSV 資料夾>`；CSV 下載自 raw.githubusercontent.com/fivethirtyeight/election-results/main/） |
| `build_history_house_medsl.py` | 1982–1996 眾議院各選區結果（FiveThirtyEight 資料沒有這段）：讀 MIT Election Data + Science Lab 的「U.S. House 1976–2022」CSV（Harvard Dataverse，doi:10.7910/DVN/IG0UN2），只替換這 8 年 `history/<年>.json` 的 `house-*` 與 `comp.house`。執行：`python3 -I build_history_house_medsl.py <1976-2022-house.csv>`；跑過 `build_history_538.py` 之後要再跑一次。各年席次會與官方當選席次核對（不符就停止）。決選以決選結果為準；1996 年德州 13 個法院重劃選區以全黨派選舉與 12 月決選決定；路易斯安那州在初選直接勝出者沒有得票數（顯示為無對手）；紐約州的空白票與麻州的 OTHER（空白票）不算進得票率。無黨籍當選人（Sanders、1996 年的 Jo Ann Emerson）評級為 `Other`（第三勢力色），得票率在 `iPct`，州層級計入 `other`；只有無黨籍當選的州（佛蒙特）整州以第三勢力色顯示 |
| `build_history_house_wiki.py` | 1946–1974 眾議院各選區結果：讀英文維基百科各屆「United States House of Representatives elections」條目的原始碼（`action=raw`，各選區得票率轉錄自眾議院書記官處選舉統計），存成 `<年>.wiki` 放在同一個資料夾。只替換這 15 年 `history/<年>.json` 的 `house-*` 與 `comp.house`（沒有檔案的年份會新建，1960–1972 的總統結果保留）。執行：`python3 -I build_history_house_wiki.py <放 .wiki 的資料夾>`。各年各黨席次與官方數字核對，各州席次在同一次人口普查期間要一致（1972–74 與 1976 年核對），不符就停止。1960 年印第安納 5 區以眾議院重新計票後認定的 Roush 計入。全州多席合併選出的州（如 1962 年阿拉巴馬 8 席、新墨西哥、北達科他、夏威夷）每席一筆，得票率為各黨前 N 名合計；在已分區的州另加的全州席次編在最後一區之後。翻盤依維基百科標的 gain，重劃年（1952、1962、1972）不標。第三黨當選人（美國勞工黨 Marcantonio、無黨籍 Reams、1972 年獨立民主黨 Moakley）評級為 `Other` |
| `build_history_senate_wiki.py` | 1946–1974 參議院結果：讀英文維基百科各屆「United States Senate elections」條目的原始碼（`action=raw`）中的選情總表（Race summaries），存成 `<年>.wiki` 放在同一個資料夾。只替換這 15 年 `history/<年>.json` 的 `senate-*` 與 `comp.senate`，要在 `build_history_house_wiki.py` 之後執行。執行：`python3 -I build_history_senate_wiki.py <放 .wiki 的資料夾>`。同年同州第二場（多為補選）為 `senate-<州>-2`；只收當年舉行的補選。`comp.senate` 為選後席次（國會名錄的政黨分布，1962、1968 年依選舉結果而非開議時），另有 `seats`（1958 年以前 96 席、1958 年 98 席）、`IR`（與共和黨同一黨團的第三黨，1970–74 年保守黨 Buckley）、`I0`（不屬任何黨團，1952 年 Morse）與 `note`。每年兩黨在各場標的 gain 加總要等於選前選後席次差，不符就停止。1974 年新罕布夏州以 1975 年 9 月重選結果（Durkin）計入；1970 年 Buckley 與 Byrd Jr. 評級為 `Other`，翻盤依所屬黨團判斷 |
| `build_history_gov_wiki.py` | 1946–1995 州長結果（FiveThirtyEight 資料從 1996 年才開始）：讀英文維基百科 1942–1995 各年「United States gubernatorial elections」總表（`<年>.wiki`），並以各州選舉條目（`<年>-<州>.wiki`，年為列出該場選舉的總表年份）的資訊框逐場核對勝者、政黨與得票率。只替換 1946–1994 這 25 年 `history/<年>.json` 的 `gov-*` 與 `comp.gov`。執行：`python3 -I build_history_gov_wiki.py <總表資料夾> <各州條目資料夾>`。偶數年檔案另含次年奇數年選舉（肯塔基、路易斯安那、密西西比、紐澤西、維吉尼亞，以及 1959 年夏威夷建州首選），`oddYear` 標示年份；路易斯安那州冬春兩季舉行的選舉歸入舉行當年。南方各州表中的民主黨初選不採用，只取大選；兩來源不一致或解析不了的少數場次在腳本開頭逐一列出取捨（例如 1966 年喬治亞州由州議會選出 Maddox、1952 年德州 Shivers 兩黨票線合計）。1969 年馬里蘭由州議會選出 Mandel，不是普選，不列入。`comp.gov` 依各州最近一次當選人的政黨推算（不含任期中的繼任），與維基百科各年 11 月選後席次核對，唯一差異 1988 年亞利桑那（州長遭罷黜由民主黨繼任）寫在腳本裡；1958 年以前只有 48 州。無黨籍當選人（1974、1994 年緬因，1990 年阿拉斯加、康乃狄克）評級為 `Other`；第三黨或同黨的第二名放在 `other` |
| `build_history_pres_wiki.py` | 1948–1956 總統各州結果（其他來源都從 1960 年開始）：讀英文維基百科「1948／1952／1956 United States presidential election」條目原始碼（`action=raw`）的各州結果表（轉錄自 Dave Leip's Atlas），存成 `<年>.wiki` 放在同一個資料夾。只替換這 3 年 `history/<年>.json` 的 `pres-*` 與 `comp.pres`，參眾兩院與州長結果保留。執行：`python3 -I build_history_pres_wiki.py <放 .wiki 的資料夾> [presidential_margins.csv]`，之後再跑 `faithless.py`。各州選舉人票數（1940／1950 年人口普查分配，48 州共 531 票）、各候選人選舉人票與國會官方計票、兩黨全國得票與表格總計列不符就停止；加上第二個參數時，各州兩黨得票與總票數再與 eigentaylor/margin-matters 的 CSV（1960–1972 的來源）逐州比對。1948 年阿拉巴馬州 Truman 不在選票上（民主黨得票率留空），路易斯安那、密西西比、南卡羅來納三州 Thurmond 占用民主黨票線，各加附註。1956 年第三欄是來源合併的「T. Coleman Andrews／未承諾選舉人」 |
| `faithless.py` | 不忠實選舉人、棄權與 1960 年阿拉巴馬州未承諾選舉人：在各州記錄實際投出的選舉人票（`evSplit`，O 為兩黨以外）與附註，並設定 `comp.pres.O`（兩黨以外得票）或 `comp.pres.abstain`（2000 年華府 1 票棄權）。涵蓋 1948 田納西、1956 阿拉巴馬、1960 阿拉巴馬／密西西比／奧克拉荷馬、1968 北卡、1972 維吉尼亞、1976 華盛頓、1988 西維吉尼亞、2000 華府、2004 明尼蘇達、2016 夏威夷／德州／華盛頓。每年各州實際投出的票加總要等於官方計票，不符就停止。在各 build_history 腳本之後執行：`python3 -I faithless.py`（重複執行不會再改動） |
| `data/history/house-names-1982-1996.json` | 1982–1996 當選人姓名（原始 CSV 為全大寫且有錯字）：依 Wikipedia 各年選舉結果表，找不到時用相鄰年份資料的拼法，鍵為 `年-州-選區號` |
| `geo/districts-<年>.json` | 2020、2022、2024 當年實際使用的眾議院選區圖 |

## 資料更新方式

線上版會即時讀取 Artifact 資料庫（`races/<chamber>-<州>` 與 `meta/summary`），所以更新資料不需要重新發布頁面。只有擁有者（編輯權限）能寫入，檢視者唯讀。

定期更新的步驟：

1. 用網路搜尋最新民調與評級（Cook Political Report、RealClearPolling、Decision Desk HQ、Silver Bulletin、Polymarket、Kalshi、新聞），更新 `data/*.json`（含 `districts.json` 的選區評級）中有變動的欄位與各檔的 `updated` 日期。`build.py` 會依完整的選區清單重算各州的評級分類數。不得編造民調；查不到的就保留原值。
2. 用 `ArtifactData` 的 `list` 讀取 `races`（`limit: 1000`）與 `meta` 兩個集合，把每份文件的 `version` 寫成 `seed/versions.json`，格式為 `{"races/senate-TX": 3, "meta/summary": 1}`。
3. 執行 `python3 build.py`，再把 `seed/batch*.json` 的內容逐批當作 `ArtifactData` `batch` 的 `writes` 送出。
4. commit 並 push `data/` 與 `index.html`。

資料欄位格式：見各 JSON 檔；評級只能是 `Safe D`、`Likely D`、`Lean D`、`Toss-up`、`Lean R`、`Likely R`、`Safe R`。

## 實際結果（預測 vs 實際）

`data/results.json` 存放開票結果，不會改動任何預測、民調或評級欄位。結構：`updated`、`source`、`asOf`、`races`、`totals`。`races` 的鍵為 `senate-XX`、`gov-XX`、`house-XX-N`（N 為 `districts.json` 的選區號，全州一席者為 1），每筆含 `status`（pending / counting / runoff / called）、`called`（D / R / I / null）、`calledBy`、`dem` `rep` `other`（票數）、`demPct` `repPct`、`pctReporting`、`note`、`asOf`。選填：`ind` `indName` `indPct` 為兩大黨以外得票最高的候選人（票數仍含在 `other` 內，頁面會分開列出；只有 `indName` 時顯示為「其他（含無黨籍 某某）」）；`runoff` 為決選結果 `{date, dem, rep, demPct, repPct, source}`，需手動補上，決選定案後把 `status` 改為 called 並填 `called`。檔案已預填所有競賽（皆 pending）。

- `build.py` 把結果併入：參議院、州長文件新增 `actual`；眾議院州文件新增 `actual`（以選區號為鍵）；`meta/summary` 新增 `results`（updated、asOf、source 與已確定席次 totals，totals 由 build 依已確定競賽重算）。缺檔或缺鍵一律視為 pending。
- 頁面右上角「預測 / 實際」切換地圖模式：實際模式依確定勝者上色（斜線 = 計票中、依領先者），並顯示計分板（各院已確定席次、預測命中率不含拉鋸、賽前控制權機率）。州與選區面板有「預測 vs 實際」對照與命中／落空判定。參議院與州長席次僅計本次改選。
- 更新流程：編輯 `data/results.json` → `python3 build.py` → 依上方步驟用 `ArtifactData` 批次寫入（頁面會即時同步，不必重新發布）；僅在 `template.html` 有改動時才需重新發布頁面。

### 抓取 NBC 開票結果

`python3 tools/fetch_nbc_results.py` 從 NBC News 公開結果頁（senate / governor / house-results 內嵌的 `__NEXT_DATA__`）解析各競賽，就地更新 `data/results.json`。只有 NBC 明確標示勝者才填 `called`（依政黨代碼對應 D / R / I，非兩大黨者為 I）；已確定的競賽不會被降級；NBC 標示決選、或路易斯安那／喬治亞州開完票仍無人過半時，狀態設為 runoff，之後不會被改回計票中；兩大黨以外得票最高者存為 `ind` `indName` `indPct`；手動補上的 `runoff` 與 `indName` 會保留；可重複執行（只有內容有變才改動該筆與 `asOf`）。頁面取不到內嵌資料時略過該院，不會嘗試繞過任何驗證。可用 `--dir 資料夾` 改讀已下載的 `senate.html`、`governor.html`、`house.html`。執行後接 `python3 build.py` 與上方的資料庫批次寫入。
