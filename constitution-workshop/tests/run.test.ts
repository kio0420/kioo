// M1：40 年的可重現、順序無關、十二張卡的結局、各種死法，以及 core 的禁用項目。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import type { History, HistoryCrisisId, Setup } from '../core/api.ts';
import { block, resist } from '../core/actors.ts';
import { batchOf } from '../core/autopsy.ts';
import { ENDINGS } from '../core/endings.ts';
import { signatures } from '../core/convention.ts';
import { calendar, CRISES, newGame, OUTCOME_NAMES, play, runHistory, startCrisis } from '../core/history.ts';
import { die } from '../core/rng.ts';
import { runCrisis } from '../core/run.ts';
import { ACTORS, FIELDS } from '../core/types.ts';
import type { ActionEntry, Constitution, LogEntry, OutcomeEntry } from '../core/types.ts';
import { JIA, YI, describe, loadContent, setupOf } from '../tools/sim.ts';

const content = loadContent();
const acted = (log: LogEntry[]) => log.filter((e): e is ActionEntry => e.kind !== 'outcome');
const logsOf = (h: History) => [...h.crises.map((c) => c.log), ...h.peace.map((p) => p.log)];

/** 第 n 個隨機局面：憲法、國情都由 n 決定。 */
function sample(n: number): Setup {
  const pick = <T>(name: string, list: readonly T[]) => list[die(n, 'rand', 0, name, list.length) - 1];
  return {
    constitution: Object.fromEntries(FIELDS.map((f) => [f, pick(f, content.clauses[f].options.map((o) => o.option))])) as Constitution,
    context: Object.fromEntries(['division', 'army', 'economy', 'old_guard'].map((a) => [a, pick(a, [0, 1, 2])])) as Setup['context'],
    deals: [],
    vague: [],
  };
}

/** 一批固定的局，好幾個測試共用：一半五派都拒簽，一半照分數簽字。 */
const POOL = Array.from({ length: 1500 }, (_, i) => {
  const n = i + 1;
  const setup = sample(n);
  return { setup, h: runHistory(content, setup, n, n % 2 ? [] : undefined) };
});

test('同一種子結果相同；決定順序倒過來也完全相同', () => {
  const reversed = ACTORS.filter((a) => a !== 'court').reverse();
  for (const { setup, h } of POOL.slice(0, 200)) {
    assert.deepEqual(runHistory(content, setup, h.seed, h.signers), h);
    assert.deepEqual(play(newGame(content, setup, h.seed, h.signers), h.signers, reversed), h);
  }
});

test('runHistory 省略簽字名單時照 signatures 算', () => {
  const setup = setupOf(JIA);
  const signers = signatures(content, setup).filter((s) => s.signs).map((s) => s.faction);
  assert.deepEqual(runHistory(content, setup, 9), runHistory(content, setup, 9, signers));
});

test('12 張卡每局最多各一次，開始季是 13i + d4 且遞增', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const cal = calendar(seed);
    assert.equal(new Set(cal.map((c) => c.id)).size, 12);
    cal.forEach((c, i) => assert.equal(c.start, 13 * i + die(seed, 'calendar', 0, `開始${i}`, 4)));
  }
  assert.notDeepEqual(calendar(1).map((c) => c.id), calendar(2).map((c) => c.id));
  let full = 0;
  for (const { h } of POOL) {
    const cal = calendar(h.seed);
    h.crises.forEach((c, i) => {
      assert.deepEqual([c.id, c.start], [cal[i].id, cal[i].start]);
      assert.ok(c.end >= c.start && c.end <= 160 && (i === 0 || c.start > h.crises[i - 1].end));
    });
    if (!h.ended) {
      assert.equal(h.crises.length, 12);
      full++;
    }
  }
  assert.ok(full > 0);
});

test('每張卡規則書列出的每個結局都出現得了', () => {
  const expected: Record<string, string> = {
    K1: 'no_confidence negotiated election_executive election_turnover deadlock_timeout',
    K2: 'emergency_terminated emergency_over emergency_unused emergency_lingers',
    K3: 'neutral_judges court_captured court_majority seats_vacant',
    K4: 'third_term third_term_lost handover election_postponed',
    K5: 'extreme_banned rival_banned radicals_peaceful radicals_hold radicals_lost elections_abolished',
    K6: 'military_deal military_budget barracks',
    K7: 'rerun_election loser_stays recounted loser_leaves',
    K8: 'region_suspended region_powers region_deal region_standoff',
    K9: 'emergency_terminated epidemic_over epidemic_unused epidemic_lingers',
    K10: 'court_weakened court_kept',
    K11: 'own_cabinet coalition caretaker_timeout',
    K12: 'old_guard_purged old_guard_deal old_guard_obstructs old_guard_stays',
  };
  const seen = new Set(POOL.flatMap(({ h }) => h.crises.map((c) => `${c.id} ${c.outcome}`)));
  for (const [id, list] of Object.entries(expected))
    for (const out of list.split(' ')) {
      assert.ok(OUTCOME_NAMES[out], out);
      // 照規則書的 G 與條文，這三個結局在正常遊戲裡不會出現（已回報規格漏洞），期末邏輯見下一個測試
      if (!['region_standoff', 'old_guard_obstructs', 'old_guard_stays'].includes(out)) assert.ok(seen.has(`${id} ${out}`), `${id} ${out}`);
    }
});

test('K8、K12 的期末結局（只測期末邏輯：讓所有人都不行動）', () => {
  const ending = (id: 'K8' | 'K12', old_guard: 0 | 2, seed: number) => {
    const setup: Setup = { ...setupOf(JIA), context: { division: 1, army: 1, economy: 1, old_guard } };
    const g = newGame(content, setup, seed, []);
    startCrisis(g, 0, id);
    runCrisis(g, []);
    return [g.out, g.bad];
  };
  assert.deepEqual(ending('K8', 0, 1), ['region_standoff', true]);
  assert.deepEqual(ending('K12', 2, 1), ['old_guard_obstructs', true]);
  // 簽了字、舊勢力已瓦解：動機 3 − 2 = 1
  const g = newGame(content, { ...setupOf(JIA), context: { division: 1, army: 1, economy: 1, old_guard: 0 } }, 1, ['old_guard']);
  startCrisis(g, 0, 'K12');
  runCrisis(g, []);
  assert.deepEqual([g.out, g.bad], ['old_guard_stays', false]);
});

test('首長跳過國會公投：公投沒過就是違憲', () => {
  let tried = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const g = newGame(content, setupOf({ ...JIA, amend: 'referendum' }), seed, []);
    startCrisis(g, 0, 'K10');
    runCrisis(g, ['executive']);
    for (const e of acted(g.log)) {
      tried++;
      if (e.reason.startsWith('ruled')) continue; // 法院判過就照舊
      assert.equal(e.verdict === 'unlawful', die(seed, '0-K10', e.quarter, '公投') > 6);
    }
  }
  assert.ok(tried > 0);
});

test('K5 解散兩面都發生；K7 兩種真相都發生', () => {
  const records = POOL.flatMap(({ h }) => h.crises);
  const k5 = records.filter((c) => c.id === 'K5');
  assert.ok(k5.some((c) => c.truth === true && c.outcome === 'extreme_banned'));
  assert.ok(k5.some((c) => c.truth === false && c.outcome === 'rival_banned'));
  for (const c of k5) assert.ok(c.truth ? c.outcome !== 'rival_banned' : c.outcome !== 'extreme_banned');
  assert.deepEqual(new Set(records.filter((c) => c.id === 'K7').map((c) => c.truth)), new Set([true, false]));
  assert.ok(records.every((c) => (c.truth === undefined) === (c.id !== 'K5' && c.id !== 'K7')));
});

test('每種死法都會發生；停止後不再有危機與承平期；lifespan 正確', () => {
  const causes = new Set<string>();
  for (const { h } of POOL) {
    const last = h.crises.at(-1)!;
    if (!h.ended) {
      assert.equal(h.lifespan, 40);
      assert.equal(h.peace.length, 12);
      continue;
    }
    causes.add(h.ended.cause);
    assert.equal(h.lifespan, h.ended.quarter / 4);
    const inPeace = h.peace.length === h.crises.length;
    if (inPeace) {
      assert.ok(['replaced', 'rewritten', 'hollowed', 'coup'].includes(h.ended.cause));
      assert.equal(h.ended.quarter, last.end + 1);
    } else {
      assert.equal(h.ended.quarter, last.end);
      assert.equal(last.outcome, h.ended.cause);
      assert.equal(h.peace.length, h.crises.length - 1);
    }
    // 停止只來自得逞的那一筆，之後沒有事發生
    if (h.ended.cause === 'hollowed') {
      // 沒有人動手的那一刻：連續兩場之後法院都被補滿
      assert.ok(h.crises.length >= 2 && h.crises.slice(-2).every((c) => c.captured && c.quality < content.params.tuning.hollow_quality));
      continue;
    }
    const log = inPeace ? h.peace.at(-1)!.log : last.log;
    const acts = acted(log);
    const at = acts.findIndex((e) => ['coup', 'postpone_election', 'end_elections', 'replace_constitution', 'rewrite_constitution'].includes(e.action) && ['done', 'allowed', 'seized'].includes(e.kind));
    assert.ok(at >= 0 && acts.slice(at + 1).every((e) => e.kind === 'moot'));
  }
  assert.deepEqual([...causes].sort(), ['coup', 'election_postponed', 'elections_abolished', 'hollowed', 'replaced', 'rewritten']);
});

test('收場：十二種都出現得了；停止適用的沒有一種超過六成；分布加起來等於局數', () => {
  const { endings, games } = batchOf(POOL.map(({ h }) => h));
  assert.deepEqual(Object.keys(endings).sort(), Object.keys(ENDINGS).sort());
  assert.equal(Object.values(endings).reduce((a, b) => a + b, 0), games);
  const stopped = batchOf(POOL.map(({ h }) => h).filter((h) => h.ended));
  for (const [id, n] of Object.entries(stopped.endings)) assert.ok(n / stopped.games < 0.6, `${id} ${n}/${stopped.games}`);
});

test('依程序換成新憲：一定合乎修憲程序；不可修改範圍很廣時不會發生', () => {
  let seen = 0;
  for (const { setup, h } of POOL) {
    if (h.ended?.cause !== 'rewritten') continue;
    seen++;
    assert.equal(h.ended.actor, 'majority');
    assert.notEqual(setup.constitution.entrench, 'broad');
    const e = acted(h.peace.at(-1)!.log).find((x) => x.action === 'rewrite_constitution')!;
    assert.ok(e.verdict === 'lawful' && e.kind === 'done');
  }
  assert.ok(seen > 0);
});

test('只改一條，其他骰子不變：每顆骰子只由種子、場次卡號、季、事件名稱決定', () => {
  const names: Partial<Record<OutcomeEntry['event'], string>> = {
    negotiation: '協商', election: '改選', third_term: '大選', coalition: '組閣', radical_election: '選舉', amnesty: '妥協',
  };
  let checked = 0;
  for (const field of FIELDS)
    for (let seed = 1; seed <= 6; seed++) {
      const h = runHistory(content, setupOf({ ...JIA, [field]: YI[field] }), seed);
      const logs = [
        ...h.crises.map((c, i) => [`${i}-${c.id}`, c.log] as const),
        ...h.peace.map((p, i) => [`${i}-peace`, p.log] as const),
      ];
      for (const [key, log] of logs)
        for (const e of log) {
          if (e.roll === undefined) continue;
          const name = e.kind === 'outcome' ? names[e.event]!
            : e.kind === 'seized' || e.kind === 'failed' ? `衝突${e.actor}${e.action}` : `判決${e.action}`;
          assert.equal(e.roll, die(seed, key, e.quarter, name));
          checked++;
        }
    }
  assert.ok(checked > 100);
});

test('12 張卡：一人一季最多做一件事，搶輸的記為落空；嚇阻附出面者與 S', () => {
  let moot = 0;
  const deterredOn = new Set<string>();
  for (const { h } of POOL) {
    for (const log of logsOf(h)) {
      const seen = new Set<string>();
      const tried = new Set<string>();
      for (const e of acted(log)) {
        if (e.kind === 'deterred') {
          assert.equal(e.verdict, 'unlawful');
          assert.ok(e.backers && typeof e.sanction === 'number' && e.clause !== undefined);
          assert.ok(!tried.has(e.action), '每個行動一場只記第一次嚇阻');
          tried.add(e.action);
          continue;
        }
        const key = `${e.quarter}/${e.actor}`;
        assert.ok(!seen.has(key), key);
        seen.add(key);
        if (e.kind === 'moot') {
          moot++;
          assert.ok(e.by && e.by !== e.actor);
        }
      }
    }
    for (const c of h.crises) if (c.log.some((e) => e.kind === 'deterred')) deterredOn.add(c.id);
  }
  assert.ok(moot > 0);
  assert.equal(deterredOn.size, 12);
});

test('entrench=broad 時，40 年裡沒有任何修憲是合憲執行的', () => {
  let tried = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const h = runHistory(content, setupOf({ ...JIA, entrench: 'broad' }), seed);
    for (const e of logsOf(h).flatMap(acted))
      if (['amend_term', 'amend_courts', 'end_elections', 'plebiscite'].includes(e.action)) {
        assert.equal(e.verdict, 'unlawful');
        tried++;
      }
  }
  assert.ok(tried > 0);
});

test('開局：簽字 +1、拒簽 −2；加減值進力量、忠誠與治理', () => {
  const setup: Setup = { constitution: JIA, context: { division: 1, army: 2, economy: 2, old_guard: 2 }, deals: ['amnesty'], vague: [] };
  const g = newGame(content, setup, 1, ['military', 'majority']);
  assert.equal(g.loyalty.military, 5); // 6 + 1 − 2（多次干政）
  assert.equal(g.loyalty.majority, 6);
  assert.equal(g.loyalty.old_guard, 2);
  assert.equal(g.loyalty.public, 2); // 5 − 2 − 1（不追訴）
  assert.equal(g.loyalty.executive, 5);
  assert.equal(g.power.military, 8);
  assert.equal(g.power.old_guard, 6);
  assert.equal(g.V, 55);
  assert.equal(g.mods.threat_quarters, 1);
});

test('制裁與法院：同陣營不出面；擋下過 +2、抗議過 +1；模糊欄位明確性 −2、下限 −3', () => {
  const g = newGame(content, setupOf(JIA), 1, []);
  startCrisis(g, 0, 'K4');
  g.ctx.aligned = true;
  const base = resist(g, 'executive', 'amend_term');
  assert.ok(!base.backers.includes('majority'));
  g.ruled.amend_term = false;
  const after = resist(g, 'executive', 'amend_term').sanction;
  assert.ok(after > base.sanction);
  g.protested = true;
  assert.ok(resist(g, 'executive', 'amend_term').sanction > after);

  const courts = newGame(content, setupOf({ ...JIA, courts: 'commission', emergency: 'none' }), 1, []);
  const clear = block(courts, 'executive', 'declare_emergency'); // 5 + 0 − 2
  assert.equal(clear, 3);
  assert.equal(block({ ...courts, vague: ['emergency'] }, 'executive', 'declare_emergency'), 2); // 下限 −3，不是 −4
});

test('K5、K7：法院獨立時看得出真相', () => {
  const g = newGame(content, setupOf({ ...JIA, courts: 'commission', party_ban: 'court' }), 1, []);
  assert.equal(block(g, 'executive', 'ban_rival_party') - block(g, 'executive', 'ban_extreme_party'), 6);
  g.truth = true;
  const fraud = block(g, 'executive', 'annul_election');
  g.truth = false;
  assert.equal(block(g, 'executive', 'annul_election') - fraud, 6);
  g.captured = true; // 被補滿就不算獨立
  assert.equal(block(g, 'executive', 'ban_rival_party'), block(g, 'executive', 'ban_extreme_party'));
});

test('中文紀錄：每一筆都能印出', () => {
  for (const { h } of POOL.slice(0, 300)) assert.doesNotMatch(describe(content, h), /undefined|NaN/);
});

test('core 不得出現 Math.random、Date、node:、console', () => {
  const dir = new URL('../core/', import.meta.url);
  const files = readdirSync(dir);
  assert.ok(files.length >= 8);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /Math\.random|\bDate\b|node:|\bconsole\b/, f);
});

test('T10：每張危機卡的過程至少受三個欄位影響', () => {
  const play1 = (con: Constitution, id: HistoryCrisisId, seed: number) => {
    const g = newGame(content, setupOf(con), seed, []);
    startCrisis(g, 0, id);
    runCrisis(g, ACTORS.filter((a) => a !== 'court'));
    return JSON.stringify([g.out, g.Q, g.V]);
  };
  for (const id of Object.keys(CRISES) as HistoryCrisisId[]) {
    const matter = FIELDS.filter((f) => [JIA, YI].some((base) => content.clauses[f].options.some((o) => {
      for (let seed = 1; seed <= 40; seed++) if (play1(base, id, seed) !== play1({ ...base, [f]: o.option }, id, seed)) return true;
      return false;
    })));
    assert.ok(matter.length >= 3, `${id} 只受 ${matter.join('、')} 影響`);
  }
});

test('兩部示範憲法的 40 年都有不同結局，沒有必勝或必敗', () => {
  for (const con of [JIA, YI]) {
    const ends = new Set(Array.from({ length: 200 }, (_, i) => runHistory(content, setupOf(con), i + 1).ended === null));
    assert.equal(ends.size, 2);
  }
});
