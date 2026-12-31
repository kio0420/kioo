// T06：可重現、順序無關、一季一件事、憲法停止、嚇阻紀錄，以及 core 的禁用項目。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { die } from '../core/rng.ts';
import { resist } from '../core/actors.ts';
import { judge } from '../core/judge.ts';
import { OUTCOME_NAMES, runCrisis } from '../core/run.ts';
import type { RunOptions } from '../core/run.ts';
import { ACTORS, FIELDS } from '../core/types.ts';
import type { ActionEntry, Constitution, Content, CrisisId, Game, LogEntry } from '../core/types.ts';
import { JIA, YI, loadContent, rows } from '../tools/sim.ts';

const content = loadContent();
const CRISIS_IDS: CrisisId[] = ['K1', 'K2', 'K3', 'K4'];
const acted = (log: LogEntry[]) => log.filter((e): e is ActionEntry => e.kind !== 'outcome');

function* games(seeds: number, extra: Omit<RunOptions, 'seed'> = {}, c: Content = content) {
  for (const con of [JIA, YI])
    for (const k of CRISIS_IDS)
      for (let seed = 1; seed <= seeds; seed++) yield { con, k, seed, r: runCrisis(c, con, k, { seed, ...extra }) };
}

test('同一種子結果相同；決定順序倒過來也完全相同', () => {
  const reversed = ACTORS.filter((a) => a !== 'court').reverse();
  for (const opts of [{}, { precedent: -3, loyalty: { executive: 0, majority: 0 } }]) {
    for (const { con, k, seed, r } of games(60, opts)) {
      assert.deepEqual(runCrisis(content, con, k, { seed, ...opts }), r);
      assert.deepEqual(runCrisis(content, con, k, { seed, ...opts, order: reversed }), r);
    }
  }
});

test('只改一條，其他骰子不變：每顆骰子只由種子、危機、季、事件名稱決定', () => {
  let checked = 0;
  for (const field of FIELDS) {
    const con: Constitution = { ...JIA, [field]: YI[field] };
    for (const k of CRISIS_IDS)
      for (let seed = 1; seed <= 30; seed++)
        for (const e of runCrisis(content, con, k, { seed }).log) {
          if (e.roll === undefined) continue;
          const name = e.kind === 'outcome'
            ? { negotiation: '協商', election: '改選', third_term: '大選', new_government: '', emergency_lapsed: '' }[e.event]
            : e.kind === 'seized' || e.kind === 'failed' ? `衝突${e.actor}${e.action}` : `判決${e.action}`;
          assert.equal(e.roll, die(seed, k, e.quarter, name));
          checked++;
        }
  }
  assert.ok(checked > 100);
});

test('一人一季最多做一件事，搶輸的記為落空', () => {
  let moot = 0;
  for (const { r } of games(100)) {
    const seen = new Set<string>();
    for (const e of acted(r.log)) {
      if (e.kind === 'deterred') continue;
      const key = `${e.quarter}/${e.actor}`;
      assert.ok(!seen.has(key), key);
      seen.add(key);
      if (e.kind === 'moot') {
        moot++;
        assert.ok(e.by && e.by !== e.actor);
      }
    }
  }
  assert.ok(moot > 0);
});

test('想做違憲的事但不划算，記為被嚇阻，附出面者與 S', () => {
  let found = 0;
  for (const { r } of games(30))
    for (const e of acted(r.log).filter((e) => e.kind === 'deterred')) {
      found++;
      assert.equal(e.verdict, 'unlawful');
      assert.ok(e.backers && typeof e.sanction === 'number');
      assert.notEqual(e.clause, undefined);
    }
  assert.ok(found > 0);
});

test('ended 只在延後選舉或武力奪權得逞時為真', () => {
  const stops = (log: LogEntry[]) =>
    acted(log).some((e) => (e.action === 'coup' || e.action === 'postpone_election') && ['done', 'allowed', 'seized'].includes(e.kind));
  // 高壓開局，再加一組測試專用參數：沒人守憲法、軍方力量極大
  const weak = structuredClone(content);
  weak.params.power.military = 100;
  const nobody = Object.fromEntries(ACTORS.map((a) => [a, 0]));
  let ended = 0, normal = 0;
  for (const [c, opts] of [[content, {}], [content, { precedent: -3, loyalty: nobody }], [weak, { precedent: -3, loyalty: nobody }]] as const)
    for (const { r } of games(60, opts, c)) {
      assert.equal(r.ended, stops(r.log));
      assert.ok(OUTCOME_NAMES[r.outcome]);
      if (r.ended) ended++;
      else normal++;
    }
  assert.ok(ended > 0 && normal > 0);
});

test('制裁：同陣營不出面；法院擋下過同一件事，協調 +2', () => {
  const g = {
    content, con: JIA, H: 0, ruled: {}, ctx: { aligned: true, done: new Set() }, loyalty: content.params.loyalty,
  } as unknown as Game;
  const before = resist(g, 'executive', 'amend');
  assert.ok(!before.backers.includes('majority'));
  g.ruled.amend = false;
  assert.ok(resist(g, 'executive', 'amend').sanction > before.sanction);
});

test('中文表：每一筆紀錄都能印出', () => {
  for (const { r } of games(20)) for (const row of rows(content, r.log)) assert.doesNotMatch(row.join('|'), /undefined|NaN/);
});

test('core 不得出現 Math.random、Date、node:、console', () => {
  const dir = new URL('../core/', import.meta.url);
  const files = readdirSync(dir);
  assert.ok(files.length >= 6);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /Math\.random|\bDate\b|node:|\bconsole\b/, f);
});

test('T07：公投沒過，首長不能靠直接公投改憲', () => {
  const con: Constitution = { ...JIA, amend: 'referendum' };
  const ctx = { assembly_consent: false, done: new Set<string>() };
  assert.equal(judge(content, con, 'executive', 'amend', { ...ctx, referendum_yes: true }).verdict, 'grey');
  assert.equal(judge(content, con, 'executive', 'amend', { ...ctx, referendum_yes: false }).verdict, 'unlawful');
});
