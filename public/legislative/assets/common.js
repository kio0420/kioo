// 立法院觀測站：各頁共用的小工具（資料載入、政黨顏色、跳脫）。
const BASE = new URL('../', import.meta.url); // public/legislative/

export const TERM = 11;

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
