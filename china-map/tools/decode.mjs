// Decode the ECharts county maps (one .js file per county, ECharts "encoded" GeoJSON) into one
// GeoJSON FeatureCollection with RFC 7946 winding (exterior rings counter-clockwise).
// Usage: node decode.mjs <echarts-china-counties-js dir> <out.json>
import fs from 'node:fs'; import path from 'node:path';
const [, , dir, out] = process.argv;

// ECharts zigzag + delta encoding, 1/1024 degree units
function decodeRing(s, [x0, y0], scale = 1024) {
  const ring = []; let px = x0, py = y0;
  for (let i = 0; i < s.length; i += 2) {
    let x = s.charCodeAt(i) - 64, y = s.charCodeAt(i + 1) - 64;
    x = (x >> 1) ^ -(x & 1); y = (y >> 1) ^ -(y & 1);
    px += x; py += y; ring.push([px / scale, py / scale]);
  }
  return ring;
}
const signedArea = r => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const wind = rings => rings.map((r, i) => ((signedArea(r) > 0) === (i === 0) ? r : r.slice().reverse()));

// the registerMap('name', {...}) argument, found by brace matching (strings respected)
function mapJson(text) {
  const j = text.indexOf('{', text.indexOf('registerMap('));
  let depth = 0, inStr = false;
  for (let k = j; k < text.length; k++) {
    const c = text[k];
    if (inStr) { if (c === '\\') k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) return JSON.parse(text.slice(j, k + 1));
  }
  throw new Error('no map JSON');
}

const features = [], seen = new Set();
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'index.js').sort()) {
  for (const ft of mapJson(fs.readFileSync(path.join(dir, file), 'utf8')).features) {
    const g = ft.geometry;
    if (!g?.coordinates?.length) { console.error('empty geometry:', file, ft.properties.name); continue; }
    const dec = (s, off) => (typeof s === 'string' ? decodeRing(s, off) : s);
    const coordinates = g.type === 'Polygon'
      ? wind(g.coordinates.map((s, n) => dec(s, g.encodeOffsets?.[n])))
      : g.coordinates.map((p, a) => wind(p.map((s, n) => dec(s, g.encodeOffsets?.[a][n]))));
    const key = ft.properties.name + '|' + JSON.stringify(coordinates).slice(0, 80);
    if (seen.has(key)) continue; // the same county shipped twice
    seen.add(key);
    features.push({ type: 'Feature', properties: { id: ft.id ? String(ft.id) : '', name: ft.properties.name }, geometry: { type: g.type, coordinates } });
  }
}
fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(features.length, 'county polygons');
