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
//     The last snapshot up to `pinnedOnlyAfter` in the config (world_500) is used for its own year only;
//     later years come from Cliopatria, except for names pinned to a later snapshot with `snapshots: [y]`.
//     Nothing after --max-year (default 1500) is kept.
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
const CLIO = opt('clio'); // Seshat Cliopatria (cliopatria.geojson, CC BY 4.0), optional
const CLIO_MIN = Number(opt('clio-min', '-500')), CLIO_MAX = Number(opt('clio-max', '1500'));
const MAX_YEAR = Number(opt('max-year', '1500')); // the map's last year: periods are cut here
const TOL = Number(opt('simplify', '0.02')); // degrees, Douglas-Peucker tolerance for Cliopatria polygons

if (!SRC) { console.error('usage: --src <historical-basemaps/geojson> (--out <file> | --list <year>)'); process.exit(2); }
const config = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const snapYears = Object.keys(config.snapshots).map(Number).sort((a, b) => a - b);
// snapshots after config.pinnedOnlyAfter are used only by names pinned to them with `snapshots: [y]`
// (e.g. Great Zimbabwe, which Cliopatria does not have); every other name stops at the last earlier snapshot
const PIN_AFTER = Number(config.pinnedOnlyAfter ?? Infinity);
const lastSnap = Math.max(...snapYears.filter((y) => y <= PIN_AFTER));
const cache = new Map();
const report0 = [];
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

// ---- Seshat Cliopatria ------------------------------------------------------------------------
// A polity's config may list Cliopatria entity names: "clio": ["Qi", { "name": "Chu", "from": -500 }].
// Where Cliopatria has rows for those names (each row: FromYear..ToYear, one polygon set), its
// polygons are used for those years (clipped to --clio-min..--clio-max); other years keep the
// snapshot / hand-drawn periods. Cliopatria is CC BY 4.0: credit it in the page footer.
// { "name", "certainty": "low" } sets that name's certainty; { "name", "rowYear": 224, "from": 220, "to": 223 }
// borrows the row that covers rowYear for years Cliopatria leaves empty (certainty low unless given).
const clioRows = new Map();
if (CLIO) {
  const wanted = new Set(Object.values(config.polities).flatMap((c) => (c.clio || []).map((n) => (typeof n === 'string' ? n : n.name))));
  for (const f of JSON.parse(fs.readFileSync(CLIO, 'utf8')).features) {
    const q = f.properties;
    if (!wanted.has(q.Name) || !f.geometry || q.ToYear < CLIO_MIN || q.FromYear > CLIO_MAX) continue;
    if (!clioRows.has(q.Name)) clioRows.set(q.Name, []);
    clioRows.get(q.Name).push({ from: q.FromYear, to: q.ToYear, geometry: f.geometry, i: clioRows.get(q.Name).length });
  }
  for (const n of wanted) if (!clioRows.has(n)) report0.push(`Cliopatria 沒有「${n}」（或不在年份範圍內）`);
}
function dp(pts, tol) {
  if (pts.length < 4) return pts;
  // a closed ring starts and ends on the same point: split it at the point farthest from the start
  const [x0, y0] = pts[0], [xn, yn] = pts[pts.length - 1];
  if (x0 === xn && y0 === yn) {
    let m = 1, md = -1;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i][0] - x0, pts[i][1] - y0);
      if (d > md) { md = d; m = i; }
    }
    return [...dpOpen(pts.slice(0, m + 1), tol), ...dpOpen(pts.slice(m), tol).slice(1)];
  }
  return dpOpen(pts, tol);
}
function dpOpen(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyPolys(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  const out = [];
  for (const poly of polys) {
    const outer = dp(poly[0], TOL);
    if (outer.length < 4) continue; // too small to draw at this tolerance
    out.push([outer, ...poly.slice(1).map((r) => dp(r, TOL)).filter((r) => r.length >= 4)]);
  }
  return out;
}
function clioSegments(p, c) {
  if (!c || !c.clio || !c.clio.length) return [];
  const names = c.clio.map((n) => (typeof n === 'string' ? { name: n } : n));
  const lo = Math.max(p.start, CLIO_MIN), hi = Math.min(p.end, CLIO_MAX);
  const rows = [];
  for (const n of names) {
    for (const r of clioRows.get(n.name) || []) {
      // { name, rowYear, from, to }: borrow the row that covers rowYear for the years from..to
      // (e.g. Cao Wei's 224 borders for 220..223, which Cliopatria does not cover)
      if (n.rowYear != null) {
        if (!(r.from <= n.rowYear && n.rowYear <= r.to)) continue;
        const a = Math.max(lo, n.from), b = Math.min(hi, n.to);
        if (a <= b) rows.push({ ...r, name: n.name, a, b, certainty: n.certainty || 'low', borrowed: true });
        continue;
      }
      const a = Math.max(r.from, lo, n.from ?? -Infinity), b = Math.min(r.to, hi, n.to ?? Infinity);
      if (a <= b) rows.push({ ...r, name: n.name, a, b, certainty: n.certainty });
    }
  }
  if (!rows.length) return [];
  const cuts = [...new Set(rows.flatMap((r) => [r.a, r.b + 1]))].sort((x, y) => x - y);
  const segs = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k], b = cuts[k + 1] - 1;
    const act = rows.filter((r) => r.a <= a && b <= r.b);
    if (!act.length) continue;
    const key = act.map((r) => r.name + '#' + r.i).sort().join('|');
    const prev = segs[segs.length - 1];
    if (prev && prev._key === key && prev.end + 1 === a) { prev.end = b; continue; }
    const polys = act.flatMap((r) => simplifyPolys(r.geometry));
    if (!polys.length) continue;
    const nm = [...new Set(act.map((r) => r.name))].join('+');
    const lowest = act.map((r) => r.certainty).find((x) => x === 'low') || act.map((r) => r.certainty).find(Boolean);
    const borrowed = act.some((r) => r.borrowed);
    segs.push({ start: a, end: b, certainty: (lowest || c.clioCertainty || 'medium'), _key: key,
      note: `Seshat Cliopatria 的 ${nm}（資料年份 ${Math.min(...act.map((r) => r.from))}～${Math.max(...act.map((r) => r.to))}${borrowed ? '，借用於資料沒有涵蓋的年份' : ''}）`,
      geometry: { type: 'MultiPolygon', coordinates: round(polys) } });
  }
  return segs.map(({ _key, ...q }) => q);
}
// periods outside the Cliopatria segments (clipped to the polity's start..end), plus the segments
function overlay(periods, segs, p) {
  const out = [];
  for (const q of periods) {
    let pieces = [[Math.max(q.start, p.start), Math.min(q.end, p.end)]].filter(([x, y]) => x <= y);
    for (const g of segs) {
      pieces = pieces.flatMap(([a, b]) => (g.end < a || g.start > b ? [[a, b]] : [[a, g.start - 1], [g.end + 1, b]].filter(([x, y]) => x <= y)));
    }
    for (const [a, b] of pieces) out.push({ ...q, start: a, end: b });
  }
  return [...out, ...segs].sort((x, y) => x.start - y.start);
}

const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
const report = [...report0];
const out = base.map((p) => {
  const c = config.polities[p.id];
  const clioSegs = clioSegments(p, c);
  if (!c || !c.names || !c.names.length) {
    if (!clioSegs.length) {
      report.push(`${p.id}: 沒有對應的快照名稱，沿用原本的 geometry`);
      return p;
    }
    const periods = overlay(p.periods, clioSegs, p);
    report.push(`${p.id}: ${periods.map((q) => `${q.start}～${q.end}`).join('、')}（Cliopatria）`);
    return { ...p, periods };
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
  // the last snapshot is used for its own year only: later years come from Cliopatria, or are not drawn
  const pinnedLate = names.some((n) => n.snapshots && n.snapshots.some((y) => y > lastSnap));
  const cutYears = [p.start, ...snapYears.filter((y) => y <= lastSnap || pinnedLate), lastSnap + 1, ...(c.breaks || []),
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
    if (from > lastSnap && !names.some((n) => n.snapshots && inRange(n, from) && n.snapshots.some((y) => y > lastSnap))) { report.push(`${p.id}: ${from}～${to} 在最後一個快照之後，只用 Cliopatria`); return; }
    // latest snapshot at or before `from` that has one of the allowed names; only when there is
    // none, the earliest later snapshot a name is pinned to with `snapshots` (e.g. Nan-Yue's first years)
    const pick = (y, onlyPinned) => {
      const ok = allowed(from, y).filter((n) => n.snapshots || (!onlyPinned && y <= lastSnap));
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
  const all = clioSegs.length ? overlay(periods, clioSegs, p) : periods;
  report.push(`${p.id}: ${all.map((q) => `${q.start}～${q.end}`).join('、')}${clioSegs.length ? '（含 Cliopatria）' : ''}`);
  return { ...p, periods: all };
});

// "yieldTo": [ids] — a merged block (e.g. 周諸國) is not drawn in the years where any of those
// member polities has its own period, so the two never overlap
const byId = new Map(out.map((p) => [p.id, p]));
for (const p of out) {
  const ids = (config.polities[p.id] || {}).yieldTo;
  if (!ids || !ids.length) continue;
  // an entry may be { "id", "from", "to" }: yield only in those years (e.g. to Kushan only once it reaches the Ganges)
  const segs = ids.flatMap((e) => {
    const y = typeof e === 'string' ? { id: e } : e;
    const m = byId.get(y.id);
    if (!m) return [];
    return m.periods.filter((q) => q.geometry)
      .map((q) => ({ start: Math.max(q.start, y.from ?? -Infinity), end: Math.min(q.end, y.to ?? Infinity) }))
      .filter((q) => q.start <= q.end);
  });
  const before = p.periods.length;
  p.periods = overlay(p.periods, segs, p).filter((q) => !segs.includes(q));
  if (before && !p.periods.length) report.push(`${p.id}: 所有年份都由成員政權顯示，此區塊不再出現`);
}
// nothing after the map's last year
for (const p of out) p.periods = p.periods.filter((q) => q.start <= MAX_YEAR).map((q) => (q.end > MAX_YEAR ? { ...q, end: MAX_YEAR } : q));
// polities with no period left (e.g. entirely outside the map's years) are dropped
for (const p of out.filter((p) => !p.periods.length)) report.push(`${p.id}: 沒有任何疆域，移除`);
out.splice(0, out.length, ...out.filter((p) => p.periods.length));

// NAMEs in the snapshots that no polity uses (candidates to add)
const used = new Set(Object.values(config.polities).flatMap((c) => (c.names || []).map((n) => (typeof n === 'string' ? n : n.name))));
for (const y of snapYears.filter((y) => y <= lastSnap)) {
  const unused = [...new Set(snapshot(y).map((f) => f.properties.NAME).filter((n) => n && !used.has(n)))];
  report.push(`快照 ${y}：${unused.length} 個名稱未對應（用 --list ${y} 查看）`);
}

fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
console.log(report.join('\n'));
console.log(`\n寫入 ${OUT}（${out.length} 個政權）。注意：輸出衍生自 GPL-3.0 資料。`);
