// Shard the info records (id → record) so a click loads one small file.
// Shard of an id = (sum of its Unicode code points) mod N, the same in app.js.
// Writes <out>/info/<type>-<n>.json and <out>/search.json, and prints {"<type>": N, ..., "search": entries}.
// Usage: node osm_info.mjs <work dir> <out dir>
import fs from 'node:fs';
const [, , work, outDir] = process.argv;
const TARGET = 250 * 1024; // bytes per shard, roughly
const shardOf = (id, n) => { let h = 0; for (const ch of id) h += ch.codePointAt(0); return h % n; };
fs.mkdirSync(`${outDir}/info`, { recursive: true });
const counts = {};
for (const type of ['roads', 'rail', 'stations', 'metro', 'airports']) {
  const recs = JSON.parse(fs.readFileSync(`${work}/info_${type}.json`, 'utf8'));
  const n = Math.max(1, Math.ceil(Buffer.byteLength(JSON.stringify(recs)) / TARGET));
  const shards = Array.from({ length: n }, () => ({}));
  for (const [id, rec] of Object.entries(recs)) shards[shardOf(id, n)][id] = rec;
  shards.forEach((s, i) => fs.writeFileSync(`${outDir}/info/${type}-${i}.json`, JSON.stringify(s)));
  counts[type] = n;
}

// search index: [id, name, kind, where, extra search terms]
//   roads:    kind = first class (m/t/p); where = province codes ("44,45") or the prefecture code
//   railways: kind = hsr | rail;          where = province codes
//   stations: kind = sh | sr;             where = county code
const load = (t) => JSON.parse(fs.readFileSync(`${work}/info_${t}.json`, 'utf8'));
const search = [];
for (const [id, r] of Object.entries(load('roads'))) {
  const names = r.names || [];
  const isRef = id.startsWith('R');
  const name = isRef ? r.ref + (names[0] ? ' ' + names[0] : '') : id.slice(1).replace(/@[^@]*$/, '');
  const where = isRef ? (r.prov || []).slice(0, 4).join(',') : (r.pref || [])[0] || '';
  const extra = [...new Set([...(isRef ? names : names.slice(1)), ...(r.en || [])])].slice(0, 6).join('|');
  search.push([id, name, (r.k || [])[0] || 'p', where, extra]);
}
for (const [id, r] of Object.entries(load('rail'))) {
  if (!r.name) continue;
  const extra = [...new Set([...(r.old || []), ...(r.en || []), ...(r.refs || [])])].slice(0, 6).join('|');
  search.push([id, r.name, (r.k || [])[0] || 'rail', (r.prov || []).slice(0, 4).join(','), extra]);
}
for (const [id, r] of Object.entries(load('stations'))) {
  const extra = [r.en, r.pinyin, r.alt, r.old, r.telecode].filter(Boolean).join('|');
  search.push([id, r.n, r.k, r.c || '', extra]);
}
//   metro lines:    kind = metro; where = prefecture code;  metro stations: kind = ms; where = county code
//   airports:       kind = ap;    where = county code
for (const [id, r] of Object.entries(load('metro'))) {
  if (id[0] === 'M') search.push([id, r.name, 'metro', (r.pref || [])[0] || '', [r.en, r.ref, r.net].filter(Boolean).join('|')]);
  else search.push([id, r.n, 'ms', r.c || '', [r.en].filter(Boolean).join('|')]);
}
for (const [id, r] of Object.entries(load('airports'))) {
  search.push([id, r.n, 'ap', r.c || '', [r.iata, r.icao, r.en, r.alt, r.old].filter(Boolean).join('|')]);
}
fs.writeFileSync(`${outDir}/search.json`, JSON.stringify(search));
counts.search = search.length;
process.stdout.write(JSON.stringify(counts));
