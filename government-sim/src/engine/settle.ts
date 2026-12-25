import { dealCampaign, promiseCost } from './campaign';
import { recordVotes } from './court';
import { CONFIG } from './config';
import { holdElection, isCampaign } from './election';
import { averageSupport } from './game';
import { afterEnacted, extraVotes, losesConfidence, loyalArmy, prepareNextMonth, random, withMinister } from './politics';
import { enactLaw, lawBurden, orderOutcome, removeLaw, restraint, standingEffects } from './laws';
import { collapseOdds, livelihoodReactions, mixedSignals } from './livelihood';
import { judgeScenario } from './scenarios';
import { runDlc } from './dlc/core';
import { historyMonthly } from './history';
import { electionDelay } from './dlc/war';
import { conditionHolds, schedulePolicy } from './schedule';
import { billLine, charterOf, totalSeats } from './parliament';
import { armySupport, reactionOf } from './people';
import { systemOf } from './systems';
import { AXES, groupEntries, groupsIn, STATS } from './types';
import type { Change, GameState, GroupId, GroupState, Incident, MonthReport, News, Outcome, Policy, Stats, VoteResult } from './types';
import { alignment, vote } from './vote';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 群體對一項政策的實際反應：卡片數值加上法案與改革的立場加成。 */
export function policyReaction(policy: Policy, group: GroupId, state: GroupState): number {
  const base = reactionOf(policy.reactions, group);
  if (policy.tier === 'measure') return base;
  const { minLean, aligned, opposed } = CONFIG.groupStance;
  const side = alignment(policy, state.lean, minLean);
  return base + (side === 1 ? aligned : side === -1 ? opposed : 0);
}

function checkPicks(state: GameState, picks: Policy[]): void {
  if (state.outcome) throw new Error('這一局已經結束');
  if (state.politics && state.politics.events.length > 0) throw new Error('還有突發事件沒有處理');
  if (isCampaign(state) && picks.some((p) => p.tier !== 'measure')) throw new Error('競選期只能推行政措施');
  if (picks.length > CONFIG.picksPerMonth) {
    throw new Error(`每月最多選 ${CONFIG.picksPerMonth} 項，收到 ${picks.length} 項`);
  }
  if (new Set(picks.map((p) => p.id)).size !== picks.length) throw new Error('同一個月不能重複選同一項政策');
  const repeated = picks.find((p) => state.passedLaws.includes(p.id));
  if (repeated) throw new Error(`「${repeated.title}」已經通過，不能再選`);
  const outside = picks.find((p) => state.proposals.length > 0 && !state.proposals.includes(p.id));
  if (outside) throw new Error(`「${outside.title}」不在本月提案裡`);
}

/**
 * 國會通過以後，制度開關還可能擋下或拖慢一張法案。回傳 'veto' 代表不生效，數字代表擱置幾個月，null 代表照常。
 * - 協和式民主：人口夠多又不滿的群體，可以否決對它不利的重大改革。
 * - 公投：重大改革要人民複決。
 * - 兩院制：險過的法案被上院擱置。
 */
function charterCheck(state: GameState, policy: Policy, result: VoteResult, news: News[]): 'veto' | number | null {
  if (policy.tier === 'measure') return null;
  const charter = charterOf(state);
  if (policy.tier === 'reform' && systemOf(state) === 'consensus') {
    const { share, support } = CONFIG.charter.veto;
    const blocker = groupEntries(state.groups).find(([g, x]) => x.share >= share && x.support < support && policyReaction(policy, g, x) < 0);
    if (blocker) {
      news.push({ type: 'bulletin', id: 'consensus-veto', name: `${blocker[0]}|${policy.id}` });
      return 'veto';
    }
  }
  if (policy.tier === 'reform' && charter.direct) {
    const { pass, reaction } = CONFIG.charter.referendum;
    const yes = groupEntries(state.groups).reduce((sum, [g, x]) => sum + x.share * clamp(x.support + policyReaction(policy, g, x) * reaction, 0, 100), 0) / 100;
    news.push({ type: 'bulletin', id: yes >= pass ? 'referendum-passed' : 'referendum-failed', name: `${Math.round(yes)}|${policy.id}` });
    if (yes < pass) return 'veto';
  }
  if (charter.chambers === 2 && result.votes - result.threshold < totalSeats(state.parties) * CONFIG.charter.upper.margin) {
    news.push({ type: 'bulletin', id: 'upper-delay', name: policy.id });
    return CONFIG.charter.upper.delay;
  }
  return null;
}

/** 每個數值留下影響最大的這麼多個來源 */
const INFLUENCES = 14;

function recordInfluence(state: GameState, changes: Change[]): void {
  const all = (state.influence ??= Object.fromEntries(STATS.map((s) => [s, {}])) as Record<keyof Stats, Record<string, number>>);
  for (const c of changes) if (c.kind === 'stat') all[c.key as keyof Stats][c.source] = (all[c.key as keyof Stats][c.source] ?? 0) + c.delta;
  for (const s of STATS) {
    all[s] = Object.fromEntries(Object.entries(all[s]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, INFLUENCES)
      .map(([source, n]) => [source, Math.round(n * 100) / 100]));
  }
}

/** 結算一個月。不修改傳入的狀態。incidents 是可能抽到的突發事件。 */
export function settleMonth(previous: GameState, picks: Policy[], incidents: Incident[] = []): { state: GameState; report: MonthReport } {
  checkPicks(previous, picks);
  const state = structuredClone(previous);
  const { month, groups, stats } = state;
  const changes: Change[] = state.politics?.changes ?? [];
  const news: News[] = state.politics?.bulletins ?? [];

  const addSupport = (key: GroupId, delta: number, source: string) => {
    if (delta === 0 || !groups[key]) return;
    groups[key]!.support += delta;
    changes.push({ kind: 'support', key, delta, source });
  };
  const addStat = (key: keyof Stats, delta: number, source: string) => {
    if (delta === 0) return;
    stats[key] += delta;
    changes.push({ kind: 'stat', key, delta, source });
  };
  const clampAll = () => {
    for (const [, x] of groupEntries(groups)) x.support = clamp(x.support, 0, 100);
    for (const s of STATS) stats[s] = clamp(stats[s], s === 'treasury' ? -Infinity : 0, 100);
  };

  // 1. 熱度消退
  if (month >= CONFIG.decay.fromMonth) {
    for (const [g, x] of groupEntries(groups)) addSupport(g, (CONFIG.decay.neutral - x.support) * CONFIG.decay.rate, 'decay');
  }

  // 民生投票：只在政治模式。人民看的是最近幾個月的日子，不是卡片。
  if (state.politics && month >= CONFIG.decay.fromMonth) {
    for (const [g, n] of Object.entries(livelihoodReactions(previous)) as [GroupId, number][]) addSupport(g, n, 'livelihood');
  }

  // 國家數值回落，與熱度消退同時開始
  if (month >= CONFIG.decay.fromMonth) {
    for (const key of ['economy', 'stability', 'checks'] as const) {
      const { neutral, rate } = CONFIG.drift[key];
      addStat(key, (neutral - stats[key]) * rate, 'drift');
    }
  }

  // 施行中的法律：先算這個月的持續影響，再執行本月排定的調整與廢止。
  if (state.politics) {
    const { laws, orders } = state.politics;
    for (const [s, n] of Object.entries(standingEffects(state)) as [keyof Stats, number][]) addStat(s, n, 'standing-laws');
    for (const [s, n] of Object.entries(lawBurden(state)) as [keyof Stats, number][]) addStat(s, n, 'law-burden');
    for (const [id, order] of Object.entries(orders)) {
      const { effects, reactions } = orderOutcome(laws[id], order, month);
      for (const s of STATS) addStat(s, effects?.[s] ?? 0, `order-${id}`);
      for (const g of groupsIn(groups)) addSupport(g, reactionOf(reactions, g), `order-${id}`);
      if (order === 'repeal') {
        removeLaw(state, id);
        state.cooldown[id] = month + CONFIG.laws.returnMonths;
      } else Object.assign(laws[id], { level: order, changed: month });
      news.push({ type: 'law', policy: id, order });
    }
    state.politics.orders = {};
    state.politics.capital = Math.min(CONFIG.capital.max, state.politics.capital + restraint(picks.length));
    clampAll();
  }

  // 2. 國會表決
  const votes: VoteResult[] = [];
  /** 兩院制時被上院擱置的法案 → 擱置幾個月 */
  const held: Record<string, number> = {};
  const enacted = picks.filter((policy) => {
    const line = policy.tier === 'measure' ? 0 : billLine(state.parties, policy.tier);
    const decree = state.politics?.deals[policy.id]?.includes('decree');
    const result = decree
      ? { policyId: policy.id, votes: line, threshold: line, passed: true }
      : vote(policy, state.parties, extraVotes(state, policy));
    if (result && result.passed && !decree && state.politics) {
      const block = charterCheck(previous, policy, result, news);
      if (block === 'veto') result.passed = false;
      else if (block) held[policy.id] = block;
    }
    if (result) votes.push(result);
    return result?.passed ?? true;
  });

  // 3、4. 群體反應與傾向移動。五項一起結算：立場一律用月初的傾向判斷，與選卡順序無關。
  for (const [g, x] of groupEntries(groups)) {
    const start = previous.groups[g]!;
    for (const policy of enacted) {
      const reaction = policyReaction(policy, g, start);
      addSupport(g, reaction, policy.id);
      const factor = reaction <= CONFIG.backlash.maxReaction ? CONFIG.backlash.factor : 1;
      for (const axis of AXES) x.lean[axis] += policy.lean[axis] * factor;
    }
    for (const axis of AXES) x.lean[axis] = clamp(x.lean[axis], -CONFIG.leanLimit, CONFIG.leanLimit);
  }
  const mixed = state.politics ? mixedSignals(enacted) : 0;
  for (const g of groupsIn(groups)) addSupport(g, mixed, 'mixed-signals');
  clampAll();

  // 5. 國家數值：本月生效的政策與到期的延遲後果。信任的變化留到第 7 步。
  for (const policy of enacted) {
    const start = month + (held[policy.id] ?? 0);
    state.scheduled.push(...schedulePolicy(withMinister(state, policy), start));
    if (policy.tier !== 'measure') {
      state.passedLaws.push(policy.id);
      if (state.politics) state.politics.laws[policy.id] = enactLaw(withMinister(state, policy), start);
    }
  }
  const due = state.scheduled.filter((s) => s.due === month);
  state.scheduled = state.scheduled.filter((s) => s.due > month);
  const trustChanges: { delta: number; source: string }[] = [];
  const apply = (outcome: Outcome, source: string) => {
    for (const s of STATS) {
      const delta = outcome.effects?.[s] ?? 0;
      if (s === 'trust') trustChanges.push({ delta, source });
      else addStat(s, delta, source);
    }
    for (const g of groupsIn(groups)) addSupport(g, reactionOf(outcome.reactions, g), source);
    for (const [tag, multiplier] of Object.entries(outcome.eventWeight ?? {})) {
      state.eventModifiers.push({ tag, multiplier, until: month + (outcome.forMonths ?? 1) - 1, source });
    }
  };
  for (const item of due) if (!item.if) apply(item.then, item.source);
  clampAll();
  // 有條件的後果最後判斷，而且都看同一份數值，結果才不受排程順序影響。
  const snapshot = { ...stats };
  for (const item of due) {
    if (!item.if) continue;
    const outcome = conditionHolds(item.if, snapshot) ? item.then : item.else;
    if (outcome) apply(outcome, item.source);
  }

  if (state.politics) {
    for (const v of votes) if (!v.passed && state.politics.overrides.includes(v.policyId)) trustChanges.push({ delta: CONFIG.court.overrideFail.trust, source: 'override-failed' });
    recordVotes(state, votes, enacted);
    afterEnacted(state, enacted, news);
    runDlc(state, { enacted, votes, picks, news });
    historyMonthly(state);
  }

  // 6. 稅收（用月初的經濟）與赤字
  addStat('treasury', previous.stats.economy / CONFIG.taxDivisor, 'tax');
  if (month >= CONFIG.decay.fromMonth) addStat('treasury', -CONFIG.upkeep, 'upkeep');
  if (stats.treasury < 0) addStat('economy', CONFIG.deficitEconomyPenalty, 'deficit');
  clampAll();

  // 7. 信任
  addStat('trust', (averageSupport(groups) - stats.trust) * CONFIG.trustRate, 'public-opinion');
  for (const t of trustChanges) addStat('trust', t.delta, t.source);
  clampAll();

  state.debtMonths = stats.treasury < CONFIG.bankruptcy.limit ? (state.debtMonths ?? 0) + 1 : 0;
  state.eventModifiers = state.eventModifiers.filter((m) => m.until > month);
  state.history.push({
    month, picks: picks.map((p) => p.id), support: averageSupport(groups), stats: { ...stats },
    rejected: votes.filter((v) => !v.passed).map((v) => v.policyId), decisions: state.politics?.decisions ?? [], news,
  });
  if (state.politics) state.politics.decisions = [];
  const report: MonthReport = { month, votes, changes, ...(state.politics ? { news } : {}) };

  // 8. 破產、選舉與任期
  const { coup, revolution } = CONFIG.collapse;
  const odds = collapseOdds(state);
  // 秘書室 DLC 的彈劾可能已經在本月結束這一局。
  if (state.outcome) { /* 已經下台 */ } else if (state.politics && !loyalArmy(state) && stats.stability < coup.stability && armySupport(groups) < coup.army) state.outcome = 'coup';
  else if (state.politics && stats.trust < revolution.trust && stats.stability < revolution.stability) state.outcome = 'revolution';
  else if (odds.coup > 0 && random(state) < odds.coup) state.outcome = 'coup';
  else if (odds.revolution > 0 && random(state) < odds.revolution) state.outcome = 'revolution';
  else if (state.debtMonths >= CONFIG.bankruptcy.months) state.outcome = 'bankrupt';
  else if (month >= CONFIG.goalMonths) state.outcome = 'complete';
  else if (month === state.electionMonth) {
    const promised = promiseCost(state);
    report.election = holdElection(state);
    state.history[state.history.length - 1].election = { won: report.election.won, share: report.election.share };
    if (report.election.won) addStat('treasury', -promised, 'promise');
  }

  if (judgeScenario(state, month)) news.push({ type: 'goal', done: state.scenario!.done === true });
  if (state.politics && !state.outcome) prepareNextMonth(state, incidents, news);
  state.month = month + 1;
  state.proposals = [];
  if (!state.outcome && losesConfidence(state)) {
    state.electionMonth = state.month + CONFIG.election.campaignMonths - 1;
    news.push({ type: 'no-confidence' });
  }
  // 任期最後兩個月自動進入競選期；執政圓滿的那次不必再選。
  const termEnd = state.lastElection + CONFIG.termMonths + electionDelay(state);
  if (!state.outcome && !isCampaign(state) && termEnd < CONFIG.goalMonths
    && state.month > termEnd - CONFIG.election.campaignMonths) {
    state.electionMonth = termEnd;
  }
  if (isCampaign(state)) dealCampaign(state);
  if (state.politics) {
    recordInfluence(state, changes);
    state.politics.changes = [];
    state.politics.bulletins = [];
  }
  return { state, report };
}
