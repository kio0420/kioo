import { TERM, esc, loadJson, missingData, showUpdated } from './common.js';

showUpdated(document.getElementById('updated'));

async function main() {
  const statsEl = document.getElementById('stats');
  const recentEl = document.getElementById('recent');
  try {
    const [legs, bills] = await Promise.all([loadJson(`legislators-${TERM}.json`), loadJson(`bills-${TERM}-index.json`)]);
    const active = legs.legislators.filter((l) => !l.endDate);
    const parties = new Map();
    for (const l of active) parties.set(l.party, (parties.get(l.party) || 0) + 1);
    const top = [...parties].sort((a, b) => b[1] - a[1]).slice(0, 3);
    statsEl.innerHTML = [
      [active.length, '在職委員'],
      ...top.map(([p, n]) => [n, p || '未知政黨']),
      [bills.bills.length.toLocaleString('zh-TW'), '第 11 屆議案'],
    ].map(([v, t]) => `<div class="card stat"><b class="num">${esc(v)}</b><span>${esc(t)}</span></div>`).join('');
    const rows = bills.bills.slice(0, 10).map((b) => `<tr><td><a href="bills/?id=${encodeURIComponent(b.i)}">${esc(b.n)}</a></td>`
      + `<td><span class="status">${esc(b.st || '—')}</span></td><td class="d num">${esc(b.d || '')}</td></tr>`).join('');
    recentEl.innerHTML = `<table class="list"><thead><tr><th>議案</th><th>狀態</th><th>日期</th></tr></thead><tbody>${rows}</tbody></table>`
      + '<p><a href="bills/">看全部議案</a></p>';
  } catch (err) {
    missingData(statsEl, err);
  }
}
main();
