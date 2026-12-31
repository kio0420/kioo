# 將領履歷單檔 JSON Schema（`data/bios/<commander_id>.json`）

每位將領獨立存成一個 JSON 檔，檔名為 `data/bios/<commander_id>.json`（例如 `data/bios/Q517.json`）。

```json
{
  "commander_id": "Q517",
  "name_en": "Napoleon",
  "name_zh": "拿破崙一世",
  "birth_year": 1769,
  "death_year": 1821,
  "birth_death_source_id": "S1",
  "allegiance": ["法蘭西第一共和國", "法蘭西第一帝國"],
  "allegiance_source_id": "S1",
  "region_group": "Europe",
  "command_level_note": "戰區／國家最高統帥（會戰層級）",
  "military_education": {
    "summary": "布列訥軍校、巴黎軍事學院（砲兵科）",
    "source_id": "S2"
  },
  "positions": [
    {
      "title": "義大利軍團總司令、第一執政、法蘭西皇帝",
      "period": "1796–1815",
      "source_id": "S2"
    }
  ],
  "post_war_fate": {
    "categories": ["流亡", "寫回憶錄"],
    "summary": "滑鐵盧戰敗後流放聖赫勒拿島直至病逝；期間口述大量戰史與回憶錄。",
    "wrote_memoirs": true,
    "memoir_note": "聖赫勒拿口述戰史與《聖赫勒拿島回憶錄》（Mémorial de Sainte-Hélène），長期深刻影響後世對其戰績的敘事。",
    "source_id": "S2"
  },
  "war_crimes_and_controversies": {
    "has_documented_record": true,
    "severity_basis": "主流史學記載與戰時文獻",
    "summary": "須誠實、具體記載經法庭紀錄、官方調查委員會或主流史學記載之戰爭罪行、屠殺、處決戰俘／逃兵、殖民鎮壓或重大人權爭議；若查無紀錄須明確寫明「目前查無經法庭認定或主流史學記載之重大戰爭罪行紀錄」，不可留白。",
    "items": [
      {
        "event": "事件名稱與年份",
        "detail": "客觀事實描述（保留史學爭議，不淡化也不編造）",
        "basis": "法庭紀錄 / 官方調查 / 主流史學",
        "source_id": "S3"
      }
    ],
    "source_id": "S3"
  },
  "contradictions": [],
  "sources": [
    {
      "source_id": "S1",
      "title": "Wikidata Entity Q517",
      "url": "https://www.wikidata.org/wiki/Q517",
      "accessed_date": "2026-12-29",
      "location": "P569 (birth), P570 (death), P27/P241"
    }
  ]
}
```

## 強制檢核規則
1. `post_war_fate.categories` 僅允許使用：`["退役", "入獄", "流亡", "從政", "寫回憶錄", "陣亡", "自殺", "任內病逝"]`。
2. `war_crimes_and_controversies` 為必填欄位，絕不可省略或為 `null`；所有 `source_id` 必須對應 `sources` 陣列中真實查閱過之來源。
3. 查無資料的次要欄位填 `null`，不可憑記憶捏造；嚴禁編造任何歷史人物發言。
4. `sources` 必須是本次透過 Wikidata API / Wikipedia API / 公開網頁實際存取並核對過的 URL。
