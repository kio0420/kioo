# 過半組合：德國聯邦議院，2025 年 2 月 23 日選舉結果

由 `tools/combos.ts` 產生，不要手改。門檻 316 席，以 2025-02-23 有效的拒絕關係判斷，假設全部成員都入閣。

- 算術上過半：**32** 種，其中最小獲勝聯盟 5 種。
- 加上拒絕關係後剩下：**2** 種。

「最小獲勝」指任何一個成員離開就失去多數。

## 沒有被擋的組合

| 組合 | 席次 | 多幾席 | 最小獲勝 |
|---|---:|---:|---|
| CDU/CSU＋SPD | 328 | 12 | 是 |
| CDU/CSU＋SPD＋SSW | 329 | 13 |  |

## 被擋的組合

| 組合 | 席次 | 多幾席 | 最小獲勝 | 被誰擋 |
|---|---:|---:|---|---|
| CDU/CSU＋AfD | 360 | 44 | 是 | R002、R003、R004 |
| CDU/CSU＋AfD＋SPD | 480 | 164 |  | R002、R003、R004、R006 |
| CDU/CSU＋AfD＋GRÜNE | 445 | 129 |  | R002、R003、R004、R005、R008 |
| CDU/CSU＋AfD＋LINKE | 424 | 108 |  | R001、R002、R003、R004、R009 |
| CDU/CSU＋SPD＋GRÜNE | 413 | 97 |  | R005 |
| CDU/CSU＋SPD＋LINKE | 392 | 76 |  | R001、R007 |
| CDU/CSU＋AfD＋SSW | 361 | 45 |  | R002、R003、R004 |
| AfD＋SPD＋GRÜNE | 357 | 41 | 是 | R006、R008 |
| CDU/CSU＋GRÜNE＋LINKE | 357 | 41 | 是 | R001、R005 |
| AfD＋SPD＋LINKE | 336 | 20 | 是 | R006、R007、R009 |
| CDU/CSU＋AfD＋SPD＋GRÜNE | 565 | 249 |  | R002、R003、R004、R005、R006、R008 |
| CDU/CSU＋AfD＋SPD＋LINKE | 544 | 228 |  | R001、R002、R003、R004、R006、R007、R009 |
| CDU/CSU＋AfD＋GRÜNE＋LINKE | 509 | 193 |  | R001、R002、R003、R004、R005、R008、R009 |
| CDU/CSU＋AfD＋SPD＋SSW | 481 | 165 |  | R002、R003、R004、R006 |
| CDU/CSU＋SPD＋GRÜNE＋LINKE | 477 | 161 |  | R001、R005、R007 |
| CDU/CSU＋AfD＋GRÜNE＋SSW | 446 | 130 |  | R002、R003、R004、R005、R008 |
| CDU/CSU＋AfD＋LINKE＋SSW | 425 | 109 |  | R001、R002、R003、R004、R009 |
| AfD＋SPD＋GRÜNE＋LINKE | 421 | 105 |  | R006、R007、R008、R009 |
| CDU/CSU＋SPD＋GRÜNE＋SSW | 414 | 98 |  | R005 |
| CDU/CSU＋SPD＋LINKE＋SSW | 393 | 77 |  | R001、R007 |
| AfD＋SPD＋GRÜNE＋SSW | 358 | 42 |  | R006、R008 |
| CDU/CSU＋GRÜNE＋LINKE＋SSW | 358 | 42 |  | R001、R005 |
| AfD＋SPD＋LINKE＋SSW | 337 | 21 |  | R006、R007、R009 |
| CDU/CSU＋AfD＋SPD＋GRÜNE＋LINKE | 629 | 313 |  | R001、R002、R003、R004、R005、R006、R007、R008、R009 |
| CDU/CSU＋AfD＋SPD＋GRÜNE＋SSW | 566 | 250 |  | R002、R003、R004、R005、R006、R008 |
| CDU/CSU＋AfD＋SPD＋LINKE＋SSW | 545 | 229 |  | R001、R002、R003、R004、R006、R007、R009 |
| CDU/CSU＋AfD＋GRÜNE＋LINKE＋SSW | 510 | 194 |  | R001、R002、R003、R004、R005、R008、R009 |
| CDU/CSU＋SPD＋GRÜNE＋LINKE＋SSW | 478 | 162 |  | R001、R005、R007 |
| AfD＋SPD＋GRÜNE＋LINKE＋SSW | 422 | 106 |  | R006、R007、R008、R009 |
| CDU/CSU＋AfD＋SPD＋GRÜNE＋LINKE＋SSW | 630 | 314 |  | R001、R002、R003、R004、R005、R006、R007、R008、R009 |

## 拒絕關係與來源

### R001 CDU → LINKE

- CDU 聯邦黨代表大會決議，不與左翼黨組成聯合政府，也不進行類似形式的合作。
- 種類：正式決議（聯邦黨代表大會）；程度：不入閣也不信任供給；起始日：2018-12-08
- 原文：「Die CDU Deutschlands lehnt Koalitionen und ähnliche Formen der Zusammenarbeit sowohl mit der Linkspartei als auch mit der Alternative für Deutschland ab.」（2018 年 12 月 7 至 8 日漢堡黨代表大會決議段落（媒體轉載全句））
- 來源：[Berliner Zeitung (dpa)，2023-07-24](https://www.berliner-zeitung.de/article/cdu-beschluesse-zum-umgang-mit-der-afd-ein-ueberblick-372346)
- 只因為這一條而被擋的組合：沒有

### R002 CDU → AFD

- CDU 聯邦黨代表大會決議，不與 AfD 組成聯合政府，也不進行類似形式的合作。
- 種類：正式決議（聯邦黨代表大會）；程度：不入閣也不信任供給；起始日：2018-12-08
- 原文：「Die CDU Deutschlands lehnt Koalitionen und ähnliche Formen der Zusammenarbeit sowohl mit der Linkspartei als auch mit der Alternative für Deutschland ab.」（2018 年 12 月 7 至 8 日漢堡黨代表大會決議段落（媒體轉載全句））
- 來源：[Berliner Zeitung (dpa)，2023-07-24](https://www.berliner-zeitung.de/article/cdu-beschluesse-zum-umgang-mit-der-afd-ein-ueberblick-372346)
- 只因為這一條而被擋的組合：沒有

### R003 CDU → AFD

- CDU 黨主席表示，不與 AfD 合作，也不接受它的容忍。
- 種類：領導人聲明（黨主席、總理候選人）；程度：連容忍都不接受；起始日：2025-02-03
- 原文：「Es gibt keine Zusammenarbeit, es gibt keine Duldung, es gibt keine Minderheitsregierung, gar nichts」（柏林黨代表大會演說引文）
- 來源：[Stuttgarter Zeitung (dpa)，2025-02-03](https://www.stuttgarter-zeitung.de/politik/cdu-parteitag-in-berlin-merz-schliesst-jede-zusammenarbeit-mit-afd-aus-79122034.html)
- 只因為這一條而被擋的組合：沒有

### R004 CSU → AFD

- CSU 黨主席表示，不與 AfD 合作。
- 種類：領導人聲明（黨主席）；程度：不入閣也不信任供給；起始日：2025-02-08
- 原文：「Nein, nein und nein: Es gibt keine Zusammenarbeit」（紐倫堡黨代表大會演說引文；S004 為兩天前的同一立場）
- 來源：[ORF.at，2025-02-08](https://orf.at/stories/3384245/)；[Der Tagesspiegel，2025-02-06](https://www.tagesspiegel.de/politik/nur-wir-werden-sie-wieder-kleiner-machen-csu-chef-soder-sieht-afd-als-systemfeind-und-schliesst-zusammenarbeit-aus-13153855.html)
- 只因為這一條而被擋的組合：沒有

### R005 CSU → GRUENE

- CSU 黨主席表示，不與綠黨組成聯合政府。
- 種類：領導人聲明（黨主席）；程度：不同時入閣；起始日：2024-09-23
- 原文：「Die CSU kann die Grünen verhindern und wir werden es auch tun」（黨理事會會議後的發言引文；同文另有 Mit uns gibt es kein Schwarz-Grün）
- 來源：[Stuttgarter Zeitung (dpa)，2024-09-23](https://www.stuttgarter-zeitung.de/politik/bundestagswahl-2025-markus-soeder-droht-mit-veto-der-csu-gegen-schwarz-gruene-koalition-79137317.html)
- 只因為這一條而被擋的組合：CDU/CSU＋SPD＋GRÜNE；CDU/CSU＋SPD＋GRÜNE＋SSW

### R006 SPD → AFD

- SPD 總理候選人表示，不與 AfD 合作。
- 種類：領導人聲明（總理候選人）；程度：不入閣也不信任供給；起始日：2025-02-04
- 原文：「Es darf keine Zusammenarbeit mit der AfD geben」（馬爾競選活動發言引文；日期為報導日）
- 來源：[news.de (dpa)，2025-02-04](https://www.news.de/politik/858347036/scholz-schliesst-schwarz-rot-nach-der-wahl-nicht-aus-olaf-scholz-news-der-dpa-aktuell-zu-spd-btw25-wahl-partei-und-bundestag/1/)
- 只因為這一條而被擋的組合：沒有

### R007 SPD → LINKE

- SPD 總理候選人表示，不與左翼黨組成聯合政府。
- 種類：領導人聲明（總理候選人）；程度：不同時入閣；起始日：2025-02-21
- 原文：「Ich kann mir das überhaupt nicht vorstellen.」（電視辯論被問到左翼黨時的回答；接著說此事 außerhalb aller Debatten。日期為報導日）
- 來源：[Heidelberg24，2025-02-21](https://www.heidelberg24.de/politik-und-wirtschaft/tv-duell-scholz-schliesst-eine-koalitionsoption-kategorisch-aus-zr-93582062.html)
- 只因為這一條而被擋的組合：沒有

### R008 GRUENE → AFD

- 綠黨共同主席表示，不在任何政治層級與 AfD 合作。
- 種類：領導人聲明（黨共同主席）；程度：不入閣也不信任供給；起始日：2023-07-30
- 原文：「keine Zusammenarbeit. Weder auf Europaebene noch auf Bundesebene noch auf Landesebene noch auf kommunaler Ebene」（ARD 夏季訪談中被問到與 AfD 合作時的回答；日期為報導日）
- 來源：[WEB.DE，2023-07-30](https://web.de/magazine/politik/lang-afd-politik-mehrheit-menschen-land-38479484)
- 只因為這一條而被擋的組合：沒有

### R009 LINKE → AFD

- 左翼黨執行理事會表示，不與 AfD 共同提案，也不在人事案上互相支持。
- 種類：領導人聲明（黨執行理事會）；程度：不入閣也不信任供給；起始日：2020-03-07
- 原文：「Wir werden z.B. keine gemeinsamen Anträge einreichen, wir werden konsequent gegen ihre Anträge stimmen, keine gemeinsamen Erklärungen abgeben, keine Unterstützung in Personalangelegenheiten gewähren und auch keine annehmen.」（執行理事會聲明，援引 2015-01-24 黨理事會決議；前一句點名 AfD。是聲明，不是決議）
- 來源：[Die Linke，2020-03-07](https://www.die-linke.de/start/nachrichten/detail/erklaerung-des-geschaeftsfuehrenden-parteivorstandes/)
- 只因為這一條而被擋的組合：沒有
