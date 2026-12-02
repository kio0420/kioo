// Split simplified road lines into 1° tiles (by each line's first vertex) and group lines with
// the same class + ref into one MultiLineString per tile. Writes <out>/roads/<x>_<y>.json and
// prints the tile list (with each tile's real bounding box) as JSON for the manifest.
// Usage: node osm_tiles.mjs <roads.geojson> <out dir>
import fs from 'node:fs';
const [, , input, outDir] = process.argv;
const feats = JSON.parse(fs.readFileSync(input, 'utf8')).features;
const tiles = new Map();
for (const f of feats) {
  const g = f.geometry; if (!g) continue;
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  for (const line of lines) {
    if (line.length < 2) continue;
    const key = `${Math.floor(line[0][0])}_${Math.floor(line[0][1])}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, t = { groups: new Map(), bb: [Infinity, Infinity, -Infinity, -Infinity] });
    const p = f.properties || {};
    const gk = `${p.k}|${p.r || ''}`;
    let grp = t.groups.get(gk);
    if (!grp) t.groups.set(gk, grp = { k: p.k, r: p.r, lines: [] });
    grp.lines.push(line);
    for (const [x, y] of line) { if (x < t.bb[0]) t.bb[0] = x; if (y < t.bb[1]) t.bb[1] = y; if (x > t.bb[2]) t.bb[2] = x; if (y > t.bb[3]) t.bb[3] = y; }
  }
}
fs.mkdirSync(`${outDir}/roads`, { recursive: true });
const list = [];
for (const [key, t] of [...tiles].sort()) {
  const features = [...t.groups.values()].map((g) => ({ type: 'Feature', properties: g.r ? { k: g.k, r: g.r } : { k: g.k }, geometry: { type: 'MultiLineString', coordinates: g.lines } }));
  fs.writeFileSync(`${outDir}/roads/${key}.json`, JSON.stringify({ type: 'FeatureCollection', features }));
  list.push({ f: `roads/${key}.json`, bb: t.bb.map((v) => Math.round(v * 1e4) / 1e4) });
}
process.stdout.write(JSON.stringify(list));
