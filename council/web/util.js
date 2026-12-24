// 共用工具：DOM、格式化、色彩、統計
export const $ = (s, r = document) => r.querySelector(s);
export function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  apply(e, attrs, kids);
  return e;
}
const SVGNS = 'http://www.w3.org/2000/svg';
export function sv(tag, attrs, ...kids) {
  const e = document.createElementNS(SVGNS, tag);
  apply(e, attrs, kids);
  return e;
}
function apply(e, attrs, kids) {
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.setAttribute('class', v);
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
}
export const clear = (e) => { while (e.firstChild) e.removeChild(e.firstChild); return e; };

export const n0 = (v) => (v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString('en-US'));
export const pct = (v, d = 2) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%');
export const pp = (v, d = 2) => (v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(d));
export const num = (v, d = 2) => (v == null || !isFinite(v) ? '—' : v.toFixed(d));
export const div = (a, b) => (b > 0 ? a / b : null);

// ---- 統計 ----
export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
export function median(a) { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; }
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const p = (sorted.length - 1) * q, i = Math.floor(p), f = p - i;
  return i + 1 < sorted.length ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[i];
}
export function pearson(x, y) {
  const n = x.length; if (n < 3) return null;
  const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}
export function rankOf(arr, j) { let r = 1; const v = arr[j]; for (let k = 0; k < arr.length; k++) if (arr[k] > v) r++; return r; }

/**
 * 依得票推估每位候選人的結果：'elected'、'lost'，或同票卡在當選線上的 'tie'（依法抽籤）。
 * 只看名次：資料沒有性別，無法計算婦女保障名額，實際當選以中選會公告為準。
 * seats 為 null（未設定）時回傳 null。
 */
export function outcomes(votes, seats) {
  if (seats == null) return null;
  return votes.map((v) => {
    let above = 0, atOrAbove = 0;
    for (const x of votes) { if (x > v) above++; if (x >= v) atOrAbove++; }
    return atOrAbove <= seats ? 'elected' : above >= seats ? 'lost' : 'tie';
  });
}
/** 歷屆資料（d.official）用中選會公告的當選註記；2026 依名次推估。 */
export function outcomesOf(d) {
  if (d.official && Array.isArray(d.elected)) return d.elected.map((e) => (e ? 'elected' : 'lost'));
  return outcomes(d.total.votes, d.seats);
}
export const OFFICIAL_NOTE = '當選結果依中選會公告；婦女保障名額當選者可能得票低於當選線。';
export const outcomeNote = (d) => (d.official ? OFFICIAL_NOTE : OUTCOME_NOTE);
export const OUTCOME_ZH = { elected: '當選', lost: '落選', tie: '同票待抽籤' };
export const OUTCOME_NOTE = '依得票名次推估：未計婦女保障名額（應選 4 席以上的選區須有婦女當選）與同票抽籤，實際當選以中選會公告為準。';
export function niceCeil(x) {
  if (!(x > 0)) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}

// ---- 色彩 ----
const PARTY = {
  '中國國民黨': '#1f5fbf', '民主進步黨': '#1b9e4b', '台灣民眾黨': '#28b8b0', '無黨籍': '#8a8f98',
  '時代力量': '#e0a800', '社會民主黨': '#d6457f', '親民黨': '#f07c1b', '新黨': '#c9b200',
  '台灣基進': '#a52a2a', '台灣綠黨': '#7fb800', '勞動黨': '#c0392b', '台聯黨': '#b8860b',
};
export function hexOf(h) { h = h.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
export function toHex(rgb) { return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
export function mix(a, b, t) { const A = hexOf(a), B = hexOf(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); }
function hsl2hex(h, s, l) {
  s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}
export function partyColor(name) {
  if (PARTY[name]) return PARTY[name];
  let h = 0; for (const ch of name || '') h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return hsl2hex(h % 360, 38, 46);
}
export function hueOf(hex) {
  const [r, g, b] = hexOf(hex).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
export function complement(hex) { return hsl2hex((hueOf(hex) + 180) % 360, 55, 48); }
let themeRoot = null; // 色彩變數所在的元素（議員分頁的 shadow host）
export function setThemeRoot(e) { themeRoot = e; }
export function theme() {
  const cs = getComputedStyle(themeRoot || document.documentElement);
  const g = (n) => cs.getPropertyValue(n).trim();
  return { bg: g('--bg'), surface: g('--surface'), ink: g('--ink'), neutral: g('--neutral'), dark: g('--is-dark') === '1' };
}
export function resolveColor(c) { // 取得 #rrggbb
  return /^#[0-9a-f]{6}$/i.test(c) ? c : '#ffffff';
}
const CATS = ['#1f77b4', '#e8710a', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#bcbd22', '#7f7f7f', '#0b6e4f', '#b5179e', '#5c6bc0', '#c2185b', '#00897b', '#f9a825'];
export function catColor(i) { return i < CATS.length ? CATS[i] : hsl2hex((i * 137.5) % 360, 50, 48); }

// 單色序列色階（分位數分級）
export function seqScale(values, color, th, nClass = 6) {
  const s = values.filter((v) => isFinite(v)).sort((a, b) => a - b);
  let th_ = [];
  if (s.length) {
    for (let k = 1; k < nClass; k++) { const q = quantile(s, k / nClass); if (!th_.length || q > th_[th_.length - 1] + 1e-12) if (q > s[0] && q < s[s.length - 1]) th_.push(q); }
  }
  const n = th_.length + 1;
  const colors = Array.from({ length: n }, (_, i) => mix(resolveColor(th.surface), color, 0.16 + 0.84 * (n === 1 ? 1 : i / (n - 1))));
  const classOf = (v) => { let i = 0; while (i < th_.length && v >= th_[i]) i++; return i; };
  return { n, breaks: th_, colors, min: s[0], max: s[s.length - 1], classOf, color: (v) => colors[classOf(v)] };
}
// 連續雙色（負→中性→正）
export function divColor(v, M, negC, posC, neutral) {
  const t = Math.min(1, Math.abs(v) / M);
  return mix(neutral, v >= 0 ? posC : negC, t);
}
