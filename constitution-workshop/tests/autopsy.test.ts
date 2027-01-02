// RULES 第 14、19 節：制憲會議與驗屍報告。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Setup } from '../core/api.ts';
import { autopsy, runBatch } from '../core/autopsy.ts';
import { signatures } from '../core/convention.ts';
import { runHistory } from '../core/history.ts';
import { JIA, YI, loadContent, setupOf } from '../tools/sim.ts';

const content = loadContent();
const scores = (setup: Setup) => signatures(content, setup).map((s) => [s.faction, s.score, s.signs]);

test('signatures 手算：甲', () => {
  assert.deepEqual(scores(setupOf(JIA)), [
    ['old_guard', -4, false], ['military', 6, true], ['majority', 18, true], ['minority', -18, false], ['reformers', -11, false],
  ]);
});

test('signatures 手算：甲加兩項交換、兩欄模糊', () => {
  const setup: Setup = { ...setupOf(JIA), deals: ['amnesty', 'army_budget'], vague: ['amend', 'electoral'] };
  assert.deepEqual(scores(setup), [
    ['old_guard', 1, false], ['military', 8, true], ['majority', 15, true], ['minority', -13, false], ['reformers', -13, false],
  ]);
  const reasons = signatures(content, setup).find((s) => s.faction === 'reformers')!.reasons;
  assert.ok(reasons.every((r) => r.score !== 0));
  assert.deepEqual(reasons.map((r) => r.score), [...reasons.map((r) => r.score)].sort((a, b) => a - b));
  assert.deepEqual(reasons.find((r) => r.from === 'amnesty'), { from: 'amnesty', score: -3 });
  assert.equal(reasons.find((r) => r.from === 'amend'), undefined); // −1 → 0
});

test('交換或模糊超過上限、重複、國情打錯要報錯', () => {
  const base = setupOf(JIA);
  assert.throws(() => signatures(content, { ...base, deals: ['amnesty', 'army_budget', 'rights_list'] }), /交換/);
  assert.throws(() => signatures(content, { ...base, vague: ['amend', 'amend'] }), /模糊/);
  assert.throws(() => runHistory(content, { ...base, context: { ...base.context, army: 3 as 2 } }, 1), /國情/);
});

test('runBatch：種子固定 1..games', () => {
  const setup = setupOf(YI);
  const signers = ['minority', 'reformers'] as const;
  const games = [1, 2, 3, 4, 5].map((seed) => runHistory(content, setup, seed, signers));
  const batch = runBatch(content, setup, signers, 5);
  assert.equal(batch.survived, games.filter((h) => !h.ended).length / 5);
  assert.equal(batch.medianLifespan, games.map((h) => h.lifespan).sort((a, b) => a - b)[2]);
  assert.equal(batch.quality, games.reduce((s, h) => s + h.quality, 0) / 5);
});

test('autopsy：關鍵紀錄來自這一局；反事實等於獨立重跑；欄位最多三個', () => {
  const kinds = new Set<string>();
  let counterfactuals = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const setup: Setup = seed % 2 ? setupOf(JIA) : { ...setupOf(YI), vague: ['emergency', 'courts'] };
    const history = runHistory(content, setup, seed);
    const report = autopsy(content, setup, history, 5);
    const entries = [...history.crises.flatMap((c) => c.log), ...history.peace.flatMap((p) => p.log)];
    if (report.turning) {
      const { turning } = report;
      kinds.add(turning.kind);
      assert.ok(turning.entries.length > 0 && turning.entries.every((e) => entries.includes(e)));
      assert.ok(turning.fields.length <= 3);
      if (history.ended) assert.deepEqual([turning.kind, turning.quarter], ['ended', history.ended.quarter]);
    } else assert.ok(!history.ended && history.crises.every((c) => !c.bad));
    assert.ok(report.saves.length <= 3);
    for (const save of report.saves) for (const { entry } of save.examples) assert.ok(entries.includes(entry));
    assert.deepEqual(report.original, runBatch(content, setup, history.signers, 5));
    for (const c of report.counterfactuals) {
      counterfactuals++;
      const changed: Setup = { ...setup, constitution: { ...setup.constitution, [c.field]: c.to }, vague: setup.vague.filter((f) => f !== c.field) };
      assert.equal(c.from, setup.constitution[c.field]);
      assert.notEqual(c.to, c.from);
      assert.deepEqual(c.batch, runBatch(content, changed, history.signers, 5));
      assert.equal(c.signers, signatures(content, changed).filter((s) => s.signs).length);
    }
    const options = (report.turning?.fields ?? []).reduce((n, f) => n + content.clauses[f].options.length - 1, 0);
    assert.equal(report.counterfactuals.length, options);
  }
  assert.ok(kinds.has('ended') && kinds.has('bad'), [...kinds].join());
  assert.ok(counterfactuals > 0);
});

test('承平期才停止適用的：驗屍找得到紀錄與相關條文；名存實亡列出法院被補滿的那一場', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 400; seed++) {
    const setup = setupOf(seed % 2 ? JIA : YI);
    const history = runHistory(content, setup, seed);
    const cause = history.ended?.cause;
    if (!cause || seen.has(cause) || history.peace.length !== history.crises.length) continue;
    seen.add(cause);
    const turning = autopsy(content, setup, history, 1).turning!;
    assert.equal(turning.outcome, cause);
    assert.equal(turning.crisis, null);
    assert.ok(turning.entries.length > 0 && turning.fields.length > 0);
    assert.equal(turning.since !== undefined, cause === 'hollowed');
    if (turning.since) {
      const filled = history.crises.find((c) => c.id === turning.since!.crisis)!;
      assert.ok(filled.captured && turning.fields.includes('courts') && turning.entries.every((e) => filled.log.includes(e)));
    }
  }
  assert.ok(seen.has('hollowed') && seen.size >= 2, [...seen].join());
});
