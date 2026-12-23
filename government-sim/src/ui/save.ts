import { AXES, CONFIG, GROUPS, ISSUE_IDS, PARTIES, PLATFORM_LIMIT, RIVAL_IDS, STATS, TACTIC_IDS } from '../engine';
import type { GameState, MonthReport } from '../engine';

export type Phase = 'report' | 'choose';
export interface Save { state: GameState; report: MonthReport | null; phase: Phase }

const APP = 'government-sim';
// kio0420.github.io 的所有網站共用 localStorage，key 要帶網站名稱。
const KEY = 'kioo.government-sim.save';

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const listOf = (v: unknown, ok: (x: unknown) => boolean) => Array.isArray(v) && v.every(ok);
const isLean = (v: unknown) => isDict(v) && AXES.every((a) => isNum(v[a]));
const isNumbers = (v: unknown) => v === undefined || (isDict(v) && Object.values(v).every(isNum));
const isOutcome = (v: unknown) => isDict(v) && isNumbers(v.effects) && isNumbers(v.reactions) && isNumbers(v.eventWeight)
  && (v.forMonths === undefined || isNum(v.forMonths));

function isCampaign(v: unknown): boolean {
  if (!isDict(v)) return false;
  const { platform } = v;
  const isTactic = (id: unknown) => TACTIC_IDS.some((x) => x === id);
  return isNum(v.funds) && listOf(v.hand, isTactic) && listOf(v.rivals, (id) => RIVAL_IDS.some((x) => x === id))
    && listOf(v.played, (x) => isDict(x) && isTactic(x.id) && isNum(x.all) && (x.district === undefined || isStr(x.district)))
    && isDict(platform) && ISSUE_IDS.every((id) => Number.isInteger(platform[id]) && Math.abs(platform[id] as number) <= PLATFORM_LIMIT);
}

function isState(v: unknown, known: ReadonlySet<string>): v is GameState {
  if (!isDict(v)) return false;
  const { groups, parties, stats } = v;
  const knownIds = (x: unknown) => listOf(x, (id) => isStr(id) && known.has(id));
  return v.version === CONFIG.saveVersion && isNum(v.seed) && isNum(v.rng)
    && isNum(v.month) && Number.isInteger(v.month) && v.month >= 1
    && isDict(groups) && GROUPS.every((g) => {
      const x = groups[g];
      return isDict(x) && isNum(x.share) && isNum(x.support) && isLean(x.lean);
    })
    && isDict(parties) && PARTIES.every((p) => {
      const x = parties[p];
      return isDict(x) && isNum(x.seats) && isNum(x.approval) && isLean(x.lean);
    })
    && isDict(stats) && STATS.every((s) => isNum(stats[s]))
    && listOf(v.scheduled, (x) => isDict(x) && isNum(x.due) && isStr(x.source) && isOutcome(x.then)
      && (x.else === undefined || isOutcome(x.else)) && (x.if === undefined || isDict(x.if)))
    && listOf(v.eventModifiers, (x) => isDict(x) && isStr(x.tag) && isNum(x.multiplier) && isNum(x.until))
    && knownIds(v.passedLaws) && knownIds(v.proposals) && isDict(v.cooldown) && Object.values(v.cooldown).every(isNum)
    && isNum(v.lastElection) && (v.electionMonth === null || isNum(v.electionMonth)) && isNum(v.electionPenalty)
    && (v.outcome === null || v.outcome === 'defeat' || v.outcome === 'bankrupt' || v.outcome === 'complete')
    && listOf(v.history, (x) => isDict(x) && isNum(x.month) && listOf(x.picks, isStr) && isNum(x.support))
    && listOf(v.stops, isStr) && (v.electionMonth === null ? v.campaign === null : isCampaign(v.campaign))
    && (v.debtMonths === undefined || isNum(v.debtMonths)) && (v.cheated === undefined || typeof v.cheated === 'boolean');
}

function isElection(v: unknown): boolean {
  if (!isDict(v) || typeof v.won !== 'boolean') return false;
  const { seats } = v;
  return [v.support, v.swing, v.penalty, v.rally, v.tactics, v.platform, v.rival, v.share].every(isNum) && isDict(seats) && PARTIES.every((p) => isNum(seats[p]))
    && isDict(v.districts) && Object.values(v.districts).every(isNum);
}

function isReport(v: unknown): v is MonthReport {
  return isDict(v) && isNum(v.month)
    && listOf(v.votes, (x) => isDict(x) && isStr(x.policyId) && isNum(x.votes) && isNum(x.threshold) && typeof x.passed === 'boolean')
    && listOf(v.changes, (x) => isDict(x) && (x.kind === 'support' || x.kind === 'stat') && isStr(x.key) && isNum(x.delta) && isStr(x.source))
    && (v.election === undefined || isElection(v.election));
}

export function serialize(save: Save): string {
  return JSON.stringify({ app: APP, ...save });
}

/** 讀不懂、版本不符或內容不完整的存檔一律回傳 null。knownIds 是目前題庫的政策 id。 */
export function parseSave(text: string, knownIds: ReadonlySet<string>): Save | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (!isDict(v) || v.app !== APP || !isState(v.state, knownIds)) return null;
  const { state, phase } = v;
  if (phase === 'choose' && state.proposals.length >= CONFIG.picksPerMonth) {
    return { state, report: isReport(v.report) ? v.report : null, phase };
  }
  return phase === 'report' && isReport(v.report) ? { state, report: v.report, phase } : null;
}

/** 瀏覽器不允許儲存時（例如無痕模式）回傳 false，遊戲仍可繼續。 */
export function storeSave(save: Save): boolean {
  try { localStorage.setItem(KEY, serialize(save)); return true; } catch { return false; }
}
export function loadSave(knownIds: ReadonlySet<string>): Save | null {
  try { return parseSave(localStorage.getItem(KEY) ?? '', knownIds); } catch { return null; }
}
