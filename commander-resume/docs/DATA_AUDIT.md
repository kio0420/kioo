# 資料授權與欄位盤點報告（T02 Data Audit）

- **查閱／計算日期**：2026-12-29（UTC）
- **盤點範圍**：
  - 本機 CDB13／CDB90 資料集：`/home/antigravity/commander-resume/data/raw/cdb13/`（`version.csv` 為 `10.8.0`）
  - 外部授權查證：HCED（`https://doi.org/10.25384/SAGE.c.6149278.v4`）、英文維基百科版權政策頁（`https://en.wikipedia.org/wiki/Wikipedia:Copyrights`）
- **統計方法**：所有筆數、編碼分布、缺值比例與交叉統計皆以 Python 3 標準庫（`csv`、`json`、`pathlib`、`collections`）直接讀取 CSV／JSON 原檔實算，未作估算或插補。

---

## 1. 資料授權與引用盤點

### 1.1 CDB13／CDB90（主要資料）

> **名詞與來源說明**：`SPEC.md` 第 2 節連結至 `https://github.com/jrnold/CDB13`；本機 `data/raw/cdb13/README.md`（第 1、11–12 行）說明本資料集原名 `CDB13`，現倉庫與引用名稱已更名為 **`CDB90`**（`https://github.com/jrnold/CDB90`，版本 `10.8.0`）。

| 項目 | 授權／內容 | 原文位置（本機路徑與行號／欄位） |
|---|---|---|
| **程式碼授權** | **MIT License**（Copyright © 2013–2026 Jeffrey B. Arnold）；例外：`load-sqlite.py` 取自 `okfn/dptools`，上游未標註授權 | `/home/antigravity/commander-resume/data/raw/cdb13/LICENSE`（L1–22）；`README.md`（L7、L94–95） |
| **衍生資料授權**（`data/` 與 `datapackage.json`） | **CC0 1.0 Universal**（Public Domain Dedication，放棄一切著作權與鄰接權）；內含源自 **Wikidata** 的連結與座標亦屬 **CC0** | `/home/antigravity/commander-resume/data/raw/cdb13/data/LICENSE.md`（L1–10）；`datapackage.json`（`licenses[0].name = "CC0-1.0"`）；`zenodo/metadata.json`（`"license": "cc0-1.0"`）；`zenodo/README.md`（L4、L23–24）；`README.md`（L6、L96–98） |
| **原始 CDB90 資料授權**（`src-data/M000121/`） | **美國聯邦政府公有領域（Public Domain）**：由美國陸軍概念分析署（US Army Concepts Analysis Agency, CAA）製作，經 NTIS 與 DTIC（`ADM-000121`，1991-04-30，核准公開發行 `APPROVED FOR PUBLIC RELEASE`）發布 | `/home/antigravity/commander-resume/data/raw/cdb13/src-data/M000121/LICENSE.md`（L1–6）；`src-data/docs/AD1038724.md`（L19、L48、L60）；`src-data/M000121/README.TXT`（L1–6） |
| **引用要求** | CC0 1.0 不具法律強制署名義務，但建議依學術慣例引用整理者與原始報告；本機 `CITATION.cff`（L1–30）與 `README.md`（L67–76）提供標準引用格式（兩者版本號略異，詳見下方異常說明） | `/home/antigravity/commander-resume/data/raw/cdb13/CITATION.cff`（L1–30）；`README.md`（L67–76）；`zenodo/metadata.json`（`references` 欄位） |

**引用書目（依本機檔案記錄）**：
1. 衍生資料集（`CITATION.cff`，L3–12）：Arnold, Jeffrey B. (2026). *CDB90: A tidy, open-data version of the CAA Database of Battles (1990)* (Version `10.8.0`, `date-released: 2026-11-03`). Zenodo DOI: `10.5281/zenodo.23928303`。（註：`README.md` L74–75 仍保留舊版範例引用 `Version 10.5.0` / `10.5281/zenodo.23931975`。）
2. 原始資料（`CITATION.cff` L23–29；`zenodo/metadata.json` `references`）：U.S. Army Concepts Analysis Agency (1991). *Database of Battles, Version 1990 (Computer Diskette)*. DTIC `ADM-000121`；並參照 Helmbold, Robert (1993), DTIC `ADA279069`。

**專案匯入結論**：本機資料屬 **Public Domain + CC0 1.0**，可自由清理、建模、靜態匯出與公開展示，無 ShareAlike 傳染條款或商業限制。

---

### 1.2 HCED（補充非西方戰役資料）

- **目標網址**：`https://doi.org/10.25384/SAGE.c.6149278.v4`
- **查閱日期**：2026-12-29

| 查證管道 | 查閱結果與授權／取得方式 | 來源網址／API 位置 |
|---|---|---|
| **直接存取 DOI 與 Figshare 網頁／API** | **無法連線／待確認**：DOI 轉址（HTTP 302）至 `https://sage.figshare.com/collections/Conflict_Events_Worldwide_Since_1468BC_Introducing_the_Historical_Conflict_Event_Dataset/6149278/4` 後，Figshare 網頁與 `api.figshare.com/v2/collections/6149278` 皆回傳 **HTTP 403 Forbidden**（`server: awselb/2.0`）。目前環境**無法下載資料檔**，亦無法確認壓縮包內實際檔案格式、欄位規格或個別檔案是否另有授權備註。 | `https://doi.org/10.25384/SAGE.c.6149278.v4`；`https://sage.figshare.com/collections/.../6149278/4`；`https://api.figshare.com/v2/collections/6149278` |
| **DataCite 官方 DOI Metadata API** | 可正常讀取集合層級書目與授權中繼資料：<br>- 標題：*Conflict Events Worldwide Since 1468BC: Introducing the Historical Conflict Event Dataset*<br>- 作者：Charles Miller, K. Shuvo Bakar<br>- 出版者／年份：SAGE Journals（2023；建立日 `2023-02-17`）<br>- 授權：**Creative Commons Attribution 4.0 International（`cc-by-4.0`）**（`attributes.rightsList[0].rightsIdentifier = "cc-by-4.0"`, `rightsUri = "https://creativecommons.org/licenses/by/4.0/legalcode"`）<br>- 關聯論文 DOI：`10.1177/00220027221119085`（`IsSupplementTo`） | `https://api.datacite.org/dois/10.25384/SAGE.c.6149278.v4`（`data.attributes.rightsList`、`creators`、`relatedIdentifiers`） |
| **Crossref API（關聯論文）** | 論文刊登於 *Journal of Conflict Resolution*（2022-08-15），文字與資料探勘（TDM）授權指向 SAGE 政策頁。 | `https://api.crossref.org/works/10.1177/00220027221119085` |

**專案匯入結論**：依 DataCite 紀錄，HCED 集合為 **CC BY 4.0**（使用時須標明原作者與出處），但因本沙盒對 `sage.figshare.com` 受 HTTP 403 阻擋，**實際檔案取得方式與內容仍待人工或無限制環境下載確認**；依 `SPEC.md` 原則目前暫不匯入。

---

### 1.3 維基百科戰役資料（僅供線索）

- **查閱來源**：`https://en.wikipedia.org/wiki/Wikipedia:Copyrights`（透過 MediaWiki API `action=parse&page=Wikipedia:Copyrights&prop=wikitext` 取得全文，查閱日期：**2026-12-29**）
- **授權條款**：
  1. **條文文字**：雙重授權於 **Creative Commons Attribution-ShareAlike 4.0 International（CC BY-SA 4.0）**（`https://creativecommons.org/licenses/by-sa/4.0/`）及（除另有標示僅適用 CC BY-SA 者外）**GNU Free Documentation License（GFDL）**（無固定章節與封面文字）。
  2. **再使用義務**（原文 `== Reusers' rights and obligations ==` → `===Re-use of text===`）：
     - **Attribution（署名）**：須提供原條目連結／URL、符合授權之穩定線上複本或作者清單。
     - **ShareAlike / Copyleft（相同方式分享）**：任何對維基百科文字的修改或衍生作品，**必須以 CC BY-SA 4.0 或更新版本釋出**。
     - **Indicate changes & Licensing notice**：須合理標明修改處，並附上 CC BY-SA 授權聲明與條款連結。
  3. **非文字媒體與合理使用限制**（原文 `===Re-use of non-text media===`、`=== Non-free materials and special requirements ===`）：
     - 圖片／影音各有獨立授權，不必然適用 CC BY-SA。
     - 條目中引用之「合理使用（fair use）」或非自由內容（non-free content）**不適用 CC BY-SA／GFDL**，外部再使用須自行承擔著作權審查。
     - Wikipedia／Wikimedia 商標需基金會書面許可。
- **對本專案之影響**：若直接複製或改寫維基百科文字（例如履歷生平或戰役敘事），整個衍生內容將受 **CC BY-SA 4.0** 約束（與 CC0 1.0／MIT 不相容）。依 `SPEC.md` 第 2 節，維基百科僅作為查證線索與原始文獻入口；實作時應以 **Wikidata（CC0）** 識別碼、公有領域資料或另行查證歷史文獻重寫文字，避免直接搬運維基百科內文。

---

## 2. CDB13／CDB90 真實資料盤點

### 2.1 資料表結構、筆數、主鍵與關聯方式

本機 `/home/antigravity/commander-resume/data/raw/cdb13/data/` 包含 `relational/`（15 張主要資料表 + 18 張 `enum_*.csv` 代碼表 + 1 張 `version.csv`）與 `flat/`（3 張分析用展平表，各附 `.csv` 與 `.parquet`）。經 Python 實測，各表主鍵唯一性皆為 **True（0 筆重複）**。

#### (A) 展平表（`data/raw/cdb13/data/flat/*.csv`）

| 檔名 | 筆數 | 欄位數 | 主鍵 | 關聯與用途說明 |
|---|---:|---:|---|---|
| `battles.csv` | 660 | 67 | `isqno` | 每戰役一列；合併 `battles`、`battle_durations`、`front_widths`（首列）、`battle_coordinates`、主要 `battle_links` 與雙方兵力／傷亡加總 |
| `sides.csv` | 1,320 | 42 | `(isqno, is_attacker)` | 每戰役每方（攻／守）一列；`is_attacker` 為 `"true"`（660）／`"false"`（660）；合併 `belligerents`、`commanders` 分號彙整字串 `commander_names`、`outcome` 及戰役基本資訊 |
| `narratives.csv` | 610 | 8 | `isqno` | 僅涵蓋 610 場有 OCR 敘事文本的戰役（585 場來自 HERO 1–600 卷、戰役 601、及 24 場來自 1988 年報告的 602–625） |

#### (B) 關聯表（`data/raw/cdb13/data/relational/*.csv`）

| 檔名 | 筆數 | 欄位數 | 主鍵（實測 0 重複） | 外鍵／關聯方式 |
|---|---:|---:|---|---|
| `battles.csv` | 660 | 49 | `isqno` | 中心表；`parent` 自關聯至母戰役 `isqno`（36 筆為子／重複戰役） |
| `belligerents.csv` | 1,320 | 34 | `(isqno, attacker)` | `isqno → battles.isqno`；`attacker` 為 `"1"`（攻方 660）／`"0"`（守方 660） |
| `commanders.csv` | 1,358 | 5 | `(isqno, attacker, commanders)` | `(isqno, attacker) → belligerents`；含 95 列 `commanders` 為空字串的佔位列 |
| `commander_links.csv` | 1,158 | 8 | `(isqno, attacker, commanders)` | 對應 `commanders` 非空列（1,263 列）之 Wikidata 消歧連結（覆蓋率 91.69%） |
| `battle_actors.csv` | 1,337 | 4 | `(isqno, attacker, n)` | 參戰政治實體／非國家行為者；聯軍方會有 `n = 1, 2` 多列 |
| `battle_dyads.csv` | 678 | 7 | `(isqno, attacker, defender)` | 攻守雙邊行為者配對（含權重 `wt = 1 / dyads數` 與 `primary` 旗標） |
| `battle_durations.csv` | 660 | 6 | `isqno` | 由 `active_periods` 彙算之起迄與中點時間、持續天數（`duration1`、`duration2`） |
| `active_periods.csv` | 830 | 9 | `(isqno, atp_number)` | 戰役活躍時段（每場 1 至多筆） |
| `front_widths.csv` | 692 | 6 | `(isqno, front_number)` | 戰線寬度（km）觀測（`front_number = 1` 為開戰時） |
| `terrain.csv` | 789 | 5 | `(isqno, terrano)` | 地形描述（650 場有列、10 場無列；511 場 1 列、139 場 2 列） |
| `weather.csv` | 787 | 7 | `(isqno, wxno)` | 天氣與氣候（660 場皆有列；537 場 1 列、119 場 2 列、4 場 3 列） |
| `battle_coordinates.csv` | 660 | 5 | `isqno` | 來自 Wikidata（CC0）之經緯度與 `precision` |
| `battle_links.csv` | 725 | 5 | `(isqno, wikidata_id)` | 每場 1 至多個 Wikidata／Wikipedia 連結（覆蓋 660 場戰役） |
| `battle_narratives.csv` | 610 | 7 | `isqno` | HERO 敘事、`significance`、`sources` |
| `data_notes.csv` | 82 | 7 | 無單一主鍵（註記清單） | 記錄 `table_name`／`column_name` 已知錯誤或異議來源（67 筆在 `commanders`，其中 `uri` 48、`commanders` 19） |
| `version.csv` | 1 | 1 | — | 值為 `"10.8.0"` |
| `enum_*.csv`（18 檔） | 2–12 | 2 | `value` | 各代碼欄位之對照表（`aeroa`、`cea`、`codead`、`crit`、`post`、`postype`、`pri`、`reso`、`surpa`、`terra1`–`3`、`wina`、`wx1`–`5`） |

---

### 2.2 核心欄位名稱、編碼值與精確缺值比例

以下統計母體除特別註明外，戰役層級為 **N = 660**，攻守方層級（`belligerents`／`sides`）為 **N = 1,320**。

#### (1) 勝敗結果與判定標準

| 欄位（檔案） | 原始編碼值 | 意義（依 `enum_*.csv`／`CDB90DEF.csv`） | 筆數 | 佔比（%） |
|---|---|---|---:|---:|
| **`battles.wina`** | `1` | 攻方勝（attacker win） | 398 | 60.30% |
| （N = 660） | `-1` | 攻方敗（attacker loss / defender win） | 217 | 32.88% |
| | `0` | **不分／平手（draw）** | **43** | **6.52%** |
| | `""`（空值） | **缺值**（`isqno = 640 HIRAM`, `656 JERUSALEM CORRIDOR`） | **2** | **0.30%** |
| **`sides.outcome`** | `1` | 該方勝 | 615 | 46.59% |
| （N = 1,320） | `-1` | 該方敗 | 615 | 46.59% |
| | `0` | **不分／平手（draw）** | **86** | **6.52%** |
| | `""`（空值） | **缺值**（對應上述 2 場） | **4** | **0.30%** |
| **`battles.crit`** | `1` | 勝負判準明確（clear cut） | 465 | 70.45% |
| （N = 660） | `2` | 勝負判準不明確（not clear cut） | 136 | 20.61% |
| | `0` | 未提供（not available，`CDB90DEF.csv` L97；註：`enum_crit.csv` 未列 `0`） | 59 | 8.94% |
| **`belligerents.ach`** | `0`–`10`（整數） | 任務達成度（1–10 分，`0` 表未知，無空字串） | 1,320 | 100.00% 非空 |
| **`belligerents.reso1`** | `PP`/`RR`/`WD`/`BB`/`WL`/`SS`/`AA`/`PS` | 主要戰果態樣（如 `SS`=Stalemate 88 筆） | 1,184 | 89.70% |
| （N = 1,320） | `""`（空值） | 缺值／不適用 | 136 | 10.30% |

> **小結**：`wina = 0`（Draw）佔 **43 / 660（6.52%）**，若排除 2 場缺值，在已知結果（658 場）中佔 **6.53%**。另計入「戰果明確性」`crit = 2` 有 136 場（20.61%），這對 T01 決定如何處理 Draw 與不確定性模型至關重要。

#### (2) 兵力與可計算兵力比（`flat/battles.csv` & `relational/belligerents.csv`）

| 欄位 | 非缺值筆數 | 缺值筆數（N） | 缺值比例（%） | 數值特徵／備註 |
|---|---:|---:|---:|---|
| `battles.attacker_str`（攻方總兵力） | 659 | 1 | 0.15% | 0 筆為 0；範圍 189 – 2,200,000（僅 `isqno=657 ARDENNES` 缺值） |
| `battles.defender_str`（守方總兵力） | 659 | 1 | 0.15% | 0 筆為 0；範圍 155 – 1,372,000（僅 `isqno=657 ARDENNES` 缺值） |
| **可計算兵力比**（攻守兵力皆非空且 > 0） | **659** | **1** | **0.15%** | **完整率 99.85%**；若再要求 `wina` 非缺值，兩者兼具共 **657 / 660（99.55%）** |
| `battles.attacker_cas`（攻方傷亡） | 654 | 6 | 0.91% | 0 筆為 0；範圍 6 – 670,000 |
| `battles.defender_cas`（守方傷亡） | 656 | 4 | 0.61% | 0 筆為 0；範圍 1 – 885,000 |
| `belligerents.intst`（開戰初期兵力） | 1,063 | 257 | 19.47% | 近兩成缺初期兵力，故主模型應優先評估 `str` 並注意 `code` 定義差異 |
| `belligerents.code`（`str` 定義代碼） | 1,318 | 2 | 0.15% | `1`（總兵力即初期兵力）= 986；`3`（總投入兵力）= 328；`2`（日均兵力）= 4；空值 = 2 |

> **兵力優勢與勝敗粗統計**（N = 660）：兵力較多方獲勝 **363 場（55.00%）**、兵力較少方逆轉勝 **240 場（36.36%）**、平手 **42 場（6.36%）**、雙方兵力相等 **12 場（1.82%）**、兵力或勝負缺值 **3 場（0.45%）**。

#### (3) 攻守角色、工事（防御態勢）、地形、天氣與年代

- **攻守角色**：
  - `belligerents.attacker`（`1` 攻方 = 660、`0` 守方 = 660，缺值 **0 / 0.00%**）與 `sides.is_attacker`（`true` = 660、`false` = 660，缺值 **0 / 0.00%**）完全一對一對稱；`attacker_actors`／`defender_actors` 缺值皆為 **0（0.00%）**。
- **工事與防禦態勢（`battles.csv`）**：
  - `post1`（主防禦態勢，代表工事等級）：`HD`（Hasty defense，倉促防禦）= 293（44.39%）、`FD`（Fortified defense，設防／築壘防禦）= 179（27.12%）、`PD`（Prepared defense，預備陣地防禦）= 164（24.85%）、`DL`（Delaying action，遲滯作戰）= 20（3.03%）、`WD`（Withdrawal，撤退）= 2（0.30%）、**缺值 = 2（0.30%）**（`isqno = 657, 658`）。
  - `post2`（次防禦態勢）：非空 124 筆（`PD`=70, `FD`=34, `DL`=18, `WD`=2）、**缺值 = 536（81.21%）**（多數戰役僅單一態勢 `postype=0`）。
  - `postype`（態勢類型）：`0`（單一）= 501、`1`（組合）= 70、`2`（平均混合）= 42、`9`（多態勢但形式未知）= 47，缺值 0（0.00%）。
  - `front`／`depth`／`time`（態勢隨戰線／縱深／時間變化）：各缺值 **47（7.12%）**（`0` 約 569–584 筆，`1` 約 29–44 筆）。
  - `fortsa`（工事對結果影響程度，-4 至 +4 利攻／利守）：`-2`=10、`-1`=324、`0`=286、`1`=5、**缺值 = 35（5.30%）**。
- **戰線寬度與戰術優勢（補充參考）**：
  - `front_width_attacker` 缺值 **14（2.12%）**；`front_width_defender` 缺值 **44（6.67%）**；`kmda`（攻方推進距離）缺值 **26（3.94%）**。
  - `surpa`（奇襲）缺值 **0（0.00%）**；`aeroa`（空中優勢）、`cea`（戰鬥效能）、`leada`（領導優勢）、`fprepa`（兵力優勢影響，註見異常清單）、`terra`（地形影響）、`wxa`（天氣影響）各自皆缺值 **35（5.30%）**。
- **地形（`relational/terrain.csv`，789 列；戰役層級 N = 660）**：
  - **缺列狀況**：**10 場戰役（1.52%）**在 `terrain.csv` 完全無資料（`isqno = 626–635`，韓戰等 CDB90 新增戰役）；另有 511 場 1 列、139 場 2 列。
  - **主地形列（`terrano = 1`，650 場）及全戰役缺值**：
    - `terra1`（起伏）：`R`（Rolling 起伏）= 400、`G`（Rugged 崎嶇）= 131、`F`（Flat 平坦）= 113、空白 = 6。若計全 660 場（無列 10 + 首列空 6），**缺值 16 場（2.42%）**（若任一列有值即計，僅 14 場全空 = 2.12%）。
    - `terra2`（植被／地表）：`M`（Mixed 混合）= 497、`B`（Bare 裸露）= 78、`D`（Desert 沙漠）= 33、`W`（Heavily Wooded 密林）= 32、空白 = 10。合計首列缺值 **20 場（3.03%）**。
    - `terra3`（特殊地形）：`U`（Urban 城鎮）= 7（全表 12 列）、`D`（Dunes 沙丘）= 2、`M`（Marsh 沼澤）= 1（全表 2 列）、空白 = 640；合計首列空白／無列達 **650 場（98.48%）**（因為多數非特殊地形原本就留空／編碼為 `0`）。
- **天氣（`relational/weather.csv`，787 列；戰役層級 N = 660）**：
  - 660 場皆至少有 1 列（537 場 1 列、119 場 2 列、4 場 3 列）。
  - 以主天氣列（`wxno = 1`，660 場）統計：
    - `wx1`（乾濕）：`D`（Dry）= 509、`W`（Wet）= 150、**缺值 = 1（0.15%）**。
    - `wx2`（雲量／降水強度）：`S`（Sunny）= 438、`L`（Light Precip）= 95、`H`（Heavy Precip）= 49、`O`（Overcast）= 0、**缺值 = 78（11.82%）**（所有列皆缺者 59 場 = 8.94%）。
    - `wx3`（溫度）：`T`（Temperate）= 499、`H`（Hot）= 91、`C`（Cold）= 69、**缺值 = 1（0.15%）**。
    - `wx4`（季節）：`S`（Summer）= 237、`F`（Fall）= 210、`$`（Spring，特殊字元編碼）= 127、`W`（Winter）= 86、**缺值 = 0（0.00%）**。
    - `wx5`（氣候帶）：`T`（Temperate）= 635、`D`（Desert）= 20、`E`（Tropical/Equatorial）= 5、**缺值 = 0（0.00%）**。
- **年代（`battle_durations.csv`／`flat/battles.csv` `datetime`）**：
  - 日期時間欄位（`datetime_min`、`datetime_max`、`datetime`、`duration1`、`duration2`）缺值皆為 **0（0.00%）**。
  - **年份範圍**：**1600 年 – 1982 年**（注意：`isqno=645 BEKKA VALLEY` 為 **1982 年**，超出文件常稱的「1600–1973」）。
  - **各百年區間筆數**（依 `datetime` 年份）：
    - **1600–1699 年**（17 世紀區間，含 1600 年 1 場）：**48 場（7.27%）**
    - **1700–1799 年**（18 世紀區間）：**65 場（9.85%）**
    - **1800–1899 年**（19 世紀區間，含 1800 年 3 場）：**126 場（19.09%）**
    - **1900–1982 年**（20 世紀區間，含 1900 年 2 場）：**421 場（63.79%）**

#### (4) 指揮官欄位格式、缺值與多人／聯軍指揮比例

| 層級／欄位 | 統計結果 | 格式與實測細節 |
|---|---|---|
| **方層級文字欄位**（`sides.co` / `belligerents.co`，N = 1,320） | **缺值 95 筆（7.20%）**；非空 1,225 筆（92.80%） | 1,225 筆 **100% 全大寫**；**673 筆（54.94%）**以軍階縮寫開頭（如 `GEN`、`LG`、`GFM`、`COL`、`MAJ`）；多人分隔符號混用 `&`（33 次）、`AND`（3 次）、`,`（2 次） |
| **方層級正規化欄位**（`sides.commander_names`，N = 1,320） | **缺值 95 筆（7.20%）**；非空 1,225 筆（92.80%） | 由 `commanders.csv` 拆出後按字母序以 `"; "` 串接；同一人物在不同戰役可能帶不同軍階或拼寫（待 T04 消歧） |
| **戰役層級缺值**（N = 660） | 雙方皆有指揮官：**601 場（91.06%）**<br>僅單方有指揮官：**23 場（3.48%）**<br>雙方皆缺指揮官：**36 場（5.45%）** | 缺指揮官戰役集中於 CDB90 新增之現代戰役（如 `is_hero = 0` 部分場次） |
| **關聯表 `commanders.csv`** | 總計 1,358 列（含 95 列空字串佔位），**非空列 1,263 列**，不重複名稱字串 **663 個** | `commander_links.csv` 對應其中 **1,158 列（91.69%）** 至 **553 個不重複 Wikidata 人物**（可信度：`high` 1,036、`medium` 109、`low` 13）；另有 105 列無法識別或無 Wikidata 條目 |
| **單一指揮官 vs 多人指揮**（依 `commanders.csv` 非空列） | **方層級（N = 1,320）**：<br>- 0 位：95（7.20%）<br>- 1 位：1,189（90.08%）<br>- 2 位：34（2.58%）<br>- 3 位：2（0.15%）<br>（有紀錄之 1,225 方中，單人佔 **97.06%**、多人佔 **2.94%**） | **戰役層級（N = 660）**：至少一方有 ≥2 位指揮官共 **31 場（4.70%）** |
| **聯軍／多行為者（Coalition）**（依 `battle_actors.csv`） | **方層級**：1 個行為者 1,303 方（98.71%）；2 個行為者（聯軍）17 方（1.29%）<br>**戰役層級**：至少一方為聯軍共 **16 場（2.42%）** | 在 36 個「多人指揮方」中，**15 個為跨國聯軍共同指揮**（如 `MARLBOROUGH & EUGENE` 代表 `England & Holy Roman Empire`），**21 個為單一國家內多位指揮官共掌**（如 `CONDE & TURENNE` 代表 `France`） |

---

### 2.3 地區／國家／戰爭偏差

#### (1) 戰爭集中度（`battles.war4`，共 64 場戰爭）

| 戰爭名稱（`war4`） | 戰役筆數 | 佔全體比例（%） |
|---|---:|---:|
| World War II of 1939–1945 | 192 | 29.09% |
| World War I of 1914–1918 | 124 | 18.79% |
| U.S. Civil War of 1861–1865 | 49 | 7.42% |
| Yom Kippur War of 1973 | 33 | 5.00% |
| Six Day War of 1967 | 22 | 3.33% |
| Thirty Years' War of 1618–1648 | 18 | 2.73% |
| Seven Years' War of 1754–1763 | 18 | 2.73% |
| American Revolutionary War of 1775–1783 | 14 | 2.12% |
| War of the First Coalition of 1792–1797 | 13 | 1.97% |
| Korean War of 1950–1953 | 11 | 1.67% |
| 其餘 54 場戰爭合計 | 166 | 25.15% |

> **集中度偏斜**：僅 **一次世界大戰＋二次世界大戰** 就佔 **316 / 660 場（47.88%）**；前五大戰爭合計佔 **420 / 660 場（63.64%）**。

#### (2) 地理戰區分布（依全部 99 個 `locn` 與座標人工核對分類，N = 660）

| 地理區域 | 戰役筆數 | 佔比（%） | 主要涵蓋 `locn` 範例 |
|---|---:|---:|---|
| **歐洲（含俄國／蘇聯／歐陸土耳其）** | 413 | 62.58% | `FRANCE` (125), `ITALY` (72), `GERMANY` (25), `USSR` (23), `AUSTRIA` (14) |
| **中東與北非（含安納托利亞／高加索）** | 95 | 14.39% | `EGYPT` (34), `SYRIA` (20), `SINAI` (8), `TUNISIA` (6), `GOLAN` (6), `PALESTINE` (6), `JORDAN` (6) |
| **北美（美國與加拿大）** | 71 | 10.76% | `VIRGINIA` (27), `TENNESSEE` (6), `CANADA` (5), `SOUTH CAROLINA` (4), `GEORGIA` (4) |
| **亞太地區** | 58 | 8.79% | `OKINAWA` (28), `KOREA` (12), `MANCHURIA` (11), `JAPAN` (4), `BENGAL` (1), `MALAYA` (1), `VIET NAM` (1) |
| **拉丁美洲與加勒比海** | 13 | 1.97% | `MEXICO` (6), `PERU` (2), `QUITO` (2), `COLUMBIA` (1), `VENEZUELA` (1), `CUBA` (1) |
| **撒哈拉以南非洲** | 10 | 1.52% | `SOUTH AFRICA` (5), `ZULULAND` (2), `TRANSVAAL` (1), `THE SUDAN` (1), `ETHIOPIA` (1) |
| **歐美合計 vs 非歐美戰場** | **484 vs 176** | **73.33% vs 26.67%** | 歐美戰場佔近四分之三；且亞太 58 場中有 28 場集中於「沖繩戰役」（美軍視角），前近代亞洲本土戰爭幾乎空白 |

#### (3) 參戰方（`battle_actors.csv`，共 54 個行為者、1,337 筆參戰紀錄）

- **前 10 大出現次數行為者**：`Germany` (265)、`USA` (255)、`France` (118)、`Great Britain` (114)、`Israel` (71)、`Austria` (54)、`Confederacy` (49)、`Japan` (45)、`USSR` (38)、`Egypt` (35)。
- **歐美／西方體系 vs 非西方參與比例**（將歐洲各國、美國／邦聯／德州、俄國／蘇聯、南非波爾共和國歸為歐美側；將中東／北非／亞洲／拉美獨立派以外或非歐美政權如 `Israel`、`Egypt`、`Syria`、`Japan`、`Ottoman Empire`、`North Korea`、`Mexico`、`Zulu` 等共 16 個行為者歸為非歐美側）：
  - **雙方皆為歐美側**：**495 場（75.00%）**
  - **單方為歐美側**（殖民／跨區衝突）：**94 場（14.24%）**
  - **雙方皆為非歐美側**：**71 場（10.76%）**（幾乎全為 1948–1982 年以阿戰爭；唯一例外如 `isqno` 中無東亞內部戰爭，連日蘇諾門罕亦含蘇聯）

---

## 3. 異常與文件矛盾清單（供 T01 / T03 / T04 注意）

1. **年份上限矛盾**：`SPEC.md`、`README.md`、`CITATION.cff`、`AD1038724.md` 皆記載戰役時間為 **1600–1973 年**，但實測 `isqno = 645`（`BEKKA VALLEY`，`ISRAEL-LEBANON, 1982`，`is_hero = 0`）日期為 **`1982-06-09`**。
2. **內部文件對連結與座標覆蓋率的矛盾**：
   - `README.md`（L57）寫「All 660 battles are linked ... and all 660 battles have coordinates」；**實測符合此說法**（`battle_coordinates.csv` 660 筆皆非空；`battle_links.csv` 涵蓋 660 場）。
   - 但同 repo 內 `docs/codebook.md`（L74–75）仍寫 `latitude/longitude: empty for 5 battles`，`zenodo/metadata.json`（L5）仍寫 `658 of 660 ... linked ... 655 of 660 have coordinates`，屬未同步之舊版文件文字。
3. **Codebook 說明錯誤與代碼表缺漏**：
   - `docs/codebook.md`（L281–282）將 `fprepa` 誤寫為「degree of influence of weather」；實際依原始定義檔 `src-data/M000121/CDB90DEF.csv`（L102–103），`FPREPA` 為 **FORCE PREPONDERANCE（兵力優勢影響度）**，`WXA` 才是 **WEATHER（天氣影響度）**。
   - `enum_crit.csv` 僅列 `1`、`2`，未列 `0`，但 `battles.csv` 有 **59 筆 `crit = 0`**（`CDB90DEF.csv` L97 定義 `0 = NOT AVAILABLE`）。
   - `weather.wx4` 使用 **`$`** 代表春季（Spring，127 筆）；`enum_wx2.csv` 的 `O`（Overcast）在資料中實測 **0 筆**。
4. **重複／階層戰役（`battles.parent`）**：共有 **36 場（5.45%）**戰役之 `parent` 非空（例如一戰索姆河、默茲－阿爾貢攻勢下的子戰鬥同時列於資料表），若不於 T01 決定過濾或加權規則，將造成重複計次。
5. **資料勘誤註記（`data_notes.csv`）**：內含 **82 筆**已知錯誤或異議註記，其中 **67 筆在 `commanders` 表**（`uri` 欄位誤連 **48 筆**、`commanders` 姓名有誤 **19 筆**），故指揮官連結**不可使用 `commanders.uri`**，應改用 `commander_links.csv` 並於 T04 人工複核。

---

## 4. 五場真實代表性戰役原始資料切片（供 T01 規則設計範例）

以下欄位值皆直接複製自 `data/flat/battles.csv`、`data/flat/sides.csv`、`data/relational/terrain.csv`、`data/relational/weather.csv`（版本 `10.8.0`）。

### 切片 1：典型兵力優勢獲勝（強勝弱）

- **戰役編號（`isqno`）**：`387`
- **戰役名稱（`name`）**：`EL ALAMEIN II`
- **戰爭／年份**：`WORLD WAR II (NORTH AFRICA 1942-1943)`（`war4`: `World War II of 1939-1945`）／**`1942`**（`datetime_min`: `1942-10-23T00:00:00`，`datetime_max`: `1942-11-05T00:00:00`）
- **攻方指揮官（`sides.co` / `commander_names`）**：`LG MONTGOMERY` / `LG MONTGOMERY`（`attacker_actors`: `Great Britain`）
- **守方指揮官（`sides.co` / `commander_names`）**：`GFM ROMMEL` / `GFM ROMMEL`（`defender_actors`: `Germany`）
- **兵力（`attacker_str` / `defender_str`）**：攻方 **`220476.0`** vs 守方 **`105223.0`**（兵力比 `2.10 : 1`；傷亡 `13560.0` vs `15995.0`）
- **工事／防禦態勢**：`postype = 0`, `post1 = FD`（Fortified defense）, `post2 = ""`, `fortsa = -1`
- **地形／天氣**：`terrain`（2 列）: `[1] terra1=F, terra2=D, terra3=""`；`[2] terra1=R, terra2=D, terra3=""` | `terra = 0` | `weather[1]: wx1=D, wx2=S, wx3=T, wx4=F, wx5=T`
- **勝負原始編碼**：`wina = 1`（攻方勝），`crit = 1`，攻方 `outcome = 1, ach = 8`，守方 `outcome = -1, ach = 4`

### 切片 2：兵力劣勢逆轉勝

- **戰役編號（`isqno`）**：`119`
- **戰役名稱（`name`）**：`AUERSTADT`
- **戰爭／年份**：`THE NAPOLEONIC WARS`（`war4`: `War of the Fourth Coalition of 1806-1807`）／**`1806`**（`datetime`: `1806-10-14T12:00:00`）
- **攻方指揮官（`sides.co` / `commander_names`）**：`BRUNSWICK` / `BRUNSWICK`（`attacker_actors`: `Prussia`）
- **守方指揮官（`sides.co` / `commander_names`）**：`DAVOUT` / `DAVOUT`（`defender_actors`: `France`）
- **兵力（`attacker_str` / `defender_str`）**：攻方 **`63500.0`**（`intst=47900`）vs 守方 **`27000.0`**（`intst=20800`）（守方兵力比僅 `0.43 : 1`；傷亡 `20000.0` vs `4000.0`）
- **工事／防禦態勢**：`postype = 0`, `post1 = HD`（Hasty defense）, `post2 = ""`, `fortsa = 0`
- **地形／天氣**：`terrain[1]: terra1=R, terra2=M, terra3=""` | `terra = 0` | `weather[1]: wx1=D, wx2=S, wx3=T, wx4=F, wx5=T`
- **勝負原始編碼**：`wina = -1`（攻方敗／守方逆轉勝），`crit = 1`，攻方 `outcome = -1, ach = 2`，守方 `outcome = 1, ach = 10`

### 切片 3：結果為「不分／平手（Draw）」

- **戰役編號（`isqno`）**：`120`
- **戰役名稱（`name`）**：`EYLAU`
- **戰爭／年份**：`THE NAPOLEONIC WARS`（`war4`: `War of the Fourth Coalition of 1806-1807`）／**`1807`**（`datetime`: `1807-02-08T15:00:00`）
- **攻方指揮官（`sides.co` / `commander_names`）**：`NAPOLEON I` / `NAPOLEON I`（`attacker_actors`: `France`）
- **守方指揮官（`sides.co` / `commander_names`）**：`BENNIGSEN` / `BENNIGSEN`（`defender_actors`: `Russia`）
- **兵力（`attacker_str` / `defender_str`）**：攻方 **`78000.0`**（`intst=48900`）vs 守方 **`80000.0`**（`intst=71000`）（傷亡 `18500.0` vs `28000.0`）
- **工事／防禦態勢**：`postype = 0`, `post1 = HD`（Hasty defense）, `post2 = ""`, `fortsa = 0`
- **地形／天氣**：`terrain[1]: terra1=R, terra2=M, terra3=""` | `terra = 0` | `weather[1]: wx1=W, wx2=H, wx3=C, wx4=W, wx5=T`
- **勝負原始編碼**：`wina = 0`（Draw），`crit = 2`（判準不明確），攻方 `outcome = 0, ach = 6, reso1 = SS`，守方 `outcome = 0, ach = 6, reso1 = SS`

### 切片 4：多位指揮官／聯軍共同指揮

- **戰役編號（`isqno`）**：`50`
- **戰役名稱（`name`）**：`BLENHEIM`
- **戰爭／年份**：`WAR OF THE SPANISH SUCCESSION`（`war4`: `War of the Spanish Succession of 1701-1714`）／**`1704`**（`datetime`: `1704-08-13T16:45:00`）
- **攻方指揮官（`sides.co` / `commander_names`）**：`MARLBOROUGH & EUGENE` / `EUGENE; MARLBOROUGH`（`attacker_actors`: `England & Holy Roman Empire`）
- **守方指揮官（`sides.co` / `commander_names`）**：`TALLARD, MARSIN & MAX EMMANUEL OF BAVARIA` / `MARSIN; MAX EMMANUEL OF BAVARIA; TALLARD`（`defender_actors`: `France & Bavaria`）
- **兵力（`attacker_str` / `defender_str`）**：攻方 **`52000.0`** vs 守方 **`56000.0`**（傷亡 `12883.0` vs `34190.0`）
- **工事／防禦態勢**：`postype = 0`, `post1 = HD`（Hasty defense）, `post2 = ""`, `fortsa = 0`
- **地形／天氣**：`terrain[1]: terra1=R, terra2=M, terra3=""` | `terra = -1` | `weather[1]: wx1=D, wx2=S, wx3=T, wx4=S, wx5=T`
- **勝負原始編碼**：`wina = 1`（攻方勝），`crit = 1`，攻方 `outcome = 1, ach = 9`，守方 `outcome = -1, ach = 3`

### 切片 5：缺值代表樣本（兵力、指揮官、工事皆缺漏）

- **戰役編號（`isqno`）**：`657`
- **戰役名稱（`name`）**：`ARDENNES`
- **戰爭／年份**：`WORLD WAR II`（`war4`: `World War II of 1939-1945`）／**`1940`**（`datetime_min`: `1940-05-10T00:00:00`，`datetime_max`: `1940-05-22T00:00:00`；`is_hero = 0` 為 CDB90 增補戰役）
- **攻方指揮官（`sides.co` / `commander_names`）**：`""`（空值）／`""`（`attacker_actors`: `Germany`）
- **守方指揮官（`sides.co` / `commander_names`）**：`""`（空值）／`""`（`defender_actors`: `France`）
- **兵力（`attacker_str` / `defender_str`）**：攻方 **`""`（缺值）** vs 守方 **`""`（缺值）**（全資料集唯一缺總兵力的戰役；傷亡亦皆為 `""`）
- **工事／防禦態勢**：`postype = 9`, `post1 = ""`（缺值）, `post2 = ""`（缺值）, `front = ""`, `depth = ""`, `time = ""`, `fortsa = ""`
- **地形／天氣**：`terrain[1]: terra1=R, terra2=M, terra3=""` | `terra = ""` | `weather[1]: wx1=W, wx2=L, wx3=T, wx4=$, wx5=T`
- **勝負原始編碼**：`wina = 1`（攻方勝），`crit = 0`（未提供），攻方 `outcome = 1, ach = 0`，守方 `outcome = -1, ach = 0`
