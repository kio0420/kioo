# 共用工程資料 `data/projects.json`

供「路線政治模擬器」與「交通政見追蹤平台」使用。內容來自本地圖已查證的資料，不另外查新資料。

- 取用網址：`https://raw.githubusercontent.com/kio0420/kioo/main/taiwan-transport-atlas/data/projects.json`。建議在建置時下載並固定 commit。
- 格式：`schema/projects.schema.json`
- `projects.json` 由程式產生，**不要直接改**。改 `data/project-list.json`、路段事件或政策檔案，再執行：

```bash
python3 taiwan-transport-atlas/etl/build_projects.py
```

## 欄位

| 欄位 | 意思 |
|---|---|
| `id` | `PJ-0001` 起，編號固定，不重複使用。新工程接在最後 |
| `part_of` | 所屬的上層計畫；沒有就是 `null` |
| `from`、`to` | 起訖地點 |
| `event` | `opened` 是興建或改線；`electrified`、`double_tracked`、`underground` 是在既有路線上施工 |
| `segment_ids` | 地圖路段；空陣列表示地圖沒有另畫 |
| `stages` | 各階段日期。`claims` 是互相矛盾的說法 |
| `budget` | 經費，一個數字一筆，`text` 是檔案原句 |
| `notes` | 中斷、改制、尚未興建等背景 |
| `sources` | 檔案最後的來源清單，用 `source_ids` 對照 |

## 使用時要注意

1. **`last_open` 不等於完工。** 它只是所列路段中最晚通車的一段。台61線還有鳳鼻至香山段沒有興建。沒有 `last_open` 表示有路段查不到日期，或工程仍在進行。
2. **`budget` 空陣列是查無資料，不是零元。** 不同筆的 `basis`（預估、計畫、實際、未說明）或 `scope`（涵蓋範圍）不同時，不可直接相減或算百分比。
3. **同一項工程的多筆經費可能是互相矛盾的說法**，不可相加。
4. **金額是當年幣值**，沒有做物價調整。日治時期用「圓」，清代用「兩」。
5. **階段不完整。** 沒有列出的階段是沒有查，不是沒有發生。政見平台判定兌現前，仍要依自己的證據門檻另找官方文件。

## 沒有收的

- 還沒有任何一段通車的工程（D13），例如桃園捷運綠線。政見平台要自己建檔。
- 災後修復、舊線復駛與車站重建，例如南橫莫拉克修復的約 130 億元。
- 本地圖沒有另切路段的工程，例如國道2號拓寬、臺中與員林鐵路高架。
- 融資、股本、仲裁與賠償金額。原句仍在政策檔案裡。
- 西部幹線的分段雙線化。日期在路段事件裡。
