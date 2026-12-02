// Give each county polygon a current (2023) GB/T 2260 code, name and parent prefecture.
// 1) the polygon's own code / name inside its old prefecture; 2) a point-in-polygon vote against
// 2023 prefecture outlines (re-organised areas); 3) 1:1 renames left over inside a prefecture.
import fs from 'node:fs'; import { createRequire } from 'node:module';
const [, , tools, countiesFile, gapsFile, prefsFile, provsFile, pcasFile, outDir] = process.argv;
const require = createRequire(tools + '/');
const { geoContains, geoCentroid, geoArea } = require('d3-geo');
const counties = JSON.parse(fs.readFileSync(countiesFile));
const prefs = JSON.parse(fs.readFileSync(prefsFile)).features;
const provs = JSON.parse(fs.readFileSync(provsFile)).features;
const pcas = JSON.parse(fs.readFileSync(pcasFile));
const areaByCode = new Map(), cityOfArea = new Map(), areasByCity = new Map();
for (const p of pcas) for (const c of p.children) for (const a of c.children) {
  areaByCode.set(a.code, a); cityOfArea.set(a.code, c.code);
  (areasByCity.get(c.code) || areasByCity.set(c.code, []).get(c.code)).push(a);
}
const rewind = g => { const fix = rings => rings.map((r, i) => { const big = geoArea({ type: 'Polygon', coordinates: [r] }) > 2 * Math.PI; return (i === 0 ? big : !big) ? r.slice().reverse() : r; });
  return g.type === 'Polygon' ? { type: 'Polygon', coordinates: fix(g.coordinates) } : { type: 'MultiPolygon', coordinates: g.coordinates.map(fix) }; };
const P = prefs.map(f => ({ id: f.properties.id, name: f.properties['地名'], g: rewind(f.geometry) }));
const prefName = new Map(P.map(p => [p.id, p.name]));
// 2023 prefecture code (6 digits, as in cn-atlas) of a current county code
const prefOf = code => { if (/^(11|12|31|50)/.test(code)) return code.slice(0, 2) + '0000';
  if (/^\d{2}90/.test(code)) return code; return code.slice(0, 4) + '00'; };
const candidatesIn = pref => /^\d{2}90\d\d$/.test(pref) ? [areaByCode.get(pref)].filter(Boolean)
  : /0000$/.test(pref) ? [...areasByCity].filter(([k]) => k.startsWith(pref.slice(0, 2))).flatMap(([, v]) => v)
  : (areasByCity.get(pref.slice(0, 4)) || []);
const ETH = /(各族|土家族|苗族|侗族|瑶族|壮族|彝族|藏族|回族|满族|蒙古族|黎族|哈尼族|傣族|白族|布依族|水族|仡佬族|羌族|畲族|土族|撒拉族|保安族|东乡族|裕固族|哈萨克|锡伯|柯尔克孜|塔吉克|达斡尔族|鄂温克族|鄂伦春|朝鲜族|纳西族|傈僳族|拉祜族|佤族|布朗族|景颇族|阿昌族|普米族|怒族|独龙族|德昂族|基诺族|仫佬族|毛南族|京族)/g;
const strip = s => s.replace(ETH, '').replace(/(自治县|自治旗|县|区|市|旗|特区|林区)$/, '');
const match = (cand, name) => cand.find(a => a.name === name) || cand.find(a => strip(name) && strip(a.name) === strip(name));
function vote(geom) {
  const g = rewind(geom); const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const largest = polys.reduce((a, b) => geoArea({ type: 'Polygon', coordinates: a }) > geoArea({ type: 'Polygon', coordinates: b }) ? a : b);
  const lp = { type: 'Polygon', coordinates: largest };
  const pts = [geoCentroid(lp)]; const ring = largest[0]; const n = ring.length; const step = Math.max(1, Math.floor(n / 40));
  for (let i = 0; i < n - 1; i += step) { const a = ring[i], b = ring[(i + Math.floor(n / 3)) % n]; pts.push([(a[0] * 3 + b[0]) / 4, (a[1] * 3 + b[1]) / 4]); }
  const votes = new Map();
  pts.forEach((pt, i) => { if (i > 0 && !geoContains(lp, pt)) return;
    for (const p of P) if (geoContains(p.g, pt)) { votes.set(p.id, (votes.get(p.id) || 0) + (i === 0 ? 3 : 1)); break; } });
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}
const out = [], used = new Set(), stats = {};
const note = (k) => stats[k] = (stats[k] || 0) + 1;
for (const f of counties.features) {
  if (!f.geometry) continue;
  const name = f.properties.name, old = f.properties.id || '';
  let r = null;
  if (/^(81|82)/.test(old)) r = { code: old, name, pref: old.slice(0, 2) + '0000', how: 'sar' };
  if (!r && old && areaByCode.get(old)?.name === name) r = { code: old, name, pref: prefOf(old), how: 'code' };
  if (!r && old) { const pref = prefOf(old); const m = match(candidatesIn(pref), name); if (m) r = { code: m.code, name: m.name, pref: prefOf(m.code), how: 'name-in-old-pref' }; }
  if (!r) { const pref = vote(f.geometry); const m = pref && match(candidatesIn(pref), name);
    r = m ? { code: m.code, name: m.name, pref: prefOf(m.code), how: 'name-in-voted-pref' } : { code: null, name, pref: pref || (old && prefOf(old)) || '', how: 'stale' }; }
  if (r.code && used.has(r.code)) { console.error('code reused', r.code, name); r = { ...r, code: null, how: 'stale' }; }
  if (r.code) used.add(r.code);
  note(r.how); out.push({ f, old, orig: name, ...r });
}
// gaps: a prefecture area no polygon covers, where exactly one real county has no polygon
const REAL = a => !/(开发区|产业|高新|经济|新区|管理区|示范区|园区|风景名胜区|行政委员会|新城|食品区)/.test(a.name);
const gaps = JSON.parse(fs.readFileSync(gapsFile)).features;
const gapsByPref = new Map(); for (const g of gaps) (gapsByPref.get(g.properties.id) || gapsByPref.set(g.properties.id, []).get(g.properties.id)).push(g);
for (const [pref, list] of gapsByPref) {
  const free = candidatesIn(pref).filter(a => !used.has(a.code) && REAL(a));
  const stalesHere = out.some(o => o.how === 'stale' && o.pref === pref);
  if (free.length !== 1 || stalesHere) { console.error('gap left empty in', pref, prefName.get(pref), list.length, free.map(a => a.name)); continue; }
  const a = free[0]; used.add(a.code); note('gap-filled');
  console.error('gap filled', prefName.get(pref), '→', a.name);
  out.push({ f: { geometry: list.length === 1 ? list[0].geometry : { type: 'MultiPolygon', coordinates: list.flatMap(g => g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates) } },
    old: '', orig: a.name, code: a.code, name: a.name, pref, how: 'gap' });
}
// 1:1 renames inside a prefecture (盘县 → 盘州市, 宜宾县 → 叙州区 ...)
// 湾里区 was split between 新建区 and 红谷滩区 (2019), so it is not a plain rename.
const NO_RENAME = new Set(['湾里区']);
const byPref = new Map(); for (const o of out) if (o.how === 'stale') (byPref.get(o.pref) || byPref.set(o.pref, []).get(o.pref)).push(o);
for (const [pref, list] of byPref) {
  const free = NO_RENAME.has(list[0]?.orig) ? [] : candidatesIn(pref).filter(a => !used.has(a.code) && REAL(a));
  if (list.length === 1 && free.length === 1) { const o = list[0], a = free[0];
    console.error('rename', o.orig, '→', a.name); Object.assign(o, { code: a.code, name: a.name, how: 'renamed' }); used.add(a.code); note('renamed'); stats.stale--; }
}
for (const o of out) if (o.how === 'stale') console.error('stale', o.old, o.orig, '→', o.pref, prefName.get(o.pref));
console.error(stats);
const features = out.map(o => ({ type: 'Feature', geometry: o.f.geometry, properties: {
  c: o.code || ('x' + (o.old || o.orig)), n: o.name, ...(o.name !== o.orig ? { o: o.orig } : {}), ...(o.how === 'stale' ? { s: 1 } : o.how === 'gap' ? { s: 3 } : {}),
  p: o.pref, v: o.pref.slice(0, 2) } }));
fs.writeFileSync(outDir + '/counties_assigned.json', JSON.stringify({ type: 'FeatureCollection', features }));
fs.writeFileSync(outDir + '/names.json', JSON.stringify({
  prefectures: Object.fromEntries(P.map(p => [p.id, p.name])),
  provinces: Object.fromEntries(provs.map(p => [p.properties.id.slice(0, 2), p.properties['地名']])) }));
