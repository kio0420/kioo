// 戰爭資料（public/ancient-world/data/wars.json）的測試。
// 執行：node --test scripts/ancient-world-wars.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const wars = JSON.parse(fs.readFileSync(root + 'public/ancient-world/data/wars.json', 'utf8'));

const lat = (v) => typeof v === 'number' && v >= -90 && v <= 90;
const lon = (v) => typeof v === 'number' && v >= -180 && v <= 180;
const year = (v) => Number.isInteger(v) && v !== 0 && v >= -600 && v <= 2030;
const month = (v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 12);
const at = (y) => wars.filter((w) => w.start <= y && y <= w.end).map((w) => w.name_zh);

test('每筆戰爭欄位齊全、年份與座標合理', () => {
  assert.ok(wars.length > 300);
  const ids = new Set();
  for (const w of wars) {
    const m = w.id + ' ' + w.name_zh;
    assert.match(w.id, /^Q\d+$/, m);
    assert.ok(!ids.has(w.id), '重複 ' + m); ids.add(w.id);
    assert.equal(w.wikidata, w.id, m);
    assert.ok(typeof w.name_zh === 'string' && w.name_zh.length > 0, m);
    assert.ok(year(w.start) && year(w.end) && w.start <= w.end, m);
    assert.ok(month(w.start_month) && month(w.end_month), m);
    assert.ok(Array.isArray(w.sides), m);
    const [[s, wl], [n, e]] = w.bounds;
    assert.ok(lat(s) && lat(n) && lon(wl) && lon(e) && s < n && wl < e, '範圍 ' + m);
    assert.ok(Array.isArray(w.battles) && w.battles.length <= 12, m);
    assert.ok(w.battles.length > 0 || (lat(w.place[0]) && lon(w.place[1])), '沒有戰役也沒有地點 ' + m);
    for (const b of w.battles) {
      assert.ok(b.name_zh && lat(b.lat) && lon(b.lon), '戰役 ' + m);
      assert.ok(b.year === undefined || year(b.year), '戰役年份 ' + m);
      assert.ok(month(b.month), '戰役月份 ' + m);
      assert.match(b.wikidata, /^Q\d+$/, m);
    }
    for (const k of ['enwiki', 'zhwiki']) assert.ok(w[k] === undefined || typeof w[k] === 'string', m);
  }
});

test('幾個年份的戰爭清單', () => {
  assert.ok(at(-216).includes('第二次布匿戰爭'));
  assert.ok(at(1943).includes('第二次世界大戰'));
  assert.ok(at(1943).includes('中國抗日戰爭'));
  assert.ok(at(1453).includes('君士坦丁堡陷落'));
  assert.ok(at(1950).includes('韓戰'));
});

// 逐月版用 atlas.js 的 warActive 判斷這個月有沒有在打
test('逐月判斷戰爭是否進行中（atlas.js）', async () => {
  const vm = await import('node:vm');
  const ctx = { window: {}, console };
  vm.runInNewContext(fs.readFileSync(root + 'public/ancient-world/atlas.js', 'utf8'), ctx);
  const A = ctx.window.AWAtlas;
  const byName = (n) => wars.find((w) => w.name_zh === n);
  const fall = byName('君士坦丁堡陷落');   // 1453 年 4 月～5 月
  assert.ok(A.warActive(fall, { year: 1453, month: 4 }));
  assert.ok(A.warActive(fall, { year: 1453, month: 5 }));
  assert.ok(!A.warActive(fall, { year: 1453, month: 3 }));
  assert.ok(!A.warActive(fall, { year: 1453, month: 6 }));
  assert.ok(A.warActive(fall, { year: 1453, month: null }));   // 逐年版：整年
  const ww2 = byName('第二次世界大戰');   // 1939 年 9 月～1945 年 9 月
  assert.ok(!A.warActive(ww2, { year: 1939, month: 8 }));
  assert.ok(A.warActive(ww2, { year: 1939, month: 9 }));
  assert.ok(!A.warActive(ww2, { year: 1945, month: 10 }));
  const punic = byName('第二次布匿戰爭');   // 只有年份：前 218～前 201 年，整年都算
  assert.ok(A.warActive(punic, { year: -218, month: 1 }));
  assert.ok(A.warActive(punic, { year: -201, month: 12 }));
  assert.ok(!A.warActive(punic, { year: -219, month: 12 }));
  // 跨過西元 0 年
  assert.ok(A.warActive({ start: -2, end: 3 }, { year: 1, month: 6 }));
  // 戰役：有月份的只算那個月
  const cannae = punic.battles.find((b) => b.name_zh === '坎尼會戰');
  assert.ok(A.battleNow(cannae, { year: -216, month: 7 }));
  assert.ok(!A.battleNow(cannae, { year: -216, month: 8 }));
  assert.ok(A.battleNow(cannae, { year: -216, month: null }));
});
