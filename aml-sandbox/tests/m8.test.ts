// M8 追錢、桑基圖、時間軸泳道圖：金額守恆、時間只往後走、多層和資金環畫得出來、三種圖都能切換。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { RuleSet } from '../core/rules.ts';
import { buildLanes, counterpartIn, counterpartOut, instanceFlow, lanesSvg, sankeyLayout, sankeySvg, traceCandidates, traceMoney, type Trace } from '../web/flows.ts';
import { buildModel } from '../web/model.ts';
import { caseView, flowViewOf, instanceView, reportView } from '../web/views.ts';
import { compute } from '../web/worker.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const NAMES = Object.fromEntries(RULES.rules.map((r) => [r.id, r.name]));
const c = compute({ preset: 'small', seed: 42, instances: 40, months: 3, difficulty: 'easy' });
const m = buildModel(c, NAMES);

const terminals = (t: Trace) => t.nodes.filter((n) => !t.links.some((l) => l.from === n.key));

test('行內轉帳的兩半找得到彼此', () => {
  const out = c.world.transactions.find((t) => t.direction === 'OUT' && t.counterparty_account)!;
  const inn = counterpartIn(m, out)!;
  assert.equal(inn.account_id, out.counterparty_account);
  assert.equal(inn.amount, out.amount);
  assert.equal(counterpartOut(m, inn)!.txn_id, out.txn_id);
});

test('追錢：起點的錢全部分到終點（提現、行外、境外、留在帳戶），每一段停留時間不是負的', () => {
  const ins = c.world.transactions.filter((t) => t.direction === 'IN' && t.amount >= 300000).slice(0, 40);
  assert.ok(ins.length >= 20);
  for (const s of ins) {
    const t = traceMoney(m, s.txn_id, false)!;
    const end = terminals(t).reduce((a, n) => a + n.value, 0);
    assert.ok(Math.abs(end - s.amount) < 1, `${s.txn_id}：終點合計 ${end}，起點 ${s.amount}`);
    for (const l of t.links) assert.ok(l.hold_hours >= 0 && l.amount > 0);
    assert.ok(t.exited >= 0 && t.exited <= 1);
    assert.ok(t.nodes.every((n) => !n.mark), '沒開答案模式就不標涉案帳戶');
  }
  assert.equal(traceMoney(m, c.world.transactions.find((t) => t.direction === 'OUT')!.txn_id, false), null);
  assert.equal(traceMoney(m, 'T99999999', false), null);
});

test('追錢只往時間後面走：每個行內帳戶節點的流出都發生在錢到了以後', () => {
  const inst = c.truth.instances.find((i) => i.scenario === 'S06')!;
  const first = inst.txn_ids.map((id) => m.txnById.get(id)!).filter((t) => t.direction === 'IN').sort((a, b) => a.ts - b.ts)[0];
  const t = traceMoney(m, first.txn_id, true)!;
  for (const l of t.links) for (const id of l.txn_ids) if (l.from !== t.nodes.find((n) => n.level === 0)!.key) assert.ok(m.txnById.get(id)!.ts >= first.ts);
  assert.ok(Math.max(...t.nodes.map((n) => n.level)) >= 3, '多層轉帳至少追到三層');
  assert.ok(t.nodes.some((n) => n.mark === 'laundering'));
});

test('整個案子的流向：多層轉帳分成好幾層、資金環的起點帳戶在後面再出現一次', () => {
  const s06 = c.truth.instances.filter((i) => i.scenario === 'S06');
  assert.ok(s06.length > 0);
  for (const inst of s06) {
    const t = instanceFlow(m, inst.txn_ids)!;
    assert.ok(Math.max(...t.nodes.map((n) => n.level)) >= 3, `${inst.instance_id} 分層太少`);
    for (const l of t.links) for (const id of l.txn_ids) assert.ok(inst.txn_ids.includes(id));
  }
  const s07 = c.truth.instances.filter((i) => i.scenario === 'S07');
  assert.ok(s07.length > 0);
  assert.ok(
    s07.some((inst) => instanceFlow(m, inst.txn_ids)!.nodes.some((n) => n.key.includes('@'))),
    '至少一個資金環繞回起點',
  );
  for (const inst of c.truth.instances) {
    const t = instanceFlow(m, inst.txn_ids)!;
    assert.ok(t.nodes.every((n) => n.level >= 0));
    const L = sankeyLayout(t);
    for (const n of L.nodes) assert.ok(n.y >= 0 && n.y + n.h <= L.height + 1 && n.h > 0, `${inst.instance_id} 節點超出畫面`);
  }
});

test('桑基圖：每個節點和每條帶子都畫出來，名字有跳脫', () => {
  const inst = c.truth.instances.find((i) => i.scenario === 'S05')!;
  const t = instanceFlow(m, inst.txn_ids)!;
  t.nodes[0].label = '<img src=x>';
  const svg = sankeySvg(t);
  assert.equal((svg.match(/class="sk-link/g) ?? []).length, t.links.length);
  assert.equal((svg.match(/class="sk-node/g) ?? []).length, t.nodes.length);
  assert.ok(!svg.includes('<img') && svg.includes('&lt;img'));
});

test('泳道圖：先放指定的帳戶，每筆交易一個圓', () => {
  const a = c.alerts.filter((x) => x.qualifies_ts).sort((x, y) => y.score - x.score)[0];
  const accounts = (m.accountsOf.get(a.customer) ?? []).map((x) => x.account_id);
  const from = a.opened_ts - 14 * 86400000;
  const to = a.last_hit_ts + 14 * 86400000;
  const opt = { from, to, answer: true, evidence: new Set<string>() };
  const { lanes } = buildLanes(m, accounts, opt);
  assert.deepEqual(lanes.slice(0, accounts.length).map((l) => l.account), accounts);
  assert.ok(lanes.length <= Math.max(10, accounts.length));
  const svg = lanesSvg(m, lanes, opt);
  assert.equal((svg.match(/<circle class="tx /g) ?? []).length, lanes.reduce((n, l) => n + l.txns.length, 0));
  assert.ok(traceCandidates(m, accounts, from, to, new Set()).every((t) => t.direction === 'IN'));
});

test('案件頁和答案頁：三種圖用網址切換、壞掉的參數回到網路圖', () => {
  assert.deepEqual(flowViewOf({ v: 'sankey', t: 'T00000012' }), { view: 'sankey', trace: 'T00000012' });
  assert.deepEqual(flowViewOf({ v: 'evil', t: '"><script>' }), { view: 'graph', trace: undefined });
  const a = c.alerts.filter((x) => x.qualifies_ts).sort((x, y) => y.score - x.score)[0];
  const g = caseView(m, a, {}, { expanded: [], answer: false }).html;
  assert.ok(g.includes('svg class="flow"') && g.includes('class="flow-tabs"'));
  const s = caseView(m, a, {}, { expanded: [], answer: false, view: 'sankey' }).html;
  assert.ok(s.includes('svg class="sankey"'), '沒指定起點時用金額最大的證據入帳');
  const l = caseView(m, a, {}, { expanded: [], answer: true, view: 'lanes' }).html;
  assert.ok(l.includes('svg class="lanes"'));
  const inst = c.truth.instances.find((i) => i.scenario === 'S06')!;
  const whole = instanceView(m, inst, [], { view: 'sankey' }).html;
  assert.ok(whole.includes('整個案子的注入交易') && whole.includes('svg class="sankey"'));
  const traced = instanceView(m, inst, [], { view: 'sankey', trace: inst.txn_ids.map((id) => m.txnById.get(id)!).find((t) => t.direction === 'IN')!.txn_id }).html;
  assert.ok(traced.includes('回到整個案子的流向'));
  assert.ok(reportView(m, {}).html.includes(`#/instance/${c.truth.instances[0].instance_id}?v=sankey`));
});
