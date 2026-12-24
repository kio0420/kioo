/* astro.js — 天文計算（不碰畫面）
 * 依賴 astronomy-engine（vendor/astronomy.browser.min.js，MIT）。
 * 瀏覽器：讀全域 Astronomy，輸出 window.Astro。
 * Node（測試用）：Astro.init(AstronomyModule) 後使用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Astro = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let A = (typeof Astronomy !== 'undefined') ? Astronomy : null; // eslint-disable-line no-undef
  function init(lib) { A = lib; }

  // 行星表順序（同分時依此順序決定）
  const BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
  const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];

  const norm360 = (x) => ((x % 360) + 360) % 360;

  /* ---------- 時區：當地時間 → UTC ---------- */
  const fmtCache = {};
  function partsInZone(ms, tz) {
    let f = fmtCache[tz];
    if (!f) {
      f = fmtCache[tz] = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    }
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = +x.value;
    if (p.hour === 24) p.hour = 0;
    return p;
  }
  // 某 UTC 瞬間在該時區的偏移（分鐘，東正）
  function offsetMinutes(ms, tz) {
    const p = partsInZone(ms, tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
  }

  /**
   * 把某時區的牆上時間轉成 UTC。
   * 回傳 { status: 'ok'|'gap'|'ambiguous', candidates: [{date, offsetMinutes}] }
   * gap：該時刻因夏令時間不存在；ambiguous：該時刻出現兩次。皆不自動猜測。
   */
  function localToUtc(y, mo, d, h, mi, tz) {
    const wall = Date.UTC(y, mo - 1, d, h, mi, 0);
    // 取前後一天的偏移作為候選（時區規則一天內最多變一次）
    const offs = new Set([
      offsetMinutes(wall - 86400000, tz), offsetMinutes(wall, tz), offsetMinutes(wall + 86400000, tz)
    ]);
    const cands = [];
    for (const off of offs) {
      const ms = wall - off * 60000;
      if (offsetMinutes(ms, tz) === off) cands.push({ date: new Date(ms), offsetMinutes: off });
    }
    cands.sort((a, b) => a.date - b.date);
    if (cands.length === 0) return { status: 'gap', candidates: [] };
    if (cands.length > 1) return { status: 'ambiguous', candidates: cands };
    return { status: 'ok', candidates: cands, date: cands[0].date, offsetMinutes: cands[0].offsetMinutes };
  }

  // 某時區目前的「當地日期」(YYYY-MM-DD)
  function localDateString(date, tz) {
    const p = partsInZone(date.getTime(), tz);
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  }

  /* ---------- 黃經 ---------- */
  function longitude(body, date) {
    const t = A.MakeTime(date);
    if (body === 'Sun') return A.SunPosition(t).elon;
    if (body === 'Moon') return A.EclipticGeoMoon(t).lon;
    return A.Ecliptic(A.GeoVector(body, t, true)).elon;
  }

  // 帶正負號的最短差值 b − a，範圍 (−180, 180]
  function signedDelta(a, b) {
    let d = norm360(b - a);
    if (d > 180) d -= 360;
    return d;
  }

  // 兩經度夾角 0～180
  function separation(a, b) {
    return Math.abs(signedDelta(a, b));
  }

  function isRetrograde(body, date) {
    if (body === 'Sun' || body === 'Moon') return false;
    const ms = date.getTime();
    const before = longitude(body, new Date(ms - 12 * 3600000));
    const after = longitude(body, new Date(ms + 12 * 3600000));
    return signedDelta(before, after) < 0;
  }

  function signOf(lon) {
    const l = norm360(lon);
    const idx = Math.floor(l / 30);
    return { index: idx, key: SIGNS[idx], degree: l - idx * 30 };
  }

  /* ---------- 上升點 ---------- */
  function ascendant(date, lat, lon) {
    const r = Math.PI / 180;
    const t = A.MakeTime(date);
    const eps = A.e_tilt(t).tobl * r;
    const th = (A.SiderealTime(t) * 15 + lon) * r;
    const a = Math.atan2(
      Math.cos(th),
      -(Math.sin(th) * Math.cos(eps) + Math.tan(lat * r) * Math.sin(eps))
    ) / r;
    return (a + 360) % 360;
  }

  /* ---------- 宮位（整宮制） ---------- */
  function house(signIndex, firstHouseSign) {
    return (signIndex - firstHouseSign + 12) % 12 + 1;
  }

  /* ---------- 相位 ---------- */
  const ASPECTS = [
    { key: 'conjunction', angle: 0, orbTransit: 6, orbNatal: 3 },
    { key: 'sextile', angle: 60, orbTransit: 4, orbNatal: 2 },
    { key: 'square', angle: 90, orbTransit: 6, orbNatal: 3 },
    { key: 'trine', angle: 120, orbTransit: 6, orbNatal: 3 },
    { key: 'opposition', angle: 180, orbTransit: 6, orbNatal: 3 }
  ];

  // mode: 'transit'（當日行星之間）或 'natal'（今日對出生）
  function findAspect(lonA, lonB, mode) {
    const sep = separation(lonA, lonB);
    let best = null;
    for (const asp of ASPECTS) {
      const orb = mode === 'natal' ? asp.orbNatal : asp.orbTransit;
      const err = Math.abs(sep - asp.angle);
      if (err <= orb && (!best || err < best.error)) best = { key: asp.key, angle: asp.angle, orb, error: err, separation: sep };
    }
    return best;
  }

  /* ---------- 整張盤 ---------- */
  /**
   * chart(date, opts) — opts: { lat, lon, timeKnown = true }
   * 回傳 { date, planets: [{body, lon, sign, degree, retrograde, house}], asc, ascSign, houses, firstHouseSign, notes }
   */
  function chart(date, opts) {
    opts = opts || {};
    const planets = BODIES.map((body) => {
      const lon = norm360(longitude(body, date));
      const s = signOf(lon);
      return { body, lon, sign: s.index, signKey: s.key, degree: s.degree, retrograde: isRetrograde(body, date) };
    });
    const out = { date, planets, asc: null, ascSign: null, firstHouseSign: null, housesShown: false, notes: [] };
    const hasLoc = typeof opts.lat === 'number' && typeof opts.lon === 'number';
    const polar = hasLoc && Math.abs(opts.lat) > 66;
    if (hasLoc && opts.timeKnown !== false && !polar) {
      out.asc = ascendant(date, opts.lat, opts.lon);
      out.ascSign = signOf(out.asc).index;
      out.firstHouseSign = out.ascSign;
      out.housesShown = true;
    } else {
      if (opts.timeKnown === false) out.notes.push('noTime');
      if (polar) out.notes.push('polar');
      out.firstHouseSign = planets[0].sign; // 以太陽星座為第 1 宮
    }
    for (const p of planets) p.house = house(p.sign, out.firstHouseSign);
    return out;
  }

  return {
    init, BODIES, SIGNS, ASPECTS,
    norm360, signedDelta, separation, signOf,
    partsInZone, offsetMinutes, localToUtc, localDateString,
    longitude, isRetrograde, ascendant, house, findAspect, chart
  };
});
