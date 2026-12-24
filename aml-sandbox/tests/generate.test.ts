// 世界產生器：可重現、餘額不為負、答案不外洩、注入的交易符合參數（M0–M2）。

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDate, parseIso } from '../core/calendar.ts';
import { buildConfig, configHash } from '../core/config.ts';
import { csvToTxns, txnsToCsv } from '../core/csv.ts';
import { generateWorld } from '../core/generate.ts';
import { CTR_THRESHOLD } from '../core/scenarios.ts';
import type { Txn } from '../core/types.ts';

const tiny = (seed = 42, extra = {}) => generateWorld(buildConfig({ world: { preset: 'tiny', seed }, ...extra }).config);

test('同種子同設定，輸出完全相同；換種子就不同', () => {
  const a = tiny(42);
  const b = tiny(42);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(txnsToCsv(a.world.transactions), txnsToCsv(b.world.transactions));
  const c = tiny(43);
  assert.notEqual(txnsToCsv(a.world.transactions), txnsToCsv(c.world.transactions));
  assert.equal(a.world.meta.config_hash, configHash(buildConfig({ world: { preset: 'tiny', seed: 42 } }).config));
});

test('tiny 規模與輸出檔頭', () => {
  const { world } = tiny();
  assert.equal(world.persons.length, 200);
  assert.equal(world.companies.length, 20);
  assert.ok(world.accounts.length > 300 && world.accounts.length < 460);
  assert.ok(world.transactions.length > 3000);
  assert.equal(world.meta.seed, 42);
  assert.equal(world.meta.generator_version, '0.2.0');
  assert.ok(world.persons.every((p) => p.name.endsWith('（虛構）')));
});

test('交易依時間排序、編號連續、都在模擬期間內', () => {
  const { world } = tiny();
  const start = parseDate(world.meta.start);
  const end = parseDate('2026-02-01');
  world.transactions.forEach((t, i) => {
    assert.equal(t.txn_id, `T${String(i + 1).padStart(8, '0')}`);
    if (i) assert.ok(t.ts >= world.transactions[i - 1].ts);
    assert.ok(t.ts >= start && t.ts < end, t.txn_id);
    assert.ok(Number.isInteger(t.amount) && t.amount > 0);
  });
});

test('資金守恆：每個帳戶期初 + 流入 − 流出 從頭到尾都不為負', () => {
  for (const seed of [1, 2, 3]) {
    const { world } = tiny(seed);
    const bal = new Map(world.accounts.map((a) => [a.account_id, a.opening_balance]));
    for (const t of world.transactions) {
      const v = bal.get(t.account_id)! + (t.direction === 'IN' ? t.amount : -t.amount);
      assert.ok(v >= 0, `${t.account_id} 在 ${t.txn_id} 變成 ${v}`);
      bal.set(t.account_id, v);
    }
  }
});

test('行內轉帳雙方各一筆、金額相同', () => {
  const { world } = tiny();
  const byKey = new Map<string, number>();
  for (const t of world.transactions) {
    if (!t.counterparty_account) continue;
    const key = [t.ts, t.amount, ...[t.account_id, t.counterparty_account].sort()].join('|');
    byKey.set(key, (byKey.get(key) ?? 0) + (t.direction === 'IN' ? 1 : -1));
  }
  for (const [k, v] of byKey) assert.equal(v, 0, k);
});

test('洩題測試：規則引擎讀得到的資料裡沒有答案欄位', () => {
  const { world } = tiny();
  const allowedTxn = new Set(['txn_id', 'ts', 'account_id', 'direction', 'amount', 'channel', 'txn_type', 'counterparty_account', 'counterparty_ext', 'counterparty_country', 'operator_person_id', 'branch', 'memo', 'invoice_value', 'market_value', 'goods_category', 'counterparty_name']);
  for (const t of world.transactions) for (const k of Object.keys(t)) assert.ok(allowedTxn.has(k), `交易多了欄位 ${k}`);
  const text = JSON.stringify([world.accounts, world.persons, world.companies]) + txnsToCsv(world.transactions);
  for (const word of ['_scenario', 'scenario', 'instance', 'decoy', '人頭', '主嫌', 'S01-', 'D01-']) assert.ok(!text.includes(word), `資料檔出現 ${word}`);
});

test('CSV 讀回來和原本相同', () => {
  const { world } = tiny();
  const back = csvToTxns(txnsToCsv(world.transactions));
  assert.deepEqual(back, world.transactions);
});

test('答案檔：每個實例的交易都存在、都屬於涉案或被害人帳戶、時間在起訖內', () => {
  const { world, truth } = generateWorld(buildConfig({ world: { preset: 'small', seed: 5 } }).config);
  const byId = new Map(world.transactions.map((t) => [t.txn_id, t]));
  assert.ok(truth.instances.length >= 35);
  for (const inst of truth.instances) {
    const allowed = new Set([...inst.accounts, ...(inst.victims ?? [])]);
    for (const c of inst.core_accounts) assert.ok(inst.accounts.includes(c));
    for (const id of inst.txn_ids) {
      const t = byId.get(id)!;
      assert.ok(t, id);
      assert.ok(allowed.has(t.account_id), `${inst.instance_id} 的 ${id} 不屬於涉案帳戶`);
      assert.ok(t.ts >= parseIso(inst.start) && t.ts <= parseIso(inst.end));
    }
  }
  const owners = truth.instances.flatMap((i) => i.core_accounts);
  assert.equal(new Set(owners).size, owners.length, '同一個核心帳戶不會出現在兩個實例');
});

// ---- 每個情境的注入交易符合參數 ----

function worldOf(s: string, d: number, n = 12, seed = 9) {
  return generateWorld(buildConfig({
    world: { preset: 'small', seed },
    injection: { laundering_instances: n, decoy_ratio: 0, difficulty: { [d]: 1 }, scenario_mix: { [s]: 1 } },
  }).config);
}

function txnsOf(world: ReturnType<typeof worldOf>['world'], ids: string[]): Txn[] {
  const byId = new Map(world.transactions.map((t) => [t.txn_id, t]));
  return ids.map((id) => byId.get(id)!);
}

test('S01 分散存款：每筆都低於 50 萬、筆數與總額符合參數', () => {
  for (const d of [1, 5]) {
    const { world, truth } = worldOf('S01', d);
    for (const inst of truth.instances) {
      const deps = txnsOf(world, inst.txn_ids).filter((t) => t.txn_type === '現金存款');
      assert.equal(deps.length, inst.params.deposits);
      assert.ok(deps.every((t) => t.amount < CTR_THRESHOLD && t.channel === '臨櫃' && t.branch));
      assert.equal(deps.reduce((s, t) => s + t.amount, 0), inst.params.total);
    }
  }
});

test('S02 人頭帳戶：被害人匯入後轉走或 ATM 提領，流出不超過流入', () => {
  const { world, truth } = worldOf('S02', 1);
  for (const inst of truth.instances) {
    const mule = inst.core_accounts[0];
    const t = txnsOf(world, inst.txn_ids).filter((x) => x.account_id === mule);
    const ins = t.filter((x) => x.direction === 'IN').reduce((s, x) => s + x.amount, 0);
    const outs = t.filter((x) => x.direction === 'OUT').reduce((s, x) => s + x.amount, 0);
    assert.ok(outs <= ins && outs > ins * 0.9, `${inst.instance_id} 流入 ${ins} 流出 ${outs}`);
    assert.equal(t.filter((x) => x.direction === 'IN').length, inst.params.victims);
    assert.ok(t.some((x) => x.channel === 'ATM' && x.txn_type === '現金提款'));
  }
});

test('S03 靜止戶：用的是靜止戶，流入總額等於參數', () => {
  const { world, truth } = worldOf('S03', 2, 6);
  const acc = new Map(world.accounts.map((a) => [a.account_id, a]));
  for (const inst of truth.instances) {
    assert.equal(acc.get(inst.core_accounts[0])!.status, '靜止戶');
    const ins = txnsOf(world, inst.txn_ids).filter((x) => x.direction === 'IN');
    assert.equal(ins.reduce((s, x) => s + x.amount, 0), inst.params.total);
  }
});

test('S04 扇入：不同來源數符合參數，集中帳戶最後轉出', () => {
  const { world, truth } = worldOf('S04', 1);
  for (const inst of truth.instances) {
    const hub = inst.core_accounts[0];
    const t = txnsOf(world, inst.txn_ids).filter((x) => x.account_id === hub);
    const sources = new Set(t.filter((x) => x.direction === 'IN').map((x) => x.counterparty_account ?? x.counterparty_ext));
    assert.equal(sources.size, inst.params.sources);
    assert.ok(t.at(-1)!.direction === 'OUT');
  }
});

test('S05 扇出：去向數符合參數', () => {
  const { world, truth } = worldOf('S05', 1);
  for (const inst of truth.instances) {
    const hub = inst.core_accounts[0];
    const outs = txnsOf(world, inst.txn_ids).filter((x) => x.account_id === hub && x.direction === 'OUT');
    assert.equal(new Set(outs.map((x) => x.counterparty_account ?? x.counterparty_ext)).size, inst.params.recipients);
  }
});

test('S06 多層轉帳：層數符合參數，每一層金額遞減、時間遞增', () => {
  for (const d of [1, 5]) {
    const { world, truth } = worldOf('S06', d);
    for (const inst of truth.instances) {
      assert.equal(inst.core_accounts.length, inst.params.layers);
      const hops = txnsOf(world, inst.txn_ids).filter((x) => x.direction === 'OUT' && x.counterparty_account);
      assert.equal(hops.length, inst.core_accounts.length - 1);
      for (let i = 1; i < hops.length; i++) {
        assert.ok(hops[i].amount < hops[i - 1].amount);
        assert.ok(hops[i].ts > hops[i - 1].ts);
        assert.equal(hops[i].account_id, hops[i - 1].counterparty_account);
      }
    }
  }
});

test('難度越高，S01 每筆越不貼近 50 萬、拉得越長', () => {
  const easy = worldOf('S01', 1).truth.instances;
  const hard = worldOf('S01', 5).truth.instances;
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(avg(hard.map((i) => i.params.days as number)) > avg(easy.map((i) => i.params.days as number)));
  assert.ok(avg(hard.map((i) => (i.params.per_txn_ratio as number[])[1])) < avg(easy.map((i) => (i.params.per_txn_ratio as number[])[1])));
});

test('干擾案例：D01–D09 都會出現，帳戶不和洗錢案重疊', () => {
  const { truth } = generateWorld(buildConfig({ world: { preset: 'small', seed: 3 } }).config);
  const types = new Set(truth.decoys.map((d) => d.type));
  for (const k of ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09']) assert.ok(types.has(k), k);
  const laundering = new Set(truth.instances.flatMap((i) => i.accounts));
  for (const d of truth.decoys) for (const a of d.accounts) assert.ok(!laundering.has(a));
});

test('設定檢查', () => {
  assert.throws(() => buildConfig({ world: { preset: 'huge' as never } }), /未知的規模預設/);
  assert.throws(() => buildConfig({ world: { months: 30 } }), /1–24/);
  const { warnings } = buildConfig({ injection: { scenario_mix: { S01: 1, S99: 1 } } });
  assert.ok(warnings.some((w) => w.includes('S99')));
});
