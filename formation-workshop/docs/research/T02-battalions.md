# T02：營級編制公開資料整理

- 任務：T02（researcher）
- 查閱日期：2026-12-24（下表 `accessed` 一律填此日）
- 範圍：國軍聯兵營、美軍聯兵營（CAB）、俄軍營級戰術群（BTG）、解放軍合成營
- 只記編制結構與人數，不含部署位置、駐地、戰備狀況或武器性能。
- 欄位依 `docs/MODEL.md` 5.2（編制）與 5.4（來源）。表中「建議值」給 T03 以後的任務參考，最後由 Opus 定稿。
- 「推算」二字表示數字是本文件用來源裡的數字算出來的，原文沒有直接寫，**不可當作來源數字**。

---

## 1. 國軍聯兵營（聯合兵種營）

### 1.1 組成表：現行版（2019 年起改編）

兩型的連種類相同，差別在戰車連與機步連的數量。

| 單位 | 戰車為主型 | 機步為主型 | 來源 |
|---|---|---|---|
| 營部 | 1 | 1 | tw-armor-259、tw-arty-193、tw-sf-43278 |
| 戰鬥支援連 | 1 | 1 | 同上 |
| 火力連（或稱火力支援連） | 1 | 1 | 同上；tw-armor-268 |
| 戰車連 | 2 | 1 | tw-armor-259（第 70 頁）、tw-sf-43278（第 22–23 頁） |
| 機步連 | 1 | 2 | 同上 |
| 連級單位合計 | 5 | 5 | tw-armor-268（第 2–3 頁）：「全營共 5 個連級單位」 |

說明：

- tw-arty-192、tw-arty-193 只列出連的種類（各寫一個戰車連、一個機步連），沒有寫數量。tw-armor-259 與 tw-sf-43278 寫出「戰車連×2、機步連×1」與「機步連×2、戰車連×1」。兩者不衝突，前者只是沒寫數量。
- tw-armor-268 說明改編前的機步（戰車）營為「營部連及 3 個機步或戰車連」共 4 個連，2019 年改編時增編火力連，成為 5 個連級單位。
- 火力連內部（tw-armor-268，第 3–10 頁，民國 112 年 6 月刊）：連部組 8 員；監偵排（排部 5 員、地面監偵班 6 班共 30 員、空中監偵組 6 員，另轄 2 個地面監偵組與 2 個 UAV 監偵組）；反裝甲排 22 員；迫擊砲排 32 員（6 個班）；狙擊組 10 員。原文另說火力排與防空組當時尚未納入火力連（約第 13–15 頁）。以上各項相加為 113 員（推算，原文未寫合計）。頁碼為抓取工具依排版估算，需對照原刊。

### 1.2 組成表：調整版（2025 年報導的旅直屬化）

| 單位 | 現行版 | 調整版（報導內容） | 狀態 |
|---|---|---|---|
| 火力連內的反裝甲排 | 在營內 | 移出，各營的反裝甲排合併為旅直屬反裝甲連，戰時再配給各營 | 見 1.4，消息互相矛盾，沒有官方文件 |
| 火力連監偵排內的無人機監偵組 | 在營內 | 移出，合併為旅直屬無人機連 | 只有 2025 年 7–8 月的「研議中／規劃」報導，查無定案資料 |
| 其他各連 | 不變 | 報導沒有提到變動 | |

### 1.3 人數

| 數字 | 指的是什麼 | 來源 | 問題 |
|---|---|---|---|
| 「各營編制人數修訂約 2,700 餘員」 | 原文前一句列出旅下轄聯兵營三個、砲兵營及旅直屬部隊，後一句寫「各營」 | tw-sf-43278，第 22 頁 | 「各營」包含聯兵營與砲兵營，原文沒有逐一說明；數字與 5 個連級單位的規模不一致，指涉對象不明 |
| 約 499 人／營（推算） | 揭仲說 5,486 個志願役預算員額減少「形同蒸發掉 11 個聯兵營」 | tw-nownews-6514227 | 原文沒有寫一個營幾人，499 是 5,486÷11 的推算；且是志願役人力的比喻，不是編制 |

**建議：`manning`／總人數填 `null`**（介面顯示「員額未公開」）。唯一明寫的數字（2,700 餘員）指涉對象不清楚，另一個是推算。兩者都列在此供 Opus 判斷，沒有選其中一個。設計書第 4 節也寫明「不寫未公開的員額」。

### 1.4 2025 年「無人機與反裝甲單位移出聯兵營、改為旅直屬」有沒有定案

依時間排列，全部並列：

| 日期 | 來源 | 說法 | 消息來源 |
|---|---|---|---|
| 2025-08-27 | TVBS（葉郁甫），tw-tvbs-2968560 | 陸軍考慮把無人機監偵組、反裝甲排移出聯兵營改為旅直屬；陸軍回應「全案仍在研議中」 | 報導未具名；陸軍官方只說研議中 |
| 2025-08-29 | 風傳媒，揭仲專欄，tw-storm-11063539 | 報導中的規劃：三個營火力連的反裝甲排合併為旅直屬反裝甲連，監偵排的無人機監偵組合併為旅直屬無人機連；作者認為是開倒車 | 作者引述媒體報導，屬評論 |
| 2025-12-02 | 自由時報（羅添斌），tw-ltn-5264620 | 軍方「決定將打散原本到各聯兵營的反裝甲排，再次整併為連」，由營屬連升編為旅直屬連，「目前相關部隊已陸續調整中」；未提無人機 | 匿名「軍方人士」 |
| 2025-12-12 | TVBS（葉郁甫），tw-tvbs-3067904 | 「陸軍一度規劃」把火力連的反甲排改為旅部直屬連級單位，效益「仍待後續驗證」；本文未提無人機單位調整 | 未指明官方出處；引述國防院許智翔的分析 |
| 2026-01-17 | 自由時報（陳治程），tw-ltn-5311869 | 回顧：「去年 12 月有軍方人士指出，國防部已拍板」反裝甲排重整為旅直屬反裝甲連；未提無人機；另說各旅自 2026 年 1 月更名「聯合兵種旅」，各打擊部隊「接續完成聯兵營的改組工作」，後續是否再變革「有待觀察」 | 匿名軍方人士；陸軍司令部只回應更名 |
| 2026-05-12 | Taiwan Security Monitor（喬治梅森大學，Noah Reed），tsm-q1-2026 | 未提反裝甲連移到旅；無人機方面說「不清楚」是否會成為獨立的無人機連、營 | 引述中央廣播電台、中央社 |
| 2026-09-28 | 青年日報（張雅淳），tw-ydn-646500 | 介紹一個聯兵營，下轄機步、戰車、火力及戰鬥支援等分隊；圖說寫「火力支援連 UAV 組」，表示當時該營的火力支援連仍有 UAV 組；文中沒有寫到反裝甲排 | 國防部軍媒 |

**結論（只整理資料，不判斷）：**

- **無人機單位：查無定案資料。** 只有 2025 年 8 月「研議中／規劃」的報導。2026 年 9 月的軍媒報導仍寫聯兵營火力支援連有 UAV 組。
- **反裝甲單位：消息互相矛盾，查無官方文件。** 自由時報兩篇（匿名軍方人士）說已拍板、調整中；TVBS 2025-12-12 寫「一度規劃」、效益待驗證。沒有找到國防部或陸軍正式發布的文件或公告。
- 建議照設計書做兩個版本，調整版的 `status` 填 `planned`，`confidence` 填 `low`。

### 1.5 year／status／confidence 建議值

| 版本 | `year` | `status` | `confidence` | 理由 |
|---|---|---|---|---|
| 現行版（戰車為主型） | 2019 | `standing` | `high` | 2019 年 8 月改編為聯兵營（tw-cbrn-118，第 82 頁）；四篇國防部刊物對連的種類一致，兩篇寫出數量 |
| 現行版（機步為主型） | 2019 | `standing` | `high` | 同上 |
| 調整版（反裝甲排移出） | 2025 | `planned` | `low` | 只有媒體報導，消息來源匿名，彼此矛盾 |
| 調整版（另加無人機監偵組移出） | 2025 | `planned` | `low` | 只有「研議中」報導；2026-09 軍媒顯示仍在營內 |

### 1.6 爭議並列

1. 人數：2,700 餘員（tw-sf-43278）與推算約 499 人（tw-nownews-6514227），見 1.3。
2. 反裝甲排旅直屬化：「已拍板、調整中」（tw-ltn-5264620、tw-ltn-5311869）與「一度規劃、待驗證」（tw-tvbs-3067904），見 1.4。
3. 火力連名稱：「火力連」（tw-arty-192、tw-arty-193、tw-sf-43278）與「火力支援連」（tw-armor-259、tw-ydn-646500），應是同一單位的不同稱呼，未見來源說明。

### 1.7 來源清單

| id | title | publisher | url | published | accessed | locator | confidence |
|---|---|---|---|---|---|---|---|
| tw-arty-192 | 聯兵營編成後，軍團及聯兵旅砲兵營編組與運用（李志虎） | 陸軍砲兵季刊第 192 期（國防部網站） | https://www.mnd.gov.tw/File/37032 | 2021-03 | 2026-12-24 | 第 71 頁 | high |
| tw-arty-193 | 從編裝務實探討聯合兵種營火協機制（李志虎） | 陸軍砲兵季刊第 193 期（國防部網站） | https://www.mnd.gov.tw/File/38324 | 2021-06 | 2026-12-24 | 第 73 頁 | high |
| tw-armor-259 | 組織調整後裝甲部隊如何遂行防衛作戰－以聯合兵種營為例（廖松柏、陳姿萍） | 裝甲兵季刊第 259 期（國防部網站） | https://www.mnd.gov.tw/File/36996 | 2021-03 | 2026-12-24 | 第 67 頁（營屬單位）、第 70 頁（戰鬥連兩型） | high |
| tw-armor-268 | 聯合兵種營火力連編裝與作戰運用精進之芻議（上）（陳少瑋） | 裝甲兵季刊第 268 期（國防部網站） | https://www.mnd.gov.tw/NewUpload/202306/01%E8%81%AF%E5%90%88%E5%85%B5%E7%A8%AE%E7%87%9F%E7%81%AB%E5%8A%9B%E9%80%A3%E7%B7%A8%E8%A3%9D%E8%88%87%E4%BD%9C%E6%88%B0%E9%81%8B%E7%94%A8%E7%B2%BE%E9%80%B2%E4%B9%8B%E8%8A%BB%E8%AD%B0(%E4%B8%8A)-%E9%99%B3%E5%B0%91%E7%91%8B%E4%B8%AD%E6%A0%A1_500748.pdf | 2023-06 | 2026-12-24 | 約第 2–3 頁（連數）、約第 3–10 頁（火力連員額）、約第 13–15 頁（未納編單位）；頁碼為估算，需對照原刊 | high |
| tw-sf-43278 | 特戰部隊協力聯合兵種營戰力發揮之研究－以中部濱海地區為例（吳承曄） | 國防部網站（刊物期別未載明） | https://www.mnd.gov.tw/File/43278 | null（內文引用資料至民國 110 年） | 2026-12-24 | 第 22 頁（戰車為主型、2,700 餘員句）、第 23 頁（機步為主型） | medium |
| tw-cbrn-118 | 防衛作戰化學兵部隊運用研究－以支援聯兵營戰術行動為例（張如嫻） | 化生放核防護半年刊第 118 期（國防部網站） | https://www.mnd.gov.tw/File/49720 | null | 2026-12-24 | 第 82 頁（2019 年 8 月改編） | medium |
| tw-tvbs-2968560 | 國土防衛基數！陸軍「聯合兵種營」編制 恐因無人機生變（葉郁甫） | TVBS 新聞網 | https://news.tvbs.com.tw/politics/2968560 | 2025-08-27 | 2026-12-24 | 全文；陸軍回應「全案仍在研議中」段 | medium |
| tw-storm-11063539 | 揭仲專欄：陸軍聯兵營編制調整疑似開倒車（揭仲） | 風傳媒 | https://www.storm.mg/article/11063539 | 2025-08-29 | 2026-12-24 | 列舉規劃內容的第一、二點 | medium |
| tw-ltn-5264620 | 強化反裝甲戰力 軍方將反甲連由「營屬連」升編為「旅直屬連」（羅添斌） | 自由時報 自由軍武頻道 | https://def.ltn.com.tw/article/breakingnews/5264620 | 2025-12-02 | 2026-12-24 | 首段至「已陸續調整中」段 | medium |
| tw-tvbs-3067904 | 恐懼源於火力不足？1.25兆特別預算再購反裝甲飛彈 聯兵旅反甲編制亦調整（葉郁甫） | TVBS 新聞網 | https://news.tvbs.com.tw/politics/3067904 | 2025-12-12 | 2026-12-24 | 「陸軍一度規劃調整聯兵旅架構」段 | medium |
| tw-ltn-5311869 | 部隊番號新變動 陸軍裝甲、機步旅本月更名冠上「聯合兵種旅」（陳治程） | 自由時報 自由軍武頻道 | https://def.ltn.com.tw/article/breakingnews/5311869 | 2026-01-17（初稿 2026-01-16） | 2026-12-24 | 「去年 12 月有軍方人士指出」段；「接續完成聯兵營的改組工作」段 | medium |
| tsm-q1-2026 | Taiwanese Army Reform Update, Q1 2026（Noah Reed） | Taiwan Security Monitor, Schar School, George Mason University | https://tsm.schar.gmu.edu/taiwanese-army-reform-update-q1-2026/ | 2026-05-12 | 2026-12-24 | 無人機段（「unclear if that integration will manifest…」） | medium |
| tw-ydn-646500 | 【精銳勁旅】陸軍聯兵333旅聯兵3營 厚實情監偵能量 精準打擊制敵（張雅淳） | 青年日報 | https://www.ydn.com.tw/tw/News/ugC_News_Detail.aspx?ID=646500 | 2026-09-28 | 2026-12-24 | 首段（下轄分隊）；圖說「火力支援連UAV組」 | medium |
| tw-nownews-6514227 | 2025年志願役預算員額劇減5486人 學者：「蒸發」掉11個聯兵營（呂炯昌） | NOWnews 今日新聞 | https://www.nownews.com/news/6514227 | 2024-09-03 | 2026-12-24 | 引述揭仲「蒸發掉11個聯兵營」段 | low |

---

## 2. 美軍聯兵營（Combined Arms Battalion, CAB，裝甲旅戰鬥隊之下）

### 2.1 組成表（2014 年後）

| 單位 | 裝甲為主（CAB-A，armor-heavy） | 機步為主（CAB-I） | 來源 |
|---|---|---|---|
| 營部及營部連（HHC，含偵察排、重迫擊砲排、醫務排、狙擊班等） | 1 | 1 | us-atp-3-90-5（第 1-15、1-18 頁，圖 1-11 至 1-15） |
| 戰車連（Armor company） | 2 | 1 | us-atp-3-90-5（第 1-15 頁，圖 1-7、1-8）；us-hanes-kay-2025（第 4 段）；us-milrev-2023 |
| 機械化步兵連 | 1 | 2 | 同上 |
| 前進支援連（FSC） | 1（由旅支援營配屬，不是營建制） | 1（同左） | us-atp-3-90-5（圖 6-1）：「attached to the CAB from the BSB」 |

每個裝甲旅戰鬥隊：兩個戰車為主的 CAB、一個機步為主的 CAB（us-milrev-2023，「ABCT and CAB Force Structure」第 1 段）。

2014 年以前：每個 CAB 為兩個戰車連加兩個機步連。2014 年裝甲旅增加第三個機動營時，每個 CAB 少了一個連（us-hanes-kay-2025，第 4 段）。增加第三個機動營的決定見 us-army-2013（2013-07-03，第 9 段）。

公開資料中的連內數字（只記結構，不記性能）：戰車為主型 CAB 的戰車連各 14 輛戰車、機步連 14 輛步兵戰車、機步連 9 個班共 81 名下車步兵；兩型 CAB 都有 18 人的偵察排與 10 人的狙擊組（us-milrev-2023，同段）。

### 2.2 人數

- **查無 CAB 專屬的公開總人數。** ATP 3-90.5（2021）沒有寫營或連的總人數；Hanes & Kay（2025）也沒有。
- 只找到通用的「營」範圍：CRS IF10571（2025-12-04 版）說美軍地面部隊的營「about 400-1,000 personnel」，不是專指 CAB。
- 旅級數字（非營）：CBO（2016）現役裝甲旅約 4,200 人；army.mil（2013）重組後 BCT 平均約 4,500 人。

**建議：總人數填 `null`**。400–1,000 是所有類型營的通用範圍，不建議當作 CAB 的人數；列在此供 Opus 判斷。

### 2.3 近年改組

| 項目 | 內容 | 狀態 | 來源 |
|---|---|---|---|
| 恢復 2+2 編組 | 作者建議「return to the previous CAB task organization」（兩戰車連＋兩機步連） | 作者建議，非官方決定 | us-hanes-kay-2025（第 4 段） |
| 所有 CAB 改為 2+2 | 作者長期建議 | 作者建議 | us-milrev-2023（建議段第 2 段） |
| 旅增加一個戰車連（14 輛） | 經修改後的編裝表加在旅層級，不是 CAB 內 | 作者建議 | us-hanes-kay-2025（第 3 段） |
| CAB 配發遊蕩彈藥（LASSO） | 作者建議放在 CAB | 作者建議 | us-hanes-kay-2025（第 8 段） |
| Transforming in Contact 2.0 | 每個裝甲旅加多功能偵察連與多用途連（旅層級）；試行一個 12 輛戰車的連與一個 14 輛戰車的連，以及兩種機步連編組；文中沒有用「combined arms battalion」一詞 | 試驗中，排定 2027 年國家訓練中心輪訓 | us-armytimes-2025-10（第 12、13 段） |
| Army Transformation Initiative（2025） | CRS 報告只寫裁撤「select armor」單位、FY2026 預算支持 11 個裝甲旅；**沒有寫 CAB 的連級變動** | 已宣布的整體方針 | us-crs-r48606 |

### 2.4 year／status／confidence 建議值

| 版本 | `year` | `status` | `confidence` | 理由 |
|---|---|---|---|---|
| CAB-A（2 戰車連＋1 機步連） | 2021 | `standing` | `high` | 準則 ATP 3-90.5（2021 年 7 月）明寫；與 2023、2025 兩篇軍方刊物一致；結構自 2014 年起 |
| CAB-I（1 戰車連＋2 機步連） | 2021 | `standing` | `high` | 同上 |
| 2014 年前 2+2 版（若要做對照） | 2013 | `standing` | `medium` | 只有 us-hanes-kay-2025 一句「former organization of two armor companies and two mechanized infantry companies」 |
| Transforming in Contact 2.0 版 | — | — | — | 公開資料只到旅層級與連的車輛數，**不足以組出一個 CAB 版本**，暫不建 |

`year` 也可以填 2014（結構開始的年份），請 Opus 決定用準則年份還是結構起始年份。

### 2.5 爭議並列

- 前進支援連算不算營內：ATP 3-90.5 寫明由旅支援營「配屬」，不是建制。拼裝時要不要算入，請 Opus 決定。
- 2+2 與 2+1：現行準則為 2+1／1+2；兩篇軍方刊物作者主張回到 2+2，屬建議，不是定案。

### 2.6 來源清單

| id | title | publisher | url | published | accessed | locator | confidence |
|---|---|---|---|---|---|---|---|
| us-atp-3-90-5 | ATP 3-90.5, Combined Arms Battalion | Headquarters, Department of the Army | https://armypubs.army.mil/epubs/DR_pubs/DR_a/ARN32974-ATP_3-90.5-000-WEB-1.pdf | 2021-07 | 2026-12-24 | 第 1 章第 II 節，第 1-15 頁（兩型，圖 1-7、1-8）；第 1-18 頁（HHC，圖 1-11 至 1-15）；圖 6-1（FSC） | high |
| us-hanes-kay-2025 | Unleashing the Leviathan: Transforming the ABCT to Win in LSCO（LTC Christopher Hanes, LTC Larry Kay） | U.S. Army（army.mil） | https://www.army.mil/article/287756/unleashing_the_leviathan_transforming_the_abct_to_win_in_lsco | 2025-09-03 | 2026-12-24 | 正文第 3、4、8 段（段落為本文件自行計數，不含引言與作者簡介） | high |
| us-milrev-2023 | Organizing the Combined Arms Battalion for Success in Eastern Europe（Lt. Col. Jay A. Ireland, Maj. Ryan C. Van Wie） | Military Review（Army University Press） | https://www.armyupress.army.mil/Journals/Military-Review/English-Edition-Archives/November-December-2023/Task-Organizing/ | 2023-11（11–12 月號） | 2026-12-24 | 「ABCT and CAB Force Structure」第 1 段；建議段第 2 段 | high |
| us-army-2013 | Reorganization hits brigade combat teams（C. Todd Lopez） | Army News Service（army.mil） | https://www.army.mil/article/106893/reorganization_hits_brigade_combat_teams | 2013-07-03 | 2026-12-24 | 第 5 段（BCT 約 4,500 人）；第 9 段（第三個機動營） | high |
| us-crs-if10571 | Defense Primer: Organization of U.S. Ground Forces（IF10571） | Congressional Research Service（經 EveryCRSReport 取得） | https://www.everycrsreport.com/files/2025-12-04_IF10571_61427232448761f814fe5515941a049c721ab079.html | 2025-12-04 | 2026-12-24 | 「Organizational Levels」中「Battalion/Squadron」段；「Armored BCTs」段 | medium |
| us-cbo-2016 | The U.S. Military's Force Structure: A Primer | Congressional Budget Office | https://cbo.gov/publication/51535 | 2016-07-29 | 2026-12-24 | 網頁 Summary 段（未標頁碼） | medium |
| us-armytimes-2025-10 | How the Army aims to transform its armor brigades（Todd South） | Army Times | https://www.armytimes.com/news/your-army/2025/10/17/how-the-army-aims-to-transform-its-armor-brigades/ | 2025-10-17 | 2026-12-24 | 正文第 12、13 段 | medium |
| us-crs-r48606 | 2025 Army Transformation Initiative (ATI) Force Structure and Organizational Proposals: Background and Issues for Congress（R48606） | Congressional Research Service（經 EveryCRSReport 取得） | https://www.everycrsreport.com/files/2026-01-22_R48606_8171ffb055c109ab76e6ea1610e15cab3f1b5248.html | 2026-01-22（更新版） | 2026-12-24 | FY2026 預算段（11 個裝甲旅）；「divest … select armor」句 | medium |

---

## 3. 俄軍營級戰術群（BTG）

### 3.1 組成表

兩組來源的寫法不同，並列不合併。

| 單位 | 寫法 A：Finabel（2023） | 寫法 B：Grau & Bartles（RUSI，2022）「最常見的型」 |
|---|---|---|
| 核心營 | 3 個機械化步兵連 | 1 個摩托化步兵營（或戰車營） |
| 戰車連 | 1 | 1（配屬） |
| 反戰車連 | 1 | 可能配屬（非固定） |
| 身管砲兵 | 2–3 個連 | 1 個自走榴彈砲營（連數未寫） |
| 多管火箭 | 1 個連 | 可能配屬（大口徑多管火箭，非固定） |
| 防空 | 2 個連 | 1 個防空排 |
| 工兵 | 原文未寫 | 1 個工兵班 |
| 後勤 | 原文未寫 | 建制支援排；可配屬組合式物資技術保障連 |
| 其他 | — | 可能配屬狙擊、特種部隊，或其他軍種、部會的單位 |

- 寫法 A 引自 Saw（2022）第 16–17 段（Finabel 原文註）。原文用「mechanised infantry companies」。
- Kofman & Lee（War on the Rocks，2022）說 BTG 由步兵、裝甲、砲兵與支援單位組成，並指出「當時常見的 BTG 規模與組成描述並不準確」；戰車團組成的 BTG 可能只有一個約 70 人的摩步連（「Where Is the Infantry?」第 1 段）。
- 英國國防部情報（2022-11-29，經 Forces News 報導）：俄軍「likely largely stopped」以 BTG 方式部署；BTG 的步兵配置常常不足。

**建議 `components` 的 `count` 用範圍**（設計書第 4 節：「實際組成差異很大，不可只給一個數字」）。例如砲兵連 2–3（寫法 A）；防空在兩種寫法間差距大（2 個連對 1 個排），建議兩種寫法各存一個版本，或請 Opus 決定。

### 3.2 人數（爭議，全部並列，不取平均）

| 範圍 | 說法 | 來源 | 位置 |
|---|---|---|---|
| 700–900 | 俄方官員公布的標準規模（「supposed to have」） | ru-kofman-lee-2022；ru-finabel-2023（「should officially consist of」） | WOTR「Revisiting the BTG」第 1 段；Finabel 第 3 頁 |
| 700–800，少數約 900 | 多數 BTG 的規模 | ru-grau-bartles-2022 | 「Today's BTG」第 3 段 |
| 400–600 | 加上配屬後的實際規模（作者分析），「well below」官方 700–900 | ru-kofman-lee-2022 | 「Revisiting the BTG」第 6 段 |
| 350–900 | 實際可能的全距 | ru-kofman-lee-2022 | 「Revisiting the BTG」第 7 段 |
| 666、499 | 兩個實例 | ru-kofman-lee-2022 | 「Revisiting the BTG」第 6 段 |

相關背景（營，不是 BTG）：摩步營編制人數由 539 或 461 降到約 345，很多營實際只有 230–280 人；戰車營編制 151 人（ru-kofman-lee-2022，「Revisiting the BTG」第 4 段、「Where Is the Infantry?」第 1 段）。

**建議：** 標準規模存 `{min: 700, max: 900}`；若要反映實際，存 `{min: 350, max: 900}`。兩者是不同說法，建議兩個都保留（例如「標準版」與「實際版」兩個編制），不合併、不取平均。或用 `manning` 編現比表達實際不足，請 Opus 決定。

### 3.3 year／status／confidence 建議值

| 項目 | 建議值 | 理由 |
|---|---|---|
| `year` | 2021 | 入侵前的規模：俄國防部長 2021 年 8 月稱有 168 個 BTG（ru-kofman-lee-2022；us-crs-r47068 註 2） |
| `status` | `task_organized` | CRS 稱為「ad hoc, task-specific formations」；Kofman & Lee 稱「task organized」；Grau & Bartles 稱「semi-permanent task force」，有固定訓練關係，由團或旅長為任務編成 |
| `confidence` | `low`（組成）／`low`（人數） | 兩組來源寫法不同（防空、砲兵層級）；人數官方數字與實際差距大；2022 年 11 月後已大致不再以 BTG 部署 |

注意：Kofman & Lee 也指出 2016 年起每個團或旅應有兩個全由合約兵組成、較常設的 BTG，所以「任務編組」與「半常設」兩種描述都有來源，已在上方並列。

### 3.4 來源清單

| id | title | publisher | url | published | accessed | locator | confidence |
|---|---|---|---|---|---|---|---|
| ru-finabel-2023 | Info Flash：BTG 在烏克蘭的表現（Wessel Meijer；原文未見明確標題） | Finabel – European Army Interoperability Centre | https://finabel.org/wp-content/uploads/2023/09/IF-PDFs-7.pdf | 2023-08（文件內另見 2023-09，日期不一致） | 2026-12-24 | 第 2 頁（組成，引 Saw 2022 第 16–17 段）；第 3 頁（700–900 人） | medium |
| ru-kofman-lee-2022 | Not Built for Purpose: The Russian Military's Ill-Fated Force Design（Michael Kofman, Rob Lee） | War on the Rocks | https://warontherocks.com/2022/06/not-built-for-purpose-the-russian-militarys-ill-fated-force-design/ | 2022-06-02 | 2026-12-24 | 「The Best or Worst of Both Worlds?」第 4 段；「Revisiting the Battalion Tactical Group」第 1、3、4、6、7 段；「Where Is the Infantry?」第 1、5 段（段落為本文件自行計數） | medium |
| ru-grau-bartles-2022 | Getting to Know the Russian Battalion Tactical Group（Lester W. Grau, Charles K. Bartles） | RUSI | https://rusi.org/explore-our-research/publications/commentary/getting-know-russian-battalion-tactical-group | 2022-04-14 | 2026-12-24 | 「Today's BTG」第 1–3、5、6 段；「Logistics」第 1、2 段 | medium |
| us-crs-r47068 | Russia's War in Ukraine: Military and Intelligence Aspects（R47068，Andrew S. Bowen） | Congressional Research Service（經 EveryCRSReport 取得） | https://www.everycrsreport.com/files/2022-09-14_R47068_dd4e3bfb50f5d94ccc28cfca7317d3783a0c6f28.html | 2022-09-14 | 2026-12-24 | 「Prelude to Invasion」註 2 | medium |
| uk-mod-2022-11 | Russian forces have 'largely stopped' deploying as Battalion Tactical Groups in Ukraine（轉述英國國防部情報更新） | Forces News | https://www.forcesnews.com/russia/russian-forces-largely-stopped-deploying-battalion-tactical-groups-ukraine | 2022-11-29 | 2026-12-24 | 全文（引述英國國防部的句子） | medium |

---

## 4. 解放軍合成營

依 2017 年軍改後「軍—旅—營」體制，合成旅分重型、中型、輕型，各轄 4 個合成營（重型為裝甲合成營、中型為機械化合成營、輕型為摩托化合成營，見 ATP 7-100.3 第 2 章，經 pla-atp-7-100-3 讀到的旅級段落）。合成營的連級組成如下。

### 4.1 組成表

| 單位 | 重型 | 中型 | 輕型 | 來源 |
|---|---|---|---|---|
| 營部（營部連） | 1 | 1（含偵察排） | 1 | pla-gao-32215；pla-liu-590；pla-zhang-118 |
| 坦克連 | 2 | — | — | pla-gao-32215（第 6–7 頁，表二）；pla-tradoc-2025（第 2 頁） |
| 裝步（裝甲步兵／機步）連 | 2 | 3 | — | 同上；pla-liu-590（第 26–27 頁，圖 2） |
| 突擊車連 | — | 1 | — | pla-gao-32215（第 5–6 頁）；pla-liu-590 |
| 摩步連 | — | — | 4 | pla-gao-32215（第 4 頁）；pla-zhang-118（第 86–87 頁） |
| 火力連 | 1 | 1 | 1 | pla-gao-32215；pla-liu-590；pla-zhang-118 |
| 保障連 | 1 | 1（pla-liu-590 為「支援保障連」一個） | 1（醫療、炊事、運輸排） | 同上 |
| 支援連 | 1 | 1（pla-gao-32215）／併入支援保障連（pla-liu-590） | 1（偵察、工化、修理排） | 同上 |
| 連級合計 | 8 | 8（pla-gao-32215）／7（pla-liu-590） | 8 | |

另一型（不在 v1 範圍，供參考）：兩棲合成營為 2 個兩棲機步連、2 個兩棲突擊砲連、1 個火力連、1 個勤務支援連（pla-liu-591，第 11 頁，圖 2；原文註明引用媒體綜合報導）。

### 4.2 其他說法（與上表不同，並列）

| 說法 | 來源 | 位置 |
|---|---|---|
| 重型合成旅的機動營「two tank companies and two mechanized infantry companies plus supporting elements」 | pla-tradoc-2025 | 第 2 頁 |
| 合成營「下轄 6 至 8 個連」，其中戰鬥連 4 個（裝步連、突擊連或坦克連），另有支援保障連、火力連、指揮連 | pla-liang-144 | 第 78 頁（註 10 引青年日報 2017-11-25） |
| 營規模「至少 7 至 9 個連」，含若干裝步連、突擊連或戰車連、火力連和支援連 | pla-chen-667 | 第 55 頁（未附直接註腳） |
| 各營一般下轄「5～6 個連」（同一篇文章列舉的中型營卻有 7 個連級單位，原文自相矛盾） | pla-liu-590 | 第 26 頁 |
| 合成裝甲營有「三步一坦」「兩坦兩步」「三坦一步」三種模組，每種 4 個連（評論文章，沒有分重中輕型） | pla-tan-2022 | 全文 |
| 解放軍報：合成營類型有重型、輕型、空突、山地、兩棲等；沒有寫連數與人數 | pla-pladaily-2022 | 全文 |

### 4.3 人數

| 類型 | 數字 | 來源 | 問題 |
|---|---|---|---|
| 輕型 | 約 600–800 人 | pla-gao-32215（第 4 頁）；pla-zhang-118（第 86–87 頁） | 兩篇都是國軍刊物，後者原文沒有註腳，可能同出一源 |
| 中型 | 約 600 人／營（推算） | pla-liu-590（第 25–26 頁）：4 個合成營「約 2,400 餘人」 | 原文沒有寫每營人數，600 是推算 |
| 重型 | 查無資料 | — | |

**建議：** 輕型存 `{min: 600, max: 800}`；中型、重型填 `null`。

### 4.4 year／status／confidence 建議值

| 類型 | `year` | `status` | `confidence` | 理由 |
|---|---|---|---|---|
| 重型合成營 | 2019 | `standing` | `medium` | 美方軍方刊物（TRADOC 2025）與國軍刊物（高旻生，資料檢索至 2019-08）對「2 坦克連＋2 裝步連」一致；支援性連的寫法各家不同 |
| 中型合成營 | 2021 | `standing` | `medium` | 國軍刊物 pla-liu-590 引 ATP 7-100.3（2021）第 2-14 頁；與 pla-gao-32215 差一個連（支援連是否獨立） |
| 輕型合成營 | 2019 | `standing` | `low` | 只有國軍刊物兩篇，可能同出一源；本文件沒能讀到 ATP 7-100.3 圖 2-10 原文核對 |

`standing` 的理由：解放軍報稱合成營是常設的基本作戰單元（pla-pladaily-2022）；國軍與美方刊物都以編制描述。`year` 用各來源資料所描述的年份；若要統一用 2017（軍改年），請 Opus 決定。

### 4.5 爭議並列

1. 中型營支援連：獨立一個（pla-gao-32215，8 個連）或與保障連合為「支援保障連」（pla-liu-590，7 個連）。
2. 連數：6–8（pla-liang-144）、至少 7–9（pla-chen-667）、5–6（pla-liu-590 同文另一句）、4 個戰鬥連的三種模組（pla-tan-2022）。
3. 重型營支援單位：pla-gao-32215 寫火力連、保障連、支援連各一；pla-tradoc-2025 只寫「plus supporting elements」。

### 4.6 來源清單

| id | title | publisher | url | published | accessed | locator | confidence |
|---|---|---|---|---|---|---|---|
| pla-gao-32215 | 中共陸軍合成旅、營兵力編組模式之研究（高旻生） | 國防部網站（刊物期別未載明） | https://www.mnd.gov.tw/File/32215 | null（內文資料檢索至 2019-08） | 2026-12-24 | 第 4 頁（輕型）、第 5–6 頁（中型）、第 6–7 頁表二（重型）；表二註明引用揭仲（2018）及「壹讀」（2017，內容聚合網站，不符收錄標準，只作出處說明） | medium |
| pla-liu-590 | 共軍中型合成旅對臺作戰運用模式淺析（劉啟仲、謝熀樺） | 陸軍學術雙月刊第 59 卷第 590 期（國防部網站） | https://www.mnd.gov.tw/NewUpload/202308/P24-46%E5%85%B1%E8%BB%8D%E4%B8%AD%E5%9E%8B_041338.pdf | 2023-08 | 2026-12-24 | 第 25–27 頁，圖 2；註 7（引 ATP 7-100.3 第 2-14 頁）；DOI 10.6892/AB.202308_59(590).0002 | medium |
| pla-zhang-118 | 防衛作戰化學兵部隊運用研究－以支援聯兵營戰術行動為例（張如嫻） | 化生放核防護半年刊第 118 期（國防部網站） | https://www.mnd.gov.tw/File/49720 | null | 2026-12-24 | 第 86–87 頁（輕型合成營，無直接註腳） | low |
| pla-tradoc-2025 | PLA Bets on Combined-Arms Brigade as Its Maneuver Workhorse（Erick Salisbury，Red Diamond） | U.S. Army TRADOC G-2 | https://g2webcontent.z2.web.core.usgovcloudapi.net/OEE/Red%20Diamond/TRADOC_28FEB2025_RD_PLAA_CAB_Salisbury_anonymous.pdf | 2025-03-03 | 2026-12-24 | 第 2 頁（重型機動營組成）；第 1 頁圖 1（旅組成） | medium |
| pla-atp-7-100-3 | ATP 7-100.3, Chinese Tactics | Headquarters, Department of the Army | https://armypubs.army.mil/epubs/DR_pubs/DR_a/ARN34236-ATP_7-100.3-001-WEB-3.pdf | 2021-08-09 | 2026-12-24 | 只讀到旅級段（第 2-22 至 2-24 段，圖 2-4 至 2-6）與目錄：圖 2-10 輕型、2-11 中型（第 2-14 頁）、2-12 重型合成營（第 2-15 頁）；**合成營圖的內容沒讀到** | high（文件本身）；本文件未用其營級內容 |
| pla-liang-144 | （標題未取得，梁榮哲） | 陸軍通資半年刊第 144 期（國防部網站） | https://www.mnd.gov.tw/File/53553 | 2025-10-01 | 2026-12-24 | 第 78 頁（註 10）；圖 1 第 77–78 頁 | low |
| pla-chen-667 | 解放軍「合成政工群」之研究（陳津萍） | 空軍學術雙月刊第 667 期（國防部網站） | https://www.mnd.gov.tw/File/30041 | 2018-12 | 2026-12-24 | 第 55 頁 | low |
| pla-liu-591 | 中共軍改後「兩棲合成部隊」編成與作戰之研究－以兩棲合成營為例（劉家駿） | 陸軍學術雙月刊第 59 卷第 591 期（國防部網站） | https://www.mnd.gov.tw/File/45593 | 2023-10 | 2026-12-24 | 第 11 頁，圖 2，註 8 | low |
| pla-tan-2022 | 國戰會論壇》國軍抗敵：首要壓制解放軍合成營（譚傳毅） | 中時新聞網 | https://www.chinatimes.com/opinion/20220220000031-262110 | 2022-02-20 | 2026-12-24 | 「合成裝甲營」三種模組段 | low |
| pla-pladaily-2022 | 非凡十年丨合成营成为陆战体系锋锐 改变陆军传统作战样式（魏兵） | 解放軍報（中國日報網轉載，頁面來源中國軍網） | https://cn.chinadaily.com.cn/a/202208/06/WS62ee1d38a3101c3ee7ae2a1a.html | 2022-08-06 | 2026-12-24 | 列舉合成營類型段 | medium |

---

## 5. 查無資料與待確認

### 查無資料

1. **國軍聯兵營總人數**：查無可直接使用的公開數字（唯一明寫的「2,700 餘員」指涉對象不明，見 1.3）。
2. **國軍無人機監偵組移為旅直屬是否定案**：查無定案資料；2026-09-28 青年日報仍寫火力支援連有 UAV 組。
3. **國軍反裝甲排移為旅直屬的官方文件**：查無國防部或陸軍正式發布；只有匿名軍方人士的報導，且與 TVBS 報導矛盾。
4. **美軍 CAB 總人數**：查無 CAB 專屬的公開數字（只有通用營 400–1,000）。
5. **Army Transformation Initiative 對 CAB 連級組成的變動**：CRS R48606 沒有寫；查無資料。
6. **解放軍重型合成營人數**：查無資料。
7. **解放軍中型合成營人數**：查無直接數字（只能由旅級數字推算）。

### 待確認

1. **ATP 7-100.3 圖 2-10 至 2-12（第 2-14、2-15 頁）**：美軍官方對輕、中、重型合成營的組成圖。抓取工具只讀到文件前段，這三張圖的內容沒讀到；本環境也不能直接下載該 PDF。建議人工打開原文核對 4.1 表，核對後可把中、輕型的 `confidence` 調高。
2. **tw-armor-268 頁碼**：抓取工具標明頁碼為估算，需對照原刊。
3. **tw-sf-43278「各營編制人數修訂約 2,700 餘員」**：需人工閱讀第 22 頁上下文，確認數字指的是什麼。
4. **美軍 CAB 的 `year`**：用準則年份 2021 或結構起始年份 2014。
5. **美軍前進支援連（FSC）**：配屬不是建制，拼裝時要不要算入。
6. **俄軍 BTG 兩種組成寫法（Finabel 與 Grau & Bartles）與兩種人數（標準 700–900、實際 350–900）**：做成兩個版本或用編現比表達，請 Opus 決定。
7. **解放軍合成營 `year`**：用各來源資料年份或統一用 2017 軍改年。
8. **pla-gao-32215 表二部分依據「壹讀」**：這是內容聚合網站，不符收錄標準。該表的重型營組成另有 TRADOC 2025 部分佐證（2 坦克連＋2 裝步連），支援性連的部分只有此表。
9. **pla-liang-144 的文章標題**：未取得。
10. 段落編號：網頁文章（army.mil、War on the Rocks、RUSI、Military Review、Army Times）沒有原生段落編號，表中段號是本文件自行計數，需要時請以小標題加段次核對。
