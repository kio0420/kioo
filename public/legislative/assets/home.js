import {
  TERM, TYPE_LABEL, billSessions, esc, loadAllVotes, loadBillIndex, loadJson, missingData, resultTag, showUpdated,
} from './common.js';

showUpdated(document.getElementById('updated'));

async function main() {
  const statsEl = document.getElementById('stats');
  const recentEl = document.getElementById('recent');
  try {
    const [legs, meta, sessions] = await Promise.all([loadJson(`legislators-${TERM}.json`), loadJson('meta.json'), billSessions()]);
    const latest = await loadBillIndex(sessions[sessions.length - 1]);
    latest.sort((a, b) => (b.d || '').localeCompare(a.d || ''));
    const active = legs.legislators.filter((l) => !l.endDate);
    const parties = new Map();
    for (const l of active) parties.set(l.party, (parties.get(l.party) || 0) + 1);
    const top = [...parties].sort((a, b) => b[1] - a[1]).slice(0, 3);
    statsEl.innerHTML = [
      [active.length, '在職委員'],
      ...top.map(([p, n]) => [n, p || '未知政黨']),
      [meta.bills.count.toLocaleString('zh-TW'), '第 11 屆議案'],
    ].map(([v, t]) => `<div class="card stat"><b class="num">${esc(v)}</b><span>${esc(t)}</span></div>`).join('');
    const rows = latest.slice(0, 10).map((b) => `<tr><td><a href="bills/?id=${encodeURIComponent(b.i)}">${esc(b.n)}</a></td>`
      + `<td><span class="status">${esc(b.st || '—')}</span></td><td class="d num">${esc(b.d || '')}</td></tr>`).join('');
    recentEl.innerHTML = `<table class="list"><thead><tr><th>議案</th><th>狀態</th><th>日期</th></tr></thead><tbody>${rows}</tbody></table>`
      + '<p><a href="bills/">看全部議案</a></p>';
  } catch (err) {
    missingData(statsEl, err);
  }
}
async function recentVotes() {
  const el = document.getElementById('votes');
  try {
    const votes = (await loadAllVotes()).slice(0, 10);
    el.innerHTML = `<table class="list"><thead><tr><th>議題</th><th>結果</th><th>贊成／反對</th><th class="hide-sm">日期</th></tr></thead><tbody>${
      votes.map((v) => `<tr><td><a href="votes/?id=${encodeURIComponent(v.voteId)}">${esc(v.motion || '（議題未載明）')}</a><br><span class="muted">${esc(TYPE_LABEL[v.motionType] || '')}</span></td>`
        + `<td>${resultTag(v.result)}</td><td class="num">${v.tally.yes ?? '—'}／${v.tally.no ?? '—'}</td><td class="d num hide-sm">${esc(v.date || '')}</td></tr>`).join('')
    }</tbody></table><p><a href="votes/">看全部表決</a></p>`;
  } catch {
    el.innerHTML = '<p class="muted">表決資料還沒產生。</p>';
  }
}

main();
recentVotes();
