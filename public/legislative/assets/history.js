// 歷屆比較：各屆摘要與同一位委員的跨屆曲線（資料：data/history.json）
import { esc, loadJson, missingData, partyBadge, partyClass, showUpdated } from './common.js';

showUpdated(document.getElementById('updated'));

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);

function s(tag, attrs = {}, text) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

function termsTable(terms) {
  const rows = [...terms].sort((a, b) => b.term - a.term).map((t) => {
    const seats = Object.entries(t.caucusSeats || {}).slice(0, 4).map(([c, n]) => `${partyBadge(c)} <span class="num">${n}</span>`).join(' ');
    const span = t.firstVote ? `${t.firstVote.slice(0, 4)}–${(t.lastVote || '').slice(0, 4)}` : '—';
    const link = t.votes ? `<a href="../votes/${t.term === 11 ? '' : `?term=${t.term}`}">${t.votes.toLocaleString('zh-TW')}</a>` : '0';
    return `<tr><td>第 ${t.term} 屆</td><td class="num">${esc(span)}</td><td class="num">${link}</td><td class="hide-sm">${seats}</td><td class="num hide-sm">${t.ari == null ? '—' : t.ari.toFixed(2)}</td></tr>`;
  }).join('');
  return `<table class="list"><thead><tr><th>屆次</th><th>表決年份</th><th>記名表決</th><th class="hide-sm">黨團人數（屆末在職）</th><th class="hide-sm">分群吻合度</th></tr></thead><tbody>${rows}</tbody></table>
<p class="muted small">分群吻合度：只看投票、不看黨籍把委員分群後，和實際黨團的吻合程度（ARI，1 代表完全一致）。</p>`;
}

function chart(p, allTerms) {
  const W = 600;
  const H = 260;
  const L = 48;
  const R = 20;
  const T = 20;
  const B = 36;
  const xs = allTerms;
  const x = (t) => L + (xs.indexOf(t) / Math.max(1, xs.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - v) * (H - T - B);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${p.name}各屆的投票參與率與黨團一致率`, class: 'history-chart' });
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid-line' }));
    svg.append(s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'axis-label' }, `${v * 100}%`));
  }
  for (const t of xs) svg.append(s('text', { x: x(t), y: H - 12, 'text-anchor': 'middle', class: 'axis-label' }, `第 ${t} 屆`));
  const series = [['participation', '投票參與率', 'line-a'], ['lineAgreement', '黨團一致率', 'line-b']];
  for (const [key, label, cls] of series) {
    const pts = p.terms.filter((t) => t[key] != null).map((t) => [x(t.term), y(t[key]), t]);
    if (pts.length > 1) svg.append(s('polyline', { points: pts.map(([a, b]) => `${a},${b}`).join(' '), class: `series ${cls}` }));
    for (const [a, b, t] of pts) {
      const c = s('circle', { cx: a, cy: b, r: 5, class: `dot ${cls} ${partyClass(t.caucus || t.party)}` });
      c.append(s('title', {}, `第 ${t.term} 屆 ${label} ${pct(t[key])}（${t.caucus || t.party || ''}）`));
      svg.append(c);
    }
  }
  return svg;
}

function personView(key, p, allTerms) {
  const el = $('person');
  el.innerHTML = `<h3>${esc(p.name)}</h3>
<ul class="legend"><li><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="line-a-fill" width="14" height="14" rx="3"/></svg>投票參與率</li><li><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="line-b-fill" width="14" height="14" rx="3"/></svg>黨團一致率</li></ul>
<div class="card chart-wrap"></div>
<table class="list"><thead><tr><th>屆次</th><th>黨團</th><th class="hide-sm">選區</th><th>投票參與率</th><th>黨團一致率</th><th class="hide-sm">不同調</th></tr></thead><tbody>${
  p.terms.map((t) => `<tr><td><a href="../members/?id=${encodeURIComponent(t.id)}">第 ${t.term} 屆</a></td><td>${partyBadge(t.caucus || t.party)}</td><td class="hide-sm">${esc(t.district || t.seatType || '')}</td><td class="num">${pct(t.participation)}</td><td class="num">${pct(t.lineAgreement)}</td><td class="num hide-sm">${t.breaks ?? '—'} 次</td></tr>`).join('')
}</tbody></table>`;
  el.querySelector('.chart-wrap').append(chart(p, allTerms));
  const u = new URL(location.href);
  u.searchParams.set('p', key);
  history.replaceState(null, '', u);
}

async function main() {
  let h;
  try {
    h = await loadJson('history.json');
  } catch (err) {
    missingData($('terms'), err);
    return;
  }
  $('terms').innerHTML = termsTable(h.terms);
  const allTerms = h.terms.map((t) => t.term).sort((a, b) => a - b);
  const entries = Object.entries(h.people);
  const multi = entries.filter(([, p]) => p.terms.length > 1);
  // 同名的委員加上最近一屆的黨籍區分
  const nameCount = {};
  for (const [, p] of entries) nameCount[p.name] = (nameCount[p.name] || 0) + 1;
  const label = (p) => (nameCount[p.name] > 1 ? `${p.name}（第 ${p.terms[p.terms.length - 1].term} 屆）` : p.name);
  const byLabel = new Map(entries.map(([k, p]) => [label(p), k]));
  $('people').innerHTML = [...byLabel.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hant')).map((n) => `<option value="${esc(n)}"></option>`).join('');
  $('who').addEventListener('change', () => {
    const key = byLabel.get($('who').value.trim());
    if (key) personView(key, h.people[key], allTerms);
  });

  const vets = multi.sort((a, b) => b[1].terms.length - a[1].terms.length || a[1].name.localeCompare(b[1].name, 'zh-Hant')).slice(0, 30);
  $('veterans').innerHTML = vets.length
    ? `<p class="names">${vets.map(([k, p]) => `<a href="?p=${encodeURIComponent(k)}" data-key="${esc(k)}">${esc(p.name)}</a> <span class="muted num">${p.terms.length} 屆</span>`).join('、')}</p>`
    : '<p class="muted">歷屆資料還在產生中。</p>';
  $('veterans').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-key]');
    if (!a) return;
    e.preventDefault();
    personView(a.dataset.key, h.people[a.dataset.key], allTerms);
    $('person').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const want = new URLSearchParams(location.search).get('p');
  if (want && h.people[want]) personView(want, h.people[want], allTerms);
}

main();
