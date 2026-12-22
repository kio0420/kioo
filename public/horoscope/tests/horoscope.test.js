// 文案庫與組文案驗收：node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { loadBrowser, readJson } = require('./load');

const ctx = loadBrowser(['js/astro.js', 'js/horoscope.js']);
const { Astro, Horo } = ctx;
const meanings = readJson('data/meanings.json');
const texts = readJson('data/texts.json');
Horo.init(meanings, texts, Astro);

const len = (s) => [...s.replace(/\s/g, '')].length; // 字數：不計空白
const FORBIDDEN = ['一定', '注定', '必有', '必然', '死亡', '過世', '疾病', '生病', '懷孕', '離婚', '官司', '訴訟', '停藥', '就醫', '借錢', '分手', '幸運數字', '幸運色', '漲', '跌', '倒楣', '災'];

function basisOk(id) { return Horo.resolveBasis(id) !== null; }

test('文案庫數量：120 + 135 + 30 + 120', () => {
  assert.strictEqual(texts.planetHouse.length, 120);
  assert.strictEqual(texts.combo.length, 135);
  assert.strictEqual(texts.self.length, 30);
  assert.strictEqual(texts.planetSign.length, 120);
});

test('文案庫沒有缺漏：每個組合都有，id 不重複', () => {
  const ids = new Set();
  for (const group of Object.values(texts)) for (const x of group) { assert.ok(!ids.has(x.id), `重複 ${x.id}`); ids.add(x.id); }
  for (const p of Object.values(Horo.KEY)) {
    for (let h = 1; h <= 12; h++) assert.ok(ids.has(`${p}-house-${h}`), `${p}-house-${h}`);
    for (const s of Astro.SIGNS) assert.ok(ids.has(`${p}-sign-${s}`));
    for (const t of ['conj', 'flow', 'tense']) assert.ok(ids.has(`self-${p}-${t}`));
  }
  const keys = Object.values(Horo.KEY);
  for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) for (const t of ['conj', 'flow', 'tense']) assert.ok(ids.has(`combo-${keys[i]}-${keys[j]}-${t}`));
});

test('每段都有有效的 basis', () => {
  for (const group of Object.values(texts)) for (const x of group) {
    assert.ok(Array.isArray(x.basis) && x.basis.length > 0, `${x.id} 沒有 basis`);
    for (const b of x.basis) assert.ok(basisOk(b), `${x.id} 的 basis ${b} 無效`);
  }
});

test('規格範例 moon-house-3 原文照用', () => {
  const x = texts.planetHouse.find((t) => t.id === 'moon-house-3');
  assert.strictEqual(x.text, '月亮走過第 3 宮，情緒容易跟著訊息起伏。適合回覆擱著的對話，也可以先問清楚，再下結論。');
  assert.strictEqual(x.theme, '把話說清楚');
  assert.strictEqual(x.tip, '把一則拖延的訊息回完。');
});

test('行星在宮位：提到行星與宮位、主題 20 字內、40～70 字', () => {
  for (const x of texts.planetHouse) {
    assert.ok(x.text.includes(meanings.planet[x.planet].name), `${x.id} 沒提到行星`);
    assert.ok(x.text.includes(`第 ${x.house} 宮`), `${x.id} 沒提到宮位`);
    assert.ok(len(x.theme) <= 20, `${x.id} 主題太長`);
    assert.ok(len(x.text) >= 40 && len(x.text) <= 70, `${x.id} 長度 ${len(x.text)}`);
    assert.ok(x.tip && len(x.tip) > 0);
  }
});

test('月亮 12 個宮位都有一宜一不宜，運勢會帶出來', () => {
  const moon = texts.planetHouse.filter((x) => x.planet === 'moon');
  assert.strictEqual(moon.length, 12);
  for (const x of moon) {
    assert.ok(x.avoid && len(x.avoid) <= 20, `${x.id} 的不宜`);
    assert.notStrictEqual(x.avoid, x.tip);
  }
  assert.strictEqual(new Set(moon.map((x) => x.avoid)).size, 12);
  const r = Horo.signHoroscope('2026-12-22', 0);
  assert.strictEqual(r.tip, r.paragraphs[0].entry.tip);
  assert.strictEqual(r.avoid, r.paragraphs[0].entry.avoid);
});

test('文案用語：沒有禁用字詞', () => {
  for (const group of Object.values(texts)) for (const x of group) {
    for (const s of [x.text, x.theme || '', x.tip || '', x.avoid || '']) for (const w of FORBIDDEN) assert.ok(!s.includes(w), `${x.id} 含「${w}」`);
  }
});

test('2026-12-22 牡羊座運勢的月亮在第 3 宮', () => {
  const r = Horo.signHoroscope('2026-12-22', 0);
  assert.strictEqual(r.paragraphs[0].kind, 'moonHouse');
  assert.strictEqual(r.paragraphs[0].entry.id, 'moon-house-3');
});

// 一整年的 12 星座：每段長度、basis、結構、指數範圍
test('一年 × 12 星座：三段 40～70 字、主題 20 字內、指數 1～5 半星', () => {
  let ymd = '2026-01-01';
  const lens = [];
  for (let d = 0; d < 366; d++, ymd = Horo.addDays(ymd, 1)) {
    for (let s = 0; s < 12; s++) {
      const r = Horo.signHoroscope(ymd, s);
      assert.strictEqual(r.paragraphs.length, 3);
      assert.ok(len(r.theme) <= 20);
      for (const p of r.paragraphs) {
        const n = len(p.text); lens.push(n);
        assert.ok(n >= 40 && n <= 70, `${ymd} ${s} 段落 ${n} 字：${p.text}`);
        assert.ok(/第 \d+ 宮/.test(p.text), `沒提到宮位：${p.text}`);
        for (const b of p.why.basis) assert.ok(basisOk(b), b);
        for (const w of FORBIDDEN) assert.ok(!p.text.includes(w));
      }
      for (const k of ['love', 'career', 'money', 'wellbeing', 'overall']) {
        const v = r.indices[k];
        assert.ok(v >= 1 && v <= 5 && Number.isInteger(v * 2), `${k}=${v}`);
      }
    }
  }
  if (process.env.SHOW_TABLE) console.log('段落字數 min', Math.min(...lens), 'max', Math.max(...lens));
});

test('同一天重新計算，12 星座結果完全相同', () => {
  const a = JSON.stringify([...Array(12).keys()].map((s) => Horo.signHoroscope('2026-12-22', s)));
  // 重新載入整套程式，模擬重新整理
  const ctx2 = loadBrowser(['js/astro.js', 'js/horoscope.js']);
  ctx2.Horo.init(meanings, texts, ctx2.Astro);
  const b = JSON.stringify([...Array(12).keys()].map((s) => ctx2.Horo.signHoroscope('2026-12-22', s)));
  assert.strictEqual(a, b);
});

test('個人運勢：1990-01-01 台北中午出生，於 2026-12-22', () => {
  const natal = Astro.chart(Astro.localToUtc(1990, 1, 1, 12, 0, 'Asia/Taipei').date, { lat: 25.0330, lon: 121.5654 });
  const r = Horo.personalHoroscope('2026-12-22', natal);
  assert.strictEqual(r.paragraphs.length, 3);
  for (const p of r.paragraphs) { const n = len(p.text); assert.ok(n >= 40 && n <= 70, `${n}：${p.text}`); }
  // 月亮宮位以上升（牡羊）為第 1 宮
  assert.strictEqual(r.paragraphs[0].entry.id, 'moon-house-3');
});

test('個人運勢一整年都符合字數', () => {
  const natal = Astro.chart(Astro.localToUtc(1995, 6, 15, 8, 30, 'Asia/Taipei').date, { lat: 22.6205, lon: 120.3120 });
  let ymd = '2026-01-01';
  for (let d = 0; d < 366; d++, ymd = Horo.addDays(ymd, 1)) {
    const r = Horo.personalHoroscope(ymd, natal);
    for (const p of r.paragraphs) { const n = len(p.text); assert.ok(n >= 40 && n <= 70, `${ymd} ${n}：${p.text}`); }
  }
});

test('合相傾向：金星或木星 +0.8，火星或土星 −0.6，兩類都有為 0', () => {
  const mk = (a, b) => ({ key: 'conjunction', a: { body: a }, b: { body: b } });
  assert.strictEqual(Horo.tendency(mk('Venus', 'Sun')), 0.8);
  assert.strictEqual(Horo.tendency(mk('Mars', 'Moon')), -0.6);
  assert.strictEqual(Horo.tendency(mk('Venus', 'Saturn')), 0);
  assert.strictEqual(Horo.tendency(mk('Sun', 'Moon')), 0);
});

test('辭典：每個行星 × 星座與宮位都查得到', () => {
  for (const p of Object.values(Horo.KEY)) {
    for (const s of Astro.SIGNS) assert.ok(Horo.lookup(p, 'sign', s));
    for (let h = 1; h <= 12; h++) assert.ok(Horo.lookup(p, 'house', h));
  }
});
