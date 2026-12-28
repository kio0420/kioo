// 立法院觀測站：各頁共用的小工具（資料載入、政黨顏色、跳脫）。
const BASE = new URL('../', import.meta.url); // public/legislative/

// 屆次：預設第 11 屆。委員、表決、投票空間三頁可以用 ?term= 看歷屆（第 8–10 屆）；
// 委員編號本身帶屆次（L10-…），所以委員頁也能從 id 看出是哪一屆。
export const CURRENT_TERM = 11;
export const TERMS = [8, 9, 10, 11];
function pickTerm() {
  const q = new URLSearchParams(location.search);
  const t = Number(q.get('term'));
  if (TERMS.includes(t)) return t;
  const m = /^L(\d+)-/.exec(q.get('id') || '');
  return m && TERMS.includes(Number(m[1])) ? Number(m[1]) : CURRENT_TERM;
}
export const TERM = pickTerm();
/** 接在「?id=…」後面，非本屆時帶上屆次 */
export const termAmp = TERM === CURRENT_TERM ? '' : `&term=${TERM}`;
/** 列表頁的查詢字串，非本屆時是「?term=N」 */
export const termQs = TERM === CURRENT_TERM ? '' : `?term=${TERM}`;
for (const el of document.querySelectorAll('.term-no')) el.textContent = String(TERM);

/** 在 #term-switch 放一個屆次選單（只列出已經有資料的屆次） */
export async function termSwitcher() {
  const box = document.getElementById('term-switch');
  if (!box) return;
  let terms = [CURRENT_TERM];
  try {
    const h = await loadJson('history.json');
    terms = h.terms.filter((t) => t.votes > 0).map((t) => t.term).sort((a, b) => b - a);
  } catch { /* 還沒有歷屆資料 */ }
  if (terms.length < 2) return;
  box.innerHTML = `<label>屆次<select id="term-select">${terms.map((t) => `<option value="${t}"${t === TERM ? ' selected' : ''}>第 ${t} 屆</option>`).join('')}</select></label>${TERM !== CURRENT_TERM ? `<span class="notice inline">你正在看第 ${TERM} 屆的歷史資料。</span>` : ''}`;
  box.querySelector('select').addEventListener('change', (e) => {
    const t = Number(e.target.value);
    location.href = location.pathname + (t === CURRENT_TERM ? '' : `?term=${t}`);
  });
}

// 色弱友善配色：每頁的 common.js 一載入就套用，頁尾按鈕切換
const CB_KEY = 'legislative-colorblind';
function readCb() {
  try { return localStorage.getItem(CB_KEY) === '1'; } catch { return false; }
}
function applyCb(on) {
  document.documentElement.classList.toggle('cb', on);
  const btn = document.getElementById('cb-toggle');
  if (btn) {
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? '色弱友善配色：開' : '色弱友善配色';
  }
}
applyCb(readCb());
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element) || !e.target.closest('#cb-toggle')) return;
  const on = !document.documentElement.classList.contains('cb');
  try { localStorage.setItem(CB_KEY, on ? '1' : '0'); } catch { /* 無痕模式等存不了就只套用這次 */ }
  applyCb(on);
});

export function dataUrl(path) {
  return new URL('data/' + path, BASE).href;
}

const cache = new Map();
export async function loadJson(path) {
  if (!cache.has(path)) {
    cache.set(path, fetch(dataUrl(path)).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${path}`);
      return r.json();
    }));
  }
  return cache.get(path);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 政黨顏色用 class（CSP 不允許 style 屬性）
const PARTY_CLASS = {
  中國國民黨: 'p-kmt', 民主進步黨: 'p-dpp', 台灣民眾黨: 'p-tpp', 無黨籍: 'p-ind', 無黨團結聯盟: 'p-ind',
};
export function partyClass(party) {
  return PARTY_CLASS[party] || 'p-other';
}
export function partyBadge(party) {
  return `<span class="party ${partyClass(party)}">${esc(party || '未知')}</span>`;
}

export function param(name) {
  return new URLSearchParams(location.search).get(name);
}

// 資料檔還沒產生（管線還沒跑過）時顯示的訊息
export function missingData(el, err) {
  el.innerHTML = `<div class="notice">資料還沒準備好（${esc(err.message)}）。資料由 GitHub Actions 每天抓取立法院資料後產生，請稍後再來。</div>`;
}

export async function showUpdated(el) {
  try {
    const meta = await loadJson('meta.json');
    const t = new Date(meta.generatedAt);
    el.textContent = `資料更新：${t.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false })}`;
  } catch {
    el.textContent = '資料尚未產生';
  }
}

export function photoUrl(url) {
  // 只接受 https 的照片網址，其他一律不顯示
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

// ---- 表決（表決頁、委員頁共用） ----
export const TYPE_LABEL = {
  full: '全案表決', amendment: '修正動議', 're-amendment': '再修正動議', 'direct-second-reading': '逕付二讀',
  reconsider: '復議', budget: '預算案', agenda: '議事程序', ballot: '記名投票（同意權、覆議、彈劾）', other: '其他',
};

// 載入全部表決，並把每次表決的票字串展開成 {委員 id: 代碼}
export async function loadAllVotes() {
  const idx = await loadJson(`votes/index-${TERM}.json`);
  const files = await Promise.all((idx.sessions || []).map((s) => loadJson(`votes/${TERM}-${s}.json`)));
  const votes = [];
  for (const f of files) for (const v of f.votes) votes.push({ ...v, roster: f.roster });
  votes.sort((a, b) => (b.time || b.date || '').localeCompare(a.time || a.date || ''));
  return votes;
}

export function resultTag(r) {
  if (r === 'pass') return '<span class="status done">通過</span>';
  if (r === 'fail') return '<span class="status">不通過</span>';
  return '<span class="status">—</span>';
}


// ---- 議案 ----
// 和 legislative/pipeline/build.py 的 bucket_of() 相同的雜湊
export function billBucket(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.codePointAt(0)) % 1000003;
  return String(h % 64).padStart(2, '0');
}

export async function billSessions() {
  const meta = await loadJson('meta.json');
  return (meta.bills?.sessions || []).filter((s) => s !== 'x').map(Number).sort((a, b) => a - b);
}

export async function loadBillIndex(session) {
  const data = await loadJson(`bills-index/${TERM}-${session}.json`);
  return data.bills.map((b) => ({ ...b, s: session }));
}
