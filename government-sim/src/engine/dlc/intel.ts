import { CONFIG } from '../config';
import { averageSupport } from '../game';
import { collapseOdds } from '../livelihood';
import { apply, MINISTERS } from '../politics';
import { hostile, shiftRelation } from '../world';
import type { DlcEvent, GameState, IntelChief, IntelFlag, IntelOp, IntelState, News, Policy } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';
import { startWar } from './war';

/**
 * DLC 6 情報及調查局：讓你看得更清楚，但報告不一定對，首長也不一定忠誠。
 * 用得越多、監督越少，它就越可能變成你控制不了的權力。
 */

export const INTEL_OPS: IntelOp[] = ['counter', 'foreign', 'forecast', 'graft', 'domestic', 'opposition'];
/** 每個行動加多少曝光風險 */
const EXPOSE: Record<IntelOp, number> = { counter: 3, foreign: 4, forecast: 2, graft: 5, domestic: 15, opposition: 25 };
export const OVERSIGHT_LEVELS = 4;
export const OVERSIGHT = { capital: 2, gap: 6 };
export const REPLACE_CHIEF = { capital: 2 };

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const roll = (state: GameState) => dlcRandom(state, 'intel');
export const intelOf = (state: GameState): IntelState => state.ext!.intel!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'intel', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-intel-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'office' | 'war') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);

const SURNAMES = '金車韓閔崔孫'.split('');
const GIVEN = ['載德', '耀宗', '承恩', '靖遠', '世勳', '仲衡'];
function chiefOf(state: GameState): IntelChief {
  const pick = <T>(list: T[]) => list[Math.floor(roll(state) * list.length)];
  return { name: pick(SURNAMES) + pick(GIVEN), ability: Math.round(40 + roll(state) * 50), loyalty: Math.round(45 + roll(state) * 45), ambition: Math.round(15 + roll(state) * 55), since: state.month };
}

function create(state: GameState): void {
  state.ext!.intel = {
    capacity: 40, accuracy: 65, exposure: 10, autonomy: 20, oversight: 1, chief: chiefOf(state), politicized: 0, files: 10, dirt: 0,
    used: [], sight: 0, watch: 0, forecast: -1, bugged: 0, brief: null, flags: {}, tuned: -OVERSIGHT.gap, regime: state.politics!.regime,
  };
}

/** 每月可以做幾項行動：監督到國會委員會以上時，每項都要花更多時間。 */
export const intelMoves = (i: IntelState) => (i.oversight >= 2 ? 1 : 2);
/** 情報透明度：看得多清楚。能力乘準確度，境外情蒐期間大幅提高。 */
export const transparency = (state: GameState) => {
  const i = intelOf(state);
  return clamp((i.capacity * i.accuracy) / 100 * 0.5 + (i.sight >= state.month ? 30 : 0));
};

export type IntelBlock = 'used' | 'moves' | 'oversight' | 'unavailable';
export function intelBlock(state: GameState, op: IntelOp): IntelBlock | null {
  const i = state.ext?.intel;
  if (!i || !state.dlc?.includes('intel') || state.outcome || !state.politics) return 'unavailable';
  if (i.used.includes(op)) return 'used';
  if (i.used.length >= intelMoves(i)) return 'moves';
  // 法院令狀之下，國內監控幾乎做不了；國會委員會之下，不能調查在野黨。
  if ((op === 'domestic' && i.oversight >= 3) || (op === 'opposition' && i.oversight >= 2)) return 'oversight';
  return null;
}

/** 情報行動。成功率看能力；每項都加曝光風險。 */
export function intelAct(previous: GameState, op: IntelOp): GameState {
  if (intelBlock(previous, op)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const i = intelOf(state);
  const politics = state.politics!;
  const news: News[] = [];
  const success = roll(state) < 0.35 + i.capacity / 160;
  i.used.push(op);
  i.exposure = clamp(i.exposure + EXPOSE[op] * (i.flags.secret ? 0.7 : 1));
  switch (op) {
    case 'counter':
      // 抓到外國介入選舉的人；外交強化開著時，抓到的間諜會變成外交事件。
      if (politics.world.meddle < 0) politics.world.meddle = Math.min(0, politics.world.meddle + (success ? 2 : 1));
      if (success && on(state, 'diplomacy') && hostile(state).length > 0) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'expel', place: hostile(state)[0] });
      note(news, success ? 'counter-hit' : 'counter-miss');
      break;
    case 'foreign':
      i.sight = state.month + 3;
      note(news, 'foreign');
      break;
    case 'forecast':
      i.forecast = state.month;
      break;
    case 'graft': {
      const worst = [...MINISTERS].sort((a, b) => politics.cabinet[a].integrity - politics.cabinet[b].integrity)[0];
      if (success && politics.cabinet[worst].integrity < 55) politics.probes.push({ minister: worst, source: source('graft'), due: state.month + CONFIG.cabinet.probeMonths });
      note(news, success && politics.cabinet[worst].integrity < 55 ? 'graft-hit' : 'graft-miss');
      break;
    }
    case 'domestic':
      i.watch = state.month + 3;
      if (politics.unrest.length > 0) politics.unrest.shift();
      apply(state, { effects: { liberty: -2, checks: -1 } }, source('domestic'));
      break;
    case 'opposition':
      i.dirt = clamp(i.dirt + (success ? 30 : 10));
      // 被發現是本遊戲最重的醜聞之一：幾個月後可能爆出來。
      if (roll(state) < 0.3 + i.exposure / 200 - i.chief.loyalty / 400) i.bugged = state.month + 2 + Math.floor(roll(state) * 6);
      break;
  }
  politics.bulletins.push(...news);
  return state;
}

/** 調整監督等級。每半年一次；放寬省政治資本，收緊要花。 */
export function oversightBlock(state: GameState, delta: 1 | -1): 'limit' | 'wait' | 'capital' | 'unavailable' | null {
  const i = state.ext?.intel;
  if (!i || !state.dlc?.includes('intel') || state.outcome) return 'unavailable';
  if (i.oversight + delta < 0 || i.oversight + delta >= OVERSIGHT_LEVELS) return 'limit';
  if (state.month - i.tuned < OVERSIGHT.gap) return 'wait';
  return state.politics!.capital < OVERSIGHT.capital ? 'capital' : null;
}
export function setOversight(previous: GameState, delta: 1 | -1): GameState {
  if (oversightBlock(previous, delta)) throw new Error('現在不能調整監督');
  const state = structuredClone(previous);
  const i = intelOf(state);
  i.oversight += delta;
  i.tuned = state.month;
  state.politics!.capital -= OVERSIGHT.capital;
  apply(state, { effects: delta > 0 ? { checks: 2, trust: 1 } : { checks: -2 } }, source(delta > 0 ? 'tighten' : 'loosen'));
  return state;
}

/** 撤換情報首長：掌握的檔案越多，越可能拒絕交出來。 */
export function replaceBlock(state: GameState): 'capital' | 'unavailable' | null {
  if (!state.ext?.intel || !state.dlc?.includes('intel') || state.outcome) return 'unavailable';
  return state.politics!.capital < REPLACE_CHIEF.capital ? 'capital' : null;
}
export function replaceChief(previous: GameState): GameState {
  if (replaceBlock(previous)) throw new Error('現在不能撤換情報首長');
  const state = structuredClone(previous);
  const i = intelOf(state);
  state.politics!.capital -= REPLACE_CHIEF.capital;
  if (i.files > 40 && roll(state) < i.files / 120) state.politics!.events.push({ kind: 'dlc', dlc: 'intel', id: 'files', place: i.chief.name });
  i.chief = chiefOf(state);
  i.files = 10;
  i.autonomy = clamp(i.autonomy - 15);
  return state;
}

/** 改寫不喜歡的報告：短期內說法比較好聽，之後的報告越來越不準。 */
export function rewriteBlock(state: GameState): 'done' | 'unavailable' | null {
  const i = state.ext?.intel;
  if (!i || !state.dlc?.includes('intel') || state.outcome || !i.brief) return 'unavailable';
  return i.brief.month < 0 ? 'done' : null;
}
export function rewriteBrief(previous: GameState): GameState {
  if (rewriteBlock(previous)) throw new Error('這份報告已經改過了');
  const state = structuredClone(previous);
  const i = intelOf(state);
  i.politicized += 1;
  i.brief = { ...i.brief!, month: -i.brief!.month - 1 };
  apply(state, { effects: { trust: 1 } }, source('rewrite'));
  return state;
}

function eligible(state: GameState, policy: Policy): boolean {
  const i = intelOf(state);
  const act = policy.act ?? {};
  if (act.intelFlag && i.flags[act.intelFlag]) return false;
  if (act.oversight !== undefined && act.oversight === i.oversight) return false;
  return true;
}

function enact(state: GameState, policy: Policy): void {
  const i = intelOf(state);
  const act = policy.act ?? {};
  i.capacity = clamp(i.capacity + (act.intelCapacity ?? 0));
  i.accuracy = clamp(i.accuracy + (act.accuracy ?? 0));
  i.exposure = clamp(i.exposure + (act.intelExposure ?? 0));
  i.autonomy = clamp(i.autonomy + (act.autonomy ?? 0));
  i.politicized = Math.max(0, i.politicized + (act.politicized ?? 0));
  i.files = clamp(i.files + (act.files ?? 0));
  i.dirt = clamp(i.dirt + (act.dirt ?? 0));
  if (act.oversight !== undefined) i.oversight = Math.max(0, Math.min(OVERSIGHT_LEVELS - 1, act.oversight));
  if (act.intelFlag) i.flags[act.intelFlag] = policy.id;
  if (act.newChief) { i.chief = chiefOf(state); i.files = 10; }
  if (act.loyalty) i.chief.loyalty = clamp(i.chief.loyalty + act.loyalty);
  if (act.ambition) i.chief.ambition = clamp(i.chief.ambition + act.ambition);
}

function monthly(state: GameState, { news }: DlcMonth): void {
  const i = intelOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(i.flags) as [IntelFlag, string][]) if (!politics.laws[id]) delete i.flags[flag];
  i.used = [];

  // 能力朝預算與人才決定的水準移動；擴編要錢。
  const goal = 35 + (i.flags.expand ? 20 : 0) + (i.flags.informants ? 8 : 0) + (i.flags.digital ? 10 : 0) + i.chief.ability * 0.2;
  i.capacity = clamp(i.capacity + (goal - i.capacity) * 0.05);
  if (i.flags.expand) apply(state, { effects: { treasury: -0.3 } }, source('budget'));
  // 準確度：改寫報告與秘書室的揣摩上意會拉低它；專業化與紅隊評估拉高。
  const truth = 68 + i.chief.ability / 10 - i.politicized * 6 - signal(state, 'flattery') / 4 + (i.flags.pro ? 8 : 0) + (i.flags.split ? 6 : 0) + (i.flags.redteam ? 6 : 0);
  i.accuracy = clamp(i.accuracy + (clamp(truth) - i.accuracy) * 0.08);
  i.politicized = Math.max(0, i.politicized - (i.flags.redteam ? 0.15 : 0.05));
  // 曝光風險每月消退，監督越強消退越快；自由越高，越容易被媒體挖到。
  i.exposure = clamp(i.exposure - (2 + i.oversight * 0.5) + (i.flags.digital ? 0.5 : 0));
  // 自主程度：制衡低、沒有監督、首長任期長時會升高。
  const tenure = month - i.chief.since;
  const drift = tenure / 36 + (state.stats.checks < 40 ? 0.4 : 0) + [0.8, 0.3, -0.3, -0.8][i.oversight] - (i.flags.term ? 0.4 : 0) - (i.flags.hearing ? 0.3 : 0);
  i.autonomy = clamp(i.autonomy + drift);
  i.files = clamp(i.files + 0.8 + (i.flags.digital ? 0.5 : 0) - (i.flags.declassify ? 1 : 0));
  // 首長的野心：任期越長、政府越弱，越想自己做主。
  i.chief.ambition = clamp(i.chief.ambition + (tenure > 24 ? 0.3 : 0) + (state.stats.trust < 35 ? 0.3 : -0.1));
  i.chief.loyalty = clamp(i.chief.loyalty + (state.stats.trust - 50) / 200);
  i.dirt = clamp(i.dirt - 0.5);
  if (i.flags.antiinfil && politics.world.meddle < 0) politics.world.meddle = Math.min(0, politics.world.meddle + 0.3);

  // 每月簡報：數字依準確度偏離真實值。
  const error = (100 - i.accuracy) / 100;
  const odds = collapseOdds(state).coup;
  i.brief = {
    month,
    support: averageSupport(state.groups) + (roll(state) * 2 - 1) * error * 8,
    coup: Math.max(0, odds * (1 + (roll(state) * 2 - 1) * error * 1.5)),
    threat: clamp(hostile(state).length * 25 + (roll(state) * 2 - 1) * error * 30),
  };

  // 調查在野黨被發現。
  if (i.bugged > 0 && month >= i.bugged) {
    i.bugged = 0;
    if (!pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'bugged' })) i.exposure = clamp(i.exposure + 30);
    return;
  }
  // 情報 × 戰爭：評估失靈，邊境很緊張時遭到突襲。
  const w = state.ext?.war;
  if (on(state, 'war') && w && !w.war && w.tension >= 60 && i.accuracy < 50 && roll(state) < 0.03) {
    pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'concept' });
    return;
  }
  if (on(state, 'war') && w?.war && w.war.rung >= 3 && i.capacity >= 55 && roll(state) < 0.05) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'ultra' });
  // 情報 × 軍備：國內監控期間，軍方忠誠低時查到政變密謀。
  else if (on(state, 'arms') && i.watch >= month && signal(state, 'loyalty') < 45 && roll(state) < 0.25) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'plot' });
  // 情報 × 秘書室：誰替總統開槍。
  else if (on(state, 'office') && i.chief.ambition > 55 && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'shooter' });
  // 情報 × 外交：監聽盟國元首外洩。
  else if (on(state, 'diplomacy') && i.exposure > 45 && roll(state) < 0.03) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'tapping' });
  else if (i.autonomy > 70 && roll(state) < 0.06) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'deepstate' });
  else if (i.exposure > 50 && roll(state) < i.exposure / 400 * (i.flags.whistle ? 1.5 : 1)) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'whistle' });
  else if (roll(state) < (100 - i.accuracy) / 1500) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'blunder' });
  else if (i.capacity < 45 && roll(state) < 0.012) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'double' });
  // 從威權回到民主時，舊檔案要不要公開。
  else if (politics.regime === 'democracy' && i.regime === 'authoritarian' && i.files > 20) pushDlcEvent(state, { kind: 'dlc', dlc: 'intel', id: 'archives' });
  i.regime = politics.regime;
  if (i.exposure > 80) note(news, 'exposed');
}

const chiefCoup = (state: GameState) => {
  const i = intelOf(state);
  return i.chief.ambition > 70 && state.stats.trust < 35 ? 1.5 : 1;
};

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'whistle':
      return [
        { id: 'protect', outcome: { effects: { trust: -2, checks: 3 } }, run: (s) => { const i = intelOf(s); i.exposure = clamp(i.exposure - 25); i.autonomy = clamp(i.autonomy - 8); } },
        { id: 'prosecute', outcome: { effects: { liberty: -3, trust: -3 } }, run: (s) => { intelOf(s).exposure = clamp(intelOf(s).exposure - 10); } },
        { id: 'deny', outcome: { effects: { trust: -1 } }, run: (s) => { intelOf(s).exposure = clamp(intelOf(s).exposure + 10); } },
      ];
    case 'blunder':
      return [
        { id: 'apologize', outcome: { effects: { trust: -2 } }, run: (s) => { for (const id of hostile(s)) shiftRelation(s, id, 2); } },
        { id: 'blame', outcome: { effects: { stability: -1 } }, run: (s) => { intelOf(s).chief.loyalty = clamp(intelOf(s).chief.loyalty - 10); } },
        { id: 'deny', outcome: { effects: { trust: -1 } }, run: (s) => { for (const id of hostile(s)) shiftRelation(s, id, -5); } },
      ];
    case 'files':
      return [
        { id: 'raid', outcome: { effects: { liberty: -2, stability: -2 } }, run: (s) => { intelOf(s).autonomy = clamp(intelOf(s).autonomy - 10); } },
        { id: 'deal', capital: 2, outcome: { effects: { checks: -2 } } },
        { id: 'expose', outcome: { effects: { trust: -4, checks: 3 } }, run: (s) => { intelOf(s).files = 0; } },
      ];
    case 'double':
      return [
        { id: 'turn', outcome: {}, run: (s) => { const i = intelOf(s); i.capacity = clamp(i.capacity + 5); i.exposure = clamp(i.exposure + 5); } },
        { id: 'arrest', outcome: { effects: { trust: 1 } }, run: (s) => { intelOf(s).capacity = clamp(intelOf(s).capacity - 5); } },
      ];
    case 'deepstate':
      return [
        { id: 'purge', capital: 3, outcome: { effects: { stability: -3 } }, run: (s) => { const i = intelOf(s); i.autonomy = clamp(i.autonomy - 30); i.capacity = clamp(i.capacity - 10); } },
        { id: 'oversee', outcome: { effects: { checks: 3 } }, run: (s) => { const i = intelOf(s); i.oversight = Math.min(OVERSIGHT_LEVELS - 1, i.oversight + 1); i.autonomy = clamp(i.autonomy - 15); } },
        { id: 'accept', outcome: { effects: { checks: -3, liberty: -3 } }, run: (s) => { intelOf(s).chief.ambition = clamp(intelOf(s).chief.ambition + 10); } },
      ];
    case 'bugged':
      return [
        { id: 'confess', outcome: { effects: { trust: -8, checks: 4 } }, run: (s) => { const i = intelOf(s); i.dirt = 0; i.exposure = clamp(i.exposure - 20); } },
        { id: 'cover', outcome: { effects: { trust: -4, checks: -3 } }, run: (s) => { const i = intelOf(s); i.exposure = clamp(i.exposure + 25); if (s.ext?.office) s.ext.office.exposure = clamp(s.ext.office.exposure + 15); } },
        { id: 'scapegoat', outcome: { effects: { trust: -5 } }, run: (s) => { const i = intelOf(s); i.chief = chiefOf(s); i.files = 10; i.dirt = 0; } },
      ];
    case 'expel':
      return [
        { id: 'mass', outcome: { effects: { trust: 2 } }, run: (s) => {
          if (event.place) shiftRelation(s, event.place as 'north', -10);
          const d = s.ext?.diplomacy;
          if (d) d.prestige = clamp(d.prestige + 3);
          intelOf(s).capacity = clamp(intelOf(s).capacity - 3);
        } },
        { id: 'quiet', outcome: {}, run: (s) => { intelOf(s).capacity = clamp(intelOf(s).capacity + 3); } },
      ];
    case 'tapping':
      return [
        { id: 'apologize', outcome: { effects: { trust: -2 } }, run: (s) => { const d = s.ext?.diplomacy; if (d) d.prestige = clamp(d.prestige - 3); intelOf(s).exposure = clamp(intelOf(s).exposure - 15); } },
        { id: 'deny', outcome: {}, run: (s) => { const d = s.ext?.diplomacy; if (d) d.prestige = clamp(d.prestige - 8); } },
      ];
    case 'concept':
      return [
        { id: 'inquiry', outcome: { effects: { trust: -4, checks: 3 } }, run: (s) => { surprise(s); const i = intelOf(s); i.chief = chiefOf(s); i.files = 10; i.politicized = 0; } },
        { id: 'deflect', outcome: { effects: { trust: -7 } }, run: (s) => { surprise(s); } },
      ];
    case 'ultra':
      return [
        { id: 'use', outcome: {}, run: (s) => { const war = s.ext?.war?.war; if (war) war.front = clamp(war.front + 8, -100, 100); intelOf(s).capacity = clamp(intelOf(s).capacity - 12); } },
        { id: 'protect', outcome: {}, run: (s) => { intelOf(s).sight = s.month + 6; } },
      ];
    case 'plot':
      return [
        { id: 'arrest', outcome: { effects: { stability: -3, liberty: -2 } }, run: (s) => { const a = s.ext?.arms; if (a) { a.loyalty = clamp(a.loyalty + 10); a.readiness = clamp(a.readiness - 8); } } },
        { id: 'warn', outcome: { effects: { treasury: -3 } }, run: (s) => { const a = s.ext?.arms; if (a) a.loyalty = clamp(a.loyalty + 6); } },
      ];
    case 'shooter':
      return [
        { id: 'office', outcome: { effects: { checks: -2 } }, run: (s) => { const i = intelOf(s); i.chief.loyalty = clamp(i.chief.loyalty - 15); i.chief.ambition = clamp(i.chief.ambition + 5); } },
        { id: 'intel', outcome: { effects: { checks: -1 } }, run: (s) => { const o = s.ext?.office; if (o) o.bypass = clamp(o.bypass - 10); intelOf(s).autonomy = clamp(intelOf(s).autonomy + 8); } },
        { id: 'both', capital: 2, outcome: {}, run: (s) => { const i = intelOf(s); i.chief.ambition = clamp(i.chief.ambition - 10); } },
      ];
    case 'archives':
      return [
        { id: 'open', outcome: { effects: { trust: 4, stability: -3 }, reactions: { public: -2 } }, run: (s) => { const i = intelOf(s); i.files = 0; i.autonomy = clamp(i.autonomy - 15); } },
        { id: 'seal', outcome: { effects: { checks: -2, trust: -2 } } },
      ];
    default:
      return [];
  }
}

/** 評估失靈：敵軍突襲，直接進入有限衝突，我方先吃虧。 */
function surprise(state: GameState): void {
  const w = state.ext?.war;
  if (!w || w.war) return;
  const news: News[] = [];
  startWar(state, 'status', 3, news);
  w.war!.front = -15;
  state.politics!.bulletins.push(...news);
}

/** 國內監控期間提早發現政變密謀；野心大的首長在政府弱時可能支持政變。 */
export const intelCoupFactor = (state: GameState) => {
  const i = state.ext?.intel;
  if (!i || !state.dlc?.includes('intel')) return 1;
  return (i.watch >= state.month ? 0.6 : 1) * chiefCoup(state);
};
/** 黑資料在選戰裡的用處（百分點）。開了政黨對決時，改由黨務的「丟出黑資料」使用。 */
export const dirtBonus = (state: GameState) => (state.ext?.intel && state.dlc?.includes('intel') && !state.dlc.includes('rivalry') ? state.ext.intel.dirt / 40 : 0);
/** 政策預估：這個月看得到提案的隱藏效果。 */
export const forecasting = (state: GameState) => {
  const i = state.ext?.intel;
  return Boolean(i && state.dlc?.includes('intel') && i.forecast === state.month);
};

export const INTEL_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ transparency: transparency(state), dirt: intelOf(state).dirt }),
};
