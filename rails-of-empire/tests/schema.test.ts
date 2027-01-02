// T04：劇本資料的 schema 驗證。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateScenario } from '../core/schema.ts';
import { scenario } from './helpers.ts';

test('兩個劇本都通過驗證', () => {
  assert.deepEqual(validateScenario(scenario('tutorial')), []);
  assert.deepEqual(validateScenario(scenario('war1903')), []);
});

test('壞資料會被抓到', () => {
  const bad = structuredClone(scenario('tutorial')) as unknown as Record<string, unknown>;
  const edges = bad.edges as Record<string, unknown>[];
  edges[0].b = 'NOWHERE';
  edges[1].id = edges[2].id;
  (bad.loans as Record<string, unknown>[])[1].collateral = 'customs';
  ((bad.loans as Record<string, unknown>[])[0].creditors as Record<string, unknown>[])[0].share = 49;
  (bad.events as Record<string, unknown>[])[0].turn = 99;
  ((bad.factions as Record<string, Record<string, unknown>>).qing).sov = 101;
  (bad.nodes as Record<string, unknown>[])[0].prod = 1.5;
  const err = validateScenario(bad);
  for (const want of ['E01 兩端', '路段 id 重複', '擔保品重複抵押', '比例要合計 100', '回合不在劇本範圍內', 'qing.sov', 'prod']) {
    assert.ok(err.some((e) => e.includes(want)), `少了：${want}\n${err.join('\n')}`);
  }
});
