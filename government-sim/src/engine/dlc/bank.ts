import { rescueUses } from '../fiscal';
import { isJunk, RATINGS } from '../market';
import { apply } from '../politics';
import { inflationCap } from '../scenarios';
import { POWERS, shiftRelation } from '../world';
import type { BankFlag, BankState, DlcEvent, ExchangeRegime, GameState, News, Policy, PowerId } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 中央銀行與貨幣：央行總裁有任期與鷹鴿立場，央行獨立性決定政府能不能叫它降息、印鈔。
 * 匯率可以浮動、釘住一個強權的貨幣、改成貨幣局或加入貨幣同盟。釘住能穩物價，但經濟差、國庫赤字時外匯存底會流失，
 * 存底太低就會被投機攻擊。印鈔能馬上補國庫，物價在之後幾個月才漲；物價漲過惡性通膨的門檻，經濟、穩定與信任每月大跌。
 */

export const REGIMES: ExchangeRegime[] = ['float', 'peg', 'board', 'union'];
/** 三個強權的物價水準：釘住它的貨幣，物價就往這裡靠。 */
export const ANCHOR_INFLATION: Record<PowerId, number> = { north: 4, ocean: 2, east: 3 };
/** 釘住、貨幣局、貨幣同盟每月把物價往對方拉近的比例。 */
const PULL: Record<ExchangeRegime, number> = { float: 0, peg: 0.12, board: 0.2, union: 0.25 };
/** 總裁的任期（月）。 */
export const TERM = 60;
/** 改匯率制度之後，多久不能再改。 */
export const REGIME_COOLDOWN = 24;
/** 每月最多做幾件事；每件事每月一次。 */
export const BANK_MOVES = 2;
/** 國際貨幣基金紓困後多久不能印鈔、不能施壓降息。 */
export const IMF_TERMS = 24;
export const BANK_ACTIONS = {
  /** 任命總裁：從缺時只花 1，開除現任要 3 */
  appoint: { capital: 1, fire: 3 },
  /** 施壓降息：三個月內央行照政府的意思降息 */
  press: { capital: 1, strong: 2, months: 3 },
  /** 印鈔填補赤字：國庫馬上進帳，物價之後才漲 */
  print: { capital: 1, treasury: 5 },
  /** 調整匯率制度 */
  regime: { capital: 4 },
  /** 資本管制：開或關 */
  controls: { capital: 0 },
  /** 動用外匯存底守住匯率 */
  defend: { capital: 1, reserves: 12, pressure: 25 },
} as const;
export type BankAction = keyof typeof BANK_ACTIONS;
export const BANK_ACTION_IDS = Object.keys(BANK_ACTIONS) as BankAction[];
export const STANCES = { hawk: 2, center: 0, dove: -2 } as const;
export type StanceId = keyof typeof STANCES;

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 100) / 100;
const roll = (state: GameState) => dlcRandom(state, 'bank');
export const bankOf = (state: GameState): BankState => state.ext!.bank!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'bank', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-bank-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'office' | 'war' | 'rivalry') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const market = (state: GameState) => state.politics!.market;
/** 物價一律限制在劇本的上限以內，歷史劇本可以到 100%。 */
const setInflation = (state: GameState, n: number) => { market(state).inflation = round(Math.min(inflationCap(state), Math.max(-3, n))); };
const best = (state: GameState): PowerId => [...POWERS].sort((a, b) => state.politics!.world.powers[b].relation - state.politics!.world.powers[a].relation)[0];

/** 釘住對象的物價水準；浮動時是 2%。 */
export const anchorInflation = (state: GameState) => { const b = bankOf(state); return b.anchor && b.regime !== 'float' ? ANCHOR_INFLATION[b.anchor] : 2; };
/** 國際貨幣基金的紓困條件還在：不能印鈔、不能施壓降息。 */
export const imfTerms = (state: GameState) => { const last = rescueUses(state, 'imf').at(-1); return last !== undefined && state.month - last < IMF_TERMS; };
/** 有自己的利率與鈔票：貨幣局和貨幣同盟沒有。 */
const ownMoney = (b: BankState) => b.regime === 'float' || b.regime === 'peg';

function create(state: GameState): void {
  const inflation = market(state).inflation;
  // 惡性通膨的門檻：一般 18%（物價上限 20%）；歷史劇本可以到 100% 時是 50%，開局物價已經很高就再往上放。
  const hyperLine = Math.round(Math.min(inflationCap(state) - 2, Math.max(50, inflation + 30)));
  state.ext!.bank = {
    governor: { stance: Math.floor(roll(state) * 3) - 1, until: state.month + 12 + Math.floor(roll(state) * 36) },
    independence: 60, regime: 'float', anchor: null, reserves: 50, controls: false, printed: 0, pipeline: 0, pressure: 10,
    used: [], pressed: 0, hike: 0, changed: -99, flags: {}, imf: rescueUses(state, 'imf').length, hyper: 0, hyperLine, seen: state.lastElection, attacked: -99, devalued: -99,
  };
}

// ---- 利率 ----

/** 央行這個月會怎麼定利率：看匯率制度、政府施壓、總裁的立場、物價與景氣，獨立性低時偏向政府想要的降息。 */
export function rateWish(state: GameState): 'cut' | 'hold' | 'raise' {
  const b = bankOf(state);
  const { inflation } = market(state);
  if (b.regime === 'union') return 'hold';
  if (b.hike > 0) return 'raise';
  if (b.regime === 'board') return b.pressure > 30 ? 'raise' : 'hold';
  if (b.pressed > 0) return 'cut';
  const stance = b.governor?.stance ?? 0;
  const score = (inflation - anchorInflation(state) - 0.5) * 0.6 + stance * 0.6 - Math.max(0, 45 - state.stats.economy) * 0.04
    - Math.max(0, 35 - b.independence) / 20 + (b.regime === 'peg' && b.pressure > 40 ? 1.5 : 0);
  return score > 1 ? 'raise' : score < -1 ? 'cut' : 'hold';
}

// ---- 匯率 ----

/** 放棄釘住或貨幣局：物價跳升、信任下跌，之後一年出口變便宜。forced 是外匯存底用光、被迫放棄。 */
function devalue(state: GameState, news: News[], forced: boolean): void {
  const b = bankOf(state);
  const hard = forced || b.regime === 'board';
  apply(state, hard
    ? { effects: { economy: -6, trust: -7, stability: -3 }, reactions: { middle: -3, business: -3, labor: -1 } }
    : { effects: { economy: -2, trust: -4 }, reactions: { middle: -2, business: -1 } }, source(forced ? 'collapse' : 'devalue'));
  setInflation(state, market(state).inflation + (hard ? 5 : 3));
  b.pipeline += hard ? 4 : 3;
  for (let i = 1; i <= 12; i++) state.scheduled.push({ due: state.month + i, source: source('exports'), then: { effects: { economy: 0.15 } } });
  b.regime = 'float';
  b.anchor = null;
  b.pressure = 0;
  b.hike = 0;
  b.reserves = clamp(b.reserves + 5);
  b.changed = state.month;
  b.devalued = state.month;
  note(news, forced ? 'collapse' : 'devalued');
}

/** 改匯率制度要的條件；可以就是 null。 */
export function regimeNeed(state: GameState, to: ExchangeRegime): 'reserves' | 'relation' | 'same' | null {
  const b = bankOf(state);
  if (b.regime === to) return 'same';
  if (to === 'peg' && b.reserves < 30) return 'reserves';
  if (to === 'board' && b.reserves < 45) return 'reserves';
  if (to === 'union' && state.politics!.world.powers[best(state)].relation < 55) return 'relation';
  return null;
}

function setRegime(state: GameState, to: ExchangeRegime, news: News[]): void {
  const b = bankOf(state);
  const from = b.regime;
  if (to === 'float') {
    if (from === 'union') {
      // 退出貨幣同盟：要重新發行自己的貨幣。
      apply(state, { effects: { economy: -5, trust: -4, stability: -2 }, reactions: { middle: -2, business: -3 } }, source('exit'));
      setInflation(state, market(state).inflation + 4);
      b.regime = 'float';
      b.anchor = null;
      b.reserves = 25;
      b.changed = state.month;
      note(news, 'exit');
    } else devalue(state, news, false);
    return;
  }
  b.anchor = from === 'float' ? best(state) : b.anchor ?? best(state);
  b.regime = to;
  b.changed = state.month;
  b.pressure = clamp(b.pressure - 10);
  if (to === 'board') b.independence = Math.max(b.independence, 70);
  if (to === 'union') {
    b.reserves = 50;
    b.controls = false;
    b.pressure = 0;
    apply(state, { effects: { economy: 1 }, reactions: { business: 2, public: -1 } }, source('union'));
  } else apply(state, { reactions: { business: 1 } }, source(to));
  note(news, `regime-${to}`, b.anchor);
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const b = bankOf(state);
  const act = policy.act ?? {};
  const { inflation } = market(state);
  if (act.bankFlag && b.flags[act.bankFlag]) return false;
  switch (act.bankNeed) {
    case 'peg': return b.regime === 'peg' || b.regime === 'board';
    case 'float': return b.regime === 'float';
    case 'printed': return b.printed > 0 || b.pipeline > 1;
    case 'inflation': return inflation >= 6;
    case 'pressure': return b.pressure >= 35 && b.regime !== 'union';
    case 'lowReserves': return b.reserves < 35 && b.regime !== 'union';
    case 'richReserves': return b.reserves >= 60 && b.regime !== 'union';
    case 'hyper': return inflation >= b.hyperLine * 0.6;
    case 'controls': return b.controls;
    case 'pliant': return b.independence < 50;
    default: return true;
  }
}

function enact(state: GameState, policy: Policy): void {
  const b = bankOf(state);
  const act = policy.act ?? {};
  b.independence = clamp(b.independence + (act.independence ?? 0));
  if (b.regime !== 'union') b.reserves = clamp(b.reserves + (act.reserves ?? 0));
  b.pressure = clamp(b.pressure + (act.speculation ?? 0));
  // 幣制改革把物價壓到 4% 左右就停，不會壓成通貨緊縮。
  const now = market(state).inflation;
  if (act.inflation) setInflation(state, act.bankNeed === 'hyper' ? Math.min(now, Math.max(4, now + act.inflation)) : now + act.inflation);
  // 幣制改革：還沒反映的印鈔一筆勾銷。
  if (act.bankNeed === 'hyper') { b.pipeline = 0; b.printed = 0; }
  if (act.bankFlag) b.flags[act.bankFlag] = policy.id;
  if (act.bankFlag === 'discipline') b.pipeline *= 0.5;
}

// ---- 每月 ----

function monthly(state: GameState, { news }: DlcMonth): void {
  const b = bankOf(state);
  const politics = state.politics!;
  const m = politics.market;
  const { month } = state;
  const { economy, treasury } = state.stats;
  for (const [flag, id] of Object.entries(b.flags) as [BankFlag, string][]) if (!politics.laws[id]) delete b.flags[flag];
  b.used = [];
  if (state.lastElection !== b.seen) { b.seen = state.lastElection; b.printed = 0; }

  // 國際貨幣基金紓困的條件：央行要獨立。
  const imf = rescueUses(state, 'imf').length;
  if (imf > b.imf) { b.imf = imf; b.independence = Math.max(b.independence, 75); note(news, 'imf'); }

  // 物價：印鈔慢慢反映出來；釘住時往對方的物價靠；浮動時看央行的公信力；匯率貶值的壓力帶進進口物價。
  const release = b.pipeline * 0.25;
  b.pipeline = round(b.pipeline - release);
  let inflation = m.inflation + release;
  inflation += (anchorInflation(state) - inflation) * PULL[b.regime];
  if (b.regime === 'float') {
    inflation += (2 - inflation) * (0.03 + (b.flags.target ? 0.02 : 0)) * (b.independence / 100) + Math.max(0, 30 - b.independence) / 300;
    inflation += Math.max(0, b.pressure - 30) / 150 + (roll(state) - 0.5) * 0.2;
  }
  if (b.flags.indexation) {
    inflation += Math.max(0, inflation - 3) * 0.02;
    if (inflation > 4) apply(state, { reactions: { labor: 0.2 } }, source('indexation'));
  }
  setInflation(state, inflation);

  // 外匯存底：釘住與貨幣局在景氣差、國庫赤字、物價高過對方、降息時流失；資本管制讓流失減半。
  if (b.regime === 'peg' || b.regime === 'board') {
    const drain = (Math.max(0, 45 - economy) * 0.05 + Math.max(0, -treasury) * 0.02 + Math.max(0, m.inflation - anchorInflation(state) - 2) * 0.2 + (m.rate === 'cut' ? 0.5 : 0)) * (b.controls ? 0.5 : 1);
    b.reserves = clamp(b.reserves - drain + (economy >= 50 && treasury >= 0 ? 0.3 : 0));
  } else if (b.regime === 'float') b.reserves = clamp(b.reserves + (60 - b.reserves) * 0.01 + (b.flags.sterilize ? 0.2 : 0));
  if (b.flags.sterilize) apply(state, { effects: { treasury: -0.05 } }, source('sterilize'));

  // 投機壓力。
  const junk = isJunk(m.rating);
  let target = 0;
  if (b.regime === 'peg' || b.regime === 'board') {
    target = (Math.max(0, 50 - b.reserves) * 1.3 + Math.max(0, m.inflation - anchorInflation(state) - 2) * 5 + (junk ? 15 : 0) + (treasury < -10 ? 10 : 0)
      + (signal(state, 'war') > 0 ? 10 : 0) - (b.controls ? 25 : 0) - (b.flags.tobin ? 10 : 0) - (b.flags.swap ? 10 : 0)) * (b.regime === 'board' ? 0.7 : 1);
  } else if (b.regime === 'float') target = Math.max(0, m.inflation - 6) * 3 + (junk ? 10 : 0) - (b.controls ? 15 : 0) - (b.flags.tobin ? 5 : 0);
  b.pressure = clamp(b.pressure + (Math.max(0, target) - b.pressure) * 0.25);
  if (b.controls) apply(state, { effects: { economy: -0.1 }, reactions: { business: -0.1 } }, source('controls'));
  // 貨幣同盟不能貶值也不能降息，不景氣時只能硬撐。
  if (b.regime === 'union' && economy < 40) apply(state, { effects: { economy: -0.15 }, reactions: { labor: -0.1 } }, source('union-slump'));

  // 存底用光：匯率守不住，被迫放棄。
  if ((b.regime === 'peg' || b.regime === 'board') && b.reserves <= 0) devalue(state, news, true);

  // 獨立性慢慢回到法律定的水準；央行法修正與入憲讓水準更高。
  const norm = 60 + (b.flags.charter ? 15 : 0) + (b.flags.target ? 5 : 0) + (b.flags.constitution ? 10 : 0);
  if (b.pressed === 0) b.independence = clamp(b.independence + (norm - b.independence) * 0.02);
  if (b.flags.constitution) b.independence = Math.max(b.independence, 50);

  // 央行定下個月的利率。
  if (b.pressed > 0) b.pressed -= 1;
  if (b.hike > 0) b.hike -= 1;
  m.rate = rateWish(state);

  // 惡性通膨：每月重傷經濟、穩定與信任，評等掉到 D。
  if (m.inflation >= b.hyperLine) {
    b.hyper += 1;
    apply(state, { effects: { economy: -1.5, stability: -1.2, trust: -1 }, reactions: { middle: -1.5, labor: -1.5, rural: -1, public: -1 } }, source('hyper'));
    if (b.hyper >= 3) m.rating = 'D';
  } else if (m.inflation < b.hyperLine * 0.7) b.hyper = 0;

  // 總裁任期到了。
  const termEnds = b.governor !== null && month >= b.governor.until;
  if (termEnds) { b.governor = null; note(news, 'vacant'); }

  // 事件：惡性通膨、任期屆滿、投機攻擊、強權大幅升息、擠兌、民間改用外幣、總裁公開批評、央行盈餘；
  // 聯動：秘書室施壓總裁、戰時印鈔還是發公債（戰爭）、強權凍結外匯存底（外交）、在野黨打物價（政黨）。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'bank', id, ...(place ? { place } : {}) });
  const pegged = b.regime === 'peg' || b.regime === 'board';
  const d = state.ext?.diplomacy;
  if (b.hyper === 1 || (b.hyper > 1 && b.hyper % 4 === 0)) event('hyper');
  else if (termEnds) event('term');
  else if (pegged && b.pressure >= 55 && b.reserves < 40 && month - b.attacked >= 6 && roll(state) < 0.4) { b.attacked = month; event('attack'); }
  else if (b.regime !== 'union' && roll(state) < 0.01) event('shock', b.anchor ?? 'ocean');
  else if ((m.inflation >= 10 || month - b.devalued <= 3) && roll(state) < (b.flags.deposit || b.flags.supervise ? 0.02 : 0.05)) event('bankrun');
  else if (b.regime === 'float' && m.inflation >= 8 && roll(state) < 0.04) event('dollarize');
  else if (b.independence >= 60 && b.governor && (b.printed > 0 || b.pressed > 0) && roll(state) < 0.06) event('critic');
  else if (b.reserves >= 65 && b.regime !== 'union' && roll(state) < 0.02) event('dividend');
  else if (on(state, 'office') && b.governor && b.independence >= 45 && b.governor.stance > 0 && roll(state) < 0.03) event('officecall');
  else if (on(state, 'war') && state.ext!.war!.war && ownMoney(b) && roll(state) < 0.06) event('warbonds');
  else if (on(state, 'diplomacy') && d && d.sanctions.length > 0 && b.reserves >= 20 && b.regime !== 'union' && roll(state) < 0.05) event('freeze', d.sanctions[0]);
  else if (on(state, 'rivalry') && m.inflation >= 6 && roll(state) < 0.06) event('prices');
}

// ---- 事件 ----

const withNews = (fn: (s: GameState, news: News[]) => void) => (s: GameState) => { const news: News[] = []; fn(s, news); s.politics!.bulletins.push(...news); };
const appoint = (s: GameState, stance: number) => { bankOf(s).governor = { stance, until: s.month + TERM }; };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'hyper':
      return [
        { id: 'reform', outcome: { effects: { trust: -6, economy: -4, stability: 2 }, reactions: { middle: -3 } }, run: (s) => {
          const b = bankOf(s);
          setInflation(s, 8);
          b.pipeline = 0;
          b.printed = 0;
          b.hyper = 0;
          b.independence = Math.max(b.independence, 70);
        } },
        { id: 'board', capital: 2, outcome: { effects: { trust: -3, economy: -3 } }, run: withNews((s, n) => {
          const b = bankOf(s);
          setInflation(s, 10);
          b.pipeline = 0;
          b.hyper = 0;
          b.reserves = clamp(Math.max(b.reserves, 45) - 10);
          setRegime(s, 'board', n);
        }) },
        { id: 'print', outcome: { effects: { treasury: 4, stability: -3 } }, run: (s) => { bankOf(s).pipeline += 6; } },
      ];
    case 'term':
      return [
        { id: 'hawk', outcome: { reactions: { business: 1, middle: 1 } }, run: (s) => { appoint(s, 2); bankOf(s).independence = clamp(bankOf(s).independence + 5); } },
        { id: 'center', outcome: { effects: { checks: 1 } }, run: (s) => appoint(s, 0) },
        { id: 'dove', outcome: { reactions: { labor: 1, business: -1 } }, run: (s) => { appoint(s, -2); bankOf(s).independence = clamp(bankOf(s).independence - 5); } },
      ];
    case 'attack':
      return [
        { id: 'defend', outcome: { effects: { economy: -2 }, reactions: { business: -2, middle: -2 } }, run: withNews((s, n) => {
          const b = bankOf(s);
          if (b.reserves < 20) { b.reserves = 0; devalue(s, n, true); return; }
          b.reserves = clamp(b.reserves - 20);
          b.pressure = clamp(b.pressure - 40);
          b.hike = 4;
          market(s).rate = 'raise';
        }) },
        { id: 'devalue', outcome: { effects: { stability: -2 } }, run: withNews((s, n) => devalue(s, n, false)) },
        { id: 'controls', outcome: { effects: { liberty: -1, checks: -1 }, reactions: { business: -3 } }, run: (s) => {
          const b = bankOf(s);
          b.controls = true;
          b.pressure = clamp(b.pressure - 30);
        } },
      ];
    case 'shock':
      return [
        { id: 'follow', outcome: { effects: { economy: -2 }, reactions: { middle: -1, business: -1 } }, run: (s) => { const b = bankOf(s); b.hike = 4; b.pressure = clamp(b.pressure - 10); market(s).rate = 'raise'; } },
        { id: 'ignore', outcome: { effects: { trust: -1 } }, run: (s) => { const b = bankOf(s); b.pressure = clamp(b.pressure + 25); b.pipeline += 2; b.reserves = clamp(b.reserves - 8); } },
      ];
    case 'bankrun':
      return [
        { id: 'guarantee', outcome: { effects: { treasury: -4, stability: 2 } } },
        { id: 'bailin', outcome: { effects: { stability: -2 }, reactions: { middle: -3 } } },
        { id: 'fail', outcome: { effects: { economy: -3, stability: -3 }, reactions: { business: -3, middle: -2 } } },
      ];
    case 'dollarize':
      return [
        { id: 'allow', outcome: { effects: { economy: 1 }, reactions: { business: 1 } }, run: (s) => { const b = bankOf(s); b.pipeline = Math.max(0, b.pipeline - 2); b.independence = clamp(b.independence - 5); setInflation(s, market(s).inflation - 1); } },
        { id: 'ban', outcome: { effects: { liberty: -2 }, reactions: { business: -2 } }, run: (s) => { bankOf(s).pressure = clamp(bankOf(s).pressure + 10); } },
      ];
    case 'critic':
      return [
        { id: 'listen', outcome: { effects: { trust: 1, checks: 1 } }, run: (s) => { const b = bankOf(s); b.pressed = 0; b.independence = clamp(b.independence + 4); } },
        { id: 'attack', outcome: { effects: { checks: -2 }, reactions: { business: -1 } }, run: (s) => { bankOf(s).independence = clamp(bankOf(s).independence - 8); } },
      ];
    case 'dividend':
      return [
        { id: 'take', outcome: { effects: { treasury: 4 } }, run: (s) => { const b = bankOf(s); b.reserves = clamp(b.reserves - 10); b.independence = clamp(b.independence - 4); } },
        { id: 'leave', outcome: { effects: { checks: 1 } } },
      ];
    case 'officecall':
      return [
        { id: 'lean', outcome: { effects: { checks: -1 } }, run: (s) => {
          const b = bankOf(s);
          b.independence = clamp(b.independence - 10);
          b.pressed = Math.max(b.pressed, 2);
          const o = s.ext?.office;
          if (o) o.flattery = clamp(o.flattery + 6);
          const m = market(s);
          m.rating = RATINGS[Math.min(RATINGS.length - 1, RATINGS.indexOf(m.rating) + 1)];
        } },
        { id: 'stop', outcome: { effects: { checks: 1 } }, run: (s) => { const o = s.ext?.office; if (o) o.flattery = clamp(o.flattery - 4); } },
      ];
    case 'warbonds':
      return [
        { id: 'bonds', outcome: { effects: { treasury: 4 }, reactions: { middle: -1 } } },
        { id: 'print', outcome: { effects: { treasury: 6 } }, run: (s) => { const b = bankOf(s); b.pipeline += 5; b.printed += 6; } },
      ];
    case 'freeze': {
      const power = event.place as PowerId | undefined;
      return [
        { id: 'negotiate', capital: 2, outcome: { effects: { trust: -1 } }, run: (s) => { bankOf(s).reserves = clamp(bankOf(s).reserves - 8); if (power && POWERS.includes(power)) shiftRelation(s, power, 5); } },
        { id: 'retaliate', outcome: { effects: { treasury: 3 }, reactions: { public: 1 } }, run: (s) => { bankOf(s).reserves = clamp(bankOf(s).reserves - 20); if (power && POWERS.includes(power)) shiftRelation(s, power, -8); } },
        { id: 'absorb', outcome: { effects: { economy: -1 } }, run: (s) => { const b = bankOf(s); b.reserves = clamp(b.reserves - 25); b.pressure = clamp(b.pressure + 10); } },
      ];
    }
    case 'prices':
      return [
        { id: 'blame', outcome: { effects: { checks: -1 } }, run: (s) => { bankOf(s).independence = clamp(bankOf(s).independence - 6); } },
        { id: 'freeze', outcome: { effects: { economy: -1 }, reactions: { business: -2, labor: 1 } }, run: (s) => { setInflation(s, market(s).inflation - 1.5); const r = s.ext?.rivalry; if (r) r.own.economy = clamp((r.own.economy ?? 0) + 3, -50, 50); } },
        { id: 'subsidy', outcome: { effects: { treasury: -3 }, reactions: { labor: 1, middle: 1 } }, run: (s) => { const r = s.ext?.rivalry; if (r) r.own.economy = clamp((r.own.economy ?? 0) + 2, -50, 50); } },
      ];
    default:
      return [];
  }
}

// ---- 面板 ----

export type BankBlock = 'unavailable' | 'done' | 'capital' | 'limit' | 'cooldown' | 'terms' | 'reserves' | 'relation';
/** 每件事不能做的原因；可以做就是 null。option 是任命的立場或要改成的匯率制度。 */
export function bankBlock(state: GameState, action: BankAction, option?: string): BankBlock | null {
  const b = state.ext?.bank;
  if (!b || !state.dlc?.includes('bank') || state.outcome || !state.politics) return 'unavailable';
  if (b.used.includes(action)) return 'done';
  if (b.used.length >= BANK_MOVES) return 'done';
  const capital = state.politics.capital;
  switch (action) {
    case 'appoint': {
      const stance = STANCES[option as StanceId];
      if (stance === undefined || b.governor?.stance === stance) return 'limit';
      const cost = b.governor ? BANK_ACTIONS.appoint.fire + (b.flags.charter ? 1 : 0) : BANK_ACTIONS.appoint.capital;
      return capital < cost ? 'capital' : null;
    }
    case 'press':
      if (!ownMoney(b)) return 'limit';
      if (imfTerms(state)) return 'terms';
      return capital < (b.independence >= 40 ? BANK_ACTIONS.press.strong : BANK_ACTIONS.press.capital) ? 'capital' : null;
    case 'print':
      if (!ownMoney(b)) return 'limit';
      if (imfTerms(state) || b.flags.discipline) return 'terms';
      return capital < BANK_ACTIONS.print.capital ? 'capital' : null;
    case 'regime': {
      if (!REGIMES.includes(option as ExchangeRegime)) return 'limit';
      const need = regimeNeed(state, option as ExchangeRegime);
      if (need === 'same') return 'limit';
      if (state.month - b.changed < REGIME_COOLDOWN) return 'cooldown';
      if (need) return need;
      return capital < BANK_ACTIONS.regime.capital ? 'capital' : null;
    }
    case 'controls':
      return b.regime === 'union' ? 'limit' : null;
    case 'defend':
      if (b.regime !== 'peg' && b.regime !== 'board') return 'limit';
      if (b.pressure < 20 || b.reserves < BANK_ACTIONS.defend.reserves) return 'limit';
      return capital < BANK_ACTIONS.defend.capital ? 'capital' : null;
    default:
      return 'unavailable';
  }
}

/** 改匯率制度還要等幾個月。 */
export const regimeWait = (state: GameState) => Math.max(0, bankOf(state).changed + REGIME_COOLDOWN - state.month);

/** 玩家在央行面板上做一件事，立刻生效，回傳新的狀態。 */
export function bankAct(previous: GameState, action: BankAction, option?: string): GameState {
  if (bankBlock(previous, action, option)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const b = bankOf(state);
  const politics = state.politics!;
  const news: News[] = [];
  b.used.push(action);
  if (action === 'appoint') {
    const stance = STANCES[option as StanceId];
    if (b.governor) {
      // 開除現任總裁：市場覺得央行被政府拿走了。
      politics.capital -= BANK_ACTIONS.appoint.fire + (b.flags.charter ? 1 : 0);
      b.independence = clamp(b.independence - (b.flags.charter ? 25 : 15));
      const m = politics.market;
      m.rating = RATINGS[Math.min(RATINGS.length - 1, RATINGS.indexOf(m.rating) + 1)];
      apply(state, { effects: { checks: -2, trust: -1 }, reactions: { business: -1 } }, source('fire'));
    } else politics.capital -= BANK_ACTIONS.appoint.capital;
    b.independence = clamp(b.independence + stance * 2.5);
    appoint(state, stance);
  }
  if (action === 'press') {
    const strong = b.independence >= 40;
    politics.capital -= strong ? BANK_ACTIONS.press.strong : BANK_ACTIONS.press.capital;
    b.independence = clamp(b.independence - (strong ? 12 : 4));
    b.pressed = BANK_ACTIONS.press.months;
    politics.market.rate = 'cut';
    const o = state.ext?.office;
    if (o && on(state, 'office')) o.flattery = clamp(o.flattery + 5);
    apply(state, { effects: { checks: -1 } }, source('press'));
  }
  if (action === 'print') {
    politics.capital -= BANK_ACTIONS.print.capital;
    b.pipeline += 4 + b.printed / 6;
    b.printed += BANK_ACTIONS.print.treasury;
    b.independence = clamp(b.independence - 3);
    // 戰時印鈔比較容易被接受。
    apply(state, { effects: { treasury: BANK_ACTIONS.print.treasury, trust: signal(state, 'war') > 0 ? -0.5 : -2 }, reactions: { middle: -0.5 } }, source('print'));
  }
  if (action === 'regime') {
    politics.capital -= BANK_ACTIONS.regime.capital;
    setRegime(state, option as ExchangeRegime, news);
  }
  if (action === 'controls') {
    b.controls = !b.controls;
    if (b.controls) { b.pressure = clamp(b.pressure - 15); apply(state, { effects: { liberty: -1 }, reactions: { business: -2 } }, source('controls-on')); } else apply(state, { reactions: { business: 1 } }, source('controls-off'));
  }
  if (action === 'defend') {
    politics.capital -= BANK_ACTIONS.defend.capital;
    b.reserves = clamp(b.reserves - BANK_ACTIONS.defend.reserves);
    b.pressure = clamp(b.pressure - BANK_ACTIONS.defend.pressure);
  }
  politics.bulletins.push(...news);
  return state;
}

/** 物價失控的風險：還沒反映的印鈔加上已經偏高的物價，0 到 100。 */
export const inflationRisk = (state: GameState) => clamp(bankOf(state).pipeline * 6 + Math.max(0, market(state).inflation - 3) * 4);

export const BANK_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ reserves: bankOf(state).reserves, inflationRisk: inflationRisk(state) }),
};
