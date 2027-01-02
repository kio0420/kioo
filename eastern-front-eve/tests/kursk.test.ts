// 東線戰前推演 T05：庫斯克模型、單邊模擬與曲線圖。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { attack, BASE, dayOf, defense, drawParams, EARLIEST_WEEK, WEEKS } from '../core/kursk/model.ts';
import { simulate, type Decision } from '../core/kursk/sim.ts';
import { build } from '../tools/kursk-curve.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('BASE 的 16 週攻擊力、防禦力與 kursk.py 一致', () => {
  const paper: { day: number; attack: number; defense: number }[] = JSON.parse(read('./kursk-paper.json'));
  assert.equal(paper.length, 16);
  assert.deepEqual(paper.map((r) => r.day), WEEKS.map(dayOf));
  for (const r of paper) {
    assert.ok(Math.abs(attack(r.day, BASE) - r.attack) < 1e-9, `attack ${r.day}`);
    assert.ok(Math.abs(defense(r.day, BASE) - r.defense) < 1e-9, `defense ${r.day}`);
  }
});

test('同種子同決策結果相同，不同種子不同', () => {
  const d: Decision = { attackWeek: 8, recon: 1 };
  assert.deepEqual(simulate(7, d), simulate(7, d));
  assert.notDeepEqual(simulate(7, d), simulate(8, d));
});

test('每週估計落在真實值的 ±spread 之內；recon 3 的平均誤差小於 recon 0', () => {
  const meanError = (recon: 0 | 3) => {
    let sum = 0, n = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const p = drawParams(seed);
      for (const { week, own, soviet } of simulate(seed, { attackWeek: null, recon }).reports) {
        for (const [e, truth] of [[own, attack(dayOf(week), p)], [soviet, defense(dayOf(week), p)]] as const) {
          assert.equal(e.week, week);
          assert.ok(Math.abs(e.value - truth) <= e.spread * truth + 1e-9, `seed ${seed} week ${week}`);
        }
        assert.equal(own.spread, 0.05);
        assert.equal(soviet.spread, 0.25 / (1 + recon));
        sum += Math.abs(soviet.value / defense(dayOf(week), p) - 1);
        n++;
      }
    }
    return sum / n;
  };
  assert.ok(meanError(3) < meanError(0));
});

test('reports 只有允許的欄位，沒有真實值、誤差值或參數', () => {
  const allowed = new Set(['week', 'own', 'soviet', 'subject', 'value', 'spread']);
  const check = (v: unknown) => {
    if (typeof v !== 'object' || v === null) return;
    for (const [k, child] of Object.entries(v)) {
      if (!Array.isArray(v)) assert.ok(allowed.has(k), `不允許的欄位 ${k}`);
      check(child);
    }
  };
  check(simulate(3, { attackWeek: null, recon: 2 }).reports);
  check(simulate(3, { attackWeek: 11, recon: 0 }).reports);
});

test('取消攻勢是正常結果且有 16 週報告；進攻只報到那一週並回傳真實攻防比', () => {
  const c = simulate(5, { attackWeek: null, recon: 0 });
  assert.deepEqual(c.outcome, { kind: 'cancel' });
  assert.equal(c.reports.length, 16);
  const a = simulate(5, { attackWeek: EARLIEST_WEEK, recon: 0 });
  const p = drawParams(5), t = dayOf(EARLIEST_WEEK);
  assert.deepEqual(a.outcome, { kind: 'attack', week: EARLIEST_WEEK, ratio: attack(t, p) / defense(t, p) });
  assert.equal(a.reports.length, EARLIEST_WEEK + 1);
  assert.equal(simulate(5, { attackWeek: 15, recon: 0 }).reports.length, 16);
});

test('不合法的進攻週丟 RangeError', () => {
  for (const attackWeek of [-1, 0, 1, 16, 2.5, NaN]) {
    assert.throws(() => simulate(1, { attackWeek, recon: 0 }), RangeError, String(attackWeek));
  }
});

test('5/4、6/12、7/5 的最佳日比例與 Python 相差不超過 5 個百分點', (t) => {
  const days = [-62, -23, 0], best = [0, 0, 0];
  for (let seed = 1; seed <= 1000; seed++) {
    const p = drawParams(seed);
    const r = days.map((d) => attack(d, p) / defense(d, p));
    best[r.indexOf(Math.max(...r))]++;
  }
  const share = best.map((n) => n / 1000);
  t.diagnostic(`最佳日比例 ${share.join(' / ')}`);
  [0.67, 0.32, 0.01].forEach((py, i) => assert.ok(Math.abs(share[i] - py) <= 0.05, `${days[i]}: ${share[i]}`));
  assert.ok(share[0] >= 0.2 && share[1] >= 0.2, '不可有單一必勝日期');
});

test('docs 裡的 SVG 與 MD 是目前程式產生的內容', () => {
  const { svg, md } = build();
  assert.equal(svg, read('../docs/kursk-curve.svg'));
  assert.equal(md, read('../docs/KURSK-CURVE.md'));
});
