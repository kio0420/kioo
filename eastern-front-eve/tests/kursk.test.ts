// 東線戰前推演 T05：庫斯克模型、單邊模擬與曲線圖。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { attack, BASE, dayOf, defense, drawParams, EARLIEST_WEEK, ratio, WEEKS } from '../core/kursk/model.ts';
import { simulate, type Decision } from '../core/kursk/sim.ts';
import { build } from '../tools/kursk-curve.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('BASE 的 16 週攻擊力、防禦力與 kursk.py 一致', () => {
  const paper: { day: number; attack: number; defense: number; ratio: number }[] = JSON.parse(read('./kursk-paper.json'));
  assert.equal(paper.length, 16);
  assert.deepEqual(paper.map((r) => r.day), WEEKS.map(dayOf));
  for (const r of paper) {
    assert.ok(Math.abs(attack(r.day, BASE) - r.attack) < 1e-9, `attack ${r.day}`);
    assert.ok(Math.abs(defense(r.day, BASE) - r.defense) < 1e-9, `defense ${r.day}`);
    assert.ok(Math.abs(ratio(r.day, BASE) - r.ratio) < 1e-9, `ratio ${r.day}`);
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
  const allowed = new Set(['week', 'own', 'soviet', 'subject', 'value', 'spread', 'pull', 'low', 'high']);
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
  assert.equal(c.outcome.kind, 'cancel');
  assert.equal(c.reports.length, 16);
  const a = simulate(5, { attackWeek: EARLIEST_WEEK, recon: 0 });
  const p = drawParams(5);
  assert.ok(a.outcome.kind === 'attack' && a.outcome.week === EARLIEST_WEEK && a.outcome.ratio === ratio(dayOf(EARLIEST_WEEK), p));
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
    const r = days.map((d) => ratio(d, p));
    best[r.indexOf(Math.max(...r))]++;
  }
  const share = best.map((n) => n / 1000);
  t.diagnostic(`最佳日比例 ${share.join(' / ')}`);
  [0.48, 0.47, 0.05].forEach((py, i) => assert.ok(Math.abs(share[i] - py) <= 0.05, `${days[i]}: ${share[i]}`));
  assert.ok(share[0] >= 0.2 && share[1] >= 0.2, '不可有單一必勝日期');
});

test('把整局報告平均，消不掉情報的偏差', () => {
  let sum = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const p = drawParams(seed);
    const errors = simulate(seed, { attackWeek: null, recon: 0 }).reports.map((r) => r.soviet.value / defense(dayOf(r.week), p) - 1);
    sum += Math.abs(errors.reduce((a, b) => a + b, 0) / errors.length);
  }
  assert.ok(sum / 300 > 0.25 * 0.3, `平均後只剩 ${sum / 300}`); // 誤差每週互不相關時約 0.25 × 0.12
});

test('T06：沒有固定的最佳日期，早打與等待都常常是對的', (t) => {
  const weeks = WEEKS.filter((w) => w >= EARLIEST_WEEK), best = new Map<number, number>();
  for (let seed = 1; seed <= 1000; seed++) {
    const p = drawParams(seed), r = weeks.map((w) => ratio(dayOf(w), p));
    const w = weeks[r.indexOf(Math.max(...r))];
    best.set(w, (best.get(w) ?? 0) + 1);
  }
  t.diagnostic(JSON.stringify([...best].sort((a, b) => a[0] - b[0])));
  const early = [...best].filter(([w]) => dayOf(w) < -35).reduce((a, [, n]) => a + n, 0); // 5 月
  assert.ok(Math.max(...best.values()) <= 600 && early >= 250 && early <= 750);
});

test('docs 裡的 SVG 與 MD 是目前程式產生的內容', () => {
  const { svg, md } = build();
  assert.equal(svg, read('../docs/kursk-curve.svg'));
  assert.equal(md, read('../docs/KURSK-CURVE.md'));
});
