// M6：圖形規則、實體連結、名單、統計規則的邊界測試，以及字串相似度、關係群、權重校準、每種情境都抓得到。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDate } from '../core/calendar.ts';
import { applyWeights, tallyRules } from '../core/calibrate.ts';
import { buildConfig, type PartialConfig } from '../core/config.ts';
import { generateWorld } from '../core/generate.ts';
import { engineInput, runPipeline } from '../core/pipeline.ts';
import { buildRelations, UnionFind } from '../core/relations.ts';
import { buildIndex, runRules, type RuleSet } from '../core/rules.ts';
import { jaroWinkler, normalizeName } from '../core/strings.ts';
import type { Account, Person, Txn } from '../core/types.ts';
import { account, cashIn, company, COUNTRIES, DAY, extIn, extOut, HOUR, input, person, T0, txn } from './fixtures.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const run = (id: string, i: ReturnType<typeof input>) => runRules(RULES, buildIndex(i), { only: [id] });

const people = (n: number, extra: Partial<Person> = {}) => Array.from({ length: n }, (_, i) => ({ ...person(`P${i + 1}`), ...extra, phone_id: `PH${i + 1}` }));
const accts = (n: number, extra: Partial<Account> = {}) => Array.from({ length: n }, (_, i) => account(`A${i + 1}`, `P${i + 1}`, extra));
/** 行內轉帳：兩邊各一筆 */
const xfer = (from: string, to: string, amount: number, ts: number): Txn[] => [
  txn(from, 'OUT', amount, ts, { counterparty_account: to }),
  txn(to, 'IN', amount, ts, { counterparty_account: from }),
];

test('Jaro–Winkler 與名字正規化', () => {
  assert.equal(jaroWinkler('MARTHA', 'MARHTA').toFixed(4), '0.9611');
  assert.equal(jaroWinkler('DIXON', 'DICKSONX').toFixed(4), '0.8133');
  assert.equal(jaroWinkler('abc', 'abc'), 1);
  assert.equal(jaroWinkler('', 'abc'), 0);
  assert.equal(normalizeName('陳 志‧明（虛構）'), '陳志明');
});

test('Union-Find 與關係群：同地址、代辦、密集轉帳會串在一起', () => {
  const uf = new UnionFind();
  uf.union('a', 'b');
  uf.union('c', 'd');
  uf.union('b', 'd');
  assert.equal(uf.find('a'), uf.find('c'));
  assert.notEqual(uf.find('a'), uf.find('e'));
  const ps = people(4).map((p, i) => ({ ...p, address_id: i < 2 ? 'ADDR1' : `ADDR${i + 5}` }));
  const accs = accts(4);
  const t = [txn('A3', 'IN', 300_000, T0, { txn_type: '現金存款', channel: '臨櫃', operator_person_id: 'P2' }), ...xfer('A3', 'A4', 200_000, T0), ...xfer('A3', 'A4', 200_000, T0 + DAY), ...xfer('A3', 'A4', 200_000, T0 + 2 * DAY)];
  const r = buildRelations(ps, [], accs, t);
  assert.equal(new Set(['P1', 'P2', 'P3', 'P4'].map((x) => r.groupOf.get(x))).size, 1);
  assert.ok(r.links.get('P3')!.some((l) => l.kind === '密集轉帳' && l.other === 'P4'));
});

test('R09 多層路徑：每層 48 小時內轉走才算', () => {
  const chain = (gap: number) => [extIn('A1', 1_000_000, T0), ...xfer('A1', 'A2', 980_000, T0 + 5 * HOUR), ...xfer('A2', 'A3', 960_000, T0 + 5 * HOUR + gap), extOut('A3', 940_000, T0 + 5 * HOUR + 2 * gap)];
  const hits = run('R09', input(chain(10 * HOUR), accts(3), people(3)));
  assert.deepEqual([...new Set(hits.map((h) => h.subject))].sort(), ['A1', 'A2', 'A3']);
  assert.equal(run('R09', input(chain(49 * HOUR), accts(3), people(3))).filter((h) => h.metrics.length >= 4).length, 0);
});

test('R10 循環金流：繞一圈回來、回流 ≥ 50%、至少 3 段', () => {
  const loop = (back: number) => [...xfer('A1', 'A2', 1_000_000, T0), ...xfer('A2', 'A3', 900_000, T0 + DAY), ...xfer('A3', 'A1', back, T0 + 2 * DAY)];
  assert.ok(run('R10', input(loop(800_000), accts(3), people(3))).some((h) => h.subject === 'A1' && h.metrics.length === 3));
  assert.equal(run('R10', input(loop(400_000), accts(3), people(3))).length, 0, '回流只有 40%');
  assert.equal(run('R10', input([...xfer('A1', 'A2', 1_000_000, T0), ...xfer('A2', 'A1', 900_000, T0 + DAY)], accts(2), people(2))).length, 0, '只有兩段');
  // 經過同一個境外帳戶也算
  const viaForeign = [txn('A1', 'OUT', 1_000_000, T0, { counterparty_ext: 'QM-****0001', counterparty_country: 'QM', txn_type: '跨境匯款' }), txn('A2', 'IN', 950_000, T0 + DAY, { counterparty_ext: 'QM-****0001', counterparty_country: 'QM', txn_type: '跨境匯款' }), ...xfer('A2', 'A1', 900_000, T0 + 2 * DAY)];
  assert.ok(run('R10', input(viaForeign, accts(2), people(2))).length > 0);
});

test('R11 發票偏離、R12 營業項目不符', () => {
  const trade = (invoice: number, market: number, goods = '電子零件') => txn('A1', 'IN', invoice, T0, { txn_type: '跨境匯款', channel: 'SWIFT', invoice_value: invoice, market_value: market, goods_category: goods, counterparty_country: 'QM' });
  const co = [company('C1', '貿易')];
  const acc = [account('A1', 'C1', { owner_type: 'company' })];
  const i = (t: Txn) => input([t], acc, [], { companies: co });
  assert.equal(run('R11', i(trade(2_000_000, 1_000_000))).length, 1);
  assert.equal(run('R11', i(trade(1_000_000, 2_000_000))).length, 1, '低報也算');
  assert.equal(run('R11', i(trade(1_900_000, 1_000_000))).length, 0);
  assert.equal(run('R12', i(trade(500_000, 500_000, '藝術品'))).length, 1);
  assert.equal(run('R12', i(trade(500_000, 500_000, '電子零件'))).length, 0);
});

test('R13 同一境外帳戶匯給 5 位以上客戶', () => {
  const t = (n: number) => Array.from({ length: n }, (_, k) => txn(`A${k + 1}`, 'IN', 400_000, T0 + k * DAY, { txn_type: '跨境匯款', counterparty_ext: 'QZ-****7777', counterparty_country: 'QZ' }));
  assert.equal(new Set(run('R13', input(t(5), accts(5), people(5))).map((h) => h.subject)).size, 5);
  assert.equal(run('R13', input(t(4), accts(4), people(4))).length, 0);
});

test('R14 代辦人：同一人替 3 個不同戶名辦大額現金', () => {
  const dep = (acc: string, op: string, amount = 200_000) => txn(acc, 'IN', amount, T0, { txn_type: '現金存款', channel: '臨櫃', operator_person_id: op });
  const ps = [...people(3), person('P9')];
  const accs = [...accts(3), account('A9', 'P9')];
  const hits = run('R14', input([dep('A1', 'P9'), dep('A2', 'P9'), dep('A3', 'P9')], accs, ps));
  assert.ok(hits.some((h) => h.subject === 'A9'), '代辦人自己的帳戶也命中');
  assert.equal(run('R14', input([dep('A1', 'P9'), dep('A2', 'P9')], accs, ps)).length, 0);
  assert.equal(run('R14', input([dep('A1', 'P1'), dep('A2', 'P2'), dep('A3', 'P3')], accs, ps)).length, 0, '本人辦理不算');
  assert.equal(run('R14', input([dep('A1', 'P9', 99_999), dep('A2', 'P9'), dep('A3', 'P9')], accs, ps)).length, 0, '不是大額');
});

test('R15 同地址 5 位客戶、其中 3 位 60 天內開戶', () => {
  const ps = people(5, { address_id: 'ADDR7' });
  const opens = (recent: number) => accts(5).map((a, i) => ({ ...a, open_date: i < recent ? '2026-02-10' : '2019-05-01' }));
  const t = (accs: Account[]) => accs.map((a) => extIn(a.account_id, 1000, parseDate('2026-03-01')));
  const hits = run('R15', input(t(opens(3)), opens(3), ps));
  assert.equal(new Set(hits.map((h) => h.subject)).size, 3);
  assert.equal(run('R15', input(t(opens(2)), opens(2), ps)).length, 0);
});

test('R16 提前還款一半以上、錢來自別人', () => {
  const ps = people(2);
  const accs = [...accts(2), account('L1', 'P1', { type: '房貸', loan_balance: 1_000_000 })];
  const repay = (from: string, amount: number) => [txn(from, 'OUT', amount, T0, { counterparty_account: 'L1', txn_type: '貸款還款' }), txn('L1', 'IN', amount, T0, { counterparty_account: from, txn_type: '貸款還款' })];
  assert.equal(run('R16', input(repay('A2', 500_000), accs, ps)).length, 1, '別人的帳戶直接還');
  assert.equal(run('R16', input(repay('A1', 500_000), accs, ps)).length, 0, '本人的錢');
  assert.equal(run('R16', input([extIn('A1', 500_000, T0 - DAY), ...repay('A1', 500_000)], accs, ps)).length, 1, '還款前剛收到外來的錢');
  assert.equal(run('R16', input(repay('A2', 499_999), accs, ps)).length, 0);
});

test('R17 高風險地區、R18 跨境入帳即提現、R19 非營利團體匯往衝突地區', () => {
  const x = (amount: number, ts: number, country = 'QZ', dir: Txn['direction'] = 'IN', acc = 'A1') => txn(acc, dir, amount, ts, { txn_type: '跨境匯款', counterparty_ext: `${country}-****1`, counterparty_country: country });
  const i = (t: Txn[]) => input(t, undefined, undefined, { countries: COUNTRIES });
  assert.equal(run('R17', i([x(500_000, T0)])).length, 1);
  assert.equal(run('R17', i([x(499_999, T0)])).length, 0);
  assert.equal(run('R17', i([x(500_000, T0, 'QM')])).length, 0, '一般國家不算');
  assert.ok(run('R17', i(Array.from({ length: 5 }, (_, k) => x(400_000, T0 + k * DAY)))).length >= 1, '累計 200 萬');
  const cash = (amount: number, ts: number) => txn('A1', 'OUT', amount, ts, { txn_type: '現金提款', channel: '臨櫃' });
  assert.equal(run('R18', i([x(300_000, T0), cash(210_000, T0 + 20 * HOUR)])).length, 1);
  assert.equal(run('R18', i([x(300_000, T0), cash(210_000, T0 + 25 * HOUR)])).length, 0);
  const npo = input([x(1_000_000, T0, 'QZ', 'OUT', 'N1')], [account('N1', 'C1', { owner_type: 'company' })], [], { companies: [company('C1', '非營利團體')], countries: COUNTRIES });
  assert.equal(run('R19', npo).length, 1);
  const shop = input([x(1_000_000, T0, 'QZ', 'OUT', 'N1')], [account('N1', 'C1', { owner_type: 'company' })], [], { companies: [company('C1', '零售')], countries: COUNTRIES });
  assert.equal(run('R19', shop).length, 0, '不是非營利團體');
});

test('R20 名單相似：一模一樣或只差空白會命中，不像的不會', () => {
  const wl = { watchlist: [{ entry_id: 'W1', listed_name: '鼎新宏達貿易有限公司（虛構）', kind: 'company' as const }] };
  const t = (name: string) => [txn('A1', 'OUT', 100_000, T0, { txn_type: '跨境匯款', counterparty_name: name, counterparty_country: 'QM' })];
  assert.equal(run('R20', input(t('鼎新宏達貿易有限公司（虛構）'), undefined, undefined, wl)).length, 1);
  assert.equal(run('R20', input(t('鼎新 宏達貿易有限公司'), undefined, undefined, wl)).length, 1);
  assert.equal(run('R20', input(t('鼎新宏昌貿易有限公司'), undefined, undefined, wl)).length, 1, '長名字差一個字仍然很像');
  assert.equal(run('R20', input(t('Pacific Supply Ltd.'), undefined, undefined, wl)).length, 0);
});

test('R21 金額相近、間隔固定', () => {
  const seq = (spread: number, gapJitter = 0) => Array.from({ length: 5 }, (_, k) => cashIn('A1', Math.round(100_000 * (1 + (k % 2 ? spread : 0))), T0 + k * 24 * HOUR + (k % 2 ? gapJitter : 0)));
  assert.equal(run('R21', input(seq(0.005))).length, 1);
  assert.equal(run('R21', input(seq(0.03))).length, 0, '金額差 3%');
  assert.equal(run('R21', input(seq(0.005, 12 * HOUR))).length, 0, '間隔忽長忽短');
});

test('R24 收入不符：30 天流入是申報月收入 10 倍以上', () => {
  const t = (amount: number) => [extIn('A1', amount, T0)];
  assert.equal(run('R24', input(t(400_000))).length, 1); // 月收入 4 萬
  assert.equal(run('R24', input(t(399_999))).length, 0);
});

test('權重校準：權重 = (真命中 + 1) / (總命中 + 2)，不同種子', () => {
  const runs = [11, 12].map((seed) => {
    const { world, truth } = generateWorld(buildConfig({ world: { preset: 'tiny', seed }, injection: { laundering_instances: 10 } }).config);
    return { truth, hits: runPipeline(engineInput(world), truth, RULES).hits, accounts: world.accounts };
  });
  const tally = tallyRules(RULES, runs);
  for (const t of tally) {
    assert.ok(t.weight_after > 0 && t.weight_after < 1);
    assert.equal(t.weight_after, Math.round(((t.true_hits + 1) / (t.hits + 2)) * 1000) / 1000);
  }
  const calibrated = applyWeights(RULES, tally, '校準');
  assert.equal(calibrated.rules.length, RULES.rules.length);
  assert.notEqual(calibrated.rules.find((r) => r.id === 'R03')!.weight, undefined);
});

test('M6 完成標準：S01–S16 每一種在 bench-easy 上都至少有一條規則抓得到', () => {
  const def = JSON.parse(readFileSync(new URL('../bench/bench-easy.json', import.meta.url), 'utf8')) as { config: PartialConfig };
  const hit: Record<string, number> = {};
  const total: Record<string, number> = {};
  for (const seed of [1001, 1002]) {
    const { world, truth } = generateWorld(buildConfig({ ...def.config, world: { ...def.config.world, seed } }).config);
    const r = runPipeline(engineInput(world), truth, RULES).report;
    for (const [k, v] of Object.entries(r.recall_by_scenario)) {
      hit[k] = (hit[k] ?? 0) + v.hit;
      total[k] = (total[k] ?? 0) + v.total;
    }
  }
  for (let i = 1; i <= 16; i++) {
    const s = `S${String(i).padStart(2, '0')}`;
    assert.ok(total[s] > 0, `${s} 沒有被注入`);
    assert.ok(hit[s] > 0, `${s} 一件都沒抓到`);
  }
  const s0106 = ['S01', 'S02', 'S03', 'S04', 'S05', 'S06'];
  const rate = s0106.reduce((a, s) => a + hit[s], 0) / s0106.reduce((a, s) => a + total[s], 0);
  assert.ok(rate >= 0.9, `S01–S06 偵測率 ${rate}`);
});
