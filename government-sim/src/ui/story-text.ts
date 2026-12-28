import type { AchievementId, FactionId, LeaderId, ScenarioId, SystemId } from '../engine';

export const FACTION_TEXT: Record<FactionId, { name: string; note: string; revolt: string }> = {
  reform: { name: '改革派', note: '執政黨左翼，要重分配與更多自由。', revolt: '改革派議員集體退出黨團會議，說你忘了當初的承諾。' },
  pragmatic: { name: '務實派', note: '執政黨右翼，重視市場與秩序。', revolt: '務實派大老召開記者會，要求你交出黨內人事權。' },
  moderate: { name: '溫和派', note: '在野黨裡願意談的人，法案合意就會跨黨支持。', revolt: '' },
  hardline: { name: '基本教義派', note: '在野黨的死硬派，不接受談判。', revolt: '' },
};

export const LEADER_TEXT: Record<LeaderId, { name: string; story: string; perk: string; scene: string }> = {
  technocrat: { name: '財經官僚', story: '在財政部待了二十年，看得懂預算書，看不懂菜市場。', perk: '每月國庫 +0.5', scene: 'economy' },
  activist: { name: '街頭社運', story: '從帳篷區走進總理府，老闆們至今不接你的電話。', perk: '與抗議者對話不花政治資本，效果更好', scene: 'protest' },
  general: { name: '軍事將領', story: '脫下軍裝參選，學生總覺得你隨時會穿回去。', perk: '軍方不會政變，每月社會穩定 +0.5', scene: 'army' },
  boss: { name: '地方派系大老', story: '每個鄉鎮都有你的樁腳，每個樁腳都有一筆帳。', perk: '每次遊說多 2 票，但部長比較不清廉', scene: 'environment' },
  diplomat: { name: '資深外交官', story: '駐外二十年，在三大強權的首都都有老朋友，在自己國家的菜市場沒有。', perk: '出訪效果多一半，三大強權開局關係 +6', scene: 'trade' },
  judge: { name: '退休大法官', story: '寫過最有名的不同意見書，現在要自己被別人審查。', perk: '部長比較清廉', scene: 'court' },
  tycoon: { name: '科技業董事長', story: '把車庫裡的公司做到上市，第一次發現國會不能用股份表決。', perk: '每月經濟 +0.3，但部長比較不清廉', scene: 'economy' },
  unionist: { name: '工會領袖', story: '帶過全國最大的罷工，老闆們記得你，工人也記得你。', perk: '勞工不會上街抗議', scene: 'labor' },
  heir: { name: '政治世家第三代', story: '祖父當過總理，父親當過議長，你從小在競選總部長大。', perk: '開局政治資本 +3，每次遊說多 1 票', scene: 'vote' },
  scholar: { name: '大學教授', story: '在講台上教了三十年公共政策，現在要親手寫一次。', perk: '找來的部長能力比較高', scene: 'classroom' },
};
export const SYSTEM_TEXT: Record<SystemId, { note: string; scene: string }> = {
  cabinet: { note: '國會多數決定誰執政。失去信任又沒有多數，就會被倒閣。英國、日本。', scene: 'vote' },
  semi: { note: '總統直選，總理只對國會負責，不會被倒閣。失去國會多數時要和在野黨共治，部長能力打折。法國第五共和。', scene: 'institution' },
  presparl: { note: '總統直選，總理同時對總統和國會負責，還是會被倒閣。共治時政局更亂，政變風險略高。威瑪共和、俄羅斯。', scene: 'protest' },
  president: { note: '總統直選，不會被倒閣，也不能提前大選。國會較常唱反調，每張法案少 4 票。美國。', scene: 'media' },
  monarchy: { note: '像內閣制，另有一位虛位君主：每月穩定略升，政變較難發生。英國、西班牙、泰國。', scene: 'court' },
  council: { note: '數名閣員集體領導，不會倒閣也不能提前大選；重大改革要閣員多數同意，少 3 票。瑞士。', scene: 'classroom' },
  consensus: { note: '依群體比例分配權力：穩定高、改革慢。法案少 2 票，人口多又不滿的群體能否決對它不利的重大改革。比利時、黎巴嫩。', scene: 'tents' },
  pmdirect: { note: '總理由人民直選，卻仍會被國會倒閣；國會往往比總理的得票更分散。以色列 1996 到 2001 年。', scene: 'tax' },
};
export const NEWCOMER = { name: '政壇新人', story: '沒有包袱，也沒有靠山。', perk: '沒有加成，也沒有敵人', scene: 'vote' };

export const SCENARIO_TEXT: Record<ScenarioId, { name: string; story: string; goal: string; scene: string }> = {
  storm: { name: '金融風暴', story: '上任第一天，股市崩盤，國庫只剩 20。', goal: '第 24 個月時，經濟 60 以上、國庫 40 以上', scene: 'crash' },
  minority: { name: '三十席的總理', story: '執政黨只有 30 席，每張法案都要求人。', goal: '第 24 個月前，通過 8 張法案', scene: 'vote' },
  farmland: { name: '破產邊緣的農業國', story: '欠債 20，近四成人口靠土地吃飯。', goal: '第 24 個月時，國庫 50 以上、農村支持度 50 以上', scene: 'environment' },
  divided: { name: '撕裂的社會', story: '選舉剛結束，兩邊的人已經不坐同一張餐桌。', goal: '第 36 個月時，六個群體的支持度都有 45', scene: 'protest' },
  frontier: { name: '兵臨城下', story: '鄰國集結部隊，國會有人要求戒嚴。', goal: '第 24 個月時，仍是自由民主，社會穩定 55 以上', scene: 'defense' },
  isolation: { name: '斷交風暴', story: '兩個邦交國同一週改承認對手，三大強權都不接你的電話。', goal: '第 24 個月時，至少和兩個強權友好（關係 60 以上）', scene: 'trade' },
  transition: { name: '解嚴之後', story: '戒嚴令剛解除，警總的檔案還鎖在地下室，報禁才開放一個月。', goal: '第 36 個月時，成為自由民主，信任 50 以上', scene: 'court' },
  inflation: { name: '物價脫韁', story: '物價一年漲了 11%，薪水追不上便當的價格。', goal: '第 24 個月時，物價年增率 4% 以下，經濟 55 以上', scene: 'crash' },
  aftershock: { name: '震後重建', story: '大地震才過三天，餘震不斷，半個國家還沒有電。', goal: '第 24 個月時，社會穩定 60 以上，經濟 55 以上', scene: 'quake' },
  coalition: { name: '七拼八湊的聯合政府', story: '執政黨和友黨一樣大，友黨主席每天都在想要不要倒戈。', goal: '第 24 個月前，不提前改選，通過 6 張法案', scene: 'vote' },
  weimar1930: { name: '威瑪最後的國會多數', story: '1930 年 3 月，德國。大蕭條剛開始，大聯合內閣垮台，總統任命你組一個沒有國會多數的內閣。', goal: '第 36 個月時仍是自由民主，信任 40 以上、經濟 45 以上，共產黨與納粹黨合計不到三分之一席', scene: 'crash' },
  anpo1960: { name: '安保條約', story: '1960 年 1 月，日本。你剛和海洋強權簽下新的安保條約，學生與工會準備包圍國會。', goal: '第 12 個月前讓條約生效，第 24 個月時社會穩定 55 以上、信任 60 以上，青年支持度 50 以上', scene: 'protest' },
  chile1970: { name: '三分之一的總統', story: '1970 年 11 月，智利。你以 36.6% 的得票當選，要用民主的方式走向社會主義，國會多數在對手手上。', goal: '第 36 個月時仍是自由民主，物價年增率 20% 以下，勞工支持度 40 以上', scene: 'labor' },
  poland1989: { name: '休克療法', story: '1989 年 9 月，波蘭。你是四十年來第一位非共黨總理，物價一年漲了好幾倍（遊戲裡從 60% 起跳），國會三分之二還是舊政權的人。', goal: '第 24 個月時物價年增率 25% 以下，成為自由民主，信任 35 以上', scene: 'economy' },
  taiwan2000: { name: '第一次政黨輪替', story: '2000 年 5 月，臺灣。你以 39.3% 的得票當選總統，執政黨在立法院只有 70 席，前朝政黨仍是最大黨。', goal: '第 24 個月時經濟 55 以上，執政黨成為國會最大黨', scene: 'vote' },
  usa1933: { name: '百日新政', story: '1933 年 3 月，美國。你剛宣誓就職，大約四個人就有一個失業，各州的銀行一家接一家關門。國會兩院都在你的政黨手上，但最高法院不是。', goal: '第 48 個月時經濟 55 以上，贏得 1936 年的大選，通過的新政法律至少一半沒被判違憲', scene: 'crash' },
  singapore1965: { name: '被迫獨立', story: '1965 年 8 月，新加坡。聯邦把你們請了出去：一座沒有腹地、連水都要靠鄰國的城市，失業率接近 9%，去年才發生種族暴動，鄰國的武裝對抗還沒結束。', goal: '第 60 個月時經濟 70 以上，社會穩定 65 以上', scene: 'trade' },
  prague1968: { name: '布拉格之春', story: '1968 年 1 月，捷克斯洛伐克。中央委員會撤換了舊的第一書記，選你接任。人民想要說話的自由，北方強權在看你會走多遠。', goal: '第 24 個月時自由 55 以上，而且沒有被出兵占領', scene: 'protest' },
  britain1945: { name: '戰後的福利國家', story: '1945 年 7 月，英國。戰爭剛結束，你的政黨在大選拿下 640 席裡的 393 席。人民要健保、要房子、要工作，但國家背著沉重的戰債，海外屬地也還要駐軍。', goal: '第 56 個月時贏得 1950 年的大選，通過至少 8 項健康與勞工法律（國民保險、全民健保與住宅計畫也算），國庫 −20 以上', scene: 'welfare' },
  france1958: { name: '阿爾及爾政變', story: '1958 年 5 月，法國。阿爾及利亞的軍官成立救國委員會，傘兵揚言空降巴黎。國會四分五裂，內閣平均半年就倒一次，你的政府剛剛上任。', goal: '第 48 個月時沒有被推翻，仍是自由民主，社會穩定 55 以上', scene: 'protest' },
  southafrica1994: { name: '國民團結政府', story: '1994 年 5 月，南非。第一次所有種族都能投票的大選後，你的政黨拿下 400 席裡的 252 席。照臨時憲法，舊執政黨和另一個政黨也有部長的位子。白人與黑人的貧富差距非常大，一個省還在流血。', goal: '第 36 個月時貧富差距 52 以下（開局 72），社會穩定 55 以上，通過正式憲法', scene: 'vote' },
  indonesia1998: { name: '強人下台之後', story: '1998 年 5 月，印尼。執政 32 年的總統辭職，身為副總統的你接任。貨幣跌到危機前的六分之一，首都剛發生針對華人的暴動，國會有 75 席是軍方指派的。', goal: '第 18 個月時成為自由民主，經濟 40 以上，沒有被政變推翻', scene: 'crash' },
  india1991: { name: '外匯見底', story: '1991 年 6 月，印度。你的少數政府剛上任，外匯只夠買大約三週的進口貨，前一任政府已經把黃金運到國外抵押。每一張法案都要和在野黨談。', goal: '第 36 個月時國庫 0 以上、經濟 55 以上，任內沒有被倒閣或提前改選', scene: 'economy' },
};

export const ACHIEVEMENT_TEXT: Record<AchievementId, { name: string; note: string }> = {
  reelected: { name: '再給我四年', note: '贏得一次選舉' },
  complete: { name: '功成身退', note: '執政滿 96 個月' },
  landslide: { name: '壓倒性勝利', note: '得票率 55% 以上連任' },
  lawmaker: { name: '立法機器', note: '一局通過 15 張法案' },
  surplus: { name: '國庫滿水位', note: '國庫達到 100' },
  miracle: { name: '經濟奇蹟', note: '經濟達到 85' },
  harmony: { name: '皆大歡喜', note: '第一年之後，六個群體支持度都有 50' },
  firefighter: { name: '救火隊長', note: '一局提早化解 3 場危機' },
  spotless: { name: '一塵不染', note: '兩年內沒有任何弊案' },
  comeback: { name: '谷底翻身', note: '全國支持度跌破 40 後，回到 52 以上' },
  tightrope: { name: '走鋼索', note: '國庫曾經負債，仍然執政圓滿' },
  ironfist: { name: '鐵腕', note: '以威權政體執政圓滿' },
  democrat: { name: '自由的守門人', note: '執政圓滿時，自由 80、制衡 70 以上' },
  challenger: { name: '挑戰者', note: '達成任何一個劇本的目標' },
  blindfold: { name: '蒙眼治國', note: '在盲測模式贏得一次選舉' },
};
