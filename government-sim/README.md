# 政府模擬器

單人回合制網頁遊戲：玩家每個月選五項政策，觀察人民、國會與國家如何改變。

**目前進度：M1（規則引擎）。** 還沒有畫面，也不會出現在發布的網站上。

| 資料夾 | 內容 |
|---|---|
| `src/engine/` | 遊戲規則，純函式，不含畫面程式 |
| `content/policies/` | 政策卡（目前是十張標準範例） |
| `tools/` | 題庫檢查 |
| `tests/` | 規則與檢查程式的測試 |

## 指令

在 repo 根目錄執行：

```bash
npx vitest run government-sim                  # 測試
node government-sim/tools/check-content.mjs    # 檢查政策卡
```

## 每月結算順序

1. 熱度消退（第二個月起）。
2. 國會表決。
3. 群體反應與立場加成。五張卡一起結算，立場用月初的傾向判斷。
4. 傾向移動。反應（含立場加成）為 -2 以下的群體，往反方向移動一半。
5. 本月生效的政策與到期的延遲後果。有條件的後果最後判斷。
6. 稅收（用月初的經濟）；國庫低於 0 時經濟 -0.5。
7. 信任往加權平均支持度靠近 10%，再加上政策帶來的信任變化。

門檻與係數都在 `src/engine/config.ts`。內部保留小數，由畫面決定如何顯示。

## 延遲後果的寫法

```json
{ "afterMonths": 6, "if": { "stat": "economy", "gte": 50 }, "then": { "effects": { "economy": 2 } }, "else": { "effects": { "economy": -2 } } }
```

- `afterMonths` 從政策**生效**的月份起算；措施在通過當月生效。
- `repeatMonths`：連續觸發幾個月。
- `then` 與 `else` 可以放 `effects`（國家數值）、`reactions`（群體支持度），或 `eventWeight` 加 `forMonths`（事件機率倍數與持續月數）。

欄位與數值範圍以 `tools/check-content.mjs` 為準。
