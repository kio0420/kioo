// 政體與統治者資料（public/ancient-world/data/rulers.json）與查詢程式 rulers.js 的測試。
// 執行：node --test scripts/ancient-world-rulers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = root + 'public/ancient-world/';
const raw = JSON.parse(fs.readFileSync(dir + 'data/rulers.json', 'utf8'));
const rawLate = JSON.parse(fs.readFileSync(dir + 'data/rulers-1501-2025.json', 'utf8'));
const polities = JSON.parse(fs.readFileSync(dir + 'data/polities.json', 'utf8'));
const latePolities = ['polities-1501-1800.json', 'polities-1801-2000.json', 'polities-2001-2025.json']
  .flatMap((f) => JSON.parse(fs.readFileSync(dir + 'data/' + f, 'utf8')));
const events = JSON.parse(fs.readFileSync(dir + 'data/events.json', 'utf8'));
const dates = JSON.parse(fs.readFileSync(dir + 'data/event-dates.json', 'utf8'));

// rulers.js is a browser script that sets window.AWRulers and loads its data with fetch
const win = {};
const fakeFetch = async (url) => ({ ok: true, json: async () => (url.includes('1501-2025') ? rawLate : raw) });
vm.runInNewContext(fs.readFileSync(dir + 'rulers.js', 'utf8'), { window: win, fetch: fakeFetch, Object, Array, String, Number, Math, JSON, RegExp, Error });
const R = win.AWRulers;
await R.load('data/rulers.json');
await R.load('data/rulers-1501-2025.json');
const names = (id, y, m) => R.rulersAt(id, y, m).map((r) => r.name);

test('every polity has a form of government, and only known polities are listed', () => {
  const ids = new Set(polities.map((p) => p.id));
  for (const p of polities) assert.ok(raw.polities[p.id] && raw.polities[p.id].gov, 'gov missing: ' + p.id);
  for (const id of Object.keys(raw.polities)) assert.ok(ids.has(id), 'unknown polity: ' + id);
});

test('polities that first appear after 1500 have their own file', () => {
  const early = new Set(polities.map((p) => p.id));
  const late = new Set(latePolities.map((p) => p.id).filter((id) => !early.has(id)));
  for (const id of late) assert.ok(rawLate.polities[id] && rawLate.polities[id].gov, 'gov missing: ' + id);
  for (const id of Object.keys(rawLate.polities)) assert.ok(late.has(id), 'not a post-1500 polity: ' + id);
});

test('ruler dates are valid and in order', () => {
  const re = /^-?\d+(-\d\d(-\d\d)?)?$/;
  for (const [id, e] of [...Object.entries(raw.polities), ...Object.entries(rawLate.polities)]) {
    for (const r of e.rulers || []) {
      assert.equal(r.length, 3, id);
      assert.ok(typeof r[0] === 'string' && r[0] && !/[<>]/.test(r[0]), id + ' name');
      assert.match(r[1], re, id + ' ' + r[0]); assert.match(r[2], re, id + ' ' + r[0]);
      // a date with only a year (or year and month) covers the whole year (month) when it is the end, as in rulers.js
      const k = (s, end) => { const [y, m = end ? '12' : '01', d = end ? '31' : '01'] = s.replace(/^-/, 'N').split('-'); return (s.startsWith('-') ? -1 : 1) * Number(y.replace('N', '')) * 10000 + Number(m) * 100 + Number(d); };
      assert.ok(k(r[1]) <= k(r[2], true) || r[1].startsWith('-'), id + ' ' + r[0] + ' starts after it ends');
    }
  }
});

test('government by period', () => {
  assert.match(R.govAt('rome', -100), /共和/);
  assert.match(R.govAt('rome', 100), /帝國/);
  assert.match(R.govAt('ottoman', 1300), /貝伊/);
});

test('rulers by year and month', () => {
  assert.deepEqual(names('ottoman', 1453), ['穆罕默德二世（征服者，復位）']);
  assert.ok(names('england', 1066, 1).includes('哈羅德二世'));
  assert.deepEqual(names('england', 1066, 12), ['征服者威廉一世']);
  assert.ok(names('rome', 14, 8).some((n) => n.includes('奧古斯都')));
  assert.ok(!names('rome', 14, 9).some((n) => n.includes('奧古斯都')));
  assert.deepEqual(R.startsIn('england', 1066, 12).map((r) => r.name), ['征服者威廉一世']);
  assert.deepEqual(names('qing', 1700), ['康熙帝']);
  assert.deepEqual(names('united_kingdom', 1900), ['維多利亞女王']);
  assert.deepEqual(names('usa', 1863, 6), ['亞伯拉罕·林肯']);
  assert.deepEqual(names('ming', 1600), ['明神宗']);
  assert.deepEqual(names('ottoman', 1550), ['蘇萊曼一世']);
  assert.deepEqual(names('joseon', 1600), ['朝鮮宣祖']);
  assert.deepEqual(names('qin', -300), ['秦昭襄王']);
  assert.deepEqual(names('zhao_state', -300), ['趙武靈王']);
  assert.deepEqual(names('west_francia', 1700), ['路易十四']);
  assert.ok(names('papal_states', 1800).length === 1);
  // 2001～2025 年
  assert.deepEqual(names('usa', 2010), ['巴拉克·奧巴馬']);
  assert.deepEqual(names('prc', 2020), ['習近平']);
  assert.deepEqual(names('roc', 2025), ['賴清德']);
  assert.deepEqual(names('united_kingdom', 2024), ['查爾斯三世']);
  assert.ok(names('south_sudan', 2015).length === 1);
  assert.match(R.govAt('afghanistan', 2010), /伊斯蘭共和國/);
  assert.match(R.govAt('afghanistan', 2023), /酋長國/);
});

test('event dates match existing events', () => {
  const have = new Set(events.map((e) => e.year + '|' + e.title_zh));
  for (const d of dates) {
    assert.ok(have.has(d.year + '|' + d.title_zh), 'no such event: ' + d.year + ' ' + d.title_zh);
    assert.ok(d.month >= 1 && d.month <= 12, d.title_zh);
    if (d.day) assert.ok(d.day >= 1 && d.day <= 31, d.title_zh);
  }
});

test('what-if 推演頁用得到的現代元首', () => {
  assert.deepEqual(names('japan', 1995), ['明仁']);
  assert.deepEqual(names('japan', 1989, 1), ['昭和天皇', '明仁']);
  assert.deepEqual(names('usa', 1995), ['比爾·柯林頓']);
  assert.deepEqual(names('roc', 1995), ['李登輝']);
});

test('實際掌權者與政府首長（power）', () => {
  const re = /^-?\d+(-\d\d(-\d\d)?)?$/;
  for (const [id, e] of [...Object.entries(raw.polities), ...Object.entries(rawLate.polities)]) {
    for (const r of e.power || []) {
      assert.ok(r.length === 4 || r.length === 5, id);
      assert.ok(typeof r[0] === 'string' && r[0] && !/[<>]/.test(r[0]), id + ' name');
      assert.match(r[1], re, id + ' ' + r[0]); assert.match(r[2], re, id + ' ' + r[0]);
      assert.ok(typeof r[3] === 'string' && r[3], id + ' ' + r[0] + ' title');
    }
  }
  const who = (id, y, m) => R.powerAt(id, y, m).map((r) => R.label(r));
  assert.ok(who('united_kingdom', 1941).some((n) => n.includes('邱吉爾') && n.includes('保守黨')));
  assert.ok(who('japan', 2015).some((n) => n.includes('安倍晉三')));
  assert.ok(who('eastern_han', 210).some((n) => n.includes('曹操')));
  assert.ok(who('kamakura', 1250).some((n) => n.includes('北條時賴')));
  assert.ok(who('qing', 1645).some((n) => n.includes('多爾袞')));
  assert.ok(who('franks', 730).some((n) => n.includes('查理·馬特')));
  assert.deepEqual(names('tokugawa', 1700), ['東山天皇']);
  assert.ok(who('tokugawa', 1700).some((n) => n.includes('德川綱吉')));
  assert.equal(R.powerGroups('kamakura', 1250).map((g) => g.title).join('、'), '征夷大將軍、執權');
  assert.match(R.govAt('belgium', 1900), /王國/);
});
