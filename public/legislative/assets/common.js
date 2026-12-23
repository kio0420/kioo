// 立法院觀測站：各頁共用的小工具（資料載入、政黨顏色、跳脫）。
const BASE = new URL('../', import.meta.url); // public/legislative/

export const TERM = 11;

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
