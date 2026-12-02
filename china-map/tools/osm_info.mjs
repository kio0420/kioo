// Shard the info records (id → record) so a click loads one small file.
// Shard of an id = (sum of its Unicode code points) mod N, the same in app.js.
// Writes <out>/info/<type>-<n>.json and prints {"<type>": N, ...}.
// Usage: node osm_info.mjs <work dir> <out dir>
import fs from 'node:fs';
const [, , work, outDir] = process.argv;
const TARGET = 250 * 1024; // bytes per shard, roughly
const shardOf = (id, n) => { let h = 0; for (const ch of id) h += ch.codePointAt(0); return h % n; };
fs.mkdirSync(`${outDir}/info`, { recursive: true });
const counts = {};
for (const type of ['roads', 'rail', 'stations']) {
  const recs = JSON.parse(fs.readFileSync(`${work}/info_${type}.json`, 'utf8'));
  const n = Math.max(1, Math.ceil(Buffer.byteLength(JSON.stringify(recs)) / TARGET));
  const shards = Array.from({ length: n }, () => ({}));
  for (const [id, rec] of Object.entries(recs)) shards[shardOf(id, n)][id] = rec;
  shards.forEach((s, i) => fs.writeFileSync(`${outDir}/info/${type}-${i}.json`, JSON.stringify(s)));
  counts[type] = n;
}
process.stdout.write(JSON.stringify(counts));
