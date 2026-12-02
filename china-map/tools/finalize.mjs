// Write the published data files of the China map:
//   geo.json    TopoJSON (projected, Albers equal-area): counties, prefs, provs, nation, tw + label points
//   admin.json  names and hierarchy, counties without a polygon, simplified→traditional character map
//   towns.json  township-level divisions (乡、镇、街道…) per county code
// Usage: node finalize.mjs <tools node_modules dir> <geo.topo.json> <counties_assigned.json> <names.json> <pcas-code.json> <HK-MO-TW.json> <out dir>
import fs from 'node:fs'; import { createRequire } from 'node:module';
const [, , tools, topoFile, countiesFile, namesFile, pcasFile, sarFile, outDir] = process.argv;
const require = createRequire(tools + '/');
const OpenCC = require('opencc-js');
const s2t = OpenCC.Converter({ from: 'cn', to: 't' });
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const topo = read(topoFile), counties = read(countiesFile).features, names = read(namesFile), pcas = read(pcasFile), sar = read(sarFile);

const prov = {}, pref = {}, cnty = {}, towns = {};
for (const [v, n] of Object.entries(names.provinces)) prov[v] = n;
for (const [p, n] of Object.entries(names.prefectures)) pref[p] = [n, p.slice(0, 2)];
// [name, prefecture, flags, old name]; flags: 1 = boundary predates a later merger (no current code),
// 2 = no polygon, 3 = polygon is the gap left in its prefecture (approximate)
for (const f of counties) { const q = f.properties; cnty[q.c] = [q.n, q.p, q.s || 0, ...(q.o ? [q.o] : [])]; }
const prefOf = code => (/^(11|12|31|50)/.test(code) ? code.slice(0, 2) + '0000' : /^\d{2}90/.test(code) ? code : code.slice(0, 4) + '00');
let missing = 0;
for (const p of pcas) for (const c of p.children) for (const a of c.children) {
  if (a.children.length) towns[a.code] = a.children.map(t => t.name);
  if (cnty[a.code]) continue;
  const pr = prefOf(a.code);
  if (!pref[pr]) { console.error('no prefecture for', a.code, a.name); continue; }
  cnty[a.code] = [a.name, pr, 2]; missing++;
}
console.error('counties without a polygon:', missing);
// HK / Macau sub-groupings (香港岛, 九龙 …) as the "towns" level is not defined; leave them out.
void sar;

// simplified → traditional: a per-character map plus whole-name exceptions where context matters.
const KEEP = { '里': '里' }; // place names keep 里 (鄉里), not 裏
const conv = s => [...s2t(s)].map((ch, i) => (KEEP[[...s][i]] && [...s].length === [...s2t(s)].length ? KEEP[[...s][i]] : ch)).join('');
const all = new Set([...Object.values(prov), ...Object.values(pref).map(x => x[0]), ...Object.values(cnty).flatMap(x => [x[0], x[3]].filter(Boolean)), ...Object.values(towns).flat()]);
const cmap = new Map();
for (const ch of new Set([...all].flatMap(s => [...s]))) { const t = conv(ch); if (t !== ch) cmap.set(ch, t); }
const charwise = s => [...s].map(ch => cmap.get(ch) || ch).join('');
const tx = {};
for (const s of all) { const t = conv(s); if (t !== charwise(s)) tx[s] = t; }
console.error('char map', cmap.size, 'exceptions', Object.keys(tx).length);

// keep only ids on the geometry (names live in admin.json)
const keep = { counties: ['c'], prefs: ['p'], provs: ['v'], cpt: ['c'], ppt: ['p'], vpt: ['v'], tw: [], nation: [] };
for (const [k, o] of Object.entries(topo.objects)) {
  if (!keep[k]) { delete topo.objects[k]; continue; }
  for (const g of o.geometries) { const pr = {}; for (const f of keep[k]) pr[f] = g.properties?.[f]; g.properties = pr; if (k === 'cpt' || k === 'ppt' || k === 'vpt') g.coordinates = g.coordinates?.map(Math.round); }
}
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outDir + '/geo.json', JSON.stringify(topo));
fs.writeFileSync(outDir + '/admin.json', JSON.stringify({ prov, pref, cnty, t: [...cmap].map(([a, b]) => a + b).join(''), tx }));
fs.writeFileSync(outDir + '/towns.json', JSON.stringify(towns));
for (const f of ['geo.json', 'admin.json', 'towns.json']) console.error(f, fs.statSync(outDir + '/' + f).size);
