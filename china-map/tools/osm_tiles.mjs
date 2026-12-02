// Split a GeoJSON layer into square tiles so the page only loads what is in view.
// Lines are assigned to the tile of their first vertex and merged into one MultiLineString per
// tile and group (the given property keys); points are kept as they are.
// Writes <out>/<dir>/<x>_<y>.json and prints the tile list (file + real bounding box) as JSON.
// Usage: node osm_tiles.mjs <in.geojson> <out dir> <dir> <tile degrees> <group keys, comma-separated>
import fs from 'node:fs';
const [, , input, outDir, dir, degArg, keysArg] = process.argv;
const deg = Number(degArg);
const keys = (keysArg || '').split(',').filter(Boolean);
const feats = JSON.parse(fs.readFileSync(input, 'utf8')).features;
const tiles = new Map();
const tileOf = ([x, y]) => `${Math.floor(x / deg) * deg}_${Math.floor(y / deg) * deg}`;
const grow = (bb, [x, y]) => { if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y; };
const tile = (key) => { let t = tiles.get(key); if (!t) tiles.set(key, t = { groups: new Map(), points: [], bb: [Infinity, Infinity, -Infinity, -Infinity] }); return t; };
for (const f of feats) {
  const g = f.geometry; if (!g) continue;
  const p = f.properties || {};
  if (g.type === 'Point') { const t = tile(tileOf(g.coordinates)); t.points.push(f); grow(t.bb, g.coordinates); continue; }
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  for (const line of lines) {
    if (line.length < 2) continue;
    const t = tile(tileOf(line[0]));
    const gk = keys.map((k) => p[k] ?? '').join('|');
    let grp = t.groups.get(gk);
    if (!grp) {
      const props = {}; for (const k of keys) if (p[k] != null && p[k] !== '') props[k] = p[k];
      t.groups.set(gk, grp = { props, lines: [] });
    }
    grp.lines.push(line);
    for (const c of line) grow(t.bb, c);
  }
}
fs.mkdirSync(`${outDir}/${dir}`, { recursive: true });
const list = [];
for (const [key, t] of [...tiles].sort()) {
  const features = [...t.groups.values()].map((g) => ({ type: 'Feature', properties: g.props, geometry: { type: 'MultiLineString', coordinates: g.lines } })).concat(t.points);
  fs.writeFileSync(`${outDir}/${dir}/${key}.json`, JSON.stringify({ type: 'FeatureCollection', features }));
  list.push({ f: `${dir}/${key}.json`, bb: t.bb.map((v) => Math.round(v * 1e4) / 1e4) });
}
process.stdout.write(JSON.stringify(list));
