// 天文計算驗收：node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { loadBrowser } = require('./load');

const ctx = loadBrowser(['js/astro.js']);
const Astro = ctx.Astro;
const TZ = 'Asia/Taipei';
const TAIPEI = { lat: 25.0330, lon: 121.5654 };
const TOL = 0.05;

// 規格驗收表：[黃經, 是否逆行]
const EXPECTED = {
  '1990-01-01': {
    Sun: [280.47, false], Moon: [328.79, false], Mercury: [295.76, true], Venus: [306.26, true],
    Mars: [249.77, false], Jupiter: [95.19, true], Saturn: [285.62, false], Uranus: [275.76, false],
    Neptune: [282.03, false], Pluto: [227.08, false], Asc: [16.44, null]
  },
  '2026-12-22': {
    Sun: [270.30, false], Moon: [63.45, false], Mercury: [264.36, false], Venus: [224.07, false],
    Mars: [158.24, false], Jupiter: [146.89, true], Saturn: [8.04, false], Uranus: [62.63, true],
    Neptune: [1.64, false], Pluto: [304.07, false], Asc: [3.14, null]
  }
};

function noonTaipei(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const r = Astro.localToUtc(y, m, d, 12, 0, TZ);
  assert.strictEqual(r.status, 'ok');
  return r.date;
}

const results = [];
for (const [ymd, rows] of Object.entries(EXPECTED)) {
  const date = noonTaipei(ymd);
  const c = Astro.chart(date, TAIPEI);
  for (const [body, [want, retro]] of Object.entries(rows)) {
    test(`${ymd} ${body} 黃經 ${want}°${retro ? ' R' : ''}`, () => {
      let got, gotRetro = null;
      if (body === 'Asc') got = c.asc;
      else {
        const p = c.planets.find((x) => x.body === body);
        got = p.lon; gotRetro = p.retrograde;
      }
      const delta = Math.abs(Astro.signedDelta(want, got));
      results.push({ ymd, body, want, got: +got.toFixed(4), delta: +delta.toFixed(4) });
      assert.ok(delta <= TOL, `${body} 算出 ${got.toFixed(4)}，差 ${delta.toFixed(4)}°`);
      if (retro !== null) assert.strictEqual(gotRetro, retro, `${body} 逆行標記不符`);
    });
  }
}

test('1990-01-01 台北中午：土星在第 10 宮', () => {
  const c = Astro.chart(noonTaipei('1990-01-01'), TAIPEI);
  assert.strictEqual(c.planets.find((p) => p.body === 'Saturn').house, 10);
});

test('2026-12-22 以牡羊座為第 1 宮：月亮在第 3 宮', () => {
  const c = Astro.chart(noonTaipei('2026-12-22'));
  const moon = c.planets.find((p) => p.body === 'Moon');
  assert.strictEqual(Astro.house(moon.sign, 0), 3);
});

test('台灣 1979-07-15 為 UTC+9，1990-01-01 為 UTC+8', () => {
  assert.strictEqual(Astro.localToUtc(1979, 7, 15, 12, 0, TZ).offsetMinutes, 540);
  assert.strictEqual(Astro.localToUtc(1990, 1, 1, 12, 0, TZ).offsetMinutes, 480);
});

test('夏令時間：不存在與重複的時刻要回報，不猜測', () => {
  // 1979-07-01 00:00 台灣撥快一小時（00:00–00:59 不存在）；1979-10-01 00:00 撥回（23:00–23:59 重複）
  assert.strictEqual(Astro.localToUtc(1979, 7, 1, 0, 30, TZ).status, 'gap');
  assert.strictEqual(Astro.localToUtc(1979, 9, 30, 23, 30, TZ).status, 'ambiguous');
  assert.strictEqual(Astro.localToUtc(1979, 9, 30, 23, 30, TZ).candidates.length, 2);
});

test('359° 與 1° 的夾角為 2°', () => {
  assert.strictEqual(Astro.separation(359, 1), 2);
  assert.strictEqual(Astro.separation(1, 359), 2);
  assert.strictEqual(Astro.signedDelta(359, 1), 2);
});

test('星座序號與度數', () => {
  const s = Astro.signOf(280.47);
  assert.strictEqual(s.index, 9);
  assert.ok(Math.abs(s.degree - 10.47) < 1e-9);
  assert.strictEqual(Astro.signOf(360).index, 0);
});

test('極區（緯度 > 66°）不給上升與宮位', () => {
  const c = Astro.chart(noonTaipei('1990-01-01'), { lat: 70, lon: 20 });
  assert.strictEqual(c.asc, null);
  assert.ok(c.notes.includes('polar'));
});

test('不知道出生時間：不給上升，太陽星座當第 1 宮', () => {
  const c = Astro.chart(noonTaipei('1990-01-01'), { ...TAIPEI, timeKnown: false });
  assert.strictEqual(c.asc, null);
  assert.strictEqual(c.planets[0].house, 1);
});

test.after(() => {
  if (process.env.SHOW_TABLE) console.table(results);
});
