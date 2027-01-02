# T16 敏感度分析

規則裡很多數字是我們自己訂的。這份報告一次只動一個數字，看結論會不會翻轉。

重跑（5,000 部約 10 分鐘；想快一點可以改成 1000，但誤差會變大）：

```bash
node constitution-workshop/tools/sensitivity.ts 5000
```

做法：每個數字上下各調 25%，至少調 1，共 92 種改法。每種改法重跑兩組憲法，一組是三派以上簽字的，一組完全隨機，抽樣完全相同。差距大於 0 表示結論成立。

## 一眼看完（規則 v0.6）

- 16 個結論裡，**8 個在 92 種改法下都沒有翻轉**。
- **軍方自主與文人指揮的壽命沒有差別**。差距只有 0.03 年，比誤差小得多，不能當成結論。
- **「活得久不等於好」變弱了**。相關係數只剩 0.15，16 種改法會翻轉。個別條文仍看得到（例如國會過半修憲），但不能說成通則。
- 「需國會同意緊急狀態的活得較久」有 3 種改法會翻轉。v0.5 的方向相反，所以這個結論仍要小心。
- 影響最大的是**願意出面的門檻**，和 v0.6 新加的**承平期武力奪權時出面的人減少多少**（`coup_weary`）。後者調高 1，武力奪權就會占停止適用的六成以上，還會翻轉另外幾個結論。它沒有研究來源。
- 「隨機憲法大約一半活過 19 年」是校準的目標，不是發現。11 種改法會讓它跑出 40% 到 60%。
- **有幾派簽字，影響比任何一條條文都大**：兩派簽字比沒人簽多活約 17 年，條文之間最多差約 5 年。

「沒有翻轉」只代表結論不靠某一個數字，不代表它在現實中成立。和研究不符的地方見 `COMPARE.md`。

## 結果

每組各 5000 部憲法、每部 2 局；92 種改法。

| 結論 | 原本的差距 | 誤差（±2 標準誤） | 最小 | 最大 | 翻轉的改法 |
|---|---|---|---|---|---|
| 需國會同意：壽命比首長可單獨宣布緊急狀態長 | 1.73 年 | 0.51 | -1.24 | 3.01 | `tuning.coordination_base` 3 → 2、`tuning.willing` 5 → 6、`tuning.coup_weary` 2 → 3 |
| 需國會同意：民主品質比首長單獨宣布高 | 6.40 分 | 0.26 | 0.94 | 7.99 | 沒有 |
| 跨黨派委員會任命法官：民主品質比首長任命高 | 6.40 分 | 0.33 | -0.78 | 8.67 | `tuning.willing` 5 → 6 |
| 國會過半修憲：壽命比三分之二長 | 4.37 年 | 0.96 | 0.66 | 10.57 | 沒有 |
| 國會三分之二修憲：民主品質比過半高 | 3.55 分 | 0.50 | -1.12 | 4.64 | `tuning.willing` 5 → 6、`tuning.coup_weary` 2 → 3 |
| 內閣制：治理能力比總統制高 | 4.22 分 | 0.31 | 2.27 | 6.16 | 沒有 |
| 總統制：民主品質比內閣制高 | 3.14 分 | 0.53 | 2.05 | 3.33 | 沒有 |
| 總統制：壽命比內閣制長 | 1.42 年 | 0.77 | 0.81 | 2.03 | 沒有 |
| 兩院：民主品質比一院高 | 1.62 分 | 0.29 | -2.26 | 2.63 | `tuning.willing` 5 → 6、`tuning.coup_weary` 2 → 3 |
| 一院：壽命比兩院長 | 3.51 年 | 0.54 | 0.79 | 8.50 | 沒有 |
| 軍方自主：壽命比文人指揮長 | 0.03 年 | 0.80 | -2.25 | 5.63 | `tuning.signed_loyalty` 1 → 2、`tuning.refused_loyalty` -2 → -3、`tuning.court_base` 5 → 4、`tuning.court_own` -3 → -2、`tuning.willing` 5 → 4、`tuning.violation_quality` -8 → -10、`tuning.violation_quality` -8 → -6、`tuning.seized_precedent` -1 → 0、`tuning.held_precedent` 1 → 2、`tuning.quality_recovery` 4 → 5、`tuning.pressure_unsolved` 2 → 3、`tuning.pressure_seized` 1 → 0、`tuning.patch_relief` 3 → 2、`tuning.replace_threshold` 6 → 8、`tuning.replace_signed_harm` 2 → 3、`tuning.replace_quality_divisor` 8 → 6、`tuning.rewrite_talks` 2 → 3、`tuning.hollow_quality` 25 → 31、`power.executive` 8 → 6、`power.majority` 7 → 5、`power.opposition` 5 → 6、`power.court` 3 → 4、`power.military` 7 → 5、`power.regions` 3 → 4、`power.old_guard` 2 → 1、`power.old_guard` 2 → 3、`loyalty.executive` 5 → 4、`loyalty.executive` 5 → 6、`loyalty.majority` 5 → 4、`loyalty.opposition` 6 → 8、`loyalty.court` 8 → 6、`loyalty.military` 6 → 4、`loyalty.public` 5 → 6、`loyalty.old_guard` 4 → 5、`public_clarity` 2 → 3 |
| 活得久不等於好：選項的壽命與民主品質反向 | 0.15 （負的相關係數） | 0.07 | -0.67 | 0.52 | `tuning.signed_loyalty` 1 → 2、`tuning.refused_loyalty` -2 → -1、`tuning.coordination_base` 3 → 4、`tuning.willing` 5 → 4、`tuning.willing` 5 → 6、`tuning.seized_precedent` -1 → 0、`tuning.pressure_time` 1 → 0、`tuning.coup_weary` 2 → 1、`tuning.coup_weary` 2 → 3、`tuning.hollow_quality` 25 → 31、`tuning.hollow_crises` 2 → 1、`power.military` 7 → 5、`loyalty.majority` 5 → 6、`loyalty.regions` 5 → 6、`loyalty.public` 5 → 6、`public_clarity` 2 → 3 |
| 兩派簽字的憲法比沒人簽的活得久 | 16.89 年 | 0.80 | 7.60 | 19.75 | 沒有 |
| 政黨解散兩面都常見（較少的那面占全部局數 5% 以上） | 8.33 百分點 | 0.86 | 0.05 | 11.61 | 沒有 |
| 收場夠多樣：停止適用的憲法裡，沒有一種收場超過六成 | 32.81 百分點 | 0.96 | -7.57 | 39.38 | `tuning.coup_weary` 2 → 3 |
| 難度校準：隨機憲法 40% 到 60% 活過 19 年 | 7.78 百分點 | 0.71 | -30.72 | 9.99 | `tuning.coordination_base` 3 → 2、`tuning.coordination_base` 3 → 4、`tuning.willing` 5 → 4、`tuning.willing` 5 → 6、`tuning.held_precedent` 1 → 0、`tuning.pressure_time` 1 → 0、`tuning.pressure_time` 1 → 2、`tuning.pressure_unsolved` 2 → 1、`tuning.coup_weary` 2 → 3、`loyalty.opposition` 6 → 4、`public_clarity` 2 → 3 |

| 改法 | 翻轉幾個結論 |
|---|---|
| `tuning.willing` 5 → 6 | 5 |
| `tuning.coup_weary` 2 → 3 | 5 |
| `tuning.willing` 5 → 4 | 3 |
| `public_clarity` 2 → 3 | 3 |
| `tuning.signed_loyalty` 1 → 2 | 2 |
| `tuning.coordination_base` 3 → 4 | 2 |
| `tuning.seized_precedent` -1 → 0 | 2 |
| `tuning.pressure_time` 1 → 0 | 2 |
| `tuning.hollow_quality` 25 → 31 | 2 |
| `power.military` 7 → 5 | 2 |
| `loyalty.public` 5 → 6 | 2 |
| `tuning.refused_loyalty` -2 → -3 | 1 |
| `tuning.refused_loyalty` -2 → -1 | 1 |
| `tuning.court_base` 5 → 4 | 1 |
| `tuning.court_own` -3 → -2 | 1 |
| `tuning.coordination_base` 3 → 2 | 1 |
| `tuning.violation_quality` -8 → -10 | 1 |
| `tuning.violation_quality` -8 → -6 | 1 |
| `tuning.held_precedent` 1 → 0 | 1 |
| `tuning.held_precedent` 1 → 2 | 1 |
| `tuning.quality_recovery` 4 → 5 | 1 |
| `tuning.pressure_time` 1 → 2 | 1 |
| `tuning.pressure_unsolved` 2 → 1 | 1 |
| `tuning.pressure_unsolved` 2 → 3 | 1 |
| `tuning.pressure_seized` 1 → 0 | 1 |
| `tuning.patch_relief` 3 → 2 | 1 |
| `tuning.replace_threshold` 6 → 8 | 1 |
| `tuning.replace_signed_harm` 2 → 3 | 1 |
| `tuning.replace_quality_divisor` 8 → 6 | 1 |
| `tuning.coup_weary` 2 → 1 | 1 |
| `tuning.rewrite_talks` 2 → 3 | 1 |
| `tuning.hollow_crises` 2 → 1 | 1 |
| `power.executive` 8 → 6 | 1 |
| `power.majority` 7 → 5 | 1 |
| `power.opposition` 5 → 6 | 1 |
| `power.court` 3 → 4 | 1 |
| `power.regions` 3 → 4 | 1 |
| `power.old_guard` 2 → 1 | 1 |
| `power.old_guard` 2 → 3 | 1 |
| `loyalty.executive` 5 → 4 | 1 |
| `loyalty.executive` 5 → 6 | 1 |
| `loyalty.majority` 5 → 4 | 1 |
| `loyalty.majority` 5 → 6 | 1 |
| `loyalty.opposition` 6 → 4 | 1 |
| `loyalty.opposition` 6 → 8 | 1 |
| `loyalty.court` 8 → 6 | 1 |
| `loyalty.military` 6 → 4 | 1 |
| `loyalty.regions` 5 → 6 | 1 |
| `loyalty.old_guard` 4 → 5 | 1 |

## 數字的意思

| 名稱 | 意思 |
|---|---|
| `signed_loyalty`、`refused_loyalty` | 簽字、拒簽對忠誠的影響 |
| `court_base`、`court_own`、`court_captured`、`court_rival` | 法院判合憲的底數；判自己人、已偏向執政者時、判對手時的傾向 |
| `coordination_base` | 各方能不能一起反對違憲行為的底數 |
| `willing` | 願意出面反對的門檻 |
| `violation_quality` | 違憲得逞時，民主品質的變化 |
| `seized_precedent`、`held_precedent` | 違憲得逞、守住時，對先例的影響 |
| `quality_recovery`、`governance_recovery` | 承平時分數往 60 回復的速度，數字越大越慢 |
| `aligned_governance` | 行政與國會同陣營、不同陣營時的治理能力變化 |
| `pressure_time`、`pressure_unsolved`、`pressure_seized` | 換憲法的壓力：每場、沒解決時、有人得逞時各加多少 |
| `patch_need`、`patch_relief` | 修憲補洞的難度，補好後減掉多少壓力 |
| `replace_threshold` | 想另立新憲的門檻 |
| `replace_signed_harm`、`replace_refused_gain` | 簽過字的派多在乎這部憲法；沒簽的派多想換掉 |
| `replace_quality_divisor` | 民主品質低落時，想換憲法的程度，數字越大影響越小 |
| `coup_weary` | 承平期武力奪權時，損害每格減多少；越大，出面擋的人越少 |
| `rewrite_talks` | 各派談得成新憲的底數 |
| `hollow_quality`、`hollow_crises` | 名存實亡：民主品質的門檻；要連續幾場 |
| `power.*`、`loyalty.*` | 各方的起始實力與忠誠 |
| `negotiate_max`、`public_clarity`、`bloc_harm` | 協商底數；民眾看不看得出違憲；同陣營出面反對的意願 |

## 沒有測的

- 一次改兩個以上的數字。
- 12 場危機各自的數值、國情的數值、條文的數值、五派的偏好分數。
- 換掉規則本身，例如決策順序或危機順序。
