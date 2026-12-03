// Converts aourednik/historical-basemaps snapshots into the ancient-world polities.json format.
//
//   git clone --depth 1 https://github.com/aourednik/historical-basemaps /tmp/hb
//   node scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson \
//        --out /tmp/polities.basemaps.json
//   node scripts/ancient-world-basemaps.mjs --src /tmp/hb/geojson --list -323   # NAMEs in one snapshot
//
// Rules (so no borders are invented):
//   - Geometry comes only from snapshot features whose NAME is listed for the polity in the config.
//   - A snapshot's shape is used from the snapshot's year until the year before the next snapshot,
//     clipped to the polity's start/end (taken from the base polities.json, i.e. your years).
//     Extra cut years come only from `breaks` in the config, which you write yourself.
//   - A name can be limited to an area ({ "name", "bbox": [w, s, e, n] }) when one NAME covers
//     several separate places in a snapshot (e.g. the northern and southern "Hindu kingdoms").
//   - A name can be limited to years you give ({ "name", "from", "to" }), e.g. Alexander's empire only
//     from -336 to -323, and pinned to given snapshot years ({ "snapshots": [-300] }) to reuse areas
//     of one snapshot for other years (a pinned snapshot may also be later than the years it fills). Years that no snapshot covers keep the hand-drawn periods of the base file.
//   - Every generated period gets certainty "low" unless the config sets one for that snapshot.
//   - Polities with no names in the config keep their geometry from the base file, and the report says so.
//
// Output is derived from historical-basemaps, which is GPL-3.0: if you publish it, keep that licence
// and the attribution in the page footer.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const here = path.dirname(new URL(import.meta.url).pathname);
const SRC = opt('src');
const CONFIG = opt('config', path.join(here, 'ancient-world-basemaps.config.json'));
const BASE = opt('base', path.join(here, '..', 'public', 'ancient-world', 'data', 'polities.json'));
const OUT = opt('out');
const LIST = opt('list');
const DIGITS = Number(opt('digits', '3'));

if (!SRC) { console.error('usage: --src <historical-basemaps/geojson> (--out <file> | --list <year>)'); process.exit(2); }
const config = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const snapYears = Object.keys(config.snapshots).map(Number).sort((a, b) => a - b);
const cache = new Map();
function snapshot(y) {
  if (!cache.has(y)) {
    const file = path.join(SRC, config.snapshots[String(y)]);
    cache.set(y, JSON.parse(fs.readFileSync(file, 'utf8')).features);
  }
  return cache.get(y);
}

if (LIST) {
  const names = [...new Set(snapshot(Number(LIST)).map((f) => f.properties.NAME).filter(Boolean))].sort();
  console.log(names.join('\n'));
  process.exit(0);
}
if (!OUT) { console.error('missing --out'); process.exit(2); }

const round = (c) => (typeof c[0] === 'number'
  ? [Number(c[0].toFixed(DIGITS)), Number(c[1].toFixed(DIGITS))]
  : c.map(round));

// all polygons of the matching features as one MultiPolygon (no union: overlaps are harmless for display)
// the centre of a feature's bounding box, to tell apart features that share a NAME
function centre(g) {
  let w = 180, so = 90, e = -180, n = -90;
  const walk = (c) => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); so = Math.min(so, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk); };
  walk(g.coordinates);
  return [(w + e) / 2, (so + n) / 2];
}
// `names` are { name, bbox? } objects; with bbox [w, s, e, n] only features centred inside it count
function geometryFor(year, names) {
  const polys = [];
  const precision = new Set();
  const found = new Set();
  for (const f of snapshot(year)) {
    if (!f.geometry) continue;
    const m = names.find((n) => n.name === f.properties.NAME);
    if (!m) continue;
    if (m.bbox) {
      const [x, y] = centre(f.geometry);
      if (x < m.bbox[0] || y < m.bbox[1] || x > m.bbox[2] || y > m.bbox[3]) continue;
    }
    precision.add(f.properties.BORDERPRECISION);
    found.add(m.name);
    if (f.geometry.type === 'Polygon') polys.push(f.geometry.coordinates);
    else if (f.geometry.type === 'MultiPolygon') polys.push(...f.geometry.coordinates);
  }
  if (!polys.length) return null;
  return { geometry: { type: 'MultiPolygon', coordinates: round(polys) }, precision: [...precision], names: [...found] };
}

const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
const report = [];
const out = base.map((p) => {
  const c = config.polities[p.id];
  if (!c || !c.names || !c.names.length) {
    report.push(`${p.id}: 沒有對應的快照名稱，沿用原本的 geometry`);
    return p;
  }
  // a name may be limited to your years: { "name": "Empire of Alexander", "from": -336, "to": -323 }
  const names = c.names.map((n) => (typeof n === 'string' ? { name: n } : n));
  const inRange = (n, y) => (n.from ?? -Infinity) <= y && y <= (n.to ?? Infinity);
  // a name counts only if both the period's first year and the snapshot's year are inside its from/to
  // (so a snapshot that shows a polity too early is never used for it)
  // `snapshots: [-300]` names the snapshot years a name may come from, instead of its from/to
  // (e.g. unified Qin = the -300 snapshot's Qin + Zhou states, for -221 onwards)
  const snapOk = (n, y) => (n.snapshots ? n.snapshots.includes(y) : inRange(n, y));
  const allowed = (from, snapYear) => names.filter((n) => inRange(n, from) && snapOk(n, snapYear));
  // cut points: polity start, snapshot years, the names' from/to+1, and your own breaks
  const cutYears = [p.start, ...snapYears, ...(c.breaks || []),
    ...names.flatMap((n) => [n.from, n.to == null ? null : n.to + 1])];
  const cuts = [...new Set(cutYears.filter((y) => y != null && y >= p.start && y <= p.end))].sort((a, b) => a - b);
  const periods = [];
  const push = (q) => {
    const prev = periods[periods.length - 1];
    if (prev && prev._src === q._src && prev.end + 1 === q.start && !(c.breaks || []).includes(q.start)) { prev.end = q.end; return; }
    periods.push(q);
  };
  cuts.forEach((from, i) => {
    const to = i + 1 < cuts.length ? cuts[i + 1] - 1 : p.end;
    // latest snapshot at or before `from` that has one of the allowed names; only when there is
    // none, the earliest later snapshot a name is pinned to with `snapshots` (e.g. Nan-Yue's first years)
    const pick = (y, onlyPinned) => {
      const ok = allowed(from, y).filter((n) => !onlyPinned || n.snapshots);
      const g = ok.length ? geometryFor(y, ok) : null;
      return g ? { y, g, names: g.names.join('+') } : null;
    };
    let src = null;
    for (const y of snapYears) if (y <= from) src = pick(y, false) || src;
    if (!src) for (const y of snapYears) if (y > from && (src = pick(y, true))) break;
    if (src) {
      const certainty = (c.certainty && c.certainty[String(src.y)]) || 'low';
      push({ start: from, end: to, certainty,
        note: `historical-basemaps ${config.snapshots[String(src.y)]} 的 ${src.names}（BORDERPRECISION ${src.g.precision.join('/')}）`,
        _src: 'snap' + src.y + ':' + src.names, geometry: src.g.geometry });
      return;
    }
    // no snapshot covers these years: keep the hand-drawn periods from the base file, clipped
    let any = false;
    for (const q of p.periods) {
      const s = Math.max(q.start, from), e = Math.min(q.end, to);
      if (s > e) continue;
      any = true;
      push({ ...q, start: s, end: e, _src: 'base' + p.periods.indexOf(q) });
    }
    report.push(`${p.id}: ${from}～${to} 沒有快照，${any ? '沿用原本的手繪疆域' : '原檔也沒有疆域（不顯示）'}`);
  });
  periods.forEach((q) => delete q._src);
  report.push(`${p.id}: ${periods.map((q) => `${q.start}～${q.end}`).join('、')}`);
  return { ...p, periods };
});

// NAMEs in the snapshots that no polity uses (candidates to add)
const used = new Set(Object.values(config.polities).flatMap((c) => (c.names || []).map((n) => (typeof n === 'string' ? n : n.name))));
for (const y of snapYears) {
  const unused = [...new Set(snapshot(y).map((f) => f.properties.NAME).filter((n) => n && !used.has(n)))];
  report.push(`快照 ${y}：${unused.length} 個名稱未對應（用 --list ${y} 查看）`);
}

fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
console.log(report.join('\n'));
console.log(`\n寫入 ${OUT}（${out.length} 個政權）。注意：輸出衍生自 GPL-3.0 資料。`);
