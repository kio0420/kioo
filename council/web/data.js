// 資料載入與索引
const cache = new Map();
// data/ 與 web/ 並排（網站上在 election-map/council/ 底下），以模組位置為準，不受頁面網址影響
const DATA = new URL('../data/', import.meta.url).href;
// 屆次：2026 用 data/，歷屆用 data/history/{屆次}/；村里圖資（data/geo/）共用，各屆的對應表另放 geomap/
export const CURRENT = '2026';
export const ROUNDS = [
  { k: '2026', label: '2026' }, { k: '2022', label: '2022' }, { k: '2018', label: '2018' },
  { k: '2014', label: '2014' }, { k: '2009-2010', label: '2009／2010' }];
export const roundLabel = (k) => (ROUNDS.find((r) => r.k === k) || ROUNDS[0]).label;
let ROUND = CURRENT;
export const setRound = (k) => { ROUND = k || CURRENT; };
export const getRound = () => ROUND;
const base = () => (ROUND === CURRENT ? DATA : `${DATA}history/${encodeURIComponent(ROUND)}/`);
function fetchJSON(url, label) {
  if (!cache.has(url)) {
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`讀取 ${label} 失敗（HTTP ${r.status}）`);
      return r.json();
    });
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return cache.get(url);
}
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
const getJSON = (path) => fetchJSON(base() + enc(path), (ROUND === CURRENT ? 'data/' : `data/history/${ROUND}/`) + path);
export const loadIndex = () => getJSON('index.json');
export const loadCounty = (c) => getJSON(`${c}/_county.json`);
export async function loadDistrict(c, id) { const d = await getJSON(`${c}/${id}.json`); return indexDistrict(d); }
export const loadAllDistricts = (cinfo) => Promise.all(cinfo.districts.map((d) => loadDistrict(cinfo.name, d.id)));
const geoCache = new Map();
export function loadGeo(c) {
  const key = ROUND + '|' + c;
  if (!geoCache.has(key)) {
    const g0 = fetchJSON(DATA + enc(`geo/${c}.json`), `data/geo/${c}.json`);
    const p = ROUND === CURRENT ? g0.then((g) => prepGeo({ ...g }))
      : Promise.all([g0, getJSON(`geomap/${c}.json`)]).then(([g, m]) => prepGeo({ ...g, noData: m.noData, unitOf: m.unitOf }));
    geoCache.set(key, p);
    p.catch(() => geoCache.delete(key));
  }
  return geoCache.get(key);
}
const unmatchedP = new Map();
export async function unmatchedCount(county) {
  const url = base() + 'unmatched.csv';
  if (!unmatchedP.has(url)) unmatchedP.set(url, fetch(url).then((r) => (r.ok ? r.text() : '')).catch(() => ''));
  const t = await unmatchedP.get(url); let n = 0;
  for (const line of t.split('\n')) if (line.replace(/^\uFEFF/, '').startsWith(county + ',')) n++;
  return n;
}

export const isIndig = (type) => type !== '一般';
export function typeLabel(type) { return type && type.startsWith('原住民(待確認') ? '原住民(待確認)' : type || '一般'; }
export const seatLabel = (s) => (s == null ? '席次未設定' : `應選 ${s} 席`);

// ---- 圖資 ----
const NUM = /-?\d*\.?\d+/g;
function bboxOfPath(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const seg of p.split('z')) {
    if (!seg) continue;
    const s = seg.replace(/^M/, ''); const li = s.indexOf('l');
    const a = (li < 0 ? s : s.slice(0, li)).match(NUM) || [];
    let x = +a[0], y = +a[1];
    const upd = () => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    upd();
    if (li >= 0) { const r = s.slice(li + 1).match(NUM) || []; for (let i = 0; i + 1 < r.length; i += 2) { x += +r[i]; y += +r[i + 1]; upd(); } }
  }
  return [x0, y0, x1, y1];
}
function prepGeo(g) {
  if (g._p) return g;
  g._p = true;
  g.keys = Object.keys(g.villages);
  g.bbox = new Map(g.keys.map((k) => [k, bboxOfPath(g.villages[k])]));
  g.unit = (k) => g.unitOf[k] || k;
  g.byUnit = new Map();
  for (const k of g.keys) { const u = g.unit(k); if (!g.byUnit.has(u)) g.byUnit.set(u, []); g.byUnit.get(u).push(k); }
  g.noDataSet = new Set(g.noData);
  const vb = g.viewBox.split(/\s+/).map(Number); g.vb = vb;
  return g;
}
export function bboxOfKeys(g, keys) {
  let b = null;
  for (const k of keys) { const q = g.bbox.get(k); if (!q) continue; if (!b) b = [...q]; else { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); } }
  return b;
}

// ---- 列索引：column table -> 以 (town|unit) 與成員查詢 ----
export function indexRows(tbl) {
  if (tbl._idx) return tbl._idx;
  const by = new Map(), mem = new Map();
  tbl.town.forEach((t, i) => {
    by.set(t + '|' + tbl.village[i], i);
    if (tbl.members) for (const m of tbl.members[i]) mem.set(t + '|' + m, i);
  });
  return (tbl._idx = { by, mem });
}
// 由圖資 key 找資料列
export function rowForGeo(tbl, g, gk) {
  const ix = indexRows(tbl);
  const r = ix.by.get(g.unit(gk));
  return r !== undefined ? r : ix.mem.get(gk);
}
// 資料單元 -> 圖資單元碼（對不到則回傳原 key）
export function resolveUnit(g, town, village, members) {
  const k = town + '|' + village;
  if (g.byUnit.has(k)) return k;
  for (const m of members || []) { const gk = town + '|' + m; if (g.villages[gk]) return g.unit(gk); }
  return k;
}

function indexDistrict(d) {
  if (d._ok) return d;
  d._ok = true;
  d.nc = d.cands.length;
  d.candByNo = new Map(d.cands.map((c, j) => [String(c.no), j]));
  d.indig = isIndig(d.type);
  return d;
}

// 圖資 key -> 資料列索引（快取）
export function geoRows(g, tbl) {
  if (tbl._gr && tbl._grg === g) return tbl._gr;
  const m = new Map();
  tbl.town.forEach((t, i) => {
    const u = resolveUnit(g, t, tbl.village[i], tbl.members && tbl.members[i]);
    for (const gk of g.byUnit.get(u) || []) m.set(gk, i);
  });
  tbl._grg = g;
  return (tbl._gr = m);
}
// 資料列 -> 圖資單元碼
export const unitKeyOf = (g, tbl, i) => resolveUnit(g, tbl.town[i], tbl.village[i], tbl.members && tbl.members[i]);
