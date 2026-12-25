import type { BaseGroupId, GroupState, PartyId, PartyState, Stats } from './types';

/** 所有門檻、係數與開局數值。平衡調整只改這個檔案。 */
export const CONFIG = {
  saveVersion: 8,
  /** 每月最多選幾項，可以少選 */
  picksPerMonth: 5,
  termMonths: 48,
  /** 累計執政滿這麼多個月就是執政圓滿 */
  goalMonths: 96,
  /**
   * 施行中的法律。scale 是縮減、標準、加碼的倍率；monthly 是每月持續發生的比例；
   * 超過 capacity 項以後執行力開始分散：每一項的力道是 (capacity ÷ 項數) 的 dilution 次方。
   * 原本是平分（次方為 1），法律一多，每加一項都幾乎沒差；改成 0.5 次方後，多一項還是有感，
   * 但每一項超出 capacity 的法律都要行政成本（burden），法規疊床架屋也會拖累經濟，
   * 所以該廢的法律要廢。recover 是縮減或廢止時，傷害能挽回多少。
   */
  laws: {
    scale: [0.5, 1, 1.5] as const, monthly: 0.022, capacity: 12, recover: 0.5,
    dilution: 0.6,
    burden: { treasury: -0.006, economy: -0.003 },
    adjust: 2, repeal: { law: 4, reform: 6 }, wait: 6,
    /** 廢止後隔幾個月才會再被提案 */
    returnMonths: 24,
    /** 每少選幾項換 1 點政治資本 */
    slotsPerCapital: 2,
  },
  election: {
    /** 競選期長度，最後一個月月底投票 */
    campaignMonths: 2,
    campaignProposals: 10,
    /** 競選期每個月可以拜票幾站；第一次到某一區增加的百分點，之後遞減 */
    stopsPerMonth: 2,
    stopPoints: 5,
    /** 上次選舉滿幾個月才能提前大選 */
    snapAfterMonths: 12,
    /** 得票率隨機誤差（正負） */
    swing: 2,
    opportunismTrust: 60,
    opportunismPenalty: -3,
    /** 社會穩定低於這個值，或國庫為負，就算危機 */
    crisisStability: 40,
  },
  campaign: {
    startFunds: 12,
    monthlyFunds: 8,
    /** 拜票一站的花費 */
    stopCost: 2,
    handSize: 5,
    /** 政見每格的平方乘上這個值，就是全體的懷疑（百分點） */
    doubt: 0.1,
    /** 勝選後，花錢的政見每格從國庫扣多少 */
    promiseCost: 3,
  },
  /** 輸入碼解鎖的作弊。支持度下限要夠高，一個月的跌幅才不會輸掉選舉。 */
  cheats: {
    minSupport: 80,
    minTreasury: 100,
    supportStep: 10,
    campaignFunds: 20,
    parliament: { ruling: 60, ally: 10, opposition: 20, minor: 10 },
    /** 以下是其他輸入碼的數值，說明在 src/ui/cheats.ts */
    money: { treasury: 20, inflation: 1.5 },
    calm: { minStability: 60 },
    clean: { minIntegrity: 95 },
    hard: { maxSupport: 62 },
    /** 少數政府的開局席次，照 100 席設計 */
    minority: { ruling: 30, ally: 8, opposition: 46, minor: 16 },
    broke: { treasury: 0, economy: -10, ratingDrop: 2 },
    chaos: { support: [8, 16], stat: [5, 10] },
    populism: { pull: 0.15 },
    /** 求勝彩蛋：歷史上真的有人這麼做，但太誇張，只能用輸入碼打開 */
    repudiate: { economy: -0.6, trust: -0.3 },
    oil: { treasury: 4, economy: 0.4, curseFrom: 48, curse: -0.5, gap: 0.15 },
    marshall: { treasury: 5, economy: 0.4, months: 48 },
    helicopter: { support: 1.5, treasury: -1, inflation: 1.2 },
  },
  /** 每月提案張數 */
  proposals: { measure: 6, law: 3, reform: 1 },
  /** 出現過的卡隔幾個月才會再出現 */
  cooldownMonths: 12,
  /**
   * 熱度消退：支持度每月往 neutral 靠近的比例，從第二個月起。
   * 規格原為 50。題庫擴充後，隨機亂選也必定連任，所以調低並加快，
   * 讓執政久了自然流失民意。調整後用 tools/simulate.mjs 確認。
   */
  decay: { neutral: 44, rate: 0.08, fromMonth: 2 },
  /**
   * 國家數值每月往 neutral 回落的比例，從第二個月起。規格沒有這條規則，
   * 但沒有它，經濟、穩定與制衡會一路漲到 100，選什麼都沒有差別。
   */
  drift: {
    economy: { neutral: 50, rate: 0.04 },
    stability: { neutral: 50, rate: 0.04 },
    checks: { neutral: 50, rate: 0.04 },
  },
  /** 每月例行支出，從第二個月起。規格沒有這條規則，但沒有它，國庫永遠是滿的。 */
  upkeep: 1.7,
  /** 政治資本：遊說與收拾殘局用 */
  /**
   * 黨內派系的不滿（0 到 100）。跑票機率 = base + 不滿 × perAnger + 立場（不合、中立、相合）+ 信任不足的部分。
   * 沒有派系跑票，預設國會的一般法案必過，遊說沒有用處。
   */
  factions: {
    startAnger: 35,
    drift: 0.06,
    weight: { measure: 1.5, law: 5, reform: 10 },
    worryTrust: 40,
    rebel: { base: 0.08, perAnger: 0.005, side: [0.25, 0.05, -0.05], calmTrust: 50, perTrust: 0.01, votes: [3, 9] },
    crossBelow: 45,
    crossChance: 0.3,
    crossVotes: [2, 4],
    soothe: { capital: 2, crossCapital: 3, crossVotes: 3, calm: 25, envy: 7 },
    revoltAt: 85,
    revoltGap: 10,
    expelSeats: [5, 8],
  } as const,
  /** 通膨是年增率（%）；差距是 0 到 100 的貧富差距指數 */
  market: {
    normalInflation: 2,
    /** 每月往正常通膨靠近的比例 */
    settle: 0.08,
    /** 本月花費超過 calmSpending 的部分，每點推升多少通膨 */
    calmSpending: 5,
    perSpending: 0.05,
    perHeat: 0.012,
    rateEffect: { cut: 0.25, hold: 0, raise: -0.35 },
    crisisInflation: 0.5,
    painfulInflation: 4,
    /** 改變利率方向時扣的權力制衡 */
    meddling: 1,
    startGap: 35,
    /** 市場自然拉大差距，放著不管會往這裡走 */
    driftGap: 42,
    gapSettle: 0.03,
    gapPerLean: 0.35,
    wideGap: 42,
    /** 對應 AAA、AA、A、BBB、BB、B 的分數下限，再低就是 D */
    ratingCuts: [48, 34, 20, 6, -6, -18],
    /** 各評等欠債時的每月利率 */
    interest: [0.005, 0.008, 0.012, 0.02, 0.03, 0.045, 0.06],
  },
  press: {
    drift: 0.12,
    /** 風向一面倒時，每月對信任的影響 */
    trust: 1.2,
    trollCapital: 1, trollCost: 2, trollGain: 1.2, trollPush: 1.5, trollHeat: 30, trollCool: 4,
    /** 每月曝光機率是痕跡除以這個值 */
    exposeScale: 160,
  },
  world: { dealAt: 60, dealBreaks: 40, allyAt: 72, hostileAt: 30, drift: 0.05, visit: 9, jealous: 4 },
  /** 各 DLC 的數值，見 src/engine/dlc/。 */
  dlc: {
    /** 每月 10 張提案裡，DLC 卡最多幾張：措施、法案、改革各自的上限 */
    cards: { total: 3, measure: 2, law: 1, reform: 1 },
    /** 開的 DLC 超過 full 個時，各 DLC 每月結算的國庫支出合計只付 full 個的份量，其餘由「跨部會整併」退回（見 dlc/core.ts 的 upkeepShare） */
    upkeep: { full: 6 },
    diplomacy: {
      startPrestige: 50, startEmbassies: 18,
      /** 每月斷交的基本機率、每個敵視強權加多少、聲望低於 lowPrestige 時每差一點加多少 */
      poach: { base: 0.008, perHostile: 0.006, lowPrestige: 45, perPoint: 0.001, cascade: 0.03, fade: 0.85, lockHalves: 0.5, hallstein: 0.7 },
      /** 聲望高於 gainAbove 時每多一點，每月多一國建交的機率 */
      gain: { above: 60, per: 1 / 1500 },
      prestigeSettle: 0.04,
      /** 強權換領導人：任期月數下限與隨機加長的範圍 */
      leaderTerm: [36, 24] as const,
      /** 新領導人和原本看重同一件事的機率 */
      leaderKeep: 0.5,
      /** 新領導人看重的事和強權本性不同時，關係往新目標移動的比例 */
      focusPull: 0.03,
      tieSettle: 0.02, tieNoise: 6, summitTie: 70, summitChance: 0.04,
      sanction: { chance: 0.06, endAt: 45, effects: { economy: -0.35, treasury: -0.4 }, reactions: { business: -0.25, labor: -0.1 } },
      embargo: { chance: 0.025, months: 6, inflation: 0.35, economy: -0.3, diversified: 0.45 },
      /** 盟約每一級：每月與盟主關係、危機時援助機率、被拖下水的機率 */
      pact: { relation: 0.2, rival: 0.1, aid: 0.3, entrap: 0.012 },
      exposure: { fade: 2, lieAt: 60, lieChance: 0.08, leakAt: 85, leakChance: 0.1 },
      /** 干涉行動的基本成功率（O'Rourke：隱蔽約四成、公開約六成七） */
      ops: { coup: 0.35, landing: 0.2, storm: 0.7, invasion: 0.75, nofly: 0.55, invite: 0.6 } as Record<string, number>,
      /** 禁航區要國際聲望夠高才拿得到授權 */
      noflyPrestige: 55,
      hatredPerMonth: 1.5, puppetDrift: 0.15,
      occupation: { treasury: -0.8, stability: -0.4, settle: 0.05, rest: 30, quagmireMonths: 24, quagmireAt: 50, handoverBelow: 15 },
      /** 援助換來的邦交，幾個月後受援國可能暴動 */
      riot: { after: 24, gap: 45, chance: 0.05 },
      cableChance: 0.006,
      aidScandal: 0.3,
      neighborVote: 36,
      friendlyWin: 55,
    },
  },
  regions: {
    fade: 0.95, disaster: 0.07,
    /** 每月可以經營幾個選區 */
    perMonth: 1,
    /** 大選後第幾個月舉行地方選舉 */
    midterm: 24,
    redraw: { capital: 5, gain: 2.5, outcome: { effects: { checks: -7, trust: -2 }, reactions: { youth: -3, middle: -2 } } },
  },
  systems: {
    /** 改制需要的國會票數 */
    votes: { cabinet: 57, semi: 57, president: 67 },
    capital: 6, wait: 24, shock: { effects: { trust: -3 } },
    presidentVotes: -4,
    /** 直選時，國會得票相對總統得票的差距 */
    split: [-7, 2] as const,
    cohabitPenalty: 12,
  },
  /**
   * 開局的制度開關。
   * - upper：兩院制時，上院會把險過的法案（贊成票只比門檻多 margin 比例的席次）擱置 delay 個月。
   * - referendum：有公投時，重大改革要人民複決，全國加權支持度（含這張改革的反應 × reaction）過 pass 才生效。
   * - recall：有罷免時，信任低於 trust 的每個月有 chance 機率罷免掉幾席執政黨議員（照 100 席）。
   * - veto：協和式民主裡，人口占比至少 share 且支持度低於 support 的群體，會否決對它不利的重大改革。
   */
  charter: {
    upper: { margin: 0.05, delay: 2 },
    referendum: { pass: 50, reaction: 4 },
    recall: { trust: 32, chance: 0.12, seats: 2 },
    veto: { share: 12, support: 40 },
  },
  industry: { capital: 2, cost: 0.6, step: 0.5, pain: 0.3, floor: 6, ceiling: 55, layoffsAfter: 6 },
  committee: { against: 0.4, neutral: 0.15, votes: -7, bargain: 2, force: { effects: { checks: -3, stability: -1 } } },
  court: { base: 0.15, overrideCapital: 3, overrideVotes: 5, overrideFail: { trust: -3 } },
  newParty: { below: 38, months: 6, minShare: 10, seats: 3 },
  ambition: { fame: 60, trust: 50, chance: 0.3, gap: 14 },
  capital: { start: 8, monthly: 1, trustBonus: 55, max: 20 },
  cabinet: {
    ability: [40, 92] as const,
    integrity: [40, 95] as const,
    /** 能力每高出 50 這麼多，政策好處加倍 */
    abilityScale: 125,
    rookiePenalty: 15,
    rookieMonths: 4,
    /** 能力低於這個值才會執行不力；機率是差距百分比乘上 bungleRate */
    bungleBelow: 65,
    bungleRate: 0.4,
    /** 每推動一項政策爆出弊案的基本機率 */
    scandalRate: { measure: 0.07, law: 0.1, reform: 0.2 },
    scandalGap: 5,
    probeMonths: 3,
    /** 清廉度減掉這個值，就是查無實據的機率（%） */
    /** 轉移話題後，事情在 probeMonths 個月後又被翻出來的機率 */
    divertBackfire: 0.35,
    probeLuck: 30,
  },
  protest: {
    certainBelow: 30,
    riskBelow: 42,
    risk: 0.12,
    /** 自由與穩定都低於這個值時一定有人上街 */
    boiling: 40,
    gap: 6,
    unrestMonths: 3,
    radicalize: 10,
    backlashAfter: 4,
    /** 極化指數超過這個值，抗爭機率開始上升 */
    calmPolarization: 35,
  },
  crisis: { firstMonth: [5, 9] as const, gap: [4, 9] as const, months: 4, reliefNeeded: 4, cards: 3, solvedCapital: 3 },
  incidentRate: 0.45,
  regime: { free: 60, closed: 35, months: 3, confidenceTrust: 30 },
  /**
   * 政變與革命。低於 coup、revolution 的門檻一定發生；門檻之上則每個月依機率判斷（livelihood.ts 的 collapseOdds）。
   * 原本只有門檻，數值自然回落到 50，1,200 局模擬一次都沒發生。
   */
  collapse: {
    coup: { stability: 15, army: 30 }, revolution: { trust: 15, stability: 20 }, warnWithin: 15,
    /** 機率超過這個值就在畫面上警告 */
    warnAt: 0.01,
    /** 政體對政變機率的倍數：成熟民主很難發動，半威權與威權容易一再發生 */
    regimeFactor: { democracy: 0.35, flawed: 1, authoritarian: 1.6 },
    /** 政體對革命機率的倍數：民主國家的人民用選票換政府，越封閉越只能上街 */
    uprisingFactor: { democracy: 0.3, flawed: 0.8, authoritarian: 1.3 },
    /** 軍公教支持度低於 army、穩定低於 stability 才有風險；經濟低於 slump 或有外敵威脅時加成；制衡高於 guardFrom 開始降低風險 */
    coupRisk: { base: 0.5, army: 45, stability: 35, slump: 30, slumpBoost: 0.5, threatBoost: 0.5, guardFrom: 60, guard: 0.6, max: 0.25 },
    /** 最近 memory 個月的信任都低於 trust、穩定低於 stability 才有風險；自由越低越壓得住，信任低於 despair 後鎮壓反而火上加油 */
    revolutionRisk: { base: 0.8, memory: 6, trust: 28, stability: 40, slump: 30, repression: 0.5, despair: 22, max: 0.3 },
  },
  /** 國庫連續這麼多個月低於 limit 就破產 */
  bankruptcy: { limit: -30, months: 6 },
  /**
   * 財政急救（fiscal.ts）：財經面板裡隨時可以用的五招，每招都照真實案例，有代價也有使用次數。
   * now 是當下的效果；after 是接下來 months 個月、每月都發生的效果。
   * 用心治理的模擬玩家會在負債時用，數值以「勝率不要大幅上升」為準調整。
   */
  fiscal: {
    /** 國際貨幣基金紓困：1997 韓國、2010 希臘、1976 英國 */
    imf: {
      capital: 4, cooldown: 48, below: -20,
      now: { effects: { treasury: 12, trust: -8, stability: -3 }, reactions: { labor: -4, youth: -3, public: -3 } },
      months: 24, after: { effects: { treasury: 0.4, economy: -0.25 }, reactions: { labor: -0.7, public: -0.6, youth: -0.45, rural: -0.3, middle: -0.25 } },
      /** 紓困後評等至少回到這一級 */
      rating: 'B' as const,
    },
    /** 債務重整：2005 阿根廷、2012 希臘民間債權人減記 */
    restructure: {
      capital: 5, below: -40, uses: 1,
      /** 債務留下的比例 */
      keep: 0.6,
      now: { effects: { economy: -8, trust: -4 }, reactions: { business: -6, middle: -5, public: -2 } },
      inflation: 1.5,
      months: 12, after: { effects: { economy: -0.25 } },
    },
    /** 出售國營事業：1984 英國電信、2005 中華電信 */
    privatize: {
      capital: 3, below: -15, uses: 2, cooldown: 12,
      now: { effects: { treasury: 10, economy: 1, stability: -1 }, reactions: { labor: -4, public: -3 } },
      gap: 2,
      /** 賣掉以後就少了這家公司每年上繳的盈餘 */
      months: 48, after: { effects: { treasury: -0.2 } },
    },
    /** 租稅特赦與資金匯回：2009 義大利、2016 印尼、2019 臺灣境外資金匯回專法 */
    amnesty: {
      capital: 3, uses: 1,
      now: { effects: { treasury: 4, trust: -4, checks: -2 }, reactions: { business: 3, middle: -3, labor: -2 } },
      gap: 1,
    },
    /** 勞資政社會協議：1977 西班牙蒙克洛亞協定、1982 荷蘭瓦森納協議、1987 愛爾蘭國家復甦計畫 */
    pact: {
      capital: 3, cooldown: 48, minSupport: 40,
      now: { effects: { stability: 3 }, reactions: { labor: -2 } },
      inflation: -1.5,
      months: 12, after: { effects: { economy: 0.3, treasury: 0.2 }, reactions: { business: 0.15 } },
    },
  },
  /**
   * 通過門檻（100 席時的席次）。規格原為改革 67 席，但預設國會永遠達不到，改為 57。
   * 席次可以自訂以後，法案是過半（一半加一），重大改革是 57%，見 parliament.ts 的 billLine。
   */
  threshold: { law: 51, reform: 57 },
  /** 政黨立場影響贊成率（百分點） */
  partyStance: { minLean: 20, aligned: 10, opposed: -20 },
  /** 群體立場加成（支持度） */
  groupStance: { minLean: 30, aligned: 1, opposed: -1 },
  /** 反應低到這個值時，群體往政策的反方向移動 */
  backlash: { maxReaction: -2, factor: -0.5 },
  /**
   * 民生投票（livelihood.ts）：各群體每月依最近 memory 個月平均的經濟與穩定調整支持度。
   * 原本經濟與穩定只影響稅收，經濟爛掉照樣連任。好的一面只算 gainFactor 倍（負面偏誤）。
   */
  livelihood: {
    memory: 6,
    /** 同月法案方向互相抵觸超過 free 點，每點扣全體 perPoint 支持度 */
    mixed: { free: 1.5, perPoint: 0.4, measureWeight: 0.8 },
    neutral: { economy: 55, stability: 55 },
    perPoint: 0.025,
    gainFactor: 0.4,
    sensitivity: {
      labor: { economy: 1.2, stability: 0.5 },
      middle: { economy: 1, stability: 0.8 },
      youth: { economy: 1.1, stability: 0.3 },
      rural: { economy: 0.8, stability: 0.9 },
      public: { economy: 0.4, stability: 1.2 },
      business: { economy: 1.6, stability: 0.8 },
    } as Record<BaseGroupId, { economy: number; stability: number }>,
  },
  leanLimit: 100,
  trustRate: 0.1,
  taxDivisor: 10,
  deficitEconomyPenalty: -0.5,
};

export const DEFAULT_GROUPS: Record<BaseGroupId, GroupState> = {
  labor: { share: 30, support: 55, lean: { economy: -25, authority: 0 } },
  middle: { share: 25, support: 60, lean: { economy: 5, authority: -25 } },
  youth: { share: 15, support: 50, lean: { economy: -15, authority: -50 } },
  rural: { share: 15, support: 55, lean: { economy: -10, authority: 20 } },
  public: { share: 10, support: 60, lean: { economy: 0, authority: 20 } },
  business: { share: 5, support: 60, lean: { economy: 50, authority: 0 } },
};

export const DEFAULT_PARTIES: Record<PartyId, PartyState> = {
  ruling: { seats: 45, lean: { economy: -20, authority: -10 }, approval: 90 },
  ally: { seats: 10, lean: { economy: -30, authority: -30 }, approval: 75 },
  opposition: { seats: 35, lean: { economy: 25, authority: 15 }, approval: 25 },
  minor: { seats: 10, lean: { economy: 0, authority: -40 }, approval: 25 },
};

/** 信任由開局支持度算出，不在這裡設定。 */
export const DEFAULT_STATS: Omit<Stats, 'trust'> = {
  economy: 50,
  treasury: 60,
  liberty: 75,
  stability: 65,
  checks: 75,
};

/** 四種人口預設。順序與名稱來自規格，後三種的數字是暫定值。 */
export const POPULATION_PRESETS: { name: string; shares: Record<BaseGroupId, number> }[] = [
  { name: '均衡社會', shares: { labor: 30, middle: 25, youth: 15, rural: 15, public: 10, business: 5 } },
  { name: '工業國', shares: { labor: 40, middle: 22, youth: 13, rural: 8, public: 8, business: 9 } },
  { name: '農業國', shares: { labor: 22, middle: 15, youth: 13, rural: 38, public: 8, business: 4 } },
  { name: '高齡軍公教國', shares: { labor: 22, middle: 25, youth: 8, rural: 18, public: 22, business: 5 } },
];
