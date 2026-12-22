// 塔羅牌陣推薦規則：node --test scripts/tarot-recommend.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ['spreads.js', 'recommend.js']) {
  vm.runInContext(fs.readFileSync(new URL(`../public/tarot/js/${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
}
const { recommend, EXAMPLES } = ctx.window.TarotRecommend;
const spreadIds = new Set(ctx.window.TAROT_SPREADS.map((s) => s.id));
const pick = (q, t) => recommend(q, t).spreadId;

test('every rule is reachable and picks the planned spread', () => {
  for (const [q, t, want] of [
    ['我該留下還是換工作？', 'career', 'choice'],
    ['A 和 B 哪個好？', 'general', 'choice'],
    ['這份工作適合我嗎？', 'career', 'yesno'],
    ['他會不會回來', 'love', 'yesno'],
    ['最近壓力好大', 'career', 'mind'],
    ['他現在對我是什麼想法？', 'love', 'relationship'],
    ['', 'love', 'relationship'],
    ['工作卡關怎麼辦', 'career', 'cross'],
    ['這個月我需要注意什麼？', 'general', 'three'],
    ['   ', 'general', 'single'],
  ]) assert.equal(pick(q, t), want, `${q}（${t}）`);
});

test('「還是」 meaning "still" is not read as a choice', () => {
  assert.equal(pick('他還是喜歡我嗎', 'love'), 'yesno');
  assert.equal(pick('他還是不理我', 'love'), 'relationship');
});

test('three examples per topic, all within the input limit, all leading to a real spread', () => {
  assert.deepEqual(Object.keys(EXAMPLES).sort(), ['career', 'general', 'love']);
  for (const [t, list] of Object.entries(EXAMPLES)) {
    assert.equal(list.length, 3);
    for (const q of list) {
      assert.ok(q.length <= 100);
      const r = recommend(q, t);
      assert.ok(spreadIds.has(r.spreadId) && r.why);
    }
  }
});
