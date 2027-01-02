#!/usr/bin/env node
// T10：從 public/election-map/geo.json 切出劇本用到的縣市，合併每個鄉鎮屬於哪一區，產生 content/map.json（劇本 A）與 content/map-b.json（劇本 B）。
// 用法（repo 根目錄）：node route-politics-sim/tools/build-map.mjs [--check]
// --check：檢查 content/map.json 和程式算出來的一樣，而且劇本三縣的鄉鎮一個都沒漏、也沒有重複分區。
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const GEO = join(ROOT, '..', 'public', 'election-map', 'geo.json');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** geo.json 的路徑只用 M（絕對）、l（相對）、z。回傳所有頂點。 */
export function points(d) {
  const out = [];
  const tok = d.match(/[MlzZ]|-?\d+(?:\.\d+)?/g) ?? [];
  let cmd = 'M', x = 0, y = 0, sx = 0, sy = 0;
  for (let i = 0; i < tok.length;) {
    const t = tok[i];
    if (/[MlzZ]/.test(t)) { cmd = t; i++; if (t === 'z' || t === 'Z') { x = sx; y = sy; } continue; }
    const a = Number(tok[i]), b = Number(tok[i + 1]);
    i += 2;
    if (cmd === 'M') { x = a; y = b; sx = x; sy = y; cmd = 'l'; } else { x += a; y += b; }
    out.push([x, y]);
  }
  return out;
}

export function build(scenario = 'scenario-a') {
  const geo = readJson(GEO);
  const sc = readJson(join(ROOT, 'content', 'scenarios', `${scenario}.json`));
  const zoneOf = new Map();
  const problems = [];
  for (const z of sc.zones) for (const t of z.towns) {
    const key = `${z.map_county}|${t}`;
    if (zoneOf.has(key)) problems.push(`${key} 同時屬於 ${zoneOf.get(key)} 和 ${z.id}`);
    zoneOf.set(key, z.id);
  }
  const voterOf = new Map(sc.voters.map((v) => [v.map_county, v.id]));
  const towns = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const county of sc.map.counties) {
    const keys = Object.keys(geo.towns).filter((k) => k.startsWith(`${county}|`) && (!sc.map.towns || sc.map.towns.includes(k.split('|')[1]))).sort();
    if (!keys.length) problems.push(`geo.json 沒有 ${county}`);
    for (const key of keys) {
      const d = geo.towns[key].d;
      const pts = points(d);
      for (const [x, y] of pts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      towns.push({ county, name: key.split('|')[1], zone: zoneOf.get(key) ?? voterOf.get(county) ?? null, d, center: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10] });
    }
  }
  // 劇本三縣的每個鄉鎮都要分到區；分區裡寫的鄉鎮也都要在圖上
  for (const county of new Set(sc.zones.map((z) => z.map_county))) {
    for (const t of towns.filter((x) => x.county === county)) if (!zoneOf.has(`${county}|${t.name}`) && !voterOf.has(county)) problems.push(`${county}${t.name} 沒有分區`);
  }
  for (const key of zoneOf.keys()) if (!towns.some((t) => `${t.county}|${t.name}` === key)) problems.push(`分區寫了 ${key}，但地圖上沒有`);
  // 劇本 B：路線畫成折線，依序經過沿線各區的中心（區的中心由人數加權，見劇本檔）
  const lines = sc.kind === 'metro' ? sc.stations.map((s) => ({
    id: s.id,
    points: sc.zones.filter((z) => z.line_km?.[s.id] !== undefined).sort((a, b) => a.line_km[s.id] - b.line_km[s.id]).map((z) => z.xy),
  })) : [];
  const stations = sc.kind === 'metro' ? [] : sc.stations.map((s) => {
    const t = towns.find((x) => x.county === s.town.county && x.name === s.town.name);
    if (!t) problems.push(`${s.name}站所在的 ${s.town.county}${s.town.name} 不在地圖上`);
    return { id: s.id, x: t?.center[0] ?? 0, y: t?.center[1] ?? 0 };
  });
  const pad = 8;
  const viewBox = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].map((v) => Math.round(v * 10) / 10).join(' ');
  return { map: { source: 'public/election-map/geo.json', viewBox, towns, stations, ...(lines.length ? { lines } : {}) }, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [scenario, file] of [['scenario-a', 'map.json'], ['scenario-b', 'map-b.json']]) {
    const { map, problems } = build(scenario);
    if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
    const out = join(ROOT, 'content', file);
    const text = JSON.stringify(map) + '\n';
    if (process.argv.includes('--check')) {
      if (readFileSync(out, 'utf8') !== text) { console.error(`content/${file} 和程式算出來的不一樣，請重跑 build-map.mjs`); process.exit(1); }
      console.log(`地圖 ${file}：${map.towns.length} 個鄉鎮，劇本地區沒有漏掉`);
    } else {
      writeFileSync(out, text);
      console.log(`寫入 content/${file}：${map.towns.length} 個鄉鎮、${map.stations.length} 個車站、${map.lines?.length ?? 0} 條路線`);
    }
  }
}
