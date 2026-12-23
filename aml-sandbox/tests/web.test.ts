// 網頁（M5）：畫面都是純函式，在 Node 裡就能檢查每一頁都畫得出來、資料有跳脫、圖有點有線。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { RuleSet } from '../core/rules.ts';
import { buildGraph, graphSvg } from '../web/graph.ts';
import { esc, html, raw, wan } from '../web/html.ts';
import { buildModel, truthOfAlert } from '../web/model.ts';
import { clampParams, decisionScore, parseRoute } from '../web/state.ts';
import { aboutView, alertsView, caseView, instanceView, overviewView, reportView, shell, worldView } from '../web/views.ts';
import { compute } from '../web/worker.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const NAMES = Object.fromEntries(RULES.rules.map((r) => [r.id, r.name]));
const computed = compute({ preset: 'tiny', seed: 42, instances: 8 });
const m = buildModel(computed, NAMES);

test('worker 的計算：參數被限制在網頁能跑的範圍，結果齊全', () => {
  assert.equal(computed.params.preset, 'tiny');
  assert.ok(computed.world.transactions.length > 3000);
  assert.ok(computed.alerts.length > 0);
  assert.equal(computed.report.recall.total, computed.truth.instances.length);
  assert.ok(computed.contribution && computed.contribution.rules.length === 24);
  assert.deepEqual(clampParams({ preset: 'medium' as never, seed: -5, months: 99, instances: 9999 }), { preset: 'small', seed: 0, months: 6, instances: 120, difficulty: 'normal', decoyRatio: 3 });
});

test('路由', () => {
  assert.deepEqual(parseRoute('#/case/AL000012?x=A0000001,A0000002'), { page: 'case', id: 'AL000012', query: { x: 'A0000001,A0000002' } });
  assert.equal(parseRoute('').page, 'world');
  assert.equal(parseRoute('#/nope').page, 'world');
  assert.equal(parseRoute('#/case/<script>').id, undefined);
  assert.deepEqual(parseRoute('#/alerts?level=%E7%B4%85&page=2').query, { level: '紅', page: '2' });
  assert.deepEqual(parseRoute('#/alerts?bad=%E0%A4%A').query, {}, '壞掉的參數忽略');
});

test('每一頁都畫得出來', () => {
  const route = parseRoute('#/alerts');
  const a = computed.alerts.slice().sort((x, y) => y.score - x.score)[0];
  const inst = computed.truth.instances[0];
  const pages = [
    worldView(computed.params, m, false, null),
    worldView(computed.params, null, true, '錯誤訊息'),
    overviewView(m),
    alertsView(m, {}, {}, false),
    alertsView(m, { level: '紅', status: 'open', page: '3' }, {}, true),
    caseView(m, a, {}, { expanded: [], answer: false }),
    caseView(m, a, { [a.alert_id]: { decision: '申報', at: '' } }, { expanded: [], answer: true }),
    instanceView(m, inst, []),
    reportView(m, {}),
    aboutView(),
  ];
  for (const p of pages) {
    const s = shell(route, p, { answer: false, ready: true, busy: false });
    assert.ok(s.includes('本站資料全部為程式產生的虛構資料'));
    assert.ok(!s.includes('undefined') && !s.includes('NaN') && !s.includes('[object'), s.slice(0, 200));
  }
  assert.match(caseView(m, a, {}, { expanded: [], answer: false }).html, /<svg class="flow"/);
  assert.match(caseView(m, a, { [a.alert_id]: { decision: '結案', at: '' } }, { expanded: [], answer: false }).html, /答案/);
  assert.doesNotMatch(caseView(m, a, {}, { expanded: [], answer: false }).html, /class="card reveal/, '還沒判定、沒開答案模式時不揭曉');
});

test('資料一律跳脫', () => {
  assert.equal(esc('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;');
  assert.equal(html`<b>${'<i>'}</b>${raw('<br>')}`.html, '<b>&lt;i&gt;</b><br>');
  const evil = structuredClone(computed);
  const target = evil.alerts[0];
  const p = evil.world.persons.find((x) => x.person_id === target.customer);
  if (p) p.name = '<img src=x onerror=alert(1)>';
  target.customer_name = '<img src=x onerror=alert(1)>';
  const em = buildModel(evil, NAMES);
  const out = alertsView(em, { level: 'all' }, {}, false).html + caseView(em, target, {}, { expanded: [], answer: true }).html;
  assert.ok(!out.includes('<img'), '名字裡的標籤沒有被當成 HTML');
});

test('資金流向圖：焦點帳戶在圖上、邊的金額加總正確、可以展開', () => {
  const a = computed.alerts.slice().sort((x, y) => y.score - x.score)[0];
  const accounts = (m.accountsOf.get(a.customer) ?? []).map((x) => x.account_id);
  const from = a.opened_ts - 14 * 86_400_000;
  const to = a.last_hit_ts + 14 * 86_400_000;
  const g = buildGraph(m, { focus: accounts, from, to, answer: true });
  for (const id of accounts) if ((m.txnsOf.get(id) ?? []).some((t) => t.ts >= from && t.ts <= to)) assert.ok(g.nodes.some((n) => n.id === id && n.focus));
  // 每筆交易都在某條邊上；客戶自己帳戶之間的轉帳只算轉出那一筆
  const own = new Set(accounts);
  const total = accounts
    .flatMap((id) => (m.txnsOf.get(id) ?? []).filter((t) => t.ts >= from && t.ts <= to))
    .filter((t) => !(t.direction === 'IN' && t.counterparty_account && own.has(t.counterparty_account)))
    .reduce((s, t) => s + t.amount, 0);
  assert.equal(g.edges.reduce((s, e) => s + e.sum, 0), total);
  for (const n of g.nodes) assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && n.x >= 0 && n.x <= 900 && n.y >= 0 && n.y <= 600, n.id);
  const svg = graphSvg(g);
  assert.equal((svg.match(/<g class="node/g) ?? []).length, g.nodes.length);
  const again = buildGraph(m, { focus: accounts, from, to, answer: true });
  assert.deepEqual(again, g, '同一張圖每次排出來都一樣');
  const inner = g.nodes.find((n) => n.expandable);
  if (inner) {
    const g2 = buildGraph(m, { focus: accounts, expanded: [inner.id], from, to, answer: true });
    assert.ok(g2.nodes.length >= g.nodes.length);
  }
});

test('答案與判定成績', () => {
  const inst = computed.truth.instances.find((i) => computed.report.instances.find((r) => r.instance_id === i.instance_id)?.detected)!;
  const rep = computed.report.instances.find((r) => r.instance_id === inst.instance_id)!;
  const a = m.alertById.get(rep.alert_id!)!;
  assert.equal(truthOfAlert(m, a).kind, 'instance');
  const s = decisionScore({ [a.alert_id]: { decision: '申報', at: '' }, X: { decision: '結案', at: '' }, Y: { decision: '觀察', at: '' } }, (id) => id === a.alert_id);
  assert.deepEqual(s, { total: 2, correct: 2, missedTrue: 0 });
  assert.equal(wan(1_880_000), '188 萬');
  assert.equal(wan(950), '950 元');
});
