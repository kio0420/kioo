// 回合引擎（docs/MODEL.md 第 1、5、7 節）。純函式：相同種子與決策，永遠得到相同結果。
// 每回合順序：玩家決策 → 程序推進 → 事件 → 建設 → 運量與財務 → 民意 → 選舉。
import { demand, rampFactor } from './demand.ts';
import { acquisitionTerms, formTerms, phaseQuarters, phaseSpend, selfLiquidation, stationAlone } from './finance.ts';

import { chance, normal, phi, uniform } from './rng.ts';
import type { CandidateDef, Content, Decision, ElectionResult, EventDef, Form, GroupKind, Phase, Project, State, ZoneDef } from './types.ts';

const ACTIVE: readonly Phase[] = ['plan', 'eia', 'approve', 'acquire', 'build', 'trial'];
const NEXT: Partial<Record<Phase, Phase>> = { plan: 'eia', eia: 'approve', approve: 'acquire', acquire: 'build', build: 'trial', trial: 'open' };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function quarterLabel(content: Content, turn: number): string {
  const q0 = content.scenario.start.year * 4 + content.scenario.start.quarter - 1 + (turn - 1);
  return `${Math.floor(q0 / 4)}Q${(q0 % 4) + 1}`;
}

export const isElection = (content: Content, turn: number) =>
  turn >= content.scenario.first_election && (turn - content.scenario.first_election) % content.scenario.election_every === 0;

export function newGame(content: Content, seed: string): State {
  const sc = content.scenario;
  const support: Record<string, number> = {};
  for (const z of sc.zones) support[z.id] = 50;
  for (const v of sc.voters) support[v.id] = 50;
  return {
    turn: 0,
    seed,
    budget: content.params.budget0,
    trust: content.params.trust0,
    background: 50,
    support,
    stance: Object.fromEntries(sc.groups.map((g) => [g.id, g.stance])),
    expect: Object.fromEntries(sc.zones.map((z) => [z.id, z.expect])),
    projects: sc.candidates.map((c) => ({
      station: c.station, phase: 'idea', phase_left: 0, announced_turn: null, open_turn: null,
      true_demand: 0, reported_demand: 0, reported_cost: 0, reported_sl: 0, spent: 0, k: null,
      risks: { settlement: 0, lawsuit: 0 }, consulted_twice: false, promise: null, promise_done: false, vetoes: 0, delays: 0,
      land_paid: false, paused_turn: null, env_done: false, seen: [], returned: false, overridden: false, form: null, bot: null, build_q: 0,
    })),
    shuttles: [],
    queue: [],
    pending: [],
    elections: [],
    successor_changes: 0,
    other_spent: 0,
    priority: null,
    log: [],
  };
}

/** 地區和車站的相關度：同縣且 20 分鐘內 = 1，同縣 = 0.5，其他 = 0（第 7.1 節）。 */
export function relevance(zone: ZoneDef, station: string, content: Content): number {
  // 劇本 B：沿線的區 = 1，同一都會的其他區 = 0.3（假設）
  if (content.scenario.kind === 'metro') return zone.access[station] !== undefined ? 1 : 0.3;
  const s = content.scenario.stations.find((x) => x.id === station);
  if (!s || zone.county !== s.county) return 0;
  const t = zone.access[station];
  return t !== undefined && t <= 20 ? 1 : 0.5;
}

const candidateOf = (content: Content, station: string): CandidateDef => {
  const c = content.scenario.candidates.find((x) => x.station === station);
  if (!c) throw new Error(`不是候選站：${station}`);
  return c;
};
/** 名稱後面的「站」：劇本 B 的候選是整條線，不加。 */
export const su = (content: Content) => (content.scenario.kind === 'metro' ? '' : '站');
const nameOf = (content: Content, station: string) => content.scenario.stations.find((s) => s.id === station)?.name ?? station;
const countyOf = (content: Content, station: string) => content.scenario.stations.find((s) => s.id === station)?.county ?? '';

/** 一回合內累積的變化，回合結束（民意階段）才一起套用。 */
interface Deltas { zone: Record<string, number>; trust: number; stance: Record<string, number>; budget: number }

function groupIds(content: Content, kind: GroupKind, county?: string): string[] {
  return content.scenario.groups.filter((g) => g.kind === kind && (county === undefined || g.county === undefined || g.county === county)).map((g) => g.id);
}

const STANCE_ON_ANNOUNCE: Record<GroupKind, number> = { mayor: 30, rep: 20, landowner: 30, expropriated: -10, env: -5, finance: -10, commuter: -5 };
const STANCE_ON_VETO: Record<GroupKind, number> = { mayor: -70, rep: -40, landowner: -60, expropriated: 10, env: 5, finance: 30, commuter: 15 };

function shiftStances(d: Deltas, content: Content, county: string, table: Record<GroupKind, number>) {
  for (const g of content.scenario.groups) {
    if (g.kind === 'mayor' && g.county !== county) continue;
    d.stance[g.id] = (d.stance[g.id] ?? 0) + table[g.kind];
  }
}

function pulse(d: Deltas, content: Content, station: string, amount: number) {
  for (const z of content.scenario.zones) {
    const r = relevance(z, station, content);
    if (r) d.zone[z.id] = (d.zone[z.id] ?? 0) + amount * r;
  }
}

function log(s: State, text: string) { s.log.push({ turn: s.turn, text }); }

/** 顧問報告：真實期望乘上樂觀偏誤（第 4 節）。 */
function commission(s: State, content: Content, pr: Project) {
  const p = content.params;
  const c = candidateOf(content, pr.station);
  const alone = stationAlone(content, pr.station);
  const mayor = groupIds(content, 'mayor', countyOf(content, pr.station))[0];
  const press = mayor !== undefined && s.stance[mayor] > 50 ? p.bias_press : 0;
  const bias = Math.max(0, p.bias_base + press + normal(s.seed, s.turn, `bias:${pr.station}`) * p.bias_noise);
  pr.true_demand = alone.entries;
  pr.reported_demand = alone.entries * (1 + bias);
  pr.reported_cost = c.true_cost * (1 - p.under_cost);
  pr.reported_sl = selfLiquidation(c, alone.new_riders, bias, pr.reported_cost, p).reported_sl;
}

function applyDecision(s: State, content: Content, dec: Decision, d: Deltas): string | null {
  const p = content.params;
  if (dec.kind === 'shuttle') {
    if (content.scenario.kind === 'metro') return '這個劇本沒有接駁';
    if (s.shuttles.includes(dec.county)) return '這個縣已經有接駁';
    s.shuttles.push(dec.county);
    d.budget -= p.shuttle_setup;
    s.other_spent += p.shuttle_setup;
    log(s, `開辦${dec.county}往既有高鐵站的快捷接駁，2 季後通車`);
    s.queue.push({ turn: s.turn + 2, kind: 'shuttle_open', county: dec.county });
    return null;
  }
  const pr = s.projects.find((x) => x.station === dec.station);
  if (!pr) return `沒有這個候選站：${dec.station}`;
  const county = countyOf(content, pr.station);
  const name = nameOf(content, pr.station);
  switch (dec.kind) {
    case 'announce': {
      if (pr.phase !== 'idea' && pr.phase !== 'cancelled') return `${name}${su(content)}已經在進行`;
      const first = pr.announced_turn === null;
      pr.phase = 'plan';
      pr.phase_left = p.dur_plan;
      pr.announced_turn = s.turn;
      shiftStances(d, content, county, STANCE_ON_ANNOUNCE);
      // 立場先生效，報告的政治壓力看宣布後的首長立場
      for (const [g, v] of Object.entries(d.stance)) s.stance[g] = clamp(s.stance[g] + v, -100, 100);
      d.stance = {};
      commission(s, content, pr);
      if (first) pulse(d, content, pr.station, p.pulse_announce);
      else { d.trust -= p.reannounce_trust; log(s, `${name}${su(content)}否決後又宣布，信任 −${p.reannounce_trust}`); }
      log(s, `宣布設${name}${su(content)}。顧問報告：成熟後每日 ${Math.round(pr.reported_demand)} 人進站、站體 ${pr.reported_cost.toFixed(2)} 億、自償率 ${(pr.reported_sl * 100).toFixed(0)}%`);
      return null;
    }
    case 'veto': {
      if (!['idea', 'plan', 'eia', 'approve'].includes(pr.phase)) return `${name}${su(content)}已經開始徵收或施工，不能否決`;
      if (pr.announced_turn !== null && pr.phase !== 'idea') d.trust -= p.reannounce_trust;
      pr.phase = 'cancelled';
      pr.vetoes += 1;
      for (const z of content.scenario.zones) {
        if (z.county !== county) continue;
        d.zone[z.id] = (d.zone[z.id] ?? 0) - p.veto * s.expect[z.id];
        s.expect[z.id] *= p.expect_decay; // 反覆否決不會一直扣一樣多
      }
      shiftStances(d, content, county, STANCE_ON_VETO);
      log(s, `宣布不設${name}${su(content)}`);
      return null;
    }
    case 'consult': {
      if (!(pr.phase === 'plan' || pr.returned) || pr.consulted_twice) return '只能在規劃階段或被退回時請一次第二家顧問';
      pr.consulted_twice = true;
      pr.phase_left += 1;
      pr.returned = false;
      d.budget -= p.consult2_cost;
      s.other_spent += p.consult2_cost;
      const e = normal(s.seed, s.turn, `consult:${pr.station}`) * p.consult2_sigma;
      pr.reported_demand = pr.true_demand * (1 + e);
      pr.reported_cost = candidateOf(content, pr.station).true_cost * (1 - p.under_cost / 3);
      {
        const c = candidateOf(content, pr.station);
        const alone = stationAlone(content, pr.station);
        pr.reported_sl = selfLiquidation(c, alone.new_riders, e, pr.reported_cost, p).reported_sl;
      }
      log(s, `第二家顧問：${name}${su(content)}成熟後每日 ${Math.round(pr.reported_demand)} 人、站體 ${pr.reported_cost.toFixed(2)} 億、自償率 ${(pr.reported_sl * 100).toFixed(0)}%，多花 1 季`);
      return null;
    }
    case 'override': {
      if (!pr.returned) return '只有被財政機關退回的案子能拍板';
      pr.returned = false;
      pr.overridden = true;
      d.trust -= p.trust_ignore;
      for (const g of groupIds(content, 'finance')) d.stance[g] = (d.stance[g] ?? 0) - 40;
      log(s, `政治拍板：${name}${su(content)}不管自償率，照樣核定。信任 −${p.trust_ignore}`);
      return null;
    }
    case 'promise': {
      if (!ACTIVE.slice(0, 4).includes(pr.phase)) return '只有還沒動工的案子能承諾動工日期';
      if (dec.turn <= s.turn) return '承諾的回合要在之後';
      pr.promise = dec.turn;
      pr.promise_done = false;
      log(s, `公開承諾${name}${su(content)}在 ${quarterLabel(content, dec.turn)} 前動工`);
      return null;
    }
    case 'acquire': {
      if (!['plan', 'eia', 'approve'].includes(pr.phase)) return '徵收方式要在徵收開始前決定';
      pr.k = dec.k;
      log(s, `${name}${su(content)}徵收方式：補償 ${dec.k} 倍${dec.k === 1 ? '（強制徵收）' : ''}`);
      return null;
    }
    case 'event': {
      const i = s.pending.findIndex((e) => e.id === dec.event && e.station === pr.station);
      if (i < 0) return '沒有這個待決事件';
      const ev = content.events.find((e) => e.id === dec.event);
      const choice = ev?.choices[dec.choice];
      if (!ev || !choice) return '沒有這個選項';
      s.pending.splice(i, 1);
      applyEffects(content, pr, choice.effects, d);
      log(s, `${ev.title}（${name}${su(content)}）：${choice.text}`);
      return null;
    }
    case 'form': {
      if (content.scenario.kind !== 'metro') return '這個劇本沒有構造可以選';
      if (!['plan', 'eia', 'approve'].includes(pr.phase)) return '構造要在徵收開始前決定';
      if (pr.form === dec.form) return null;
      pr.form = dec.form;
      if (dec.form === 'elevated') {
        for (const g of groupIds(content, 'env')) d.stance[g] = (d.stance[g] ?? 0) - p.form_elev_env;
        for (const g of groupIds(content, 'expropriated')) d.stance[g] = (d.stance[g] ?? 0) - p.form_elev_env;
        pulse(d, content, pr.station, -p.form_elev_support);
      }
      if (dec.form === 'underground') pr.risks.settlement = clamp(pr.risks.settlement + p.form_under_settle, 0, 0.5);
      const f = formTerms(dec.form, p);
      log(s, `${name}：構造改為${FORM_NAME[dec.form]}，經費 ×${f.cost}、施工 ${f.build_q >= 0 ? '+' : ''}${f.build_q} 季`);
      return null;
    }
    case 'bot': {
      if (content.scenario.kind !== 'metro') return '這個劇本沒有 BOT';
      if (!['plan', 'eia', 'approve'].includes(pr.phase)) return 'BOT 要在徵收開始前決定';
      if (pr.bot === dec.bot) return null;
      if (pr.phase === 'approve') pr.phase_left += dec.bot ? p.bot_tender : -Math.min(p.bot_tender, pr.phase_left - 1);
      pr.bot = dec.bot;
      log(s, dec.bot ? `${name}改採 BOT：政府只出 ${(p.bot_gov_share * 100).toFixed(0)}% 的建設經費，招商要 ${p.bot_tender} 季` : `${name}改由政府自辦`);
      return null;
    }
    case 'priority': {
      if (content.scenario.kind !== 'metro') return '這個劇本沒有先後順序';
      s.priority = pr.station;
      log(s, `兩條線同時施工時，優先${name}`);
      return null;
    }
    case 'pause': {
      if (!ACTIVE.includes(pr.phase)) return '只有進行中的案子能暫緩';
      pr.paused_turn = s.turn;
      log(s, `${name}${su(content)}本季暫緩`);
      return null;
    }
  }
}

/** 事件效果（content/events/*.json）。新增種類時，tools/validate.mjs 的 EFFECTS 也要一起加。 */
function applyEffects(content: Content, pr: Project, eff: Record<string, number>, d: Deltas) {
  for (const [k, v] of Object.entries(eff)) {
    if (k === 'delay_q') {
      const before = pr.phase_left;
      pr.phase_left = Math.max(1, pr.phase_left + v);
      pr.delays += pr.phase_left - before;
    } else if (k === 'cost_pct') { const x = (candidateOf(content, pr.station).true_cost * v) / 100; d.budget -= x; pr.spent += x; }
    else if (k === 'budget') d.budget += v; // 正值 = 省下或拿到的錢
    else if (k === 'trust') d.trust += v;
    else if (k === 'risk.settlement') pr.risks.settlement = clamp(pr.risks.settlement + v, 0, 0.5); // 施工期每季多這麼多的延宕機率
    else if (k === 'risk.lawsuit') pr.risks.lawsuit = clamp(pr.risks.lawsuit + v, 0, 0.9);
    else if (k === 'support') pulse(d, content, pr.station, v);
    else if (k.startsWith('stance.')) {
      const kind = k.slice(7) as GroupKind;
      const county = countyOf(content, pr.station);
      for (const g of content.scenario.groups) if (g.kind === kind && (kind !== 'mayor' || g.county === county)) d.stance[g.id] = (d.stance[g.id] ?? 0) + v;
    } else throw new Error(`不認識的事件效果：${k}`);
  }
}

/** 事件條件。新增種類時，tools/validate.mjs 的 CONDITIONS 也要一起加。 */
function eventMatches(ev: EventDef, pr: Project, c: CandidateDef, s: State, content: Content): boolean {
  for (const [key, cond] of Object.entries(ev.when)) {
    if (key === 'phase') { if (pr.phase !== cond) return false; continue; }
    if (key === 'k') { if (pr.k !== cond) return false; continue; }
    let value: number | undefined;
    if (key === 'site.subsidence_risk') value = c.subsidence_risk;
    else if (key === 'site.heritage') value = c.heritage;
    else if (key === 'trust') value = s.trust;
    else if (key === 'turns_to_election') {
      value = [...Array(content.scenario.election_every).keys()].map((k) => k + 1).find((k) => isElection(content, s.turn + k));
    }
    if (value === undefined) return false;
    const c2 = cond as { gte?: number; lte?: number };
    if (c2.gte !== undefined && !(value >= c2.gte)) return false;
    if (c2.lte !== undefined && !(value <= c2.lte)) return false;
  }
  return true;
}

/** 推進一回合。decisions 是這回合玩家的決定，最多 max_decisions 個，其餘忽略。 */
export function step(prev: State, content: Content, decisions: readonly Decision[] = []): State {
  const p = content.params;
  const sc = content.scenario;
  const s: State = structuredClone(prev);
  s.turn += 1;
  const d: Deltas = { zone: {}, trust: 0, stance: {}, budget: 0 };

  // 1. 玩家決策
  decisions.slice(0, p.max_decisions).forEach((dec) => {
    const err = applyDecision(s, content, dec, d);
    if (err) log(s, `決定無效：${err}`);
  });
  // 上回合沒回答的事件，自動選第一個選項
  for (const ev of [...s.pending]) {
    if (ev.turn < s.turn) {
      const pr = s.projects.find((x) => x.station === ev.station)!;
      const def = content.events.find((e) => e.id === ev.id)!;
      s.pending.splice(s.pending.indexOf(ev), 1);
      applyEffects(content, pr, def.choices[0].effects, d);
      log(s, `${def.title}（${nameOf(content, ev.station)}${su(content)}）沒有回覆，照預設：${def.choices[0].text}`);
    }
  }

  // 2. 程序推進（含建設支出）
  for (const pr of s.projects) {
    if (!ACTIVE.includes(pr.phase)) continue;
    const c = candidateOf(content, pr.station);
    const name = nameOf(content, pr.station);
    if (pr.returned) {
      // 退回後原地等待，地方照樣失望
      pr.delays += 1;
      for (const z of sc.zones) { const r = relevance(z, pr.station, content); if (r) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.delay_disappoint * r; }
      continue;
    }
    if (pr.phase === 'build') pr.build_q += 1;
    const paused = pr.paused_turn === s.turn;
    const county = countyOf(content, pr.station);
    // 反對這個階段的團體（立場低於 −30）
    const opp = content.scenario.groups
      .filter((g) => s.stance[g.id] < -30 && ((g.kind === 'env' && pr.phase === 'eia') || (g.kind === 'expropriated' && (pr.phase === 'acquire' || pr.phase === 'build')) || (g.kind === 'finance' && pr.phase === 'approve') || (g.kind === 'mayor' && g.county === county)))
      .reduce((x, g) => x + g.influence, 0);
    let stall = p.stall_base * (1 + opp) * (1 + (p.trust0 - s.trust) / 40);
    if (pr.phase === 'build') stall += pr.risks.settlement;
    // 劇本 B：兩條線同時施工，經費與人力分散，沒有優先的那條更容易卡住
    if (pr.phase === 'build' && p.concurrent_stall > 0 && s.projects.filter((x) => x.phase === 'build').length > 1) {
      stall += s.priority === null ? p.concurrent_stall / 2 : s.priority === pr.station ? 0 : p.concurrent_stall;
    }
    const stalled = paused || chance(s.seed, s.turn, `stall:${pr.station}`, clamp(stall, 0, 0.9));
    if (stalled) {
      pr.delays += 1;
      for (const z of sc.zones) { const r = relevance(z, pr.station, content); if (r) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.delay_disappoint * r; }
      if (!paused) log(s, `${name}${su(content)}${phaseName(pr.phase)}卡住，延 1 季`);
      continue;
    }
    const spend = phaseSpend(pr.phase, c, pr.k, !pr.land_paid, p, pr);
    if (pr.phase === 'acquire') pr.land_paid = true;
    d.budget -= spend;
    pr.spent += spend;
    if (pr.phase === 'acquire') {
      const t = acquisitionTerms(pr.k ?? 1.2, p);
      for (const z of sc.zones) if (relevance(z, pr.station, content) === 1) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.acq_impact * (c.owners / 1000) * t.mult;
      if (chance(s.seed, s.turn, `protest:${pr.station}`, t.protest)) {
        for (const z of sc.zones) if (relevance(z, pr.station, content) === 1) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.protest_effect;
        d.trust -= p.protest_trust;
        log(s, `${name}${su(content)}被徵收戶抗爭`);
      }
    }
    if (pr.phase === 'build') for (const z of sc.zones) if (relevance(z, pr.station, content) === 1) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.build_nuisance;
    pr.phase_left -= 1;
    if (pr.phase_left > 0) continue;
    advance(s, content, pr, d);
  }
  // 承諾跳票
  for (const pr of s.projects) {
    if (pr.promise !== null && !pr.promise_done && s.turn > pr.promise && ['plan', 'eia', 'approve', 'acquire', 'cancelled'].includes(pr.phase)) {
      pr.promise_done = true;
      d.trust -= p.promise_broken_trust;
      pulse(d, content, pr.station, -p.promise_kept);
      log(s, `${nameOf(content, pr.station)}${su(content)}沒有如期動工，承諾跳票`);
    }
  }
  // 接駁通車
  for (const q of [...s.queue]) {
    if (q.turn !== s.turn) continue;
    s.queue.splice(s.queue.indexOf(q), 1);
    for (const z of sc.zones) {
      if (z.county !== q.county) continue;
      const helped = demandHelps(z, content);
      const r = helped ? 1 : 0.5;
      d.zone[z.id] = (d.zone[z.id] ?? 0) + (p.pulse_small + p.promise_kept) * r;
    }
    d.trust += p.promise_trust;
    log(s, `${q.county}快捷接駁如期通車`);
  }

  // 3. 事件與團體行動（營運中的站也會有事件）
  for (const pr of s.projects) {
    if (!ACTIVE.includes(pr.phase) && pr.phase !== 'open') continue;
    const c = candidateOf(content, pr.station);
    // 每個案子每季最多一個事件；事件越多，種類越多，但頻率不變（模型 v0.4）
    const pool = content.events.filter((ev) => !pr.seen.includes(ev.id) && eventMatches(ev, pr, c, s, content));
    if (!pool.length || !chance(s.seed, s.turn, `event:${pr.station}`, p.event_chance)) continue;
    let r = uniform(s.seed, s.turn, `event-pick:${pr.station}`) * pool.reduce((x, ev) => x + ev.weight, 0);
    const ev = pool.find((x) => (r -= x.weight) < 0) ?? pool[pool.length - 1];
    pr.seen.push(ev.id);
    s.pending.push({ id: ev.id, station: pr.station, turn: s.turn });
    log(s, `事件：${ev.title}（${nameOf(content, pr.station)}${su(content)}），下回合要決定`);
  }
  for (const g of sc.groups) {
    const st = s.stance[g.id];
    if (st >= 0 || !chance(s.seed, s.turn, `group:${g.id}`, (g.influence * -st) / 100)) continue;
    if (g.kind === 'mayor') {
      for (const z of sc.zones) if (z.county === g.county) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.mayor_press;
      log(s, `${g.name}公開施壓`);
    } else if (g.kind === 'landowner') {
      // 地主只在有站被否決的縣造勢
      const counties = s.projects.filter((x) => x.vetoes).map((x) => countyOf(content, x.station));
      for (const z of sc.zones) if (counties.includes(z.county)) d.zone[z.id] = (d.zone[z.id] ?? 0) - p.mayor_press / 2;
      if (counties.length) log(s, `${g.name}在被否決的縣造勢`);
    } else if (g.kind === 'rep') {
      d.budget -= p.rep_cut;
      log(s, `${g.name}刪預算 ${p.rep_cut} 億`);
    } else if (g.kind === 'env') {
      const pr = s.projects.find((x) => x.phase === 'eia' && !x.env_done);
      if (pr) { pr.env_done = true; pr.phase_left += p.env_delay; pr.delays += p.env_delay; log(s, `${g.name}要求${nameOf(content, pr.station)}${su(content)}補件，環評延長`); }
    }
  }

  // 4. 建設的持續支出（接駁）
  d.budget -= s.shuttles.length * p.shuttle_q;
  s.other_spent += s.shuttles.length * p.shuttle_q;
  // 劇本 B：BOT 的線通車後，運量不到報告的 bot_floor，民間每年要求補貼
  if (content.scenario.kind === 'metro') {
    const rid = ridership(s, content).entries;
    for (const pr of s.projects) {
      if (!pr.bot || pr.phase !== 'open' || (s.turn - pr.open_turn!) % 4 !== 0 || s.turn === pr.open_turn) continue;
      if (rid[pr.station] < p.bot_floor * pr.reported_demand) {
        const x = p.bot_subsidy * (1 - rid[pr.station] / (p.bot_floor * pr.reported_demand));
        d.budget -= x;
        pr.spent += x;
        log(s, `${nameOf(content, pr.station)}運量只有報告的 ${((rid[pr.station] / pr.reported_demand) * 100).toFixed(0)}%，BOT 公司要求補貼 ${x.toFixed(1)} 億`);
      }
    }
  }

  // 5. 運量與財務：不存進狀態，需要時由 ridership() 算。
  s.budget += d.budget;

  // 6. 民意
  for (const id of Object.keys(s.support)) s.support[id] = clamp(s.support[id] + (d.zone[id] ?? 0) - p.lambda * (s.support[id] - 50), 0, 100);
  s.trust = clamp(s.trust + d.trust - p.trust_revert * (s.trust - p.trust0), 0, 100);
  for (const g of sc.groups) s.stance[g.id] = clamp(s.stance[g.id] + (d.stance[g.id] ?? 0) - p.group_revert * (s.stance[g.id] - g.stance), -100, 100);
  s.background = clamp(s.background + normal(s.seed, s.turn, 'background') * p.bg_sigma, p.bg_min, p.bg_max);

  // 7. 選舉
  if (isElection(content, s.turn)) {
    const r = electionOf(s, content);
    s.elections.push(r);
    log(s, `選舉：得票 ${r.vote.toFixed(2)}%，事前連任機率 ${(r.p_win * 100).toFixed(0)}%，${r.won ? '連任' : '落選'}`);
    if (!r.won) {
      s.successor_changes += 1;
      for (const pr of s.projects) if (['plan', 'eia', 'approve'].includes(pr.phase)) { pr.phase_left += p.successor_delay; pr.delays += p.successor_delay; }
      log(s, `下一任重新檢討，還沒徵收的案子延後 ${p.successor_delay} 季`);
    }
    s.budget += p.budget0; // 新任期的預算
  }
  return s;
}

function demandHelps(z: ZoneDef, content: Content): boolean {
  const existing = content.scenario.stations.filter((x) => x.existing && z.access[x.id] !== undefined).map((x) => z.access[x.id]);
  return existing.length > 0 && Math.min(...existing) > 30;
}

function advance(s: State, content: Content, pr: Project, d: Deltas) {
  const p = content.params;
  const name = nameOf(content, pr.station);
  if (pr.phase === 'approve' && !pr.overridden && pr.reported_sl < p.sl_threshold) {
    pr.returned = true;
    pr.phase_left = 1;
    log(s, `財政機關以自償率 ${(pr.reported_sl * 100).toFixed(0)}% 低於門檻 ${(p.sl_threshold * 100).toFixed(0)}% 退回${name}${su(content)}。可以請第二家顧問、政治拍板，或不設站`);
    return;
  }
  const next = NEXT[pr.phase]!;
  pr.phase = next;
  pr.phase_left = phaseQuarters(next, p, pr.k, pr);
  if (next === 'acquire') {
    pulse(d, content, pr.station, p.pulse_approve);
    if (pr.k === null) pr.k = 1.2;
    const delta = pr.k === 1 ? -50 : pr.k >= 1.4 ? 0 : -15;
    for (const g of groupIds(content, 'expropriated')) d.stance[g] = (d.stance[g] ?? 0) + delta;
    if (pr.k === 1) { d.trust -= p.trust_force; pr.risks.lawsuit = p.lawsuit_risk; }
    log(s, `${name}${su(content)}核定，開始徵收`);
  } else if (next === 'build') {
    pulse(d, content, pr.station, p.pulse_break);
    if (pr.promise !== null && !pr.promise_done) {
      pr.promise_done = true;
      if (s.turn <= pr.promise) { pulse(d, content, pr.station, p.promise_kept); d.trust += p.promise_trust; log(s, `${name}${su(content)}如期動工，承諾兌現`); }
    }
    if (pr.risks.lawsuit && chance(s.seed, s.turn, `lawsuit:${pr.station}`, pr.risks.lawsuit)) {
      const q = 1 + Math.floor(uniform(s.seed, s.turn, `lawsuit-q:${pr.station}`) * 3);
      pr.phase_left += q;
      pr.delays += q;
      log(s, `${name}${su(content)}被徵收戶提起訴訟，施工延 ${q} 季`);
    }
    log(s, `${name}${su(content)}動工`);
  } else if (next === 'open') {
    pr.open_turn = s.turn;
    pulse(d, content, pr.station, p.pulse_open);
    log(s, `${name}${su(content)}通車`);
  } else {
    log(s, `${name}${su(content)}進入${phaseName(next)}`);
  }
}

export const FORM_NAME: Record<Form, string> = { underground: '全地下', mixed: '市區地下、郊區高架', elevated: '全高架' };

export function phaseName(phase: Phase): string {
  return { idea: '未決定', plan: '規劃', eia: '環評', approve: '核定', acquire: '徵收', build: '施工', trial: '試營運', open: '營運', cancelled: '不設站' }[phase];
}

/** 第 7.4 節：得票與連任機率。 */
export function electionOf(s: State, content: Content): ElectionResult {
  const p = content.params;
  let local = 0;
  for (const z of content.scenario.zones) local += (z.seats / p.seats_total) * (s.support[z.id] - 50);
  for (const v of content.scenario.voters) local += (v.seats / p.seats_total) * (s.support[v.id] - 50);
  const vote = s.background + p.kappa * local;
  const p_win = phi((vote - 50) / p.sigma_e);
  const won = vote + normal(s.seed, s.turn, 'election') * p.sigma_e > 50;
  return { turn: s.turn, vote, p_win, won };
}

/** 目前各新站的每日進站（含爬升與背景成長）、過路損失。 */
export function ridership(s: State, content: Content): { entries: Record<string, number>; through_loss_hours: number; open: string[] } {
  const open = s.projects.filter((x) => x.phase === 'open').map((x) => x.station);
  const r = demand(content, new Set(open), { shuttles: s.shuttles });
  const entries: Record<string, number> = {};
  for (const pr of s.projects) if (pr.phase === 'open') entries[pr.station] = r.entries[pr.station] * rampFactor(s.turn - pr.open_turn!, content.params);
  return { entries, through_loss_hours: r.through_loss_hours, open };
}

/** 從頭重播：存檔只有種子與每回合的決策。 */
export function replay(content: Content, seed: string, decisions: readonly (readonly Decision[])[], turns = content.scenario.turns): State {
  let s = newGame(content, seed);
  for (let t = 0; t < turns; t++) s = step(s, content, decisions[t] ?? []);
  return s;
}
