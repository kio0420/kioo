#!/usr/bin/env node
// 路線政治模擬器：資料與內容檢查（CI 用）。用法：node route-politics-sim/tools/validate.mjs
// 檢查 schema，以及 schema 表達不了的規則：編號不重複、來源對得到、值在範圍內、事件每個選項都有效果。
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXCERPT_MAX = 80; // 原文短摘只能是片段
const POINTS = { found: 2, partial: 1, none: 0 };
const PHASES = ['plan', 'eia', 'approve', 'acquire', 'build', 'trial', 'open'];
const GROUP_KINDS = ['mayor', 'rep', 'landowner', 'expropriated', 'env', 'finance', 'commuter'];
/** 事件效果：值為正時對玩家是好（good）還是壞（bad）。和 core/sim.ts 的 applyEffects 一致。 */
const EFFECTS = {
  delay_q: 'bad', cost_pct: 'bad', 'risk.settlement': 'bad', 'risk.lawsuit': 'bad',
  budget: 'good', trust: 'good', support: 'good',
  ...Object.fromEntries(GROUP_KINDS.map((k) => [`stance.${k}`, 'good'])),
};
/** 事件條件：和 core/sim.ts 的 eventMatches 一致。 */
const CONDITIONS = ['phase', 'k', 'site.subsidence_risk', 'site.heritage', 'trust', 'turns_to_election'];
const isGain = (key, v) => (EFFECTS[key] === 'good' ? v > 0 : v < 0);

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const schema = (root, name) => readJson(join(root, 'schema', `${name}.schema.json`));

export function load(root = ROOT) {
  const evDir = join(root, 'content', 'events');
  return {
    researchA: readJson(join(root, 'research', 'scenario-a.json')),
    researchB: readJson(join(root, 'research', 'scenario-b.json')),
    scenarioB: readJson(join(root, 'content', 'scenarios', 'scenario-b.json')),
    candidates: readJson(join(root, 'research', 'scenario-b-candidates.json')),
    params: readJson(join(root, 'content', 'params.json')),
    scenario: readJson(join(root, 'content', 'scenarios', 'scenario-a.json')),
    events: readdirSync(evDir).filter((f) => f.endsWith('.json')).sort()
      .map((f) => ({ file: `content/events/${f}`, data: readJson(join(evDir, f)) })),
  };
}

function dupes(list, key) {
  const seen = new Set(), out = [];
  for (const x of list) { if (seen.has(x[key])) out.push(x[key]); seen.add(x[key]); }
  return out;
}

/** 回傳錯誤清單，每筆是 "檔案: 訊息"。 */
export function validate(data, root = ROOT) {
  const errs = [];
  const add = (file, msg) => errs.push(`${file}: ${msg}`);

  // 劇本 A 研究資料
  const A = 'research/scenario-a.json';
  checkSchema(data.researchA, schema(root, 'research-a')).forEach((e) => add(A, e));
  const aSources = new Set((data.researchA.sources ?? []).map((s) => s.source_id));
  const figures = data.researchA.figures ?? [];
  const figureIds = new Set(figures.map((f) => f.figure_id));
  dupes(data.researchA.sources ?? [], 'source_id').forEach((d) => add(A, `來源編號重複 ${d}`));
  dupes(figures, 'figure_id').forEach((d) => add(A, `數字編號重複 ${d}`));
  for (const f of figures) {
    if (f.source_id === null && f.value !== null) add(A, `${f.figure_id} 有數值卻沒有來源`);
    if (f.source_id !== null && !aSources.has(f.source_id)) add(A, `${f.figure_id} 的來源 ${f.source_id} 不存在`);
    if ((f.excerpt ?? '').length > EXCERPT_MAX) add(A, `${f.figure_id} 的原文短摘超過 ${EXCERPT_MAX} 字`);
    for (const c of f.conflicts_with ?? []) if (!figureIds.has(c)) add(A, `${f.figure_id} 的 conflicts_with ${c} 不存在`);
  }

  // 劇本 B 研究資料（高雄紅橘線）
  const RB = 'research/scenario-b.json';
  const bFigures = data.researchB?.figures ?? [];
  const bFigureIds = new Set(bFigures.map((f) => f.figure_id));
  if (data.researchB) {
    checkSchema(data.researchB, schema(root, 'research-b')).forEach((e) => add(RB, e));
    const rbSources = new Set((data.researchB.sources ?? []).map((s) => s.source_id));
    dupes(data.researchB.sources ?? [], 'source_id').forEach((d) => add(RB, `來源編號重複 ${d}`));
    dupes(bFigures, 'figure_id').forEach((d) => add(RB, `數字編號重複 ${d}`));
    for (const f of bFigures) {
      if (f.source_id === null && f.value !== null) add(RB, `${f.figure_id} 有數值卻沒有來源`);
      if (f.source_id !== null && !rbSources.has(f.source_id)) add(RB, `${f.figure_id} 的來源 ${f.source_id} 不存在`);
      if ((f.excerpt ?? '').length > EXCERPT_MAX) add(RB, `${f.figure_id} 的原文短摘超過 ${EXCERPT_MAX} 字`);
    }
  }

  // 劇本 B 候選路線
  const B = 'research/scenario-b-candidates.json';
  checkSchema(data.candidates, schema(root, 'candidates')).forEach((e) => add(B, e));
  const bSources = new Set((data.candidates.sources ?? []).map((s) => s.source_id));
  dupes(data.candidates.sources ?? [], 'source_id').forEach((d) => add(B, `來源編號重複 ${d}`));
  dupes(data.candidates.lines ?? [], 'line_id').forEach((d) => add(B, `路線編號重複 ${d}`));
  for (const line of data.candidates.lines ?? []) {
    let score = 0;
    for (const [name, field] of Object.entries(line.fields ?? {})) {
      score += POINTS[field.status] ?? 0;
      const items = field.items ?? [];
      if (field.status === 'none' && items.length) add(B, `${line.line_id}.${name} 標「無」卻有資料`);
      if (field.status !== 'none' && !items.length) add(B, `${line.line_id}.${name} 標「有」或「部分」卻沒有資料`);
      for (const it of items) {
        if (!bSources.has(it.source_id)) add(B, `${line.line_id}.${name} 的來源 ${it.source_id} 不存在`);
        if ((it.excerpt ?? '').length > EXCERPT_MAX) add(B, `${line.line_id}.${name} 的原文短摘超過 ${EXCERPT_MAX} 字`);
      }
    }
    if (line.score !== score) add(B, `${line.line_id} 的分數寫 ${line.score}，依各欄狀態算是 ${score}`);
  }

  // 參數
  const P = 'content/params.json';
  checkSchema(data.params, schema(root, 'params')).forEach((e) => add(P, e));
  const modelIds = new Set((data.params.model_sources ?? []).map((m) => m.id));
  dupes(data.params.params ?? [], 'id').forEach((d) => add(P, `參數重複 ${d}`));
  for (const p of data.params.params ?? []) {
    if ((p.basis === 'source' || p.basis === 'calibrated') && !(p.refs ?? []).length) add(P, `${p.id} 標有來源或校準卻沒有列出資料`);
    for (const r of p.refs ?? []) {
      if (r.startsWith('F-') && !figureIds.has(r)) add(P, `${p.id} 的來源 ${r} 不在劇本 A 資料裡`);
      if (r.startsWith('B-F-') && !bFigureIds.has(r.slice(2))) add(P, `${p.id} 的來源 ${r} 不在劇本 B 資料裡`);
      if (r.startsWith('M-') && !modelIds.has(r)) add(P, `${p.id} 的來源 ${r} 不在 model_sources`);
    }
    if (Array.isArray(p.range)) {
      const [lo, hi] = p.range;
      if (lo > hi) add(P, `${p.id} 的範圍下限大於上限`);
      else if (p.value < lo || p.value > hi) add(P, `${p.id} 的預設值 ${p.value} 不在範圍 ${lo}–${hi}`);
    }
  }

  // 劇本：車站、候選站、地區、真實對照的編號都要對得到
  const S = 'content/scenarios/scenario-a.json';
  const sc = data.scenario;
  if (sc) {
    const stationIds = new Set(sc.stations.map((x) => x.id));
    for (const c of sc.candidates) if (!stationIds.has(c.station)) add(S, `候選站 ${c.station} 不在 stations`);
    for (const z of sc.zones) for (const st of Object.keys(z.access)) if (!stationIds.has(st)) add(S, `${z.id} 的到站時間用了不存在的站 ${st}`);
    for (const [st, years] of Object.entries(sc.real.entries)) {
      for (const id of Object.values(years)) {
        const f = figures.find((x) => x.figure_id === id);
        if (!f) add(S, `真實對照 ${st} 的 ${id} 不在劇本 A 資料裡`);
        else if (f.basis !== '進站') add(S, `真實對照 ${st} 的 ${id} 口徑是 ${f.basis}，應為進站`);
      }
    }
  }

  // 劇本 B：參數對應、地區、路線、真實對照
  const SB = 'content/scenarios/scenario-b.json';
  const b = data.scenarioB;
  if (b) {
    const paramIds = new Set((data.params.params ?? []).map((p) => p.id));
    for (const [k, v] of Object.entries(b.params ?? {})) {
      if (!paramIds.has(k)) add(SB, `劇本參數 ${k} 不在 params.json`);
      if (!paramIds.has(v)) add(SB, `劇本參數 ${k} 對應的 ${v} 不在 params.json`);
    }
    const lines = new Set(b.stations.map((x) => x.id));
    for (const c of b.candidates) if (!lines.has(c.station)) add(SB, `候選路線 ${c.station} 不在 stations`);
    if (!b.zones.some((z) => z.id === b.transfer_zone)) add(SB, `轉乘區 ${b.transfer_zone} 不在 zones`);
    for (const z of b.zones) {
      for (const L of Object.keys(z.access)) if (!lines.has(L)) add(SB, `${z.id} 的到站時間用了不存在的路線 ${L}`);
      if (Object.keys(z.access).sort().join() !== Object.keys(z.line_km ?? {}).sort().join()) add(SB, `${z.id} 的到站時間和路線位置要對同一組路線`);
      for (const id of [...(z.refs?.pop ?? []), ...(z.refs?.jobs ?? [])]) if (!bFigureIds.has(id)) add(SB, `${z.id} 的 ${id} 不在劇本 B 資料裡`);
    }
    const seats = [...b.zones, ...b.voters].reduce((x, z) => x + z.seats, 0);
    const total = (data.params.params ?? []).find((p) => p.id === 'b_seats_total')?.value;
    if (total !== undefined && Math.abs(seats - total) > 0.05) add(SB, `各區權重合計 ${seats.toFixed(2)}，和 b_seats_total ${total} 不同`);
    for (const group of ['entries', 'forecast']) for (const [L, years] of Object.entries(b.real[group] ?? {})) {
      for (const id of Object.values(years)) if (!bFigureIds.has(id)) add(SB, `真實對照 ${L} 的 ${id} 不在劇本 B 資料裡`);
    }
  }

  // 事件
  dupes(data.events.map((e) => e.data), 'id').forEach((d) => add('content/events', `事件編號重複 ${d}`));
  for (const { file, data: ev } of data.events) {
    checkSchema(ev, schema(root, 'event')).forEach((e) => add(file, e));
    const inspired = ev.inspired_by ?? [];
    if (!inspired.length && ev.fictional !== true) add(file, '沒有來源的事件要標 fictional: true');
    if (inspired.length && ev.fictional === true) add(file, '有來源的事件不可標 fictional');
    for (const s of inspired) if (!aSources.has(s)) add(file, `inspired_by ${s} 不在研究來源`);
    for (const [k, cond] of Object.entries(ev.when ?? {})) {
      if (!CONDITIONS.includes(k)) add(file, `不認識的條件 ${k}`);
      if (k === 'phase' && !PHASES.includes(cond)) add(file, `phase 只能是 ${PHASES.join('、')}`);
    }
    (ev.choices ?? []).forEach((c, i) => {
      const eff = Object.entries(c.effects ?? {});
      if (!eff.length) { add(file, `選項 ${i + 1} 沒有任何效果`); return; }
      for (const [k] of eff) if (!(k in EFFECTS)) add(file, `選項 ${i + 1} 有不認識的效果 ${k}`);
      const known = eff.filter(([k, v]) => k in EFFECTS && v !== 0);
      if (!known.some(([k, v]) => isGain(k, v))) add(file, `選項 ${i + 1} 只有代價沒有好處`);
      if (!known.some(([k, v]) => !isGain(k, v))) add(file, `選項 ${i + 1} 沒有代價（每個選項都要有得有失）`);
    });
  }
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errs = validate(load());
  if (errs.length) {
    console.error(errs.join('\n'));
    console.error(`\n路線政治模擬器：${errs.length} 個問題`);
    process.exit(1);
  }
  console.log('路線政治模擬器：研究資料、參數、事件都通過檢查');
}
