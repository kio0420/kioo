/* horoscope.js — 挑選星象、計分、組文案（不碰畫面）
 * 依賴 Astro（js/astro.js）。資料由 Horo.init(meanings, texts) 載入。
 * 權重與計分是本站的設計，不是占星傳統。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Horo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let Astro = (typeof self !== 'undefined' && self.Astro) ? self.Astro : null;
  let M = null; // meanings
  let T = null; // texts 索引
  const TZ = 'Asia/Taipei';

  const KEY = { Sun: 'sun', Moon: 'moon', Mercury: 'mercury', Venus: 'venus', Mars: 'mars', Jupiter: 'jupiter', Saturn: 'saturn', Uranus: 'uranus', Neptune: 'neptune', Pluto: 'pluto' };
  const PW = { Moon: 1.0, Sun: 0.9, Mercury: 0.9, Venus: 0.9, Mars: 0.9, Jupiter: 0.7, Saturn: 0.7, Uranus: 0.5, Neptune: 0.5, Pluto: 0.5 };
  const AW = { conjunction: 1.0, square: 0.9, opposition: 0.9, trine: 0.8, sextile: 0.6 };
  const ASPECT_ORDER = ['conjunction', 'sextile', 'square', 'trine', 'opposition'];
  const TONE = { conjunction: 'conj', sextile: 'flow', trine: 'flow', square: 'tense', opposition: 'tense' };
  const TEND = { trine: 1.0, sextile: 0.7, opposition: -0.6, square: -0.8 };
  const INDEX_HOUSES = { love: [5, 7], career: [6, 10], money: [2, 8], wellbeing: [1, 12] };
  const INDEX_NAMES = { love: '愛情', career: '事業', money: '財運', wellbeing: '身心', overall: '整體' };
  const EPS = 1e-12;

  function init(meanings, texts, astro) {
    if (astro) Astro = astro;
    M = meanings;
    T = { ph: {}, combo: {}, self: {}, ps: {} };
    for (const x of texts.planetHouse) T.ph[x.id] = x;
    for (const x of texts.combo) T.combo[x.id] = x;
    for (const x of texts.self) T.self[x.id] = x;
    for (const x of texts.planetSign) T.ps[x.id] = x;
  }

  /* ---------- 小工具 ---------- */
  const bodyIdx = (b) => Astro.BODIES.indexOf(b);
  function fmtDeg(d) {
    let deg = Math.floor(d), min = Math.round((d - deg) * 60);
    if (min === 60) { deg += 1; min = 0; }
    return `${deg}°${String(min).padStart(2, '0')}′`;
  }
  function planetName(body) { return M.planet[KEY[body]].name; }
  function signName(i) { return M.sign[Astro.SIGNS[i]].name; }
  function posText(p, house) {
    return `${planetName(p.body)} ${signName(p.sign)} ${fmtDeg(p.degree)}${p.retrograde ? ' 逆行' : ''}${house ? `（第 ${house} 宮）` : ''}`;
  }
  function roundHalf(x) { return Math.round(x * 2) / 2; }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function addDays(ymd, n) {
    const [y, m, d] = ymd.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  }
  function todayTaipei(now) { return Astro.localDateString(now || new Date(), TZ); }

  // 某日台北中午 12:00 的瞬間
  function noonTaipei(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return Astro.localToUtc(y, m, d, 12, 0, TZ).date;
  }

  const skyCache = {};
  function skyChart(ymd) {
    if (!skyCache[ymd]) skyCache[ymd] = Astro.chart(noonTaipei(ymd));
    return skyCache[ymd];
  }

  /* ---------- 相位 ---------- */
  function score(weight, asp) { return weight * AW[asp.key] * (1 - asp.error / asp.orb); }

  function compareAspects(x, y) {
    if (Math.abs(x.importance - y.importance) > EPS) return y.importance - x.importance;
    if (x.ai !== y.ai) return x.ai - y.ai;
    if (x.bi !== y.bi) return x.bi - y.bi;
    return ASPECT_ORDER.indexOf(x.key) - ASPECT_ORDER.indexOf(y.key);
  }

  // 當日行星之間
  function transitAspects(sky) {
    const out = [];
    const ps = sky.planets;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const asp = Astro.findAspect(ps[i].lon, ps[j].lon, 'transit');
        if (!asp) continue;
        out.push({ ...asp, mode: 'transit', a: ps[i], b: ps[j], ai: i, bi: j, importance: score(Math.max(PW[ps[i].body], PW[ps[j].body]), asp) });
      }
    }
    return out.sort(compareAspects);
  }

  // 今日行星對出生行星
  function natalAspects(sky, natal) {
    const out = [];
    sky.planets.forEach((tp, i) => {
      natal.planets.forEach((np, j) => {
        const asp = Astro.findAspect(tp.lon, np.lon, 'natal');
        if (!asp) return;
        out.push({ ...asp, mode: 'natal', a: tp, b: np, ai: i, bi: j, importance: score(PW[tp.body], asp) });
      });
    });
    return out.sort(compareAspects);
  }

  /* ---------- 段落 ---------- */
  function planetHouseParagraph(p, house, role) {
    const entry = T.ph[`${KEY[p.body]}-house-${house}`];
    return {
      kind: role, text: entry.text, entry,
      why: {
        facts: [posText(p, house)],
        basis: [...entry.basis, `sign.${p.signKey}`],
        textId: entry.id
      }
    };
  }

  function aspectParagraph(asp, firstHouseSign, mode) {
    const tone = TONE[asp.key];
    let entry;
    if (mode === 'natal' && asp.a.body === asp.b.body) entry = T.self[`self-${KEY[asp.a.body]}-${tone}`];
    else {
      const [x, y] = [asp.a.body, asp.b.body].sort((u, v) => bodyIdx(u) - bodyIdx(v));
      entry = T.combo[`combo-${KEY[x]}-${KEY[y]}-${tone}`];
    }
    // 宮位：個人運勢看今日行星；星座運勢看權重較高的一顆（同分取行星表前者），
    // 但若那顆是月亮，改看另一顆，因為月亮宮位已是第一段（本站的選擇）
    let lead = asp.a;
    if (mode === 'transit') {
      if (PW[asp.b.body] > PW[asp.a.body]) lead = asp.b;
      if (lead.body === 'Moon') lead = lead === asp.a ? asp.b : asp.a;
    }
    const h = Astro.house(lead.sign, firstHouseSign);
    let text = `${entry.text}這股力量落在第 ${h} 宮，與${M.house[h].domain}有關。`;
    if (lead.retrograde) {
      const retro = `${planetName(lead.body)}逆行中，適合回顧修正。`;
      // 加上逆行提醒會超過 70 字時，改用較短的宮位句
      if ([...(text + retro).replace(/\s/g, '')].length > 70) text = `${entry.text}重點在第 ${h} 宮的${M.house[h].domain}。`;
      text += retro;
    }
    const basis = [...entry.basis, `aspect.${asp.key}`, `house.${h}`, `sign.${asp.a.signKey}`, `sign.${asp.b.signKey}`, 'method'];
    if (asp.a.retrograde || asp.b.retrograde) basis.push('retrograde');
    const aLabel = `今日${posText(asp.a, Astro.house(asp.a.sign, firstHouseSign))}`;
    const bLabel = mode === 'natal' ? `出生${posText(asp.b)}` : `今日${posText(asp.b, Astro.house(asp.b.sign, firstHouseSign))}`;
    return {
      kind: 'aspect', text, entry, aspect: asp,
      why: {
        facts: [
          `${aLabel} 與 ${bLabel}`,
          `${M.aspect[asp.key].name}（${asp.angle}°）：實際夾角 ${asp.separation.toFixed(1)}°，誤差 ${asp.error.toFixed(1)}°，容許度 ${asp.orb}°`,
          `重要度 ${asp.importance.toFixed(2)}（本站計分）`
        ],
        basis: [...new Set(basis)],
        textId: entry.id
      }
    };
  }

  /* ---------- 指數 ---------- */
  function tendency(asp) {
    if (asp.key !== 'conjunction') return TEND[asp.key];
    const bodies = [asp.a.body, asp.b.body];
    const good = bodies.some((b) => b === 'Venus' || b === 'Jupiter');
    const bad = bodies.some((b) => b === 'Mars' || b === 'Saturn');
    if (good && !bad) return 0.8;
    if (bad && !good) return -0.6;
    return 0;
  }

  function indices(aspects, firstHouseSign, mode) {
    const raw = { love: 3, career: 3, money: 3, wellbeing: 3 };
    for (const asp of aspects) {
      const todays = mode === 'natal' ? [asp.a] : [asp.a, asp.b];
      const houses = todays.map((p) => Astro.house(p.sign, firstHouseSign));
      const delta = asp.importance * tendency(asp);
      for (const k of Object.keys(INDEX_HOUSES)) {
        if (houses.some((h) => INDEX_HOUSES[k].includes(h))) raw[k] += delta; // 每個相位在同一指數只計一次
      }
    }
    const out = {};
    for (const k of Object.keys(raw)) out[k] = clamp(roundHalf(raw[k]), 1, 5);
    out.overall = clamp(roundHalf((out.love + out.career + out.money + out.wellbeing) / 4), 1, 5);
    out.raw = raw;
    return out;
  }

  /* ---------- 組成一篇 ---------- */
  function compose(sky, firstHouseSign, aspects, mode) {
    const moon = sky.planets.find((p) => p.body === 'Moon');
    const sun = sky.planets.find((p) => p.body === 'Sun');
    const moonPara = planetHouseParagraph(moon, Astro.house(moon.sign, firstHouseSign), 'moonHouse');
    const paragraphs = [moonPara];
    for (const asp of aspects.slice(0, 2)) paragraphs.push(aspectParagraph(asp, firstHouseSign, mode));
    if (paragraphs.length < 3) paragraphs.push(planetHouseParagraph(sun, Astro.house(sun.sign, firstHouseSign), 'sunHouse'));
    if (paragraphs.length < 3) { // 連太陽都補完仍不足時，用金星宮位（規格未定義，記錄於說明頁）
      const venus = sky.planets.find((p) => p.body === 'Venus');
      paragraphs.push(planetHouseParagraph(venus, Astro.house(venus.sign, firstHouseSign), 'venusHouse'));
    }
    return {
      theme: moonPara.entry.theme,
      paragraphs,
      tip: moonPara.entry.tip,
      avoid: moonPara.entry.avoid,
      indices: indices(aspects, firstHouseSign, mode),
      aspectsConsidered: aspects.length
    };
  }

  // 星座運勢：該太陽星座為第 1 宮
  function signHoroscope(ymd, signIndex) {
    const sky = skyChart(ymd);
    const r = compose(sky, signIndex, transitAspects(sky), 'transit');
    return { ...r, date: ymd, mode: 'sign', sign: signIndex };
  }

  // 個人運勢：以上升星座（不知出生時間時用太陽星座）為第 1 宮，看今日對出生的相位
  function personalHoroscope(ymd, natal) {
    const sky = skyChart(ymd);
    const r = compose(sky, natal.firstHouseSign, natalAspects(sky, natal), 'natal');
    return { ...r, date: ymd, mode: 'personal' };
  }

  function skySummary(ymd) {
    const sky = skyChart(ymd);
    return {
      date: ymd,
      planets: sky.planets.map((p) => ({ body: p.body, name: planetName(p.body), sign: p.sign, signName: signName(p.sign), degree: p.degree, deg: fmtDeg(p.degree), retrograde: p.retrograde, lon: p.lon })),
      aspects: transitAspects(sky).slice(0, 5).map((a) => ({ text: `${planetName(a.a.body)}${M.aspect[a.key].name}${planetName(a.b.body)}`, error: a.error, key: a.key }))
    };
  }

  // 辭典查詢
  function lookup(planetKey, kind, value) {
    if (kind === 'sign') return T.ps[`${planetKey}-sign-${value}`];
    if (kind === 'house') return T.ph[`${planetKey}-house-${value}`];
    return null;
  }

  function resolveBasis(id) {
    const [group, key] = id.split('.');
    if (group === 'retrograde') return M.retrograde;
    if (group === 'method') return M.method;
    const g = M[group];
    if (!g) return null;
    return g[key] || null;
  }

  return {
    init, PW, AW, TEND, INDEX_HOUSES, INDEX_NAMES, KEY,
    noonTaipei, todayTaipei, addDays, skyChart, fmtDeg,
    transitAspects, natalAspects, tendency, indices,
    signHoroscope, personalHoroscope, skySummary, lookup, resolveBasis
  };
});
