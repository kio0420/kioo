import type { RivalId, TacticId } from './campaign';

/** 每一局都有的六個群體。軍公教可以在開局拆成軍人、教師與公務員。 */
export const BASE_GROUPS = ['labor', 'middle', 'youth', 'rural', 'public', 'business'] as const;
/** 開局可以多選的群體；military 與 civil 只在拆分軍公教時出現。 */
export const EXTRA_GROUPS = ['military', 'civil', 'elderly', 'migrant', 'indigenous', 'faith', 'smallbiz', 'tech', 'medical', 'fisher'] as const;
export const ALL_GROUPS = [...BASE_GROUPS, ...EXTRA_GROUPS] as const;
/** 六個基本群體。要列出一局的群體請用 groupsIn，因為一局可以多選群體，軍公教也可以拆分。 */
export const GROUPS = BASE_GROUPS;
export type BaseGroupId = (typeof BASE_GROUPS)[number];
export type GroupId = (typeof ALL_GROUPS)[number];
/** 一局的群體。只有開局選到的群體才在裡面。 */
export type Groups = Partial<Record<GroupId, GroupState>>;
/** 這一局有哪些群體，依固定順序。 */
export const groupsIn = (groups: Groups): GroupId[] => ALL_GROUPS.filter((g) => groups[g] !== undefined);
/** 群體與它的狀態，依固定順序。 */
export const groupEntries = (groups: Groups): [GroupId, GroupState][] => groupsIn(groups).map((g) => [g, groups[g]!]);

export const PARTIES = ['ruling', 'ally', 'opposition', 'minor'] as const;
export type PartyId = (typeof PARTIES)[number];

export const AXES = ['economy', 'authority'] as const;
export type Axis = (typeof AXES)[number];
export type Lean = Record<Axis, number>;

export const STATS = ['trust', 'economy', 'treasury', 'liberty', 'stability', 'checks'] as const;
export type StatId = (typeof STATS)[number];
export type Stats = Record<StatId, number>;

export type Tier = 'measure' | 'law' | 'reform';

/** 一次套用的效果。立即效果與延遲後果都用這個形狀。 */
export interface Outcome {
  effects?: Partial<Stats>;
  reactions?: Partial<Record<GroupId, number>>;
  /** 事件標籤 → 機率倍數，持續 forMonths 個月 */
  eventWeight?: Record<string, number>;
  forMonths?: number;
}

export interface Condition {
  stat: StatId;
  gte?: number;
  lt?: number;
}

export interface Delayed {
  /** 從政策生效的月份起算；措施在通過當月生效 */
  afterMonths: number;
  /** 連續觸發幾個月，預設 1 */
  repeatMonths?: number;
  if?: Condition;
  then: Outcome;
  else?: Outcome;
}

export interface Policy {
  id: string;
  title: string;
  category: string;
  /** 只在這場危機期間出現的應變措施，以及它能緩解多少 */
  crisis?: CrisisId;
  relief?: number;
  /** 插圖名稱，見 src/ui/art.ts 的 SCENES；省略時用類別的插圖 */
  scene?: string;
  tier: Tier;
  description: string;
  implementationMonths: number;
  effects: Partial<Stats>;
  mainAxis: Axis | null;
  lean: Lean;
  reactions: Partial<Record<GroupId, number>>;
  delayed: Delayed[];
  requires: string[];
  excludes: string[];
  quotes: { support: string; oppose: string };
  /** DLC 卡：只在這個 DLC 開啟時抽得到 */
  dlc?: DlcId;
  /** DLC 卡的額外效果，由 src/engine/dlc/ 的模組解讀 */
  act?: DlcAct;
}

/**
 * DLC 卡的額外效果。數字是加減，op 是要準備 prep 個月的行動（政變、入侵等），needs 是出現在提案裡的條件。
 * 對象是外交面板選定的鄰國，或 power 指定的強權（best 是關係最好的強權）。
 */
export interface DlcAct {
  prestige?: number;
  exposure?: number;
  /** 目標鄰國的親我反對派、軍隊畏懼、穩定、仇恨、叛亂 */
  opposition?: number;
  fear?: number;
  unrest?: number;
  hatred?: number;
  insurgency?: number;
  /** 爭取或鎖住邦交國：embassy 是多一個邦交國的機率（%），lock 是鎖住幾個月 */
  embassy?: number;
  lock?: number;
  power?: PowerId | 'best';
  relation?: number;
  /** power 的宿敵關係加減 */
  rivalRelation?: number;
  /** 其他兩個強權的關係加減 */
  othersRelation?: number;
  /** 盟約強度：設成這一級；-1 是降一級 */
  pact?: number;
  /** 施行期間生效的旗標，法律廢止就失效 */
  flag?: DiplomacyFlag;
  /** 廢止帶來這個旗標的法律 */
  unflag?: DiplomacyFlag;
  op?: OpId;
  prep?: number;
  /** 外海艦隊待命：下一次行動成功率加成 */
  fleet?: number;
  /** 政權更迭後迅速承認新政府：新政權穩定上升 */
  recognize?: number;
  /** 用錢買邦交：外交部長清廉度低時可能爆出醜聞 */
  aid?: number;
  /** 軍備擴張：開始一項軍購專案；budget 調整國防預算；branch 加某個兵種；readiness、loyalty、guard、industry 加減 */
  project?: ProjectId;
  supplier?: PowerId | 'best' | 'rival';
  budget?: number;
  branch?: BranchId;
  boost?: number;
  readiness?: number;
  loyalty?: number;
  guard?: number;
  industry?: number;
  scare?: number;
  armsFlag?: ArmsFlag;
  /** 秘書室：規模上限加減、繞道、怨氣、揣摩、曝險加減，與施行期間的旗標 */
  cap?: number;
  size?: number;
  bypass?: number;
  resentment?: number;
  flattery?: number;
  officeExposure?: number;
  officeFlag?: OfficeFlag;
  /** 只在威權政體出現 */
  authoritarian?: number;
  /** 秘書室：用過一次就一直留著的紀錄（例如私人文膽），醜聞時會被翻出來 */
  mark?: OfficeFlag;
  ambition?: number;
  ledger?: number;
  /** 政治資本與執政黨派系不滿的加減 */
  capital?: number;
  factions?: number;
  /** 進行中的軍購專案延後幾個月（整備優先） */
  stall?: number;
  needs?: 'occupation' | 'regime-changed' | 'pact' | 'no-pact' | 'hallstein' | 'puppet';
  /** 對外戰爭：施行期間的旗標；只在打仗、和平、有新領土或失過土時出現；邊境緊張、厭戰、占領區反抗、收復失土運動、戰線、敵方戰力與敵方高估的加減 */
  warFlag?: WarFlag;
  warNeed?: 'war' | 'peace' | 'gained' | 'lost';
  tension?: number;
  weariness?: number;
  resistance?: number;
  revanch?: number;
  front?: number;
  foe?: number;
  pride?: number;
  /** 開戰，目標是這一個 */
  declare?: WarGoal;
  /** 情報及調查局：能力、準確度、曝光、自主、政治化、檔案、黑資料的加減；監督設成這一級；施行期間的旗標 */
  intelCapacity?: number;
  accuracy?: number;
  intelExposure?: number;
  autonomy?: number;
  politicized?: number;
  files?: number;
  dirt?: number;
  oversight?: number;
  intelFlag?: IntelFlag;
  /** 換一位情報首長 */
  newChief?: number;
  /** 政黨對決：黨庫、組織力、企業捐款集中度、在野黨主席聲望、在野黨黑資料、友黨心情的加減；某類議題的所有權加減；施行期間的旗標 */
  partyFunds?: number;
  org?: number;
  donors?: number;
  fame?: number;
  dossier?: number;
  allyMood?: number;
  issue?: string;
  own?: number;
  rivalryFlag?: RivalryFlag;
  /** 在野黨分裂，幾席轉給其他在野與觀望 */
  split?: number;
  /** 文化工程：政府文化立場往多元（正）或傳統（負）移動；強制程度；議題顯著度、凝聚度、軟實力的加減；開始一項文化工程；施行期間的旗標 */
  culture?: number;
  force?: number;
  salience?: number;
  cohesion?: number;
  softPower?: number;
  works?: CultureWork;
  cultureFlag?: CultureFlag;
  /** 地方分權：有地方認同的選區，認同、要求、怨氣的加減；分離運動武裝化風險的加減；
   * 把要求最高的那一區的自治程度或財政分成升一級；施行期間的旗標；只在符合條件時出現 */
  localIdentity?: number;
  localDemand?: number;
  grievance?: number;
  separatism?: number;
  devolve?: number;
  fiscalShare?: number;
  localFlag?: LocalFlag;
  localNeed?: 'identity' | 'demand' | 'autonomy' | 'takeover' | 'left' | 'unrest' | 'party';
  /** 中央銀行與貨幣：央行獨立性、外匯存底、投機壓力的加減；物價年增率直接加減幾個百分點；施行期間的旗標；只在符合條件時出現 */
  independence?: number;
  reserves?: number;
  speculation?: number;
  inflation?: number;
  bankFlag?: BankFlag;
  bankNeed?: BankNeed;
  /** 能源轉型：用電需求加減幾 %；開始興建一座電廠；讓一種電廠提前除役一部分；電價補貼加減幾級；燃料價格加減幾點；
   * 半年的臨時備用容量；施行期間的旗標；只在符合條件時出現 */
  powerDemand?: number;
  buildPlant?: PlantType;
  retirePlant?: PlantType;
  powerSubsidy?: number;
  fuelPrice?: number;
  standby?: number;
  energyFlag?: EnergyFlag;
  energyNeed?: EnergyNeed;
  /** 人口與移民：生育率目標加減（百分之一）；年金基金撥補幾點；費率加減幾個百分點；給付加減幾個百分點；退休年齡加減幾歲；
   * 融入程度、排外情緒的加減；一次性的勞動力加減；調高或調低一種移民配額；施行期間的旗標；只在符合條件時出現 */
  fertility?: number;
  pensionFund?: number;
  contribution?: number;
  benefit?: number;
  retireAge?: number;
  integration?: number;
  nativism?: number;
  workforce?: number;
  quotaUp?: QuotaType;
  quotaDown?: QuotaType;
  censusFlag?: CensusFlag;
  censusNeed?: CensusNeed;
  /** 司法與憲政：法院公信力加減；在任大法官的個人聲望加減；強制退休年齡加減幾歲（調低時超齡的大法官馬上退休）；
   * 法院擴編幾席（全部補上忠誠的人）；解除幾位最不友善的大法官；拉攏中間的那一位大法官（傾向加減）；
   * 補一位出缺的大法官；施行期間的旗標；只在符合條件時出現 */
  courtLegit?: number;
  benchPrestige?: number;
  judgeAge?: number;
  pack?: number;
  unseat?: number;
  sway?: number;
  courtFill?: 'loyal' | 'respected';
  courtFlag?: CourtFlag;
  courtNeed?: CourtNeed;
  /** 內戰與和平進程：叛軍兵力、怨氣、控制最多的那一區的控制程度、平民傷亡紀錄、外國支援、分裂派系兵力的加減；施行期間的旗標；只在符合條件時出現 */
  rebelStrength?: number;
  rebelGrievance?: number;
  frontControl?: number;
  civilianHarm?: number;
  rebelForeign?: number;
  splinter?: number;
  rebelFlag?: RebelFlag;
  rebelNeed?: RebelNeed;
  /** 發展型國家：啟動一項發展計畫、扶植一家冠軍企業（哪個產業）；所有冠軍企業的規模、負債、政治影響力、銀行曝險的加減；所有計畫提早幾個月完成；施行期間的旗標；只在符合條件時出現 */
  planStart?: PlanType;
  newChampion?: SectorId;
  champSize?: number;
  champDebt?: number;
  champClout?: number;
  bankExposure?: number;
  planRush?: number;
  developFlag?: DevelopFlag;
  developNeed?: DevelopNeed;
  /** 治安與黑金：犯罪率、幫派勢力、警力、警察清廉、各選區黑道滲透、樁腳關係、人權紀錄的加減；監所增加幾千個床位；施行期間的旗標；只在符合條件時出現 */
  crimeRate?: number;
  gangPower?: number;
  policeCap?: number;
  policeClean?: number;
  gangReach?: number;
  crimeTies?: number;
  crimeHarm?: number;
  prisonCells?: number;
  crimeFlag?: CrimeFlag;
  crimeNeed?: CrimeNeed;
}
/** 四種移民配額：工作簽證、技術移民、移工、難民。 */
export type QuotaType = 'work' | 'skilled' | 'guest' | 'refugee';
export type CensusFlag = 'childcare' | 'parental' | 'housing' | 'points' | 'integrate' | 'guestlaw' | 'asylum' | 'border' | 'silver' | 'fundreform' | 'unified' | 'autoadjust' | 'citizenship';
export type CensusNeed = 'aging' | 'deficit' | 'broke' | 'shortage' | 'refugees' | 'guests' | 'backlash' | 'lowBirth' | 'settled';
/** 人口結構（%）：兒童（0 到 14 歲）、工作年齡（15 到 64 歲）、長者（65 歲以上），合計 100。 */
export interface Cohorts { young: number; working: number; old: number }
/** 接手上一局時帶過來的人口與年金。 */
export interface CensusCarry {
  cohorts: Cohorts;
  fertility: number;
  life: number;
  fund: number;
  retire: number;
  rate: number;
  benefit: number;
  foreign: number;
  /** 前面幾局一共過了幾年 */
  years: number;
}
/** 人口與移民 DLC 的狀態。 */
export interface CensusState {
  cohorts: Cohorts;
  /** 總人口指數，開局 100 */
  pop: number;
  /** 開局的工作年齡人口（指數），用來算勞動力 */
  base: number;
  /** 總生育率 */
  fertility: number;
  /** 不靠政策時的生育率；生育補助與法律在這上面加 */
  natural: number;
  /** 平均餘命（歲），每年慢慢上升 */
  life: number;
  /** 退休年齡 */
  retire: number;
  /** 年金費率（%） */
  rate: number;
  /** 年金給付（所得替代率，%） */
  benefit: number;
  /** 年金基金餘額（點），用完就是年金破產 */
  fund: number;
  /** 年金破產了幾個月；0 是還沒破產 */
  broke: number;
  /** 生育補助 0 到 3 級 */
  bonus: number;
  /** 四種移民配額，各 0 到 3 級 */
  quotas: Record<QuotaType, number>;
  /** 定居的移民與還在的移工（人口指數的點，總人口開局是 100） */
  settled: number;
  guests: number;
  /** 開局時長者與外來人口占總人口的 %，用來算群體占比要移多少 */
  start: { old: number; foreign: number };
  /** 排外情緒 0 到 100 */
  nativism: number;
  /** 移民融入程度 0 到 100 */
  integration: number;
  /** 一次性的勞動力加成，每月消退 */
  boost: number;
  /** 前面幾局一共過了幾年；這一局又過了幾年 */
  carried: number;
  years: number;
  /** 長者、新移民兩個群體的人口占比已經因為人口變化移了幾個百分點 */
  shifted: { elderly: number; migrant: number };
  /** 反移民政黨在國會的名字；還沒成立是 null */
  party: string | null;
  /** 上一次依排外情緒調整反移民政黨席次的選舉月份 */
  seen: number;
  /** 各種有期限的狀態與事件的冷卻：raised 上次延後退休、cut 上次調降給付、strike 罷工 */
  until: Record<string, number>;
  used: string[];
  flags: Partial<Record<CensusFlag, string>>;
}
/** 六種發展計畫：加工出口區、科學園區、重化工業、關稅保護、技術移轉、國防自主。 */
export type PlanType = 'epz' | 'park' | 'heavy' | 'tariff' | 'transfer' | 'defense';
export type DevelopFlag = 'fair' | 'donation' | 'limit' | 'fdi' | 'privatize' | 'sme' | 'reformed';
export type DevelopNeed = 'plan' | 'slot' | 'champion' | 'room' | 'chaebol' | 'debt' | 'exposure' | 'tech' | 'soe' | 'crony' | 'partner' | 'fragile';
export type DevelopAction = 'plan' | 'champion' | 'open' | 'breakup' | 'deleverage';
/** 一項多年期的發展計畫：start 開始、due 完成的月份，monthly 是每月的國庫支出（負的是收入），sector 是它扶植的產業；partner 是技術移轉的對象。 */
export interface DevPlan { type: PlanType; start: number; due: number; monthly: number; sector: SectorId; by: 'player' | 'card' | 'event'; partner?: PowerId }
/**
 * 一家國家冠軍企業（虛構的名字）：size 規模、debt 負債程度、clout 政治影響力，都是 0 到 100；規模到 CHAEBOL 以上就是財閥。
 * soe 是國營，crony 是被親信把持；since 是成立的月份，gave 是上次政治獻金的月份。
 */
export interface Champion { id: number; name: string; sector: SectorId; size: number; debt: number; clout: number; soe: boolean; crony: boolean; since: number; gave: number }
/** 發展型國家 DLC 的狀態。 */
export interface DevelopState {
  plans: DevPlan[];
  champions: Champion[];
  /** 下一家冠軍企業的編號 */
  next: number;
  /** 銀行體系借給冠軍企業的曝險 0 到 100 */
  exposure: number;
  /** 完成過的計畫，每種幾次：留下長期的產業基礎 */
  done: Partial<Record<PlanType, number>>;
  /** 最近七個月的經濟，用來看景氣是不是在轉壞 */
  trail: number[];
  /** 連鎖倒閉發生過幾次、上一次的月份 */
  crashes: number;
  crashed: number;
  /** 紓困過：之後借錢更大膽 */
  hazard: boolean;
  until: Record<string, number>;
  used: string[];
  flags: Partial<Record<DevelopFlag, string>>;
}
export type CrimeFlag = 'emergency' | 'hooligan' | 'special' | 'bar' | 'vote' | 'oversight' | 'courts' | 'jobs' | 'drugwar' | 'harmreduce' | 'laundering' | 'agency' | 'reformed' | 'safety' | 'prosecutor' | 'takeover';
export type CrimeNeed = 'crime' | 'gangs' | 'ties' | 'reach' | 'dirty' | 'exception' | 'crowded' | 'captured' | 'harm' | 'noException';
export type CrimeAction = 'sweep' | 'exception' | 'lift' | 'reform' | 'prevent' | 'broker' | 'cut';
/**
 * 治安與黑金 DLC 的狀態。crime 犯罪率、gangs 幫派勢力、capacity 警力、integrity 警察清廉，都是 0 到 100。
 * influence 是本體十二個選區各自的黑道滲透（0 到 100）；captured 是市長已經落到黑道背景的人手上的選區。
 */
export interface CrimeState {
  crime: number;
  gangs: number;
  capacity: number;
  integrity: number;
  influence: Record<string, number>;
  captured: string[];
  /** 例外狀態從哪個月開始；null 是沒有 */
  exception: number | null;
  /** 羈押中的人數 */
  detained: number;
  /** 監所的床位 */
  cells: number;
  /** 和黑道樁腳的關係 0 到 100：收得越多，黑道越受保護，被揭發時越痛 */
  ties: number;
  /** 收過樁腳的選區：黑道在那裡被保護 */
  brokered: string[];
  /** 人權紀錄 0 到 100：羈押過多、法外處決留下的傷害 */
  harm: number;
  until: Record<string, number>;
  used: CrimeAction[];
  flags: Partial<Record<CrimeFlag, string>>;
}
export type RebelFlag = 'terror' | 'martial' | 'land' | 'militia' | 'border' | 'amnesty' | 'reintegrate' | 'party' | 'develop' | 'joint' | 'monitors' | 'reparation' | 'entrench' | 'total' | 'autonomy' | 'villages' | 'truth';
export type RebelNeed = 'front' | 'fighting' | 'bigFront' | 'leader' | 'ceasefire' | 'peace' | 'agreement' | 'disarm' | 'harm' | 'foreign';
export type RebelAction = 'clear' | 'hearts' | 'talks' | 'mediate' | 'amnesty';
/** 叛軍占據的一個選區：control 是控制程度 0 到 100，since 是開始的月份。選區還在國內，只是有爭議。 */
export interface RebelFront { id: string; control: number; since: number }
/**
 * 和平進程：stage 1 停火、2 協議、3 解除武裝、4 重返社會。since 是進入這一階段的月份，due 是這一階段最快結束的月份；
 * vote 是協議公投開票的月份；route 是協議怎麼通過的（公投或國會）；rejected 是公投被否決過幾次。
 */
export interface PeaceProcess { stage: 1 | 2 | 3 | 4; since: number; due: number; vote: number | null; route: 'referendum' | 'congress' | null; rejected: number }
/** 內戰與和平進程 DLC 的狀態。 */
export interface RebelState {
  /** 武裝團體的名字（不是真實的團體） */
  name: string;
  /** 叛軍兵力 0 到 100 */
  strength: number;
  fronts: RebelFront[];
  /** 叛軍能動員的怨氣 0 到 100：貧窮、鎮壓與平民傷亡讓它上升 */
  grievance: number;
  /** 平民傷亡與人權紀錄 0 到 100，每月慢慢淡去 */
  harm: number;
  /** 外國支援 0 到 100 */
  foreign: number;
  /** 不接受和談的分裂派系兵力 0 到 100 */
  splinter: number;
  /** 叛軍首領：在逃、被捕或死亡 */
  leader: 'free' | 'jailed' | 'dead';
  peace: PeaceProcess | null;
  /** 清剿累積的傷亡（人） */
  casualties: number;
  /** 叛亂結束的月份；還在打是 null */
  ended: number | null;
  /** 面板上一件事的結果，只在當月顯示 */
  last: { id: string; month: number } | null;
  /** 各種有期限的狀態與事件的冷卻：hearts 民心之戰、mediator 外國調停、talks 和談冷卻、atrocity 本月清剿傷及平民 */
  until: Record<string, number>;
  used: string[];
  flags: Partial<Record<RebelFlag, string>>;
}
export type CourtFlag = 'threshold' | 'term12' | 'queue' | 'override' | 'selection' | 'reasonable' | 'transparency' | 'ethics' | 'access' | 'budget' | 'entrench' | 'charter' | 'abolish';
export type CourtNeed = 'lowLegit' | 'quiet' | 'vacancy' | 'ruling' | 'case' | 'struck' | 'hostile' | 'aged' | 'attacked' | 'packable' | 'notDemocracy';
export type CourtAction = 'nominate' | 'pack' | 'retire' | 'override' | 'accept' | 'attack';
/** 一個大法官席位。lean 是對政府的傾向，-2（很不友善）到 2（很忠誠）；出缺時是 null。 */
export interface Justice {
  /** 第幾席，從 1 開始 */
  seat: number;
  lean: number | null;
  age: number;
  /** 任期到哪個月 */
  term: number;
  /** 個人聲望 0 到 100 */
  prestige: number;
  /** 怎麼來的：開局就在、忠誠的人選、受敬重的人選、國會協商、擴編 */
  by: 'start' | 'loyal' | 'respected' | 'consensus' | 'packed';
  /** 就任或出缺的月份 */
  since: number;
}
/** 法院正在審理的案子：哪一條法律、哪個月宣判、是不是政府的旗艦改革、這條法律有多嚴重（加在每位大法官判違憲的機率上）、
 * 違憲時國庫要退回多少（增稅、砍年金的案子才有）。 */
export interface CourtCase { law: string; due: number; landmark: boolean; severity: number; refund: number }
/** 已經宣告違憲、等政府回應的判決：限期 due 以前回應，逾期法律自動失效。 */
export interface CourtRuling { law: string; due: number; landmark: boolean; votes: number; of: number; refund: number }
/** 司法與憲政 DLC 的狀態。 */
export interface CourtState {
  /** 開局的法定席次（9 或 15）；擴編以後 bench 會比較長 */
  base: number;
  bench: Justice[];
  /** 法院公信力 0 到 100 */
  legit: number;
  /** 大法官的強制退休年齡 */
  retireAge: number;
  case: CourtCase | null;
  ruling: CourtRuling | null;
  /** 不執行判決的累積次數，每月慢慢淡去 */
  defied: number;
  /** 擴編過幾次 */
  packed: number;
  /** 判違憲、判合憲的次數 */
  struck: number;
  upheld: number;
  /** 面板上一件事的結果，只在當月顯示 */
  last: { id: string; month: number } | null;
  /** 各種有期限的狀態與事件的冷卻：assault 上次打擊法院、struck 上次判違憲、packed 上次擴編 */
  until: Record<string, number>;
  used: string[];
  flags: Partial<Record<CourtFlag, string>>;
}
/** 五種電廠：燃煤、燃氣（含燃油）、核能、水力、再生能源（太陽能與風力）。 */
export type PlantType = 'coal' | 'gas' | 'nuclear' | 'hydro' | 'renew';
export type EnergyFlag = 'feedin' | 'carbonTax' | 'efficiency' | 'safety' | 'grid' | 'market' | 'stockpile' | 'phaseout' | 'scrubber' | 'climate' | 'transition';
export type EnergyNeed = 'short' | 'coal' | 'nuclear' | 'nuclearOk' | 'pledge' | 'fuelShock' | 'subsidy';
/** 一座興建中的電廠。 */
export interface PlantBuild {
  type: PlantType;
  /** 完工後增加的裝置容量（點，開局用電需求約 85） */
  size: number;
  start: number;
  /** 完工的月份；被抗爭擋下時每月往後延 */
  due: number;
  /** 興建期間每月從國庫支出 */
  monthly: number;
  /** 蓋在哪個選區 */
  place: string;
  /** 被選址抗爭或地方拒絕擋下，還沒處理 */
  held: boolean;
  /** 誰蓋的：玩家、法案、電力公司自己的計畫、歷史劇本 */
  by: 'player' | 'card' | 'utility' | 'scenario';
}
/** 能源轉型 DLC 的狀態。 */
export interface EnergyState {
  /** 各種電廠的裝置容量（點） */
  capacity: Record<PlantType, number>;
  /** 用電需求（點），跟著經濟成長 */
  demand: number;
  /** 電價補貼 0 到 2 級；0 是電價反映成本 */
  subsidy: number;
  /** 燃料價格指數，100 是平常 */
  fuel: number;
  builds: PlantBuild[];
  /** 供應天然氣的強權 */
  supplier: PowerId;
  /** 臨時備用容量（點），到 until.standby 為止 */
  standby: number;
  /** 各種有期限的狀態，到這個月為止：cut 斷氣、convoy 護航、ration 配給、saving 節電宣導、coalmax 燃煤全開、
   * standby 臨時備用；以及事件的冷卻 */
  until: Record<string, number>;
  /** 減碳承諾：碳排放降到 target 以下，期限 by，承諾時是 from */
  pledge: { target: number; by: number; from: number } | null;
  /** 核能公投的結果；null 是還沒辦過 */
  vote: 'yes' | 'no' | null;
  /** 備轉容量率連續為負幾個月 */
  short: number;
  /** 因為缺電造成的大停電次數 */
  blackouts: number;
  /** 上次電價調漲的月份 */
  jumped: number;
  /** 最近一次核電事故的月份 */
  accident: number;
  /** 電力公司上次自己追加機組的月份 */
  utility: number;
  /** 歷來最低的備轉容量率 */
  low: number;
  used: string[];
  flags: Partial<Record<EnergyFlag, string>>;
}
export type BankFlag = 'charter' | 'target' | 'deposit' | 'tobin' | 'discipline' | 'indexation' | 'swap' | 'sterilize' | 'constitution' | 'supervise';
export type BankNeed = 'peg' | 'float' | 'printed' | 'inflation' | 'pressure' | 'lowReserves' | 'richReserves' | 'hyper' | 'controls' | 'pliant';
/** 匯率制度：浮動、釘住一個強權的貨幣、貨幣局、加入貨幣同盟。 */
export type ExchangeRegime = 'float' | 'peg' | 'board' | 'union';
/** 中央銀行與貨幣 DLC 的狀態。 */
export interface BankState {
  /** 央行總裁：立場 -2（鴿派）到 2（鷹派），任期到這個月；null 是從缺，由副總裁代理 */
  governor: { stance: number; until: number } | null;
  /** 央行獨立性 0 到 100 */
  independence: number;
  regime: ExchangeRegime;
  /** 釘住、貨幣局或貨幣同盟的對象 */
  anchor: PowerId | null;
  /** 外匯存底 0 到 100 */
  reserves: number;
  /** 資本管制 */
  controls: boolean;
  /** 本屆政府印了多少鈔票（國庫點數），大選後歸零 */
  printed: number;
  /** 印鈔還沒反映到物價的部分（百分點） */
  pipeline: number;
  /** 投機壓力 0 到 100 */
  pressure: number;
  /** 本月在面板上做過的事 */
  used: string[];
  /** 政府施壓降息，還剩幾個月 */
  pressed: number;
  /** 為了守住匯率升息，還剩幾個月 */
  hike: number;
  /** 上次改匯率制度的月份 */
  changed: number;
  flags: Partial<Record<BankFlag, string>>;
  /** 已經算過的國際貨幣基金紓困次數 */
  imf: number;
  /** 惡性通膨已經連續幾個月 */
  hyper: number;
  /** 惡性通膨的門檻（%），開局依劇本的物價決定 */
  hyperLine: number;
  /** 上一次大選的月份，用來在大選後把印鈔歸零 */
  seen: number;
  /** 最近一次投機攻擊的月份 */
  attacked: number;
  /** 最近一次貶值或匯率崩潰的月份 */
  devalued: number;
}
export type LocalFlag = 'charter' | 'equalize' | 'bilingual' | 'clarity' | 'police' | 'senate' | 'ban' | 'dialogue' | 'transfer' | 'federal';
/** 一個選區的地方認同與自治。 */
export interface LocalRegion {
  /** 選區 id */
  id: string;
  /** 地方認同 0 到 100 */
  identity: number;
  /** 自治程度：0 沒有、1 下放權力、2 特別自治法、3 聯邦地位 */
  autonomy: number;
  /** 財政分成 0 到 2 級 */
  share: number;
  /** 要求更多權力或公投的壓力 0 到 100 */
  demand: number;
  /** 被拒絕與被鎮壓的怨氣 0 到 100 */
  grievance: number;
  /** 公投在這個月底開票；null 是沒有排公投 */
  vote: number | null;
  /** 公投過後，到這個月以前不再要求公投 */
  settled: number;
  /** 拒絕過幾次公投 */
  refused: number;
  /** 中央接管還剩幾個月 */
  takeover: number;
  /** 公投造勢對贊成獨立的票拉高或壓低幾個百分點 */
  swing: number;
}
/** 地方分權與分離運動 DLC 的狀態。 */
export interface LocalState {
  regions: LocalRegion[];
  /** 已經獨立的選區 id */
  left: string[];
  /** 地方政黨在國會的名字 */
  party: string;
  /** 分離運動武裝化的風險 0 到 100，發布成訊號給未來的內戰 DLC */
  unrest: number;
  /** 本月在面板上做過的事（行動-選區） */
  used: string[];
  flags: Partial<Record<LocalFlag, string>>;
  /** 上一次依地方認同調整地方政黨席次的選舉月份 */
  seen: number;
  /** 情報局監控分離運動還剩幾個月 */
  watched: number;
  /** 最近一次有選區獨立的月份 */
  since: number;
}
export type CultureWork = 'curriculum' | 'museum' | 'film' | 'truth' | 'media';
export type CultureFlag = 'language' | 'harshlanguage' | 'bookban' | 'censor' | 'narrative' | 'heritage' | 'festival' | 'pluralism' | 'defenseed' | 'archives';
/** 一個群體在「傳統 ↔ 多元」軸上的位置，-100 是傳統、100 是多元；年長與年輕兩個世代分開算。 */
export interface CultureLean { old: number; young: number }
/** 國內文化設計工程 DLC 的狀態。 */
export interface CultureState {
  /** 政府的文化立場 -100 到 100 */
  stance: number;
  groups: Partial<Record<GroupId, CultureLean>>;
  /** 議題顯著度 0 到 100：高時群體改用文化軸投票 */
  salience: number;
  /** 反彈係數 0 到 100：一年內同方向推得越多、越強制，越高 */
  backlash: number;
  /** 最近推動的方向與月份，用來算反彈 */
  pushes: { month: number; dir: number; force: number }[];
  /** 軟實力 0 到 100 */
  softPower: number;
  /** 長期累積的凝聚度加成（博物館、真相調查） */
  legacy: number;
  works: { id: CultureWork; start: number; due: number; done?: boolean }[];
  flags: Partial<Record<CultureFlag, string>>;
  /** 本月已經調整過議題熱度 */
  tuned: boolean;
  /** 上個月的政體 */
  regime: string;
}
export type RivalAttack = 'economy' | 'scandal' | 'antiwar' | 'culture' | 'target' | 'issue';
export type RivalryAction = 'fundraise' | 'organize' | 'hearing' | 'court' | 'expose';
export type RivalryFlag = 'publicfund' | 'donorcap' | 'primary' | 'whip' | 'quota' | 'banned' | 'jailed' | 'debate' | 'transparency' | 'membership';
/** 政黨對決 DLC 的狀態。 */
export interface RivalryState {
  /** 黨庫 0 到 100 */
  funds: { ruling: number; opposition: number };
  /** 組織力 0 到 100 */
  org: { ruling: number; opposition: number };
  /** 議題所有權：正值是執政黨擁有，負值是在野黨，-50 到 50 */
  own: Record<string, number>;
  /** 本月被炒熱的議題類別 */
  hot: string | null;
  /** 最大在野黨的黨主席 */
  chair: { name: string; fame: number; since: number };
  attack: RivalAttack;
  target: GroupId | null;
  /** 本月攻勢的強度 */
  strength: number;
  /** 上次選舉你靠哪些群體贏，在野黨會打它們 */
  lastWin: GroupId[];
  seenElection: number;
  /** 友黨的心情 0 到 100、要求的議題類別 */
  ally: { mood: number; demand: string | null; since: number };
  /** 企業捐款集中度 0 到 100 */
  donors: number;
  /** 在野黨握有的黑資料 0 到 100，選前才丟出來 */
  dossier: number;
  /** 醜聞熱度 0 到 100，每月消退 */
  heat: number;
  /** 在野黨被解散，轉入地下 */
  underground: boolean;
  flags: Partial<Record<RivalryFlag, string>>;
  used: RivalryAction[];
  /** 這次選戰已經撥過黨庫 */
  funded: boolean;
}
export type IntelOp = 'counter' | 'foreign' | 'forecast' | 'graft' | 'domestic' | 'opposition';
export type IntelFlag = 'expand' | 'wiretap' | 'realname' | 'declassify' | 'whistle' | 'infra' | 'term' | 'antiinfil' | 'pro' | 'split' | 'redteam' | 'digital' | 'informants' | 'secret' | 'hearing';
export interface IntelChief { name: string; ability: number; loyalty: number; ambition: number; since: number }
/** 每月的情報簡報：數字依報告準確度偏離真實值。 */
export interface IntelBrief { month: number; support: number; coup: number; threat: number }
/** 情報及調查局 DLC 的狀態。 */
export interface IntelState {
  /** 情報能力 0 到 100，決定行動成功率 */
  capacity: number;
  /** 報告準確度 0 到 100 */
  accuracy: number;
  /** 曝光風險 0 到 100 */
  exposure: number;
  /** 自主程度 0 到 100，超過 70 情報局會自己出手 */
  autonomy: number;
  /** 監督：0 無監督、1 內部稽核、2 國會情報委員會、3 國會委員會加法院令狀 */
  oversight: number;
  chief: IntelChief;
  /** 退回或改寫報告的次數，會拉低之後的準確度 */
  politicized: number;
  /** 首長掌握的檔案 */
  files: number;
  /** 在野黨的黑資料 */
  dirt: number;
  /** 本月做過的行動 */
  used: IntelOp[];
  /** 境外情蒐的效果持續到這個月 */
  sight: number;
  /** 國內監控的效果持續到這個月（提早發現政變密謀） */
  watch: number;
  /** 政策預估的月份 */
  forecast: number;
  /** 調查在野黨被發現的倒數，0 是沒有 */
  bugged: number;
  brief: IntelBrief | null;
  flags: Partial<Record<IntelFlag, string>>;
  /** 上次調整監督的月份 */
  tuned: number;
  /** 上個月的政體，用來發現從威權回到民主 */
  regime: string;
}
export type DistrictKind = 'capital' | 'industry' | 'farm' | 'campus' | 'port' | 'suburb';
/** 戰爭目標：恢復現狀、奪回爭議地、迫使對方讓步、推翻對方政權 */
export type WarGoal = 'status' | 'claim' | 'concede' | 'regime';
export type WarEnemy = NeighborId | 'rival';
export type WarFlag = 'bonds' | 'mobilize' | 'censor' | 'autonomy' | 'pension' | 'inquiry' | 'rationing' | 'martial' | 'reconstruct' | 'memorial' | 'refuge' | 'volunteers' | 'coalition' | 'wall' | 'delay';
export interface War {
  enemy: WarEnemy;
  goal: WarGoal;
  /** 升級階梯：1 外交施壓、2 封鎖、3 有限衝突、4 全面戰爭 */
  rung: number;
  /** -100 到 100，正值是我方推進 */
  front: number;
  /** 敵方真實戰力，平常看不到 */
  foe: number;
  /** 敵方高估自己多少（戰力點）；差距越大越難和談 */
  pride: number;
  start: number;
  casualties: number;
  /** 這個月已經升降過級 */
  moved: boolean;
  /** 縮小過幾次目標 */
  shrunk: number;
  /** 上次和談失敗的月份 */
  talks: number;
  /** 戰線連續幾個月守在目標線以上 */
  holding: number;
}
/** 戰爭得到的領土，變成新選區。 */
export interface Territory { id: string; name: string; kind: DistrictKind; weight: number; bias: number; resistance: number; since: number }
/** 對外戰爭 DLC 的狀態。 */
export interface WarState {
  war: War | null;
  /** 邊境緊張 0 到 100，高了會出事 */
  tension: number;
  /** 厭戰 0 到 100 */
  weariness: number;
  /** 歷來累積傷亡（人） */
  casualties: number;
  gained: Territory[];
  /** 失去的選區 id */
  lost: string[];
  /** 收復失土運動 0 到 100 */
  revanch: number;
  /** 難民潮還剩幾個月 */
  refugees: number;
  /** 戰後復員失業還剩幾個月 */
  demob: number;
  /** 勝利光環：每月加的信任，逐月遞減 */
  glow: number;
  /** 停戰不簽約的次數，次數越多邊境越不安 */
  truces: number;
  flags: Partial<Record<WarFlag, string>>;
  /** 戰時延後選舉：只對 term 這一屆有效 */
  delay: { term: number; months: number } | null;
  wars: number;
  ended: number;
}
export type DiplomacyFlag = 'hallstein' | 'estrada' | 'restraint' | 'climate' | 'diversified' | 'sanction' | 'finland' | 'broadcast';
/** 干涉行動：宮廷政變、流亡者登陸、特種部隊奪宮、斬首入侵、多國授權禁航區、邀請函干預 */
export type OpId = 'coup' | 'landing' | 'storm' | 'invasion' | 'nofly' | 'invite';
export type NeighborId = 'bay' | 'ridge' | 'isle';
export type ForeignRegime = 'democracy' | 'junta' | 'party';
/** 外交強化 DLC 裡的鄰國。 */
export interface Neighbor {
  regime: ForeignRegime;
  /** 依附哪個強權 */
  patron: PowerId | null;
  /** 0 到 100：對我國的關係 */
  relation: number;
  /** 0 到 100：親我國的反對派力量 */
  opposition: number;
  /** 0 到 100：軍隊對外國出兵的畏懼，越高越不願為政權作戰 */
  fear: number;
  stability: number;
  /** 政權更迭留下的仇恨，滿了會爆發革命 */
  hatred: number;
  /** 我國扶植的政權 */
  puppet: boolean;
  /** 承認我國（邦交） */
  recognizes: boolean;
  /** 被我國佔領幾個月，0 是沒有佔領 */
  occupied: number;
  insurgency: number;
  /** 下次選舉的月份（只有民主政體） */
  vote: number;
}
export interface PowerLeader { name: string; focus: 'order' | 'liberty' | 'market'; until: number }
/** 外交強化 DLC 的狀態。 */
export interface DiplomacyState {
  /** 國際聲望 0 到 100 */
  prestige: number;
  /** 邦交國數 */
  embassies: number;
  /** 斷交連鎖的壓力，一國斷交後升高，每月消退 */
  bleed: number;
  /** 邦交被鎖住到這個月 */
  lockedUntil: number;
  minister: Minister;
  leaders: Record<PowerId, PowerLeader>;
  /** 強權之間的關係：north-ocean、north-east、ocean-east */
  ties: Record<string, number>;
  pact: { power: PowerId; level: number } | null;
  /** 旗標 → 帶來它的法律 id */
  flags: Partial<Record<DiplomacyFlag, string>>;
  /** 正在制裁我國的強權 */
  sanctions: PowerId[];
  /** 資源斷供持續到這個月，0 是沒有 */
  embargo: number;
  target: NeighborId;
  neighbors: Record<NeighborId, Neighbor>;
  /** 干涉行動累積的曝光值 */
  exposure: number;
  /** 外交部長說過謊，曝光時更嚴重 */
  lied: boolean;
  ops: { op: OpId; target: NeighborId; due: number; bonus: number; second?: true }[];
  /** 迅速承認新政府的效果還在，下次政權更迭時新政權比較穩 */
  recognize: boolean;
  /** 外艦隊待命，下次政變成功率加成 */
  fleet: boolean;
  /** 本月外交部長已經出訪 */
  envoy: boolean;
  /** 用援助換到的邦交，與換到的月份 */
  bought: number[];
}
export type BranchId = 'army' | 'navy' | 'air' | 'cyber' | 'missile';
export type ProjectId = 'sub' | 'jet' | 'shield' | 'drones' | 'cybercom' | 'reserve' | 'stealth' | 'rivalair' | 'coprod' | 'g2g' | 'fleet';
/** 軍購專案：國造或向強權外購。 */
export interface Project { id: ProjectId; start: number; due: number; supplier: PowerId | null; delays: number; done?: true }
export type ArmsFlag = 'conscript' | 'volunteer' | 'selective' | 'audit' | 'lobby' | 'austerity' | 'native' | 'fund' | 'offset';
/** 軍備擴張 DLC 的狀態。 */
export interface ArmsState {
  /** 國防預算，1 到 6 級，每級每月花一點國庫 */
  budget: number;
  /** 預算多少比例拿去買新裝備（其餘是訓練、彈藥、維修），0 到 100 */
  modern: number;
  branches: Record<BranchId, number>;
  /** 整備度 0 到 100：只買不練，帳面戰力打很大的折 */
  readiness: number;
  /** 軍方忠誠 0 到 100 */
  loyalty: number;
  /** 政變防範 0 到 3：輪調將領、憲兵擴編、文人部長；越高越不會政變，但戰力打折 */
  guard: number;
  /** 軍工複合體 0 到 100：越大，砍軍費的政治代價越高 */
  industry: number;
  projects: Project[];
  /** 鄰國的戰力：你加多少，它也跟著加（安全困境） */
  rival: number;
  /** 上個月的總戰力 */
  lastForce: number;
  /** 旗標 → 帶來它的法律 id */
  flags: Partial<Record<ArmsFlag, string>>;
  /** 用過最壞情境評估，事後可能被證實誇大 */
  scare: number;
  /** 等著幾年後才爆發的軍購弊案：爆發的月份 */
  kickbacks: number[];
  /** 本月已經調過預算 */
  adjusted: boolean;
}
export type OfficeFlag = 'chief' | 'nochief' | 'personnel' | 'directive' | 'noBypass' | 'squad' | 'ghost' | 'security' | 'nsc' | 'stamp' | 'special' | 'politburo' | 'envoys' | 'council' | 'closed' | 'hostage' | 'offbooks' | 'research';
export type OfficeAction = 'direct' | 'purge' | 'fund' | 'squad' | 'speech' | 'envoy' | 'watch' | 'party' | 'cut';
/** 秘書室的核心幕僚。 */
export interface Aide { name: string; role: 'chief' | 'secretary' | 'adviser'; loyalty: number; ambition: number; integrity: number }
/** 總統／總理府秘書室 DLC 的狀態。 */
export interface OfficeState {
  /** 秘書室規模 1 到 5，與上限 */
  size: number;
  cap: number;
  /** 繞道程度、官僚怨氣、揣摩度、醜聞曝險，都是 0 到 100 */
  bypass: number;
  resentment: number;
  flattery: number;
  exposure: number;
  aides: Aide[];
  /** 本月用過的行動 */
  used: OfficeAction[];
  flags: Partial<Record<OfficeFlag, string>>;
  /** 秘書室辦過的事，國會一調查就整批曝光 */
  ledger: number;
  /** 醜聞走到底：彈劾案已經提出 */
  impeach: boolean;
}
/** 所有 DLC 共用的狀態：各 DLC 的亂數、訊號，以及各自的資料。 */
export interface DlcState {
  rng: Partial<Record<DlcId, number>>;
  signals: Partial<Record<SignalId, number>>;
  diplomacy?: DiplomacyState;
  arms?: ArmsState;
  office?: OfficeState;
  war?: WarState;
  intel?: IntelState;
  rivalry?: RivalryState;
  culture?: CultureState;
  local?: LocalState;
  bank?: BankState;
  energy?: EnergyState;
  census?: CensusState;
  court?: CourtState;
  rebels?: RebelState;
  develop?: DevelopState;
  crime?: CrimeState;
}
/**
 * DLC 之間交換的訊號。發布的 DLC 沒開時，讀到的是本體算出的替代值（見 dlc/core.ts 的 FALLBACK）。
 * force 總戰力、deterrence 嚇阻、loyalty 軍方忠誠、prestige 國際聲望、allySupport 盟友支援、cohesion 凝聚度、
 * softPower 軟實力、transparency 情報透明度、dirt 黑資料、war 戰爭狀態、weariness 厭戰、attack 在野黨攻勢、
 * bypass 繞道程度、flattery 揣摩度、exposure 秘書室醜聞曝險、secession 分離運動武裝化的風險、reserves 外匯存底、inflationRisk 物價失控的風險、
 * power 備轉容量率、fuelImport 進口燃料發電的占比、workforce 勞動力（開局 100）、aging 長者占總人口的 %、courtLegit 法院公信力、
 * rebelControl 叛軍控制的國土（占全國選票比例的 %）、chaebol 財閥集中度、crime 犯罪率、gangs 幫派勢力。
 */
export type SignalId = 'force' | 'deterrence' | 'loyalty' | 'prestige' | 'allySupport' | 'cohesion' | 'softPower' | 'transparency' | 'dirt' | 'war' | 'weariness' | 'attack' | 'bypass' | 'flattery' | 'exposure' | 'secession' | 'reserves' | 'inflationRisk' | 'power' | 'fuelImport' | 'workforce' | 'aging' | 'courtLegit' | 'rebelControl' | 'chaebol' | 'crime' | 'gangs';

export interface GroupState {
  /** 人口占比（%），六個群體合計 100 */
  share: number;
  support: number;
  lean: Lean;
}

/** 一個政黨。開局可以自訂 2 到 8 個，各自歸入四個陣營之一。 */
export interface Member {
  name: string;
  /** #rrggbb */
  color: string;
  lean: Lean;
  seats: number;
  /** 上次選舉的得票率（%），決定下次選舉同陣營內怎麼分票 */
  poll: number;
  /** 由不滿的群體組成的新政黨 */
  founder?: GroupId;
}

/** 四個陣營之一：執政黨、友黨、最大在野黨、其他在野與觀望的政黨。 */
export interface PartyState {
  seats: number;
  lean: Lean;
  /** 基礎贊成率（%） */
  approval: number;
  /** 陣營裡的政黨；省略時陣營本身就是一個政黨（舊存檔與簡化模式） */
  members?: Member[];
}

export interface Scheduled {
  due: number;
  source: string;
  /** 政策本體的效果；其餘是玩家事前看不到的後果 */
  main?: true;
  if?: Condition;
  then: Outcome;
  else?: Outcome;
}

export interface EventModifier {
  tag: string;
  multiplier: number;
  /** 最後一個有效的月份 */
  until: number;
  source: string;
}

/** defeat 敗選下台；bankrupt 國家破產；revolution 人民革命；coup 軍事政變；complete 執政圓滿；ousted 醜聞被迫下台（秘書室 DLC）；surrender 戰敗投降（對外戰爭 DLC）；breakup 國家分裂（地方分權 DLC） */
export type GameOutcome = 'defeat' | 'bankrupt' | 'revolution' | 'coup' | 'complete' | 'ousted' | 'surrender' | 'breakup';

export type MinisterId = 'finance' | 'interior' | 'defense' | 'welfare' | 'education' | 'justice';
export interface Minister {
  name: string;
  /** 決定長相的亂數 */
  face: number;
  /** 0 到 100：影響政策效果與執行不力的機率 */
  ability: number;
  /** 0 到 100：影響弊案的機率 */
  integrity: number;
  /** 從這個月起不再是新手 */
  settledFrom: number;
  /** 個人聲望，太高又遇到總理失去信任時會挑戰黨主席 */
  fame: number;
}

export type CrisisId = 'finance' | 'energy' | 'threat' | 'epidemic' | 'quake' | 'food' | 'refugees' | 'blackout';
export type LobbyId = 'caucus' | 'rider' | 'freeze' | 'pork' | 'rally' | 'decree';
/** 執政黨：改革派與務實派；最大在野黨：溫和派與基本教義派 */
export type FactionId = 'reform' | 'pragmatic' | 'moderate' | 'hardline';
export type LeaderId = 'technocrat' | 'activist' | 'general' | 'boss' | 'diplomat' | 'judge' | 'tycoon' | 'unionist' | 'heir' | 'scholar';
export type ScenarioId = 'storm' | 'minority' | 'farmland' | 'divided' | 'frontier' | 'isolation' | 'transition' | 'inflation' | 'aftershock' | 'coalition'
  | 'weimar1930' | 'anpo1960' | 'chile1970' | 'poland1989' | 'taiwan2000'
  | 'usa1933' | 'singapore1965' | 'prague1968' | 'india1991'
  | 'britain1945' | 'france1958' | 'southafrica1994' | 'indonesia1998';
export type Regime = 'democracy' | 'flawed' | 'authoritarian';
/** 海外屬地的狀態：直接統治、自治、已獨立、殖民地戰爭 */
export type ColonyStatus = 'held' | 'self' | 'free' | 'war';
export const COLONY_STATUSES: readonly ColonyStatus[] = ['held', 'self', 'free', 'war'];
/** 1945 英國與 1958 法國劇本的海外屬地；pressure 是當地要求獨立的壓力（0 到 100）。 */
export interface Colony { id: string; pressure: number; status: ColonyStatus }

/** 要玩家當場決定的事件。沒有處理完就不能結算。 */
export type PendingEvent =
  | { kind: 'scandal'; minister: MinisterId; source: string; grave: boolean }
  | { kind: 'protest'; group: GroupId }
  | { kind: 'revolt'; faction: FactionId }
  | StoryEvent
  | DlcEvent
  | HistoryEvent
  | { kind: 'incident'; id: string };
/** 歷史劇本照史實排定的事件：選項在 history.ts，文字在 src/ui/history-text.ts。 */
export interface HistoryEvent { kind: 'history'; id: string }
/** DLC 的事件：選項由 src/engine/dlc/ 的模組決定，文字在 src/ui/dlc-text.ts。place 是事件牽涉的鄰國或強權。 */
export interface DlcEvent { kind: 'dlc'; dlc: DlcId; id: string; place?: string }

/** 劇情事件：由遊戲狀態引發，選項在 stories.ts。其餘欄位是事件的主角。 */
export type StoryId = 'court' | 'newparty' | 'ambition' | 'trolls' | 'disaster' | 'refugees' | 'tradewar' | 'meddling' | 'backing' | 'mayor' | 'layoffs';
export interface StoryEvent { kind: 'story'; id: StoryId; group?: GroupId; minister?: MinisterId; policy?: string; place?: string }
export type BulletinId = 'recall' | 'referendum-failed' | 'referendum-passed' | 'upper-delay' | 'consensus-veto' | 'duel-won' | 'duel-lost' | 'deal-broken' | 'aid' | 'midterm-won' | 'midterm-lost' | 'lines-drawn' | 'lines-struck' | 'new-system' | 'cohabit' | 'cohabit-end';
/**
 * 內閣制、半總統制（總理總統制）、半總統制（總統議會制）、總統制、君主立憲內閣制、委員制、協和式民主、直選總理制。
 */
export type SystemId = 'cabinet' | 'semi' | 'presparl' | 'president' | 'monarchy' | 'council' | 'consensus' | 'pmdirect';
/** 單一選區、比例代表、並立制、聯立制、單記非讓渡 */
export type ElectoralId = 'fptp' | 'pr' | 'parallel' | 'mmp' | 'sntv';
/** 開局的制度開關 */
export interface Charter {
  /** 國會一院或兩院；兩院時上院可以擱置法案 */
  chambers: 1 | 2;
  electoral: ElectoralId;
  /** 有公投與罷免制度 */
  direct: boolean;
}
/** 十五個 DLC。可以玩的見 dlc.ts 的 PLAYABLE_DLC，其餘只記錄開局勾選了哪些。 */
export type DlcId = 'diplomacy' | 'war' | 'arms' | 'culture' | 'rivalry' | 'intel' | 'office' | 'local' | 'bank' | 'energy' | 'census' | 'court' | 'rebels' | 'develop' | 'crime';

export type PowerId = 'north' | 'ocean' | 'east';
export interface World {
  /** relation 是 0 到 100 的外交關係 */
  powers: Record<PowerId, { relation: number; deal: boolean; tariff: boolean }>;
  /** 本月的外交行程已經用掉 */
  met: boolean;
  /** 外國介入這次選舉的影響（得票率百分點） */
  meddle: number;
}
export interface Regions {
  /** 選區 id → 地方對政府的好感（得票率百分點），每月消退 */
  mood: Record<string, number>;
  /** 選區 id → 市長屬於執政陣營還是在野黨 */
  mayors: Record<string, 'camp' | 'rival'>;
  /** 選區重劃對下次大選的影響（得票率百分點）；0 代表這一屆還沒動過 */
  lines: number;
  /** 本月經營過的選區 */
  worked: string[];
}
export type SectorId = 'farm' | 'factory' | 'tech' | 'service';
export interface Industry {
  /** 各產業占比（%），合計 100 */
  mix: Record<SectorId, number>;
  start: Record<SectorId, number>;
  focus: SectorId | null;
  months: number;
}
/** 上一局留下的國家 */
export interface Legacy { outcome: GameOutcome; months: number; stats: Stats; gap: number; leans: Partial<Record<GroupId, Lean>>; census?: CensusCarry }

export type MediaId = 'public' | 'tycoon' | 'web';
export interface Press {
  /** 各媒體對政府的態度，0 到 100，50 是中立 */
  camps: Record<MediaId, number>;
  /** 本月已經經營過的媒體 */
  worked: MediaId[];
  /** 網軍留下的痕跡，越高越容易曝光 */
  trollHeat: number;
  trolled: boolean;
}

/** content/incidents.json 的一則突發事件。 */
export interface Incident {
  id: string;
  title: string;
  text: string;
  scene: string;
  if?: Condition;
  choices: { label: string; capital?: number; outcome: Outcome }[];
}

/** 月報的新聞。 */
export type News =
  | { type: 'bungle'; minister: MinisterId; policy: string }
  | { type: 'cleared'; minister: MinisterId }
  | { type: 'crisis-start' | 'crisis-solved' | 'crisis-faded'; id: CrisisId }
  | { type: 'regime'; to: Regime }
  | { type: 'goal'; done: boolean }
  | { type: 'rating'; to: Rating; up: boolean }
  | { type: 'bulletin'; id: BulletinId; name?: string }
  | { type: 'law'; policy: string; order: LawOrder }
  | { type: 'no-confidence' }
  | { type: 'dlc'; dlc: DlcId; id: string; name?: string };

export type RateStance = 'cut' | 'hold' | 'raise';
export type Rating = 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'B' | 'D';
export interface Market {
  /** 物價年增率（%） */
  inflation: number;
  /** 貧富差距指數，越高越懸殊 */
  gap: number;
  rate: RateStance;
  rating: Rating;
}

/** 施行力度：縮減、標準、加碼 */
export type LawLevel = 0 | 1 | 2;
export type LawOrder = LawLevel | 'repeal';
/** 施行中的法律 */
export interface Law {
  level: LawLevel;
  /** 生效的月份；下個月起每月持續有影響 */
  since: number;
  /** 上次調整的月份，0 代表沒調整過 */
  changed: number;
  tier: 'law' | 'reform';
  effects: Partial<Stats>;
  reactions: Partial<Record<GroupId, number>>;
  /** 前任留下的法律，不算進玩家的政績 */
  inherited?: true;
}

/** 財政急救的五招，見 fiscal.ts */
export type RescueId = 'imf' | 'restructure' | 'privatize' | 'amnesty' | 'pact';
export interface Fiscal {
  /** 每一招用過的月份 */
  used: Partial<Record<RescueId, number[]>>;
}

export interface Politics {
  /** 財政急救的使用紀錄。舊存檔沒有，視為都沒用過 */
  fiscal?: Fiscal;
  /** 法案 id → 施行中的法律 */
  laws: Record<string, Law>;
  /** 本月排定要調整或廢止的法律，月底生效 */
  orders: Record<string, LawOrder>;
  /** 政治資本，用來遊說與收拾殘局 */
  capital: number;
  cabinet: Record<MinisterId, Minister>;
  /** 法案 id → 本月已經用過的遊說手段 */
  deals: Record<string, LobbyId[]>;
  /** 各派系的不滿，0 到 100 */
  factions: Record<FactionId, number>;
  /** 法案 id → 各派系本月的意外票數，抽提案時決定；負數是跑票 */
  dissent: Record<string, Partial<Record<FactionId, number>>>;
  /** 本月安撫過的派系 */
  soothed: FactionId[];
  market: Market;
  press: Press;
  world: World;
  regions: Regions;
  system: SystemId;
  /** 這個月以前不能再改制 */
  systemUntil: number;
  cohabiting: boolean;
  industry: Industry;
  /** 本月被卡在委員會的法案 */
  boycott: string | null;
  /** 上個月被國會否決的法案，可以覆議 */
  rejected: string[];
  /** 本月已經送回覆議的法案 */
  overrides: string[];
  /** 正被聲請釋憲的法案 */
  suit: string | null;
  /** 各群體連續被冷落的月數 */
  grievance: Partial<Record<GroupId, number>>;
  /** 國會院數、選舉制度、公投與罷免。舊存檔沒有，視為一院、比例代表、沒有公投與罷免 */
  charter?: Charter;
  /** 由不滿的群體組成、取代在野小黨的新政黨 */
  party: { group: GroupId; month: number } | null;
  /** 本月內決定造成的消息，月報一起公布 */
  bulletins: News[];
  events: PendingEvent[];
  /** 本月處理過的事件，結算時併入 history */
  decisions: string[];
  /** 本月結算前就發生的變化，月報會一起列出 */
  changes: Change[];
  /** until 是最後一個受影響的月份 */
  crisis: { id: CrisisId; until: number; relief: number; need: number } | null;
  nextCrisis: number;
  unrest: { group: GroupId; until: number }[];
  /** 移交調查中的弊案，到期可能變成更大的弊案 */
  probes: { minister: MinisterId; source: string; due: number; diverted?: true }[];
  /** 群體或 scandal → 在這個月之前不會再發生 */
  quietUntil: Record<string, number>;
  seen: string[];
  regime: Regime;
  /** 目前數值指向的政體，以及已經連續幾個月 */
  shift: { to: Regime; months: number };
  tally: { scandals: number; protests: number; crises: number; crisesSolved: number; sacked: number };
}

export type IssueId = 'livelihood' | 'defense' | 'energy' | 'housing';

/** 一次選戰的狀態。手牌與在野黨招數的內容在 campaign.ts。 */
export interface Campaign {
  funds: number;
  hand: TacticId[];
  /** all 是這次實際的全國加減，已經算進成敗；district 是指定的選區 */
  played: { id: TacticId; all: number; district?: string }[];
  platform: Record<IssueId, number>;
  rivals: RivalId[];
}

/** 每月的紀錄。民調走勢只用 support，其餘留給年表與回顧，事後補不回來。 */
export interface HistoryEntry {
  month: number;
  picks: string[];
  /** 月底的加權平均支持度 */
  support: number;
  /** 月底的國家數值 */
  stats: Stats;
  /** 被國會否決的法案 id */
  rejected: string[];
  /** 處理過的突發事件，格式與 Change.source 相同 */
  decisions: string[];
  /** 這個月的新聞 */
  news: News[];
  election?: { won: boolean; share: number };
}

/** 可以直接 JSON 序列化的完整遊戲狀態。 */
export interface GameState {
  version: number;
  seed: number;
  rng: number;
  /** 即將結算的月份，從 1 開始 */
  month: number;
  groups: Groups;
  parties: Record<PartyId, PartyState>;
  stats: Stats;
  scheduled: Scheduled[];
  eventModifiers: EventModifier[];
  passedLaws: string[];
  /** 本月提案的政策 id；空陣列代表還沒抽卡 */
  proposals: string[];
  /** 政策 id → 冷卻結束、可以再次出現的月份 */
  cooldown: Record<string, number>;
  history: HistoryEntry[];
  /** 上次大選的月份；開局視為第 0 個月剛選完 */
  lastElection: number;
  /** 預定投票的月份；null 代表不在競選期 */
  electionMonth: number | null;
  /** 投機宣布大選的得票率懲罰 */
  electionPenalty: number;
  /** 這次競選已經拜票的選區 id，依先後排列 */
  stops: string[];
  /** 不在競選期時是 null */
  campaign: Campaign | null;
  outcome: GameOutcome | null;
  /** 部長、事件、危機與遊說。null 是只有政策的簡化模式 */
  politics: Politics | null;
  /** 國庫已經連續幾個月低於破產界線 */
  debtMonths?: number;
  /** 每個國家數值累計受哪些來源影響，用來畫影響圖；只留影響最大的幾項 */
  influence?: Record<StatId, Record<string, number>>;
  leader?: LeaderId;
  /** 接手上一局的國家時，前任怎麼下台的 */
  legacy?: { outcome: GameOutcome; months: number; census?: CensusCarry };
  /** 這一局使用的玩家自製卡 */
  custom?: Policy[];
  /** done 在目標月份判定前是 null；歷史劇本另記已經發生（或作廢）的史實事件與玩家選擇留下的標記 */
  scenario?: { id: ScenarioId; done: boolean | null; fired?: string[]; flags?: string[]; colonies?: Colony[] };
  /** 盲測模式：畫面不顯示精確數字 */
  blind?: boolean;
  /** 這一局用過作弊 */
  cheated?: boolean;
  /** 開局勾選的 DLC */
  dlc?: DlcId[];
  /** 已經做好的 DLC 的狀態；沒有開任何可玩的 DLC 時不存在 */
  ext?: DlcState;
}

export interface VoteResult {
  policyId: string;
  votes: number;
  threshold: number;
  passed: boolean;
}

export interface Change {
  kind: 'support' | 'stat';
  key: GroupId | StatId;
  /** 尚未套用上下限的變化量 */
  delta: number;
  /** 政策 id，或 decay、tax、deficit、public-opinion */
  source: string;
}

export interface ElectionResult {
  support: number;
  swing: number;
  penalty: number;
  rally: number;
  /** 手牌、政見與在野黨攻勢的影響 */
  tactics: number;
  platform: number;
  rival: number;
  /** 地方民心與外國介入。舊存檔的報告沒有這個欄位 */
  local?: number;
  /** 執政陣營得票率 = 以上全部相加 */
  share: number;
  seats: Record<PartyId, number>;
  /** 選區 id → 執政陣營在該區的得票率 */
  districts: Record<string, number>;
  won: boolean;
}

export interface MonthReport {
  month: number;
  votes: VoteResult[];
  changes: Change[];
  news?: News[];
  election?: ElectionResult;
}
