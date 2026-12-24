// 編制工坊 T03：CI 檢查本身的測試。每個「壞」案例都要被抓到，正式資料要全部通過。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, CAPS, loadContent, loadSchemas, validate, computeLevels, levelFromShare } from '../tools/lib.mjs';

const schemas = loadSchemas();
const fresh = () => structuredClone(loadContent());
const codes = (content) => validate(content, schemas).map((e) => e.code);
const comp = (c, id) => c.components.find((x) => x.data.id === id).data;
const form = (c, id) => c.formations.find((x) => x.data.id === id).data;

test('正式資料全部通過', () => {
  assert.deepEqual(validate(loadContent(), schemas), []);
});

test('評分查表的級距（2.2 第 3 步）', () => {
  assert.equal(levelFromShare(0), 0);
  assert.equal(levelFromShare(9.9), 1);
  assert.equal(levelFromShare(10), 2);
  assert.equal(levelFromShare(24.9), 2);
  assert.equal(levelFromShare(25), 3);
  assert.equal(levelFromShare(45), 4);
  assert.equal(levelFromShare(70), 5);
});

test('機步連的等級可由人員分組算出', () => {
  const c = comp(loadContent(), 'g-mech-coy');
  assert.deepEqual(computeLevels(c), c.capabilities);
  assert.equal(computeLevels(c).hold, 4); // (70 + 0.25×12) ÷ 120 = 60.8
});

test('輕步兵連沒有裝甲，突擊最高 3 級', () => {
  assert.equal(computeLevels(comp(loadContent(), 'g-lt-coy')).assault, 3);
});

test('營與旅放在同一個比較會失敗', () => {
  const c = fresh();
  form(c, 'game-bn-yi').echelon = 'brigade';
  assert.ok(codes(c).includes('echelon-mismatch'));
});

test('情境和編制的層級不同也會失敗', () => {
  const c = fresh();
  c.scenarios[0].data.echelon = 'brigade';
  assert.ok(codes(c).includes('echelon-mismatch'));
});

test('sourced 組件沒有來源會失敗', () => {
  const c = fresh();
  const x = comp(c, 'g-tank-coy');
  x.basis = 'sourced';
  assert.ok(codes(c).includes('missing-source'));
});

test('真實編制混入虛構零件會失敗', () => {
  const c = fresh();
  c.sources.data.push({ id: 'src-test', title: 't', publisher: 'p', url: 'https://example.org', published: null, accessed: '2026-12-25', locator: 'p.1', confidence: 'low' });
  Object.assign(form(c, 'game-bn-jia'), { basis: 'sourced', source_ids: ['src-test'], origin_label: '測試', design_intent: 'x', design_cost: 'y' });
  assert.ok(codes(c).includes('sourced-mixes-game'));
});

test('引用不存在的來源會失敗', () => {
  const c = fresh();
  comp(c, 'g-tank-coy').source_ids = ['nope'];
  assert.ok(codes(c).includes('unknown-source'));
});

test('等級和人員分組算出的不一致會失敗', () => {
  const c = fresh();
  comp(c, 'g-rec-plt').capabilities.recon = 4;
  assert.ok(codes(c).includes('level-mismatch'));
});

test('註明取低時可以比算出的低，不能比較高', () => {
  const c = fresh();
  const x = comp(c, 'g-rec-plt');
  x.capabilities.recon = 4;
  x.rating_notes = '器材老舊，取低一級';
  assert.deepEqual(validate(c, schemas), []);
  x.capabilities.recon = 5;
  x.capabilities.sustain = 2;
  assert.ok(codes(c).includes('level-mismatch'));
});

test('人員分組合計不等於人數會失敗', () => {
  const c = fresh();
  comp(c, 'g-at-plt').role_breakdown[0].count = { min: 25, max: 25 };
  assert.ok(codes(c).includes('breakdown-sum'));
});

test('一群人專責超過兩項會失敗', () => {
  const c = fresh();
  comp(c, 'g-at-plt').role_breakdown[0].primary = ['anti_armor', 'hold', 'assault'];
  assert.ok(codes(c).includes('schema'));
});

test('步兵組件沒有 crew 會失敗', () => {
  const c = fresh();
  delete comp(c, 'g-lt-coy').crew;
  assert.ok(codes(c).includes('crew-missing'));
});

test('存了可下車步兵會失敗', () => {
  const c = fresh();
  comp(c, 'g-mech-coy').dismount = 90;
  assert.ok(codes(c).includes('stored-derived'));
});

test('情境權重合計不是 1 會失敗', () => {
  const c = fresh();
  c.scenarios[0].data.weights.hold = 0.5;
  assert.ok(codes(c).includes('weights'));
});

test('情境需求曲線有空檔會失敗', () => {
  const c = fresh();
  c.scenarios[0].data.demand.hold[1].to = 20; // 20–24 沒有值
  assert.ok(codes(c).includes('coverage'));
});

test('情境出現真實地名會失敗', () => {
  const c = fresh();
  c.scenarios[0].data.terrain_note = '高雄市區';
  assert.ok(codes(c).includes('place-name'));
});

test('員額為 null 的真實組件可以存檔（只展示、不模擬）', () => {
  const c = fresh();
  c.sources.data.push({ id: 'src-test', title: 't', publisher: 'p', url: 'https://example.org', published: null, accessed: '2026-12-25', locator: 'p.1', confidence: 'low' });
  c.components.push({ file: 'test.json', data: {
    id: 'src-mech-plt', name: '機步排', basis: 'sourced', is_infantry: true,
    personnel: { min: null, max: null },
    crew: { driver: { min: null, max: null }, commander: { min: null, max: null }, gunner: { min: null, max: null } },
    capabilities: Object.fromEntries(CAPS.map((k) => [k, 0])),
    consumption: { fuel: 2, ammo: 2, maintenance: 2 }, command_load: 1, exposure: 1, source_ids: ['src-test'],
  } });
  assert.deepEqual(validate(c, schemas), []);
});

// T03 完成條件：schema 欄位與 docs/MODEL.md 第 5 節一致。
test('schema 欄位和 MODEL.md 第 5 節的表一致', () => {
  const md = readFileSync(join(ROOT, 'docs', 'MODEL.md'), 'utf8');
  const section = (title) => {
    const start = md.indexOf(`### ${title}`);
    assert.ok(start >= 0, `MODEL.md 找不到 ${title}`);
    const end = md.indexOf('\n### ', start + 4);
    return md.slice(start, end < 0 ? undefined : end);
  };
  const fieldsIn = (text) => {
    const out = new Set();
    for (const line of text.split('\n')) {
      if (!line.startsWith('| `')) continue;
      const first = line.split('|')[1];
      for (const m of first.matchAll(/`([a-z_]+)`/g)) out.add(m[1]);
    }
    return out;
  };
  const props = (s) => Object.keys((s.items ?? s).properties).sort();
  const pairs = [['5.1', 'component'], ['5.2', 'formation'], ['5.3', 'scenario'], ['5.4', 'sources'], ['5.5', 'comparison']];
  for (const [sec, name] of pairs) {
    assert.deepEqual([...fieldsIn(section(sec))].sort(), props(schemas[name]), `${sec} 與 schema/${name}.schema.json 不一致`);
  }
});
