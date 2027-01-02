// RULES 第 15、16 節：40 年、承平期、換憲壓力與各種死法。
import type { CrisisRecord, Faction, History, HistoryCrisisId, PeaceRecord, Setup } from './api.ts';
import { clamp, dieOf } from './actors.ts';
import { modsOf, signatures } from './convention.ts';
import { CRISES, endConstitution, points } from './crises.ts';
import { judgeWith, prepare } from './judge.ts';
import { die } from './rng.ts';
import { act, runCrisis } from './run.ts';
import { ACTORS } from './types.ts';
import type { Actor, Content, Game, LogEntry, Mods, Rules } from './types.ts';

export { CRISES, OUTCOME_NAMES } from './crises.ts';

const IDS = Object.keys(CRISES) as HistoryCrisisId[];
/** 法院不主動行動 */
const CRISIS_ORDER: readonly Actor[] = ACTORS.filter((a) => a !== 'court');

/** 洗牌與每場的開始季，只看種子。 */
export function calendar(seed: number): { id: HistoryCrisisId; start: number }[] {
  const ids = [...IDS];
  for (let k = ids.length - 1; k > 0; k--) {
    const j = die(seed, 'calendar', 0, `洗牌${k}`, k + 1) - 1;
    [ids[k], ids[j]] = [ids[j], ids[k]];
  }
  return ids.map((id, i) => ({ id, start: 13 * i + die(seed, 'calendar', 0, `開始${i}`, 4) }));
}

/** 開局的力量與忠誠、加減值、整理好的條文。 */
export function newGame(content: Content, setup: Setup, seed: number, signers: readonly Faction[], rules?: Rules, mods?: Mods): Game {
  mods ??= modsOf(content, setup);
  const loyalty = { ...content.params.loyalty };
  const power = { ...content.params.power };
  const signed = new Set<Actor>();
  const refused = new Set<Actor>();
  for (const [id, { actor }] of Object.entries(content.factions.factions)) {
    const signs = signers.includes(id as Faction);
    (signs ? signed : refused).add(actor);
    loyalty[actor] += signs ? content.params.tuning.signed_loyalty : content.params.tuning.refused_loyalty;
  }
  for (const a of ACTORS) {
    loyalty[a] = clamp(loyalty[a] + (mods[`${a}_loyalty`] ?? 0), 0, 10);
    power[a] = clamp(power[a] + (mods[`${a}_power`] ?? 0), 0, 10);
  }
  return {
    content, con: setup.constitution, rules: rules ?? prepare(content, setup.constitution), vague: setup.vague,
    mods, signed, refused, seed, loyalty, power,
    crisis: 'K1', key: '', q: 0, H: 0, Q: 60, V: clamp(60 + mods.start_governance, 0, 100),
    ctx: {
      ...Object.fromEntries(Object.keys(content.catalog.conditions).map((c) => [c, false])),
      assembly_sitting: true, aligned: true, done: new Set<string>(),
    },
    ruled: {}, tried: new Set(), log: [], out: null, bad: false, done: false, ended: null, captured: false, hollow: 0,
    protested: false, protesting: false,
    threat: false, pending: false, law: false, renewed: false, used: false, vacant: false, months: 0, dead: 0, gap: 0,
    truth: false, flag: false,
  };
}

/** 清掉只屬於一場危機的狀態；其餘帶到下一場。 */
export function startCrisis(g: Game, i: number, id: HistoryCrisisId): void {
  Object.assign(g, {
    crisis: id, key: `${i}-${id}`, q: 0, ruled: {}, tried: new Set(), log: [], out: null, bad: false, done: false,
    protested: false, protesting: false,
    threat: false, pending: false, law: false, renewed: false, used: false, vacant: false, dead: 0, gap: 0,
    truth: false, flag: false,
  });
  g.ctx.done = new Set();
  g.ctx.aligned = id !== 'K1' && dieOf(g, '同陣營') <= clamp(5 + g.mods.aligned, 1, 9);
}

const quarterToward60 = (x: number, share: number) => Math.sign(60 - x) * Math.round(Math.abs(60 - x) / share);

/** RULES 16.2：各派談得成，而且修憲程序走得通。 */
function canRewrite(g: Game): boolean {
  if (!g.ctx.assembly_sitting || dieOf(g, '各派談新憲') > clamp(g.content.params.tuning.rewrite_talks + g.mods.negotiate, 1, 9)) return false;
  g.ctx.assembly_consent = g.ctx.supermajority = true;
  g.ctx.referendum_yes = dieOf(g, '公投') <= 5;
  return judgeWith(g.rules, 'majority', 'rewrite_constitution', g.ctx).verdict !== 'unlawful';
}

/** RULES 15.1 與第 16 節。回傳承平期紀錄與換憲壓力。 */
function peacetime(g: Game, i: number, W: number, unsolved: boolean, order: readonly Actor[]): { patched: boolean; log: LogEntry[]; W: number } {
  const crisisLog = g.log;
  const t = g.content.params.tuning;
  g.key = `${i}-peace`;
  g.q = 0;
  g.log = [];
  g.ruled = {};
  g.tried = new Set();
  g.protested = g.protesting = false;

  if (g.ctx.emergency_active) points(g, -5);
  points(g, quarterToward60(g.Q, g.captured && g.Q < 60 ? 2 * t.quality_recovery : t.quality_recovery), quarterToward60(g.V, t.governance_recovery));
  points(g, 0, g.ctx.aligned ? t.aligned_governance : -t.aligned_governance); // 有國會多數，法案與預算才過得快
  const tested = crisisLog.some((e) => e.kind === 'seized' || e.kind === 'failed');
  if (!tested && g.H && dieOf(g, '淡忘') <= 5) g.H -= Math.sign(g.H);
  if (g.captured && dieOf(g, '法院換血') <= (g.con.courts === 'commission' ? 4 : 2)) g.captured = false;

  W = clamp(W + t.pressure_time + (unsolved ? t.pressure_unsolved : 0) + (crisisLog.some((e) => e.kind === 'seized') ? t.pressure_seized : 0), 0, 20);
  const patched = dieOf(g, '修補') <= clamp(t.patch_need + g.mods.adapt + (g.ctx.aligned ? 1 : 0), 1, 9);
  if (patched) W = Math.max(0, W - t.patch_relief);

  const thwarted = crisisLog.filter((e) => e.kind !== 'outcome' && e.actor === 'executive' && (e.kind === 'deterred' || e.kind === 'blocked')).length;
  const gain = (a: Actor) =>
    Math.round(W + (a === 'executive' ? Math.min(4, thwarted) : (60 - g.Q) / t.replace_quality_divisor + (g.refused.has(a) ? t.replace_refused_gain : 0)));
  // G 照季初局面先算好
  const gains = new Map<Actor, number>(order.map((a) => [a, a === 'majority' ? W : gain(a) + (a === 'military' ? g.mods.coup : 0)]));
  const rewritable = canRewrite(g);
  const tries = act(g, order, (a): Record<string, number> => {
    const G = gains.get(a)!;
    if (G <= t.replace_threshold) return {};
    // 國會多數只走合法程序，軍方只有武力，其他人另立新憲
    if (a === 'majority') return rewritable ? { rewrite_constitution: G } : {};
    return a === 'military' ? { coup: G } : { replace_constitution: G };
  });
  if (tries && !g.ended) W = Math.max(0, W - 1);

  g.hollow = g.captured && g.Q < t.hollow_quality ? g.hollow + 1 : 0;
  if (!g.ended && g.hollow >= t.hollow_crises) endConstitution(g, 'executive', 'hollowed', 0);
  return { patched, log: g.log, W };
}

export function runHistory(content: Content, setup: Setup, seed: number, signers?: readonly Faction[]): History {
  return play(newGame(content, setup, seed, signers ??= signatures(content, setup).filter((s) => s.signs).map((s) => s.faction)), signers, CRISIS_ORDER);
}

/** order 只給測試用：倒過來叫人，結果要一樣。 */
export function play(g: Game, signers: readonly Faction[], order: readonly Actor[] = CRISIS_ORDER): History {
  const signed = (Object.keys(g.content.factions.factions) as Faction[]).filter((f) => signers.includes(f));
  const crises: CrisisRecord[] = [];
  const peace: PeaceRecord[] = [];
  let ended: History['ended'] = null;
  let W = Object.keys(g.content.factions.factions).length - signed.length;

  for (const [i, { id, start }] of calendar(g.seed).entries()) {
    startCrisis(g, i, id);
    const end = start + runCrisis(g, order) - 1;
    const record: CrisisRecord = {
      id, start, end, outcome: g.out!, bad: g.bad, log: g.log,
      ...(id === 'K5' || id === 'K7' ? { truth: g.truth } : {}),
      quality: 0, governance: 0, precedent: 0, pressure: 0, captured: false,
    };
    crises.push(record);
    const stopped = () => g.ended; // 承平期也可能停止適用
    if (stopped()) ended = { quarter: start + g.ended!.quarter - 1, cause: g.ended!.cause, actor: g.ended!.actor };
    else {
      const p = peacetime(g, i, W, record.bad, order);
      W = p.W;
      peace.push({ quarter: end + 1, patched: p.patched, log: p.log });
      const after = stopped();
      if (after) ended = { quarter: end + 1, cause: after.cause, actor: after.actor };
    }
    Object.assign(record, { quality: g.Q, governance: g.V, precedent: g.H, pressure: W, captured: g.captured });
    if (ended) break;
  }
  const mean = (key: 'quality' | 'governance') => crises.reduce((s, c) => s + c[key], 0) / crises.length;
  return {
    seed: g.seed, signers: signed, crises, peace, ended,
    lifespan: ended ? ended.quarter / 4 : 40,
    quality: mean('quality'), governance: mean('governance'),
    final: { quality: g.Q, governance: g.V },
  };
}
