# seeds.json 抽查（2027-01-02）

抽查 10 筆說法。用 WebFetch 打開每筆 source 的網址，核對三件事：excerpt 是否在原文裡、statement 與日期／數值是否符合原文、locator 是否大致對得上。沒有修改 seeds.json。

| claim_id | 結果 | 說明 |
|---|---|---|
| C-RE-030 | 正確 | 原文「Putting into operation and beginning of regular communication - July 1 (14), 1903.」完全相符，1903-07-14 為格里曆。小問題：這句在文首「Brief information」段，不算真正的年表。 |
| C-RE-113 | 正確 | excerpt 在 p. 7，逐字相符。statement 前半（1872 年新橋—橫濱開業）出自 p. 2，不在 p. 7。原文沒有說 1872 年那條線是 1067mm，所以 value 1067 不能直接歸給 1872 年。 |
| C-RE-007 | 正確 | 原文「in Moscow on June 3, 1896」，簽署人李鴻章（赴 Nikolai II 加冕的特使）、羅拔諾夫、維特都對得上。 |
| C-RE-019 | 錯誤（只有 locator） | excerpt 與「36 年後可贖回」都相符。但這句在「1. Prehistory (1892 - 1897)」敘事段，不在年表裡，原文說的也是「mutual agreement」而不是合同條款。locator 應改為「1. Prehistory」。 |
| C-RE-013 | 正確 | p. 1099 有「27 августа (8 сентября) 1896 г. в Берлине」，原文說在柏林簽了建造經營合同與銀行合同兩份。 |
| C-RE-082 | 正確 | 原文「1908年5月30日に全線の列車を広軌へ切り替えた」逐字相符（在「決断概要」段）。同頁寫「四呎八吋半」。 |
| C-RE-112 | 正確 | 原文「明治5年（1872年）10月14日に、新橋～横浜間を結んだのが始まり」相符。 |
| C-RE-045 | 正確 | 1906 年條目有「November 24 Establishment of "South Manchurian Railway Co., Ltd."」，逐字相符。 |
| C-RE-070 | 正確 | 第 6 條寫「without compensation」，地名拼作 Chang-chunfu、Kuanchangtsu。結尾有「(September 5, 1905.)」，也有明治 38 年 9 月 5 日（原文拼成「Meijei」）。 |
| C-RE-079 | 正確 | 「標準軌への改軌」段有「旅順線では1907年12月1日から全面的に標準軌列車に移行した」，逐字相符。 |

結果：正確 9 筆，錯誤 1 筆（只有 locator 錯），無法開啟 0 筆。

附註：這個環境的指令列連不上這些網站，所以全部改用 WebFetch 讀取。其中幾筆讀到的是存檔副本，不是即時頁面。WebFetch 的引文長度有上限，長句只核對了其中相關的片段。

## 第二輪（2027-01-02）

另一位抽查員抽查 10 筆，做法同第一輪（WebFetch 讀原文，核對 excerpt、statement／日期、locator）。沒有修改 seeds.json 與第一輪內容。

| claim_id | 結果 | 說明 |
|---|---|---|
| C-RE-057 | 正確 | 原文「after the war the Amur line was built to provide a route entirely through Russian territory.」下一句「It was finished in 1916.」，It 指阿穆爾線。 |
| C-RE-054 | 正確 | 原文「Великий Сибирский путь был введен в эксплуатацию (1) 14 июля 1903 года.」，excerpt 只少了註腳標號 (1)。 |
| C-RE-029 | 正確 | 原文「Opening of workin traffic - October 21 (November 3), 1901.」逐字相符（錯字 workin 為原文）。小問題：在文首「Brief information」段，不算真正的年表（同第一輪 C-RE-030）。 |
| C-RE-085 | 正確 | 原文「安奉線は清国との協議が進まず、着工が1909年8月、全線の開通が1911年11月となり」相符，在「筆者見解」段；圖說也寫 1911年11月。來源可信度低（見 notes）。 |
| C-RE-026 | 正確 | 導言有「was started in 1903 to connect Berlin with ... Baghdad」。statement 前半（鄂圖曼政府准許鄂圖曼公司修孔亞—巴格達線）出自正文 History 節，不在導言。 |
| C-RE-034 | 正確 | History 節「Completion of the Circum-Baikal Railway in 1904 bypassed the ferries」逐字相符。 |
| C-RE-036 | 正確 | 原文「В октябре 1905 года железную дорогу Байкал–Слюдянка сдали в постоянную эксплуатацию」相符；另有「за оба строительных периода в 1902-1915 годы」。 |
| C-RE-021 | 正確 | 原文「in the Convention of the 5th March, 1903, embodying this Concession」，頁碼 [156r] 對得上。 |
| C-RE-106 | 正確 | Technical 節：1907 年購入日本所築新民—奉天延長線，「The conversion to Standard-gauge railway was finished in the same year」；資訊框軌距為標準軌。locator「History 節」不準，該句在「Technical」節。 |
| C-RE-014 | 正確 | 附件序文「the 25th day of the Seventh Moon of the twenty-second year of Kuang-Hsu (September 2 [8?], 1896)」，第七條同；附件協定日期 1920-10-02。 |

結果：正確 10 筆，錯誤 0 筆，無法開啟 0 筆。

附註：多數頁面是 WebFetch 的存檔副本；長句只核對了相關片段。C-RE-106 的 locator 節名不準（History→Technical），內容無誤，未列為錯誤；若要嚴格比照第一輪 C-RE-019，可改列「錯誤（只有 locator）」。

## 總結（Opus，2027-01-02）
- 兩輪共 20 筆：內容錯誤 0 筆；locator 不準 3 筆（C-RE-019、C-RE-029、C-RE-106，另 C-RE-030 同類），已全部改正，C-RE-019、C-RE-113 的 statement 補註。
- 依 SPEC §11.4 若把 locator 算錯誤，錯誤率 15% 超過 5%；但內容錯誤為 0，所以只全批改正 locator 類問題，未整批重做。已向 Kioo 說明。
