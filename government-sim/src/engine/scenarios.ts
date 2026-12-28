import { ownLaws } from './laws';
import { colonyStart, hasFlag, memberSeats, newDeal, rulingLargest, welfareLaws } from './history';
import { totalSeats } from './parliament';
import type { PartyDraft } from './parliament';
import { AXES, groupEntries } from './types';
import { POWERS } from './world';
import type { Charter, CrisisId, DlcId, GameState, GroupId, PartyId, PowerId, Regime, ScenarioId, Stats, SystemId } from './types';

export interface Scenario {
  shares?: Partial<Record<GroupId, number>>;
  seats?: Record<PartyId, number>;
  stats?: Partial<Stats>;
  /** 全體支持度的加減 */
  support?: number;
  /** 群體立場放大幾倍，模擬已經撕裂的社會 */
  leanScale?: number;
  /** 第一個月就在進行中的危機，規模是平常的兩倍 */
  crisis?: CrisisId;
  /** 開局時與三大強權的關係 */
  world?: Partial<Record<PowerId, number>>;
  /** 開局的物價年增率（%） */
  inflation?: number;
  /** 開局的政體，例如剛解嚴的部分民主 */
  regime?: Regime;
  goal: { by: number; met: (state: GameState) => boolean };
  /** 歷史劇本的開局年月；有這一項就是歷史劇本，會照史實排定事件（history.ts） */
  date?: { year: number; month: number };
  /** 歷史劇本的政黨與席次，以及你是第幾個政黨；蓋過 seats */
  parties?: PartyDraft[];
  ruling?: number;
  charter?: Charter;
  system?: SystemId;
  /** 把軍公教拆成軍人、教師與公務員，政變只看軍人 */
  split?: boolean;
  /** 個別群體的支持度加減，在 support 之後套用 */
  groupSupport?: Partial<Record<GroupId, number>>;
  /** 物價年增率的上限（%），預設 20；惡性通膨的劇本調高 */
  inflationCap?: number;
  /** 建議搭配的 DLC，只在開局畫面提示 */
  dlc?: DlcId[];
  /** 歷史劇本開局就有的標記，例如總統內閣的 backed */
  flags?: string[];
  /** 上一次大選是第幾個月，讓下一次大選落在史實的月份；預設 0。正數表示第一屆比四年長（見 termStart） */
  lastElection?: number;
  /** 開局的貧富差距指數，預設照本體 */
  gap?: number;
}

/** 反體制政黨的席次占比，用在威瑪劇本。 */
const extremeShare = (s: GameState) => (memberSeats(s, '共產黨') + memberSeats(s, '納粹黨')) / totalSeats(s.parties);

/** 挑戰劇本。目標在第 by 個月月底判定，之後可以繼續玩。 */
export const SCENARIOS: Record<ScenarioId, Scenario> = {
  storm: {
    stats: { economy: 34, treasury: 20 }, crisis: 'finance',
    goal: { by: 24, met: (s) => s.stats.economy >= 60 && s.stats.treasury >= 40 },
  },
  minority: {
    seats: { ruling: 30, ally: 8, opposition: 42, minor: 20 },
    goal: { by: 24, met: (s) => ownLaws(s).length >= 8 },
  },
  farmland: {
    shares: { labor: 22, middle: 15, youth: 13, rural: 38, public: 8, business: 4 }, stats: { economy: 40, treasury: -20 },
    goal: { by: 24, met: (s) => s.stats.treasury >= 50 && s.groups.rural!.support >= 50 },
  },
  divided: {
    leanScale: 1.7, support: -12, stats: { stability: 45 },
    goal: { by: 36, met: (s) => groupEntries(s.groups).every(([, x]) => x.support >= 45) },
  },
  frontier: {
    stats: { stability: 35, liberty: 65, checks: 65 }, crisis: 'threat',
    goal: { by: 24, met: (s) => s.politics?.regime === 'democracy' && s.stats.stability >= 55 },
  },
  isolation: {
    support: -4, world: { north: 22, ocean: 38, east: 34 },
    goal: { by: 24, met: (s) => POWERS.filter((id) => (s.politics?.world.powers[id].relation ?? 0) >= 60).length >= 2 },
  },
  transition: {
    stats: { liberty: 40, checks: 38, stability: 62 }, regime: 'flawed', leanScale: 1.2, support: -4,
    goal: { by: 36, met: (s) => s.politics?.regime === 'democracy' && s.stats.trust >= 50 },
  },
  inflation: {
    stats: { economy: 44, treasury: 30 }, inflation: 11, support: -6,
    goal: { by: 24, met: (s) => (s.politics?.market.inflation ?? 99) <= 4 && s.stats.economy >= 55 },
  },
  aftershock: {
    stats: { economy: 42, stability: 42, treasury: 30 }, crisis: 'quake',
    goal: { by: 24, met: (s) => s.stats.stability >= 60 && s.stats.economy >= 55 },
  },
  coalition: {
    seats: { ruling: 26, ally: 26, opposition: 34, minor: 14 },
    goal: { by: 24, met: (s) => s.lastElection === 0 && ownLaws(s).length >= 6 },
  },

  // ---- 歷史劇本：席次照當時的國會，數值是遊戲裡的換算 ----

  /** 1930 年 3 月，德國。1928 年選出的國會 491 席，總統內閣。 */
  weimar1930: {
    date: { year: 1930, month: 3 }, system: 'presparl', charter: { chambers: 1, electoral: 'pr', direct: false },
    parties: [
      { name: '社會民主黨', color: '#c0392b', lean: { economy: -40, authority: -20 }, seats: 153 },
      { name: '中央黨', color: '#3d3d3d', lean: { economy: 5, authority: 15 }, seats: 78 },
      { name: '人民黨', color: '#d6a52c', lean: { economy: 30, authority: 15 }, seats: 45 },
      { name: '民主黨', color: '#e3c44a', lean: { economy: 10, authority: -10 }, seats: 25 },
      { name: '經濟黨與農民黨', color: '#8a93a6', lean: { economy: 30, authority: 30 }, seats: 51 },
      { name: '國家人民黨', color: '#4a6fa5', lean: { economy: 35, authority: 55 }, seats: 73 },
      { name: '共產黨', color: '#7b1010', lean: { economy: -80, authority: 60 }, seats: 54 },
      { name: '納粹黨', color: '#6b4a2b', lean: { economy: 10, authority: 85 }, seats: 12 },
    ],
    ruling: 1, split: true, flags: ['backed'],
    shares: { labor: 34, middle: 22, youth: 12, rural: 18, military: 3, civil: 5, business: 6 },
    stats: { economy: 42, treasury: 45, stability: 46, liberty: 70, checks: 62 }, support: -4, leanScale: 1.3,
    groupSupport: { labor: -8, rural: -10, youth: -6, middle: -3, business: 2, military: 4 }, inflation: 1.5,
    world: { north: 35, ocean: 55, east: 38 }, dlc: ['rivalry', 'intel', 'office', 'bank'],
    goal: { by: 36, met: (s) => s.politics?.regime === 'democracy' && s.stats.trust >= 40 && s.stats.economy >= 45 && extremeShare(s) < 1 / 3 },
  },
  /** 1960 年 1 月，日本。1958 年選出的眾議院 467 席，扣掉當月出走成立民主社會黨的議員。 */
  anpo1960: {
    date: { year: 1960, month: 1 }, system: 'cabinet', charter: { chambers: 2, electoral: 'sntv', direct: false },
    parties: [
      { name: '自由民主黨', color: '#2e7d32', lean: { economy: 30, authority: 20 }, seats: 287 },
      { name: '日本社會黨', color: '#c0392b', lean: { economy: -45, authority: -15 }, seats: 128 },
      { name: '民主社會黨', color: '#e67e22', lean: { economy: -5, authority: 0 }, seats: 40 },
      { name: '共產黨與無所屬', color: '#8a93a6', lean: { economy: -30, authority: 10 }, seats: 12 },
    ],
    ruling: 0,
    shares: { labor: 30, middle: 18, youth: 14, rural: 26, public: 7, business: 5 },
    stats: { economy: 58, treasury: 40, stability: 54, liberty: 66, checks: 62 },
    groupSupport: { labor: -10, youth: -12, middle: -2, rural: 6, business: 6, public: 2 }, inflation: 2,
    world: { north: 30, ocean: 66, east: 25 }, dlc: ['diplomacy', 'rivalry'],
    goal: { by: 24, met: (s) => hasFlag(s, 'ratified') && s.stats.stability >= 55 && s.stats.trust >= 60 && (s.groups.youth?.support ?? 0) >= 50 },
  },
  /** 1970 年 11 月，智利。1969 年選出的眾議院 150 席，執政的人民團結只有 61 席。 */
  chile1970: {
    date: { year: 1970, month: 11 }, system: 'president', charter: { chambers: 2, electoral: 'pr', direct: false },
    parties: [
      { name: '社會黨', color: '#c0392b', lean: { economy: -60, authority: -10 }, seats: 15 },
      { name: '共產黨', color: '#8b0000', lean: { economy: -70, authority: 10 }, seats: 22 },
      { name: '激進黨', color: '#d35400', lean: { economy: -35, authority: -15 }, seats: 24 },
      { name: '基督教民主黨', color: '#2e86c1', lean: { economy: -5, authority: -10 }, seats: 56 },
      { name: '國民黨', color: '#1f3a5f', lean: { economy: 45, authority: 25 }, seats: 33 },
    ],
    ruling: 0, split: true,
    shares: { labor: 32, middle: 20, youth: 14, rural: 20, military: 3, civil: 5, business: 6 },
    stats: { economy: 50, treasury: 30, stability: 48, liberty: 72, checks: 66 }, leanScale: 1.2,
    groupSupport: { labor: 8, rural: 4, youth: 4, business: -14, middle: -5, military: -6 }, inflation: 30, inflationCap: 100,
    world: { north: 55, ocean: 22, east: 45 }, dlc: ['intel', 'diplomacy', 'rivalry'],
    goal: { by: 36, met: (s) => s.politics?.regime === 'democracy' && (s.politics.market.inflation ?? 99) <= 20 && (s.groups.labor?.support ?? 0) >= 40 },
  },
  /** 1989 年 9 月，波蘭。圓桌協議的「契約國會」460 席，65% 保留給舊執政黨與它的盟友。 */
  poland1989: {
    date: { year: 1989, month: 9 }, system: 'presparl', charter: { chambers: 2, electoral: 'pr', direct: false },
    parties: [
      { name: '團結工聯公民議會黨團', color: '#d32f2f', lean: { economy: 5, authority: -30 }, seats: 161 },
      { name: '統一農民黨', color: '#2e7d32', lean: { economy: -10, authority: -10 }, seats: 76 },
      { name: '民主黨', color: '#1565c0', lean: { economy: 5, authority: -10 }, seats: 27 },
      { name: '統一工人黨', color: '#7b1010', lean: { economy: -40, authority: 40 }, seats: 173 },
      { name: '親政府天主教團體', color: '#6d4c41', lean: { economy: -10, authority: 25 }, seats: 23 },
    ],
    ruling: 0,
    shares: { labor: 38, middle: 12, youth: 14, rural: 22, public: 10, business: 4 },
    stats: { economy: 36, treasury: 15, stability: 48, liberty: 56, checks: 46 }, regime: 'flawed',
    groupSupport: { labor: 6, youth: 4, middle: 2, rural: -4, public: -10 }, inflation: 60, inflationCap: 100,
    world: { north: 48, ocean: 60, east: 56 }, dlc: ['rivalry', 'culture', 'bank'],
    goal: { by: 24, met: (s) => (s.politics?.market.inflation ?? 99) <= 25 && s.politics?.regime === 'democracy' && s.stats.trust >= 35 },
  },
  /** 2000 年 5 月，臺灣。1998 年選出的立法院 225 席，加上之後轉入親民黨的立委。 */
  taiwan2000: {
    date: { year: 2000, month: 5 }, system: 'semi', charter: { chambers: 1, electoral: 'sntv', direct: false },
    parties: [
      { name: '民主進步黨', color: '#1b9e4b', lean: { economy: -15, authority: -25 }, seats: 70 },
      { name: '中國國民黨', color: '#1f4e9c', lean: { economy: 15, authority: 20 }, seats: 108 },
      { name: '親民黨', color: '#f39c12', lean: { economy: 20, authority: 25 }, seats: 19 },
      { name: '新黨', color: '#f1c40f', lean: { economy: 25, authority: 40 }, seats: 9 },
      { name: '無黨籍與其他', color: '#8a93a6', lean: { economy: 0, authority: 5 }, seats: 19 },
    ],
    ruling: 0,
    shares: { labor: 28, middle: 26, youth: 16, rural: 10, public: 10, business: 10 },
    stats: { economy: 56, treasury: 36, stability: 56, liberty: 80, checks: 74 },
    groupSupport: { youth: 6, labor: 2, middle: 1, rural: -5, public: -9, business: -3 }, inflation: 1.3,
    world: { north: 60, ocean: 62, east: 24 }, dlc: ['rivalry', 'diplomacy', 'energy'],
    goal: { by: 24, met: (s) => s.stats.economy >= 55 && rulingLargest(s) },
  },
  /** 1933 年 3 月，美國。1932 年選出的第 73 屆眾議院 435 席。 */
  usa1933: {
    date: { year: 1933, month: 3 }, system: 'president', charter: { chambers: 2, electoral: 'fptp', direct: false },
    parties: [
      { name: '民主黨', color: '#2f5fb3', lean: { economy: -25, authority: 5 }, seats: 313 },
      { name: '共和黨', color: '#c0392b', lean: { economy: 40, authority: 15 }, seats: 117 },
      { name: '農工黨', color: '#2e7d32', lean: { economy: -50, authority: -10 }, seats: 5 },
    ],
    ruling: 0,
    shares: { labor: 32, middle: 18, youth: 10, rural: 25, public: 5, business: 10 },
    stats: { economy: 25, treasury: 10, stability: 45, liberty: 72, checks: 70 },
    groupSupport: { labor: 4, rural: 3, business: -10, middle: 1 }, inflation: -3,
    world: { north: 20, ocean: 55, east: 42 }, dlc: ['court', 'bank'],
    // 1932 年 11 月大選，下一次是 1936 年 11 月（第 45 個月）。
    lastElection: -3,
    goal: { by: 48, met: (s) => s.stats.economy >= 55 && s.history.some((h) => h.election?.won) && newDeal(s).passed > 0 && newDeal(s).standing * 2 >= newDeal(s).passed },
  },
  /** 1965 年 8 月，新加坡。獨立時的國會 51 席。 */
  singapore1965: {
    date: { year: 1965, month: 8 }, system: 'cabinet', charter: { chambers: 1, electoral: 'fptp', direct: false },
    parties: [
      { name: '人民行動黨', color: '#d32f2f', lean: { economy: 0, authority: 30 }, seats: 38 },
      { name: '社會主義陣線', color: '#1f4e9c', lean: { economy: -55, authority: 10 }, seats: 13 },
    ],
    ruling: 0,
    shares: { labor: 38, middle: 16, youth: 16, rural: 6, public: 10, business: 14 },
    stats: { economy: 40, treasury: 25, stability: 40, liberty: 50, checks: 45 },
    groupSupport: { labor: -4, youth: -2, business: 4 }, inflation: 1,
    world: { north: 20, ocean: 65, east: 55 }, dlc: ['develop', 'culture'],
    // 1968 年 4 月提前改選（第 33 個月）。
    lastElection: -15,
    goal: { by: 60, met: (s) => s.stats.economy >= 70 && s.stats.stability >= 65 },
  },
  /** 1968 年 1 月，捷克斯洛伐克。1964 年選出的國民議會 300 席，全部屬於國民陣線。 */
  prague1968: {
    date: { year: 1968, month: 1 }, system: 'cabinet', charter: { chambers: 1, electoral: 'pr', direct: false },
    parties: [
      { name: '捷克斯洛伐克共產黨', color: '#b71c1c', lean: { economy: -60, authority: 55 }, seats: 145 },
      { name: '斯洛伐克共產黨', color: '#e53935', lean: { economy: -55, authority: 50 }, seats: 72 },
      { name: '捷克斯洛伐克社會黨', color: '#e67e22', lean: { economy: -30, authority: 15 }, seats: 24 },
      { name: '捷克斯洛伐克人民黨', color: '#f1c40f', lean: { economy: -15, authority: 25 }, seats: 20 },
      { name: '斯洛伐克復興黨', color: '#8e7cc3', lean: { economy: -20, authority: 30 }, seats: 6 },
      { name: '自由黨', color: '#5dade2', lean: { economy: -10, authority: 20 }, seats: 5 },
      { name: '無黨籍', color: '#8a93a6', lean: { economy: -30, authority: 25 }, seats: 28 },
    ],
    ruling: 0,
    shares: { labor: 42, middle: 14, youth: 14, rural: 16, public: 9, business: 5 },
    stats: { economy: 45, treasury: 30, stability: 55, liberty: 20, checks: 15 }, regime: 'authoritarian',
    groupSupport: { youth: 6, middle: 2, public: 2, labor: -2 }, inflation: 1.5,
    world: { north: 70, ocean: 25, east: 30 }, dlc: ['diplomacy', 'war'],
    goal: { by: 24, met: (s) => s.stats.liberty >= 55 && !hasFlag(s, 'invaded') },
  },
  /** 1991 年 6 月，印度。1991 年 5、6 月選出的人民院，旁遮普延到隔年才投票，先算 521 席。 */
  india1991: {
    date: { year: 1991, month: 6 }, system: 'cabinet', charter: { chambers: 2, electoral: 'fptp', direct: false },
    parties: [
      { name: '印度國民大會黨', color: '#26a69a', lean: { economy: 10, authority: 10 }, seats: 232 },
      { name: '印度人民黨', color: '#ef6c00', lean: { economy: 20, authority: 55 }, seats: 120 },
      { name: '人民黨', color: '#2e7d32', lean: { economy: -30, authority: -10 }, seats: 59 },
      { name: '左翼陣線', color: '#c62828', lean: { economy: -65, authority: 10 }, seats: 49 },
      { name: '地方政黨與其他', color: '#8a93a6', lean: { economy: -15, authority: -25 }, seats: 61 },
    ],
    ruling: 0,
    shares: { labor: 30, middle: 14, youth: 14, rural: 30, public: 7, business: 5 },
    stats: { economy: 40, treasury: -35, stability: 48, liberty: 68, checks: 64 },
    groupSupport: { business: -4, middle: -2, rural: 2 }, inflation: 12,
    world: { north: 55, ocean: 40, east: 30 }, dlc: ['bank', 'develop'],
    goal: { by: 36, met: (s) => s.stats.treasury >= 0 && s.stats.economy >= 55 && s.lastElection === 0 && !hasFlag(s, 'fallen') },
  },
  /** 1945 年 7 月，英國。7 月 5 日投票、26 日開票的下議院 640 席。 */
  britain1945: {
    date: { year: 1945, month: 7 }, system: 'monarchy', charter: { chambers: 2, electoral: 'fptp', direct: false },
    parties: [
      { name: '工黨', color: '#c62828', lean: { economy: -40, authority: 0 }, seats: 393 },
      { name: '保守黨與盟友', color: '#1f4e9c', lean: { economy: 35, authority: 25 }, seats: 210 },
      { name: '自由黨', color: '#f0a30a', lean: { economy: 0, authority: -15 }, seats: 12 },
      { name: '無黨籍與小黨', color: '#8a93a6', lean: { economy: -30, authority: -10 }, seats: 25 },
    ],
    ruling: 0,
    shares: { labor: 40, middle: 20, youth: 10, rural: 8, public: 12, business: 10 },
    stats: { economy: 40, treasury: -28, trust: 70, stability: 60, liberty: 75, checks: 75 },
    groupSupport: { labor: 6, youth: 4, business: -8 }, inflation: 3,
    world: { north: 50, ocean: 70, east: 50 }, dlc: ['bank'],
    // 下一次大選在 1950 年 2 月（第 56 個月）。
    lastElection: 8,
    goal: { by: 56, met: (s) => s.history.some((h) => h.election?.won) && welfareLaws(s) >= 8 && s.stats.treasury >= -20 },
  },
  /** 1958 年 5 月，法國。1956 年 1 月選出的國民議會，本土 544 席。 */
  france1958: {
    date: { year: 1958, month: 5 }, system: 'cabinet', charter: { chambers: 2, electoral: 'pr', direct: false },
    parties: [
      { name: '人民共和運動', color: '#2e86c1', lean: { economy: -10, authority: 0 }, seats: 71 },
      { name: '共產黨', color: '#b71c1c', lean: { economy: -75, authority: 40 }, seats: 147 },
      { name: '社會黨', color: '#e53935', lean: { economy: -35, authority: -5 }, seats: 88 },
      { name: '激進黨', color: '#f39c12', lean: { economy: -5, authority: -10 }, seats: 73 },
      { name: '溫和派', color: '#1f3a5f', lean: { economy: 40, authority: 15 }, seats: 95 },
      { name: '布熱德派', color: '#6d4c41', lean: { economy: 30, authority: 50 }, seats: 51 },
      { name: '社會共和派', color: '#5d6d7e', lean: { economy: 0, authority: 25 }, seats: 16 },
      { name: '其他', color: '#8a93a6', lean: { economy: 0, authority: 0 }, seats: 3 },
    ],
    ruling: 0, split: true,
    shares: { labor: 32, middle: 20, youth: 12, rural: 20, military: 4, civil: 6, business: 6 },
    stats: { economy: 55, treasury: 20, trust: 38, stability: 30, liberty: 75, checks: 64 },
    groupSupport: { military: -30, rural: -3, labor: -4 }, inflation: 5,
    world: { north: 35, ocean: 55, east: 55 }, dlc: ['arms'],
    // 上一次大選是 1956 年 1 月。
    lastElection: -28,
    goal: { by: 48, met: (s) => s.politics?.regime === 'democracy' && s.stats.stability >= 55 },
  },
  /** 1994 年 5 月，南非。4 月 26 到 29 日選出的國民議會 400 席。 */
  southafrica1994: {
    date: { year: 1994, month: 5 }, system: 'consensus', charter: { chambers: 2, electoral: 'pr', direct: false },
    parties: [
      { name: '非洲民族議會', color: '#1b7a3a', lean: { economy: -35, authority: -10 }, seats: 252 },
      { name: '國民黨', color: '#1f4e9c', lean: { economy: 30, authority: 25 }, seats: 82 },
      { name: '因卡塔自由黨', color: '#c0392b', lean: { economy: 15, authority: 35 }, seats: 43 },
      { name: '自由陣線', color: '#e67e22', lean: { economy: 35, authority: 55 }, seats: 9 },
      { name: '民主黨', color: '#3498db', lean: { economy: 35, authority: -25 }, seats: 7 },
      { name: '泛非主義者大會', color: '#2e7d32', lean: { economy: -65, authority: 20 }, seats: 5 },
      { name: '非洲基督教民主黨', color: '#8e44ad', lean: { economy: 10, authority: 40 }, seats: 2 },
    ],
    ruling: 0,
    shares: { labor: 38, middle: 14, youth: 18, rural: 16, public: 6, business: 8 },
    stats: { economy: 38, treasury: 15, trust: 65, stability: 42, liberty: 70, checks: 66 },
    groupSupport: { labor: 6, youth: 4, business: -6, middle: -4 }, inflation: 9, gap: 72,
    world: { north: 40, ocean: 60, east: 55 }, dlc: ['culture', 'crime'],
    goal: { by: 36, met: (s) => (s.politics?.market.gap ?? 99) <= 52 && s.stats.stability >= 55 && hasFlag(s, 'constitution') },
  },
  /** 1998 年 5 月，印尼。1997 年選出的國會 500 席，其中 75 席由軍方指派。 */
  indonesia1998: {
    date: { year: 1998, month: 5 }, system: 'president', charter: { chambers: 1, electoral: 'pr', direct: false },
    parties: [
      { name: '專業集團', color: '#f1c40f', lean: { economy: 20, authority: 40 }, seats: 325 },
      { name: '建設團結黨', color: '#27ae60', lean: { economy: -5, authority: 50 }, seats: 89 },
      { name: '印尼民主黨', color: '#c0392b', lean: { economy: -25, authority: -10 }, seats: 11 },
      { name: '軍方指派議員', color: '#5d6d7e', lean: { economy: 15, authority: 62 }, seats: 75 },
    ],
    ruling: 0, split: true, regime: 'flawed',
    shares: { labor: 30, middle: 14, youth: 16, rural: 28, military: 3, civil: 5, business: 4 },
    stats: { economy: 20, treasury: 12, trust: 30, stability: 25, liberty: 40, checks: 30 },
    groupSupport: { youth: -10, middle: -6, business: -6, military: 4 }, inflation: 60, inflationCap: 100,
    world: { north: 45, ocean: 50, east: 50 }, dlc: ['local', 'bank'],
    goal: { by: 18, met: (s) => s.politics?.regime === 'democracy' && s.stats.economy >= 40 },
  },
};
export const SCENARIO_IDS = Object.keys(SCENARIOS) as ScenarioId[];
/** 照史實開局的劇本。 */
export const HISTORICAL_IDS = SCENARIO_IDS.filter((id) => SCENARIOS[id].date);
export const isHistorical = (id: ScenarioId) => SCENARIOS[id].date !== undefined;
/** 這一局物價年增率的上限。 */
export const inflationCap = (state: GameState) => (state.scenario ? SCENARIOS[state.scenario.id].inflationCap : undefined) ?? 20;

/** 把劇本的開局條件套到剛建立的遊戲。人口與席次在建立時就已經處理。 */
export function applyScenario(state: GameState, id: ScenarioId): void {
  const { stats, support, leanScale, groupSupport } = SCENARIOS[id];
  for (const [g, x] of groupEntries(state.groups)) {
    x.support += (support ?? 0) + (groupSupport?.[g] ?? 0);
    for (const axis of AXES) x.lean[axis] *= leanScale ?? 1;
  }
  Object.assign(state.stats, stats);
  state.lastElection = SCENARIOS[id].lastElection ?? 0;
  state.scenario = SCENARIOS[id].date ? { id, done: null, fired: [], flags: [...SCENARIOS[id].flags ?? []] } : { id, done: null };
  const colonies = colonyStart(id);
  if (colonies.length > 0) state.scenario.colonies = colonies;
}

/**
 * 這一屆任期從第幾個月算起。劇本把第一次大選排到史實的月份、而且比四年還晚時（lastElection 是正數，例如 1945 英國），
 * 第一屆從開局算起；之後照常從上一次大選算起。
 */
export const termStart = (state: GameState): number => (state.scenario && state.lastElection > 0 && state.lastElection === SCENARIOS[state.scenario.id].lastElection ? 0 : state.lastElection);

/** 政治模式開局後，套用劇本的外交關係、物價與政體。 */
export function applyScenarioPolitics(state: GameState, id: ScenarioId): void {
  const { world, inflation, regime, gap } = SCENARIOS[id];
  const politics = state.politics!;
  if (gap !== undefined) politics.market.gap = gap;
  for (const [power, relation] of Object.entries(world ?? {}) as [PowerId, number][]) politics.world.powers[power].relation = relation;
  if (inflation !== undefined) politics.market.inflation = inflation;
  if (regime) {
    politics.regime = regime;
    politics.shift = { to: regime, months: 0 };
  }
}

/** 月底判定劇本目標。提早下台就算失敗。回傳這個月是否剛判定。 */
export function judgeScenario(state: GameState, month: number): boolean {
  const { scenario } = state;
  if (!scenario || scenario.done !== null) return false;
  const { by, met } = SCENARIOS[scenario.id].goal;
  if (month < by && !state.outcome) return false;
  scenario.done = month >= by && (!state.outcome || state.outcome === 'complete') && met(state);
  return true;
}
