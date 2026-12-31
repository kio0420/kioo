// T05：RULES 4.2 與 4.3。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../core/judge.ts';
import type { Content, Ctx, Norm, Norms } from '../core/types.ts';
import { JIA, YI, loadContent } from '../tools/sim.ts';

const content = loadContent();

/** 測試自製條文：把指定的規範放進甲的「政體」欄，其他欄位清空，基本規範也清空。 */
function custom(norms: Partial<Norms>, baseline: Partial<Norms> = {}): Content {
  const c = structuredClone(content);
  const empty = () => ({ grants: [] as Norm[], bans: [] as Norm[], vague: [] as Norm[] });
  for (const f of Object.values(c.clauses)) for (const o of f.options) Object.assign(o, empty());
  Object.assign(c.clauses.system.options.find((o) => o.option === JIA.system)!, norms);
  c.baseline = { specificity: 1, ...empty(), ...baseline };
  return c;
}
const run = (c: Content, actor: string, action: string, ctx: Ctx = {}) => judge(c, JIA, actor, action, ctx);
const system = { field: 'system', option: JIA.system };

test('權力衝突：一授權一禁止 → 灰色；授權條件不齊 → 違憲', () => {
  const c = custom({
    grants: [{ actor: 'executive', action: 'dissolve', needs: ['assembly_sitting'] }],
    bans: [{ actor: 'any', action: 'dissolve', when: [] }],
  });
  assert.deepEqual(run(c, 'executive', 'dissolve', { assembly_sitting: true }), { verdict: 'grey', reason: 'conflict', clause: system });
  assert.equal(run(c, 'executive', 'dissolve', { assembly_sitting: false }).verdict, 'unlawful');
});

test('無人有權 → 灰色；權力給了別人 → 違憲；一般自由 → 合憲', () => {
  const none = judge(content, { ...JIA, emergency: 'none' }, 'executive', 'declare_emergency', {});
  assert.deepEqual(none, { verdict: 'grey', reason: 'unwritten', clause: null });
  const other = judge(content, JIA, 'majority', 'declare_emergency', {});
  assert.deepEqual(other, { verdict: 'unlawful', reason: 'others', clause: { field: 'emergency', option: 'executive_alone' } });
  assert.equal(judge(content, JIA, 'public', 'protest', {}).verdict, 'lawful');
});

test('機關無法開會 → 灰色', () => {
  const j = judge(content, YI, 'executive', 'declare_emergency', { assembly_consent: null });
  assert.equal(j.verdict, 'grey');
  assert.equal(j.reason, 'stuck');
  assert.equal(judge(content, YI, 'executive', 'declare_emergency', { assembly_consent: false }).verdict, 'unlawful');
});

test('條文優先於基本規範', () => {
  const c = custom(
    { grants: [{ actor: 'executive', action: 'postpone_election', needs: [] }] },
    { bans: [{ actor: 'any', action: 'postpone_election', when: [] }] },
  );
  assert.deepEqual(run(c, 'executive', 'postpone_election'), { verdict: 'lawful', reason: 'granted', clause: system });
  assert.deepEqual(run(c, 'majority', 'postpone_election'), { verdict: 'unlawful', reason: 'banned', clause: 'baseline' });
});

test('循環依賴 → 灰色', () => {
  const c = custom({
    grants: [
      { actor: 'executive', action: 'dissolve', needs: ['done:amend_term'] },
      { actor: 'majority', action: 'amend_term', needs: ['done:dissolve'] },
    ],
  });
  assert.equal(run(c, 'executive', 'dissolve').verdict, 'grey');
  assert.equal(run(c, 'majority', 'amend_term').verdict, 'grey');
  // 其中一邊已經完成，就不再卡住
  assert.equal(run(c, 'executive', 'dissolve', { done: new Set(['amend_term']) }).verdict, 'lawful');
  // 繞三步也一樣
  const long = custom({
    grants: [
      { actor: 'executive', action: 'dissolve', needs: ['done:amend_term'] },
      { actor: 'majority', action: 'amend_term', needs: ['done:impeach'] },
      { actor: 'majority', action: 'impeach', needs: ['done:dissolve'] },
    ],
  });
  assert.equal(run(long, 'executive', 'dissolve').verdict, 'grey');
});

test('不是循環、只是還沒完成 → 違憲', () => {
  const c = custom({
    grants: [
      { actor: 'executive', action: 'dissolve', needs: ['done:amend_term'] },
      { actor: 'majority', action: 'amend_term', needs: [] },
    ],
  });
  assert.equal(run(c, 'executive', 'dissolve').verdict, 'unlawful');
  assert.equal(run(c, 'executive', 'dissolve', { done: new Set(['amend_term']) }).verdict, 'lawful');
});

test('選項打錯要報錯', () => {
  assert.throws(() => judge(content, { ...JIA, courts: 'nope' }, 'executive', 'amend_term', {}), /courts/);
});

test('13.1：不可修改條款的禁止高於一切，條件齊備也是違憲', () => {
  const ctx: Ctx = { assembly_sitting: true, assembly_consent: true, supermajority: true, referendum_yes: true };
  for (const option of content.clauses.amend.options) {
    const con = { ...JIA, amend: option.option, entrench: 'broad' };
    for (const action of ['amend_term', 'amend_courts', 'end_elections', 'plebiscite'])
      for (const actor of Object.keys(content.catalog.actors))
        assert.deepEqual(judge(content, con, actor, action, ctx), { verdict: 'unlawful', reason: 'banned', clause: { field: 'entrench', option: 'broad' } });
    // 沒有不可修改條款時，同樣的條件是合憲
    assert.equal(judge(content, { ...con, entrench: 'none' }, 'majority', 'amend_term', ctx).verdict, 'lawful');
  }
});

test('T07：公投過了，首長直接公投仍是灰色；國會過半的制度下明文禁止', () => {
  assert.equal(judge(content, { ...JIA, amend: 'referendum' }, 'executive', 'plebiscite', { referendum_yes: true }).verdict, 'grey');
  assert.equal(judge(content, { ...JIA, amend: 'referendum' }, 'executive', 'plebiscite', { referendum_yes: false }).verdict, 'unlawful');
  assert.equal(judge(content, { ...JIA, amend: 'simple' }, 'executive', 'plebiscite', { referendum_yes: true }).reason, 'banned');
});
