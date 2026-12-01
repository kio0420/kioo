// 用 taiwan-atlas villages-10t.json 產生每縣市的 SVG path（村里、行政區合併輪廓、縣市輪廓）。
// 用法：node scripts/geo.mjs <villages-10t.json> <輸出目錄>
// 輸出 <輸出目錄>/{縣市}.json：{county, viewBox, villages:{"行政區|村里":d}, towns:{行政區:d}, outline:d, dupKeys:[...]}
// 名稱僅做 台→臺 與去空白的正規化。
import fs from 'fs';
import path from 'path';
import * as topojson from 'topojson-client';

const [, , topoPath, outDir] = process.argv;
const topo = JSON.parse(fs.readFileSync(topoPath, 'utf8'));
const WIDTH = 800;
const norm = (s) => String(s).replace(/\s/g, '').replace(/台/g, '臺');

// 解碼 arcs 為絕對經緯度
const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
const absArcs = topo.arcs.map((a) => {
  let x = 0, y = 0;
  return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
});

const geoms = topo.objects.villages.geometries;
const byCounty = new Map();
for (const g of geoms) {
  const c = norm(g.properties.COUNTYNAME);
  if (!byCounty.has(c)) byCounty.set(c, []);
  byCounty.get(c).push(g);
}

const collectArcs = (a, set) => {
  if (typeof a === 'number') set.add(a < 0 ? ~a : a);
  else a.forEach((z) => collectArcs(z, set));
};

function dp(pts, tol) {
  // Douglas-Peucker（迭代），保留首尾
  const n = pts.length;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    let md = -1, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let d;
      if (l2 === 0) d = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        let t = ((px - ax) * dx + (py - ay) * dy) / l2;
        t = Math.max(0, Math.min(1, t));
        d = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
      }
      if (d > md) { md = d; mi = i; }
    }
    if (md > t2) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function ringPath(ring) {
  // ring: 已四捨五入之 [x,y]；以相對座標輸出
  if (ring.length < 4) return '';
  let d = `M${ring[0][0]} ${ring[0][1]}`;
  let px = ring[0][0], py = ring[0][1];
  let seg = '';
  for (let i = 1; i < ring.length - 1; i++) {
    const dx = +(ring[i][0] - px).toFixed(1), dy = +(ring[i][1] - py).toFixed(1);
    px += dx; py += dy;
    px = +px.toFixed(1); py = +py.toFixed(1);
    if (dx === 0 && dy === 0) continue;
    seg += `${dx} ${dy} `;
  }
  if (!seg) return '';
  d += 'l' + seg.trim().replace(/ -/g, '-') + 'z';
  return d;
}

function geomPath(geom) {
  if (!geom) return '';
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let out = '';
  for (const poly of polys) for (const ring of poly) out += ringPath(ring);
  return out;
}

fs.mkdirSync(outDir, { recursive: true });
const report = [];
for (const [county, gs] of [...byCounty.entries()].sort()) {
  const arcSet = new Set();
  gs.forEach((g) => collectArcs(g.arcs, arcSet));
  let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
  for (const i of arcSet) for (const [x, y] of absArcs[i]) {
    minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  const lat0 = (miny + maxy) / 2;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const scale = WIDTH / ((maxx - minx) * k);
  const H = Math.round((maxy - miny) * scale * 10) / 10;
  const proj = ([x, y]) => [(x - minx) * k * scale, (maxy - y) * scale];

  let result = null;
  for (const tol of [0.25, 0.5, 0.8, 1.2, 1.8, 2.5]) {
    // 逐 arc 在投影座標上簡化（共用邊界仍一致）、四捨五入到 0.1
    const arcs = topo.arcs.map(() => null);
    for (const i of arcSet) {
      let pts = absArcs[i].map(proj).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
      const dd = [pts[0]];
      for (let j = 1; j < pts.length; j++) if (pts[j][0] !== dd[dd.length - 1][0] || pts[j][1] !== dd[dd.length - 1][1]) dd.push(pts[j]);
      pts = dd.length < 2 ? [dd[0], dd[0]] : dp(dd, tol);
      arcs[i] = pts;
    }
    const t = { type: 'Topology', arcs: arcs.map((a) => a || []), objects: {} };
    const villages = {}, dup = [];
    const townGeoms = new Map();
    for (const g of gs) {
      const key = norm(g.properties.TOWNNAME) + '|' + norm(g.properties.VILLNAME);
      const f = topojson.feature(t, g);
      const d = geomPath(f.geometry);
      if (villages[key] !== undefined) { dup.push(key); villages[key] += d; } else villages[key] = d;
      const tn = norm(g.properties.TOWNNAME);
      if (!townGeoms.has(tn)) townGeoms.set(tn, []);
      townGeoms.get(tn).push(g);
    }
    const towns = {};
    for (const [tn, tg] of [...townGeoms.entries()].sort()) towns[tn] = geomPath(topojson.merge(t, tg));
    const outline = geomPath(topojson.merge(t, gs));
    const obj = { county, viewBox: `0 0 ${WIDTH} ${H}`, villages, towns, outline, dupKeys: dup };
    const s = JSON.stringify(obj);
    result = { obj, s, tol };
    if (s.length < 900 * 1000) break;
  }
  // 縣市名稱來自圖資，用來組檔名：只允許中文字，避免竄改的圖資把檔案寫到 outDir 外
  if (!/^[\u4e00-\u9fff]+$/u.test(county)) throw new Error(`unexpected county name in atlas: ${JSON.stringify(county)}`);
  fs.writeFileSync(path.join(outDir, county + '.json'), result.s);
  report.push(`${county}\t${Object.keys(result.obj.villages).length}\t${(result.s.length / 1024).toFixed(0)}KB\ttol=${result.tol}\tdup=${result.obj.dupKeys.length}`);
}
console.log(report.join('\n'));
