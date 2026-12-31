# 1948 抉擇

1948 年秋，東北、徐蚌、平津同時告急。玩家坐在南京的統帥部，手上是一疊戰報，但不是每一張都是真的。規格見 [SPEC.md](SPEC.md)。

M0（東北 50 天）與 M1（三個戰場、48 回合）已完成：規則書 v0.4、三個戰場的史料、將領執行模型、只用情報的敵方、戰報文字 120 則，以及戰報桌與手擺地圖的網頁（`index.html`）。

| 路徑 | 內容 |
|---|---|
| `docs/RULES.md` | 戰報、命令、執行的規則書（T01） |
| `docs/PLAYTEST-M0.md` | 9/12 到 10/17 的紙筆推演紀錄 |
| `research/` | 時間軸、兵力、決策爭議三份史料與筆記（T02） |
| `schema/` | 史料與戰報的格式（T03） |
| `tools/validate.mjs` | CI 用的史料檢查，缺立場欄位就失敗 |
| `engine/index.ts` | 引擎對外介面（T04）。介面層只能匯入這個檔案，拿到的只有玩家看得到的東西 |
| `engine/core/` | 裁判：真實狀態、戰報失真、查證、命令執行、戰鬥。只有 `engine/index.ts` 能匯入 |
| `engine/tests/` | 介面讀不到真實狀態、相同種子相同結果、戰報符合 schema、平衡等測試 |
| `engine/tools/sim.ts` | 四種玩法各跑多局，比較查證與越級的效果（T05，`node china-1948/engine/tools/sim.ts 300`） |
| `docs/REVIEW-T05.md` | T05 審查紀錄 |
| `docs/REVIEW-M1.md` | M1 驗收紀錄：沒下令時的走向與史實對照 |
| `research/names.json` | 兩岸名稱對照（T06） |
| `content/report-texts.json` | 虛構戰報的文字範本 120 則（T10） |
| `index.html`、`web/` | 戰報桌與手擺地圖（T09） |

```ts
import { Game } from './engine/index.ts';
const g = new Game(1948);           // 種子決定吃空缺、洩密程度與每顆骰子
g.ledger('JZ');                      // 查證：聯勤帳目
g.order({ unit: 'SY', kind: 'move', to: 'HS', amount: 8 });
const view = g.endTurn();            // 下一回合收到的戰報在 view.inbox
// 48 回合結束後 g.archive() 才打得開真實檔案
```

推演中的戰報全部是虛構的。史料裡關於洩密的說法一律寫成「某來源主張」，不裁定任何真實人物。
