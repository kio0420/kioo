import {
  TERM, TYPE_LABEL, esc, loadJson, missingData, partyBadge, resultTag, showUpdated,
} from './common.js';

showUpdated(document.getElementById('updated'));

const $ = (id) => document.getElementById(id);
const member = (l) => (l ? `<a href="members/?id=${encodeURIComponent(l.id)}">${esc(l.name)}</a> ${partyBadge(l.caucus || l.party)}` : '');

async function main() {
  const statsEl = $('stats');
  try {
    const [legs, meta] = await Promise.all([loadJson(`legislators-${TERM}.json`), loadJson('meta.json')]);
    const active = legs.legislators.filter((l) => !l.endDate);
    const parties = new Map();
    for (const l of active) parties.set(l.party, (parties.get(l.party) || 0) + 1);
    const top = [...parties].sort((a, b) => b[1] - a[1]).slice(0, 3);
    statsEl.innerHTML = [
      [active.length, '在職委員'],
      ...top.map(([p, n]) => [n, p || '未知政黨']),
      [meta.bills.count.toLocaleString('zh-TW'), '第 11 屆議案'],
    ].map(([v, t]) => `<div class="card stat"><b class="num">${esc(v)}</b><span>${esc(t)}</span></div>`).join('');
    highlights(legs);
  } catch (err) {
    missingData(statsEl, err);
  }
}

async function highlights(legs) {
  const el = $('highlights');
  let h;
  try {
    h = await loadJson(`stats/highlights-${TERM}.json`);
  } catch {
    el.innerHTML = '<p class="muted">統計還沒產生。</p>';
    return;
  }
  const byId = Object.fromEntries(legs.legislators.map((l) => [l.id, l]));
  const cards = [];
  if (h.closest?.length) {
    cards.push(`<div class="card"><h3>票數最接近的表決</h3><ul class="plain">${h.closest.map((v) => `<li><a href="votes/?id=${encodeURIComponent(v.voteId)}">${esc(v.motion || '（議題未載明）')}</a><br><span class="muted num">${esc(v.date || '')}・${v.yes}：${v.no}・</span>${resultTag(v.result)}</li>`).join('')}</ul></div>`);
  }
  if (h.breakers?.length) {
    cards.push(`<div class="card"><h3>最常跟黨團多數不同調</h3><ul class="plain">${h.breakers.map(([id, n]) => `<li>${member(byId[id])} <span class="muted num">${n} 次</span></li>`).join('')}</ul><p class="muted small">黨團多數的算法見<a href="about/">資料與方法</a>。</p></div>`);
  }
  if (h.crossPairs?.length) {
    cards.push(`<div class="card"><h3>不同黨團、投票最像的委員</h3><ul class="plain">${h.crossPairs.map(([a, b, r, n]) => `<li>${member(byId[a])}<br>${member(byId[b])} <span class="muted num">${(r * 100).toFixed(1)}%（${n} 次）</span></li>`).join('')}</ul>${h.ari != null ? `<p class="muted small">只看投票、不看黨籍分群時，分群和黨團的吻合度（ARI）是 ${h.ari.toFixed(2)}。<a href="network/">看投票空間</a></p>` : ''}</div>`);
  }
  el.innerHTML = cards.join('');
}

async function recentBills() {
  const el = $('recent');
  try {
    const { bills } = await loadJson(`bills-recent-${TERM}.json`);
    const rows = bills.slice(0, 10).map((b) => `<tr><td><a class="clamp2" href="bills/?id=${encodeURIComponent(b.i)}" title="${esc(b.n)}">${esc(b.n)}</a></td>`
      + `<td><span class="status">${esc(b.st || '—')}</span></td><td class="d num hide-sm">${esc(b.d || '')}</td></tr>`).join('');
    el.innerHTML = `<table class="list"><thead><tr><th>議案</th><th>狀態</th><th class="hide-sm">日期</th></tr></thead><tbody>${rows}</tbody></table>`
      + '<p><a href="bills/">看全部議案</a></p>';
  } catch {
    el.innerHTML = '<p class="muted">議案資料還沒產生。</p>';
  }
}

// 只載入最近的會期，不夠 10 筆再往前補
async function recentVotes() {
  const el = $('votes');
  try {
    const idx = await loadJson(`votes/index-${TERM}.json`);
    const sessions = [...(idx.sessions || [])].sort((a, b) => Number(b) - Number(a));
    const votes = [];
    for (const s of sessions) {
      const f = await loadJson(`votes/${TERM}-${s}.json`);
      votes.push(...f.votes);
      if (votes.length >= 10) break;
    }
    votes.sort((a, b) => (b.time || b.date || '').localeCompare(a.time || a.date || ''));
    el.innerHTML = `<table class="list"><thead><tr><th>議題</th><th>結果</th><th>贊成／反對</th><th class="hide-sm">日期</th></tr></thead><tbody>${
      votes.slice(0, 10).map((v) => `<tr><td><a href="votes/?id=${encodeURIComponent(v.voteId)}">${esc(v.motion || '（議題未載明）')}</a><br><span class="muted">${esc(TYPE_LABEL[v.motionType] || '')}</span></td>`
        + `<td>${resultTag(v.result)}</td><td class="num">${v.tally.yes ?? '—'}／${v.tally.no ?? '—'}</td><td class="d num hide-sm">${esc(v.date || '')}</td></tr>`).join('')
    }</tbody></table><p><a href="votes/">看全部表決</a></p>`;
  } catch {
    el.innerHTML = '<p class="muted">表決資料還沒產生。</p>';
  }
}

main();
recentVotes();
recentBills();
