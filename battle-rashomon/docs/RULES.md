# 戰史羅生門：資料規則與可比性規格（`docs/RULES.md`）

> 本文件為 T01 定稿規格，所有 schema、CI 驗證、資料輸入與 UI 計算皆須嚴格遵守。

---

## 1. 跨專案共用 ID 命名規範

本專案確立之 `source_id` 格式供未來《中途島五分鐘》《古寧頭 56 小時》等專案共同沿用：

| 實體 | 格式 | 範例 |
|---|---|---|
| 史料來源 (`source_id`) | `SRC-<BATTLE>-<GROUP>-<NNN>` | `SRC-MIDWAY-USN-001`、`SRC-MIDWAY-IJN-002`、`SRC-MIDWAY-STUDY-001` |
| 戰役 (`battle_id`) | `<slug>-<year>`（小寫連字號） | `midway-1942`、`nomonhan-1939`、`guningtou-1949`、`taiwan-strait-1958` |
| 事件 (`event_id`) | `EV-<BATTLE>-<NN>` | `EV-MIDWAY-01` |
| 戰報短摘 (`excerpt_id`) | `EX-<BATTLE>-<SIDE>-<NNN>` | `EX-MIDWAY-A-001`、`EX-MIDWAY-B-001` |
| 當時說法 (`claim_id`) | `CL-<BATTLE>-<NNNN>` | `CL-MIDWAY-0001` |
| 後來研究 (`assessment_id`) | `AS-<BATTLE>-<NNN>` | `AS-MIDWAY-001` |
| 可比群組 (`comparison_group_id`) | `CG-<BATTLE>-<SHORT_KEY>` | `CG-MIDWAY-US-CV-SUNK`、`CG-MIDWAY-IJN-CV-SUNK` |

---

## 2. 四層資料模型

每場戰役存放於 `data/battles/<battle_id>/` 目錄下，拆為五個 JSON 檔（由 `battle.json` 統整元資料）：

1. **`battle.json`**：戰役基本資料（`id`, `title`, `date_range_utc`, `theater_timezone`, `sides: { side_a, side_b }`, `summary`, `status`）。
2. **`sources.json`**：史料出處清單。
   - 必填：`id`, `battle_id`, `source_tier` (`primary` | `secondary_quoted` | `historiography`), `side` (`side_a` | `side_b` | `neutral`), `title`, `author_or_org`, `doc_type`, `purpose` (`internal` | `public` | `scholarly`), `date_written` (可為 `YYYY-MM-DD` 或 `YYYY-MM` 或 `YYYY`), `language`, `url` (或明確標註 `null` 若為紙本), `accessed_on`, `citation_location` (頁碼／章節／檔號), `license_or_access`。
   - 若 `source_tier === "secondary_quoted"`，必填 `original_document_ref`（說明所轉引之原件名稱與日期）。
3. **`events.json`**：左右戰報對齊用的共同事件錨點。
   - 必填：`id`, `battle_id`, `order`, `title`, `time_window_utc` (ISO-8601 interval), `local_time_note`（明確標示雙方各自戰區日期／時區）, `summary`。
4. **`excerpts.json`**：戰報短摘（不重製整段受版權保護內文，僅收錄必要短句）。
   - 必填：`id`, `battle_id`, `side` (`side_a` | `side_b`), `source_id`, `event_ids`（陣列；可為空陣列 `[]` 代表對不上的孤立片段）, `original_text`, `original_lang`, `translation_zh`, `translator_note`（固定標示為「本專案翻譯」或原始中文免譯說明）, `made_on`, `doc_type`, `purpose`, `citation_location`。
5. **`claims.json`**：當時說法（數值型主張）。
   - 必填：`id`, `battle_id`, `event_id` (可為 `null` 若為全役總結), `topic`（**中立主題詞**，禁止加 `own_` 前綴）, `subject` (`side_a` | `side_b`), `claimed_by` (`side_a` | `side_b`), `value: { min: number | null, max: number | null }`（若僅有定性描述則不得放進數值比較）, `unit`, `scope`, `comparison_group_id` (可為 `null` 代表目前無可比對對象), `made_on`, `doc_type`, `purpose` (`internal` | `public`), `revision_status` (`initial` | `revised` | `final`), `verifiability` (`high` | `medium` | `low`), `author_stake` (`high` | `medium` | `low`), `source_id`, `excerpt_id` (可為 `null`), `notes`。
6. **`assessments.json`**：後來研究結論（與 `claims` 嚴格分離）。
   - 必填：`id`, `battle_id`, `comparison_group_id`, `topic`, `subject`, `value: { min, max }`, `unit`, `scope`, `source_ids` (至少一筆 `historiography` 來源), `reasoning`（研究推論依據）, `scholarly_consensus` (`strong` | `moderate` | `disputed`)。

### 允許的中立 `topic` 列舉

- `aircraft_lost`、`aircraft_damaged`、`aircraft_lost_or_damaged`
- `ship_sunk`、`ship_damaged`、`ship_sunk_or_damaged`
- `carrier_sunk`、`carrier_damaged`
- `personnel_kia`、`personnel_mia`、`personnel_wia`、`personnel_pow`、`personnel_casualties_total`
- `force_deployed_ships`、`force_deployed_aircraft`、`force_deployed_personnel`
- `tanks_destroyed`、`artillery_destroyed`

---

## 3. 結構化 `scope` 與可比性規則

### 3.1 `scope` 物件規格（所有 `claims` 與 `assessments` 必填）

```json
{
  "time_window_utc": "1942-06-04T00:00Z/1942-06-07T23:59Z",
  "qualifier": "destroyed",
  "includes": ["carrier_aircraft", "floatplanes"],
  "excludes": ["operational_losses", "damaged"],
  "note": "全戰役期間確認損失之作戰機，含水上機，不含非戰鬥損耗與僅受損機"
}
```

- `time_window_utc`：非空字串（ISO-8601 區間或單日 UTC）。
- `qualifier`：列舉值（`destroyed` | `damaged` | `destroyed_or_damaged` | `kia` | `kia_and_mia` | `total_casualties` | `pow` | `deployed` | `sunk` | `sunk_or_damaged`）。
- `includes` / `excludes`：字串陣列（不可省略，無則填 `[]`）。
- `note`：非空繁體中文人類可讀說明。

### 3.2 可比性判定演算法（`checkComparability(claimA, claimB)`）

兩筆說法 **只有在以下條件全部成立時** 才判定為 `comparable: true`，否則回傳 `comparable: false` 並列出具體不符原因（`reasons[]`）：

1. `battle_id` 相同。
2. `subject` 相同（兩者描述同一方的損失或兵力）。
3. `unit` 相同。
4. `comparison_group_id` 皆非 `null` 且相同。
5. `scope.qualifier` 相同。
6. `scope.time_window_utc` 相同。
7. `scope.includes` 集合（排序去重後）相同，且 `scope.excludes` 集合相同。
8. 雙方 `value.min` 與 `value.max` 皆為非負數字（非 `null`）。

> **硬規則**：CI 必須驗證同一個 `comparison_group_id` 底下，若任意兩筆 `scope` 不一致，前端落差表**拒絕計算倍數**並顯示具體差異欄位（例如「時間窗不同」「口徑不同：destroyed vs destroyed_or_damaged」）。

---

## 4. 落差與膨脹倍數公式與邊界條件

設：
- 分子 $N = [N_{\min}, N_{\max}]$：對方（`claimed_by !== subject`）宣稱之損失。
- 分母 $D = [D_{\min}, D_{\max}]$：當事方內部紀錄（`claimed_by === subject` 且 `purpose === "internal"`）之損失。

| 情境 | 計算方式 | 介面顯示 |
|---|---|---|
| 不可比較（任一可比條件不符） | 拒絕計算 | 顯示「不可比較」與差異原因清單，不畫倍數條 |
| 分母含 0（$D_{\min} = 0$ 且 $D_{\max} = 0$） | 拒絕相除 | 顯示「無法計算（內部紀錄為 0）」，並列雙方原數字 |
| 分母區間下界為 0 但上界 $> 0$ | 只計算下界 $N_{\min} / D_{\max}$，上界為 $\infty$ | 顯示 `≥ X.Xx（內部紀錄下界為 0）` |
| 精確值對精確值（$D > 0$） | $r = N / D$ | 顯示 `X.Xx`（保留 1 位小數，若 `< 1` 標註「低報／未察覺」） |
| 區間對區間（$D_{\min} > 0$） | $[N_{\min} / D_{\max},\; N_{\max} / D_{\min}]$ | 顯示 `X.Xx – Y.Yx`，長條以誤差段呈現 |
| $N = 0$ 且 $D > 0$ | $r = 0$ | 顯示 `0.0x（未宣稱／未察覺）` |

所有倍數顯示處皆須附固定警語：**「內部紀錄也不等於絕對真相」**。

---

## 5. 可信度線索定義（不打分數）

每個 `claim` 自動推導並顯示以下 6 項線索標籤（只呈現線索，不做加權總分）：

1. **立場方向**：`subject === claimed_by` →「說自己的損失」；否則 →「說對方的損失」。
2. **文件目的**：`purpose === "internal"` →「內部文件」；`public` →「公開宣傳／公報」。
3. **時間距離**：依 `made_on` 與 `events.time_window_utc` 差值標示「當日／戰役中」「戰後 30 日內」「事後整理」。
4. **來源層級**：由 `sources.source_tier` 帶出「一級檔案」或「二手權威轉引」。
5. **可核對性**：`verifiability`（`high`: 有艦名／機號／名冊；`medium`: 有部隊建制統計；`low`: 目視估算無殘骸）。
6. **作者利害與修訂**：`author_stake`（是否涉升遷／究責）與 `revision_status`（初報／修訂／定稿）。

---

## 6. 12 個疑難案例處理表（T01 必驗）

| # | 疑難案例 | 資料如何記錄 | 能否計算倍數 | 介面如何顯示 |
|---|---|---|---|---|
| 1 | **擊落與擊傷混在一起**（例：宣稱「擊落擊傷共 50 架」） | `topic: "aircraft_lost_or_damaged"`, `scope.qualifier: "destroyed_or_damaged"` | **不可**與 `qualifier: "destroyed"` 比較 | 顯示「不可比較（口徑不同：含擊傷 vs 僅擊落）」，並列原數字 |
| 2 | **只算戰死 vs 含失蹤**（陣亡 vs 陣亡＋失蹤） | 分別用 `qualifier: "kia"` 與 `"kia_and_mia"`，並在 `includes` 標記 `["mia"]` | **不可**直接比較 | 顯示「不可比較（傷亡定義不同：是否含失蹤）」 |
| 3 | **日期差一天（跨國際換日線／時區）**（如中途島美方 6/4 vs 日方 6/5） | `events` 與 `scope.time_window_utc` 統一換算為 UTC；`local_time_note` 保留雙方原始日期 | **可以**（只要換算 UTC 後為同一作戰日／事件窗） | 顯示雙方原文件日期，並附「已對齊為 UTC 同一作戰日」提示 |
| 4 | **同一架飛機／同一艘船被三個人回報**（重複宣稱） | 各自保留為獨立 `claim` 或保留彙總公報數，於 `notes` 註記重複計算風險，**不擅自去重改寫原史料** | **可以**（若總計公報與內部紀錄 scope 相同） | 顯示高倍數，並在可信度線索與說明註記「多機重複宣稱」 |
| 5 | **內部報告後來被修改**（初報與事後戰鬥詳報數字不同） | **兩筆都保留**，以 `revision_status: "initial"` 與 `"revised"` 及不同 `made_on` 區分 | 預設以同 `comparison_group_id` 的 `revised/final` 內部紀錄作分母，同時列出初報 | 卡片上顯示「同方另有修訂版」可切換檢視演變 |
| 6 | **分母為 0**（內部紀錄零損失，對方宣稱擊落 5 架） | 正常記錄 `value: { min: 0, max: 0 }` 與 `{ min: 5, max: 5 }` | **不可相除**（禁止回傳 `Infinity` / `NaN`） | 顯示「無法計算（內部紀錄為 0）」，並列出 `5 vs 0` |
| 7 | **二手權威著作轉引**（原件未數位化，數據引自 *Shattered Sword* 或戰史叢書） | `source_tier: "secondary_quoted"`，必填 `original_document_ref` 與著作頁碼 | **可以**（只要 `scope` 一致） | 數字旁掛「二手轉引」徽章，點開顯示原件名稱與轉引頁碼 |
| 8 | **非戰鬥損耗含入與否**（返航油盡迫降、起降事故） | `scope.includes` / `excludes` 明確標示 `"operational_losses"` | **不可**混合比較（除非兩邊皆含或皆不含） | 顯示「不可比較（是否含非戰鬥損耗）」 |
| 9 | **區間數字對區間數字**（例：宣稱 30–40 架 vs 內部紀錄 15–18 架） | `value: { min: 30, max: 40 }` vs `{ min: 15, max: 18 }` | **可以**，輸出倍數區間 `1.7x – 2.7x` | 長條以實心下界＋半透明上界區間段呈現 |
| 10 | **倍數小於 1（低報或未察覺戰果）**（例：實際損失 4 艘，對方只宣稱擊沉 2 艘） | 正常計算 `0.5x` | **可以** | 標籤改為「低報／未察覺（0.5x）」，不套用「誇大」文案 |
| 11 | **多對一或對不上的孤立敘述**（甲方詳細描述某次空襲，乙方戰報隻字未提） | 甲方 `excerpt.event_ids: ["EV-..."]`，若對方無對應片段則該列對方顯示空白；無共同事件錨點者 `event_ids: []` | 無對應數值則不入落差表 | 並排閱讀中無連線，孤零零呈現並標示「對側無對應紀錄」 |
| 12 | **同方公開公報與內部紀錄自相矛盾**（例：大本營公開發表只認損 1 艘航母，內部詳報記 4 艘） | 兩筆同為 `subject === claimed_by`，以 `purpose: "public"` vs `"internal"` 區分，**全部保留** | 膨脹倍數分母強制取 `purpose: "internal"`；公開公報另可做「內外落差」並列 | 在同一事件下並排顯示「對外公報」與「內部紀錄」差異 |
