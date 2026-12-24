import {
  TERM, TYPE_LABEL, esc, loadAllVotes, loadJson, missingData, param, partyBadge, partyClass, resultTag, showUpdated,
  termAmp, termQs, termSwitcher,
} from './common.js';

showUpdated(document.getElementById('updated'));
termSwitcher();

const $ = (id) => document.getElementById(id);
const PAGE = 50;
let pageNo = 0;
let shown = [];

const CODE_LABEL = { Y: '贊成', N: '反對', A: '棄權', '-': '未出現在名單' };

function qualityTag(v) {
  return v.parseQuality === 'ok' ? '' : ' <span class="status warn" title="人數或姓名和公報對不上，需人工檢查">⚠ 需檢查</span>';
}

function renderPage() {
  $('votes').innerHTML = shown.slice(pageNo * PAGE, (pageNo + 1) * PAGE).map((v) => `<tr>
<td><a href="?id=${encodeURIComponent(v.voteId)}${termAmp}">${esc(v.motion || '（議題未載明）')}</a><br><span class="muted">${esc(TYPE_LABEL[v.motionType] || '')}</span>${qualityTag(v)}</td>
<td>${resultTag(v.result)}</td>
<td class="num hide-sm">${v.tally.yes ?? '—'}／${v.tally.no ?? '—'}／${v.tally.abstain ?? '—'}</td>
<td class="d num hide-sm">${esc(v.date || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">沒有符合的表決</td></tr>';
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  $('page').textContent = `${pageNo + 1} / ${pages}`;
  $('prev').disabled = pageNo === 0;
  $('next').disabled = pageNo >= pages - 1;
}

function filter(all) {
  const q = $('q').value.trim();
  const s = $('session').value;
  const t = $('type').value;
  const r = $('result').value;
  const qa = $('quality').value;
  shown = all.filter((v) => (!q || (v.motion || '').includes(q)) && (!s || String(v.session) === s)
    && (!t || v.motionType === t) && (!r || v.result === r)
    && (!qa || (qa === 'ok' ? v.parseQuality === 'ok' : v.parseQuality !== 'ok')));
  $('count').textContent = `${shown.length.toLocaleString('zh-TW')} 次表決`;
  pageNo = 0;
  renderPage();
}

async function renderDetail(all, id) {
  $('list').hidden = true;
  const el = $('detail');
  el.hidden = false;
  const v = all.find((x) => x.voteId === id);
  if (!v) {
    el.innerHTML = '<p class="notice">找不到這次表決。</p><p><a href="./${termQs}">回表決列表</a></p>';
    return;
  }
  const legs = (await loadJson(`legislators-${TERM}.json`)).legislators;
  const byId = Object.fromEntries(legs.map((l) => [l.id, l]));
  document.title = `${v.motion || '表決'}｜立法院觀測站`;
  const groups = new Map(); // 黨團 → {Y: [], N: [], A: [], '-': []}
  v.roster.forEach((lid, k) => {
    const code = v.b[k];
    if (code === '.') return;
    const l = byId[lid] || { name: lid };
    const g = l.caucus || l.party || '其他';
    if (!groups.has(g)) groups.set(g, { Y: [], N: [], A: [], '-': [] });
    groups.get(g)[code].push(l);
  });
  const order = [...groups].sort((a, b) => Object.values(b[1]).flat().length - Object.values(a[1]).flat().length);
  const rows = order.map(([g, c]) => `<tr><td>${partyBadge(g)}</td>${['Y', 'N', 'A', '-'].map((k) => `<td class="num">${c[k].length}</td>`).join('')}</tr>`).join('');
  const lists = ['Y', 'N', 'A', '-'].map((code) => {
    const people = order.flatMap(([, c]) => c[code]);
    if (!people.length) return '';
    return `<h3>${CODE_LABEL[code]}（${people.length}）</h3><p class="names">${people.map((l) => `<a class="party ${partyClass(l.party)}" href="../members/?id=${encodeURIComponent(l.id)}">${esc(l.name)}</a>`).join(' ')}</p>`;
  }).join('');
  const issues = v.issues && Object.keys(v.issues).length
    ? `<div class="notice">解析時有對不上的地方，數字可能不準：<code>${esc(JSON.stringify(v.issues))}</code></div>` : '';
  const page = /^https:\/\/ppg\.ly\.gov\.tw\//.test(v.source.page || '') ? v.source.page : null;
  el.innerHTML = `<p><a href="./${termQs}">← 表決列表</a></p>
<h1>${esc(v.motion || '（議題未載明）')}</h1>
<p class="lead">${resultTag(v.result)} ${esc(TYPE_LABEL[v.motionType] || '')}・${esc(v.date || '')}${v.time ? ' ' + esc(v.time.slice(11, 16)) : ''}・${esc(v.meetId || '')}</p>
${issues}
<div class="grid stats">
<div class="card stat"><b class="num">${v.tally.yes ?? '—'}</b><span>贊成</span></div>
<div class="card stat"><b class="num">${v.tally.no ?? '—'}</b><span>反對</span></div>
<div class="card stat"><b class="num">${v.tally.abstain ?? '—'}</b><span>棄權</span></div>
<div class="card stat"><b class="num">${v.tally.present ?? '—'}</b><span>出席（公報）</span></div>
</div>
<h2>各黨團</h2>
<table class="list"><thead><tr><th>黨團</th><th>贊成</th><th>反對</th><th>棄權</th><th>未出現</th></tr></thead><tbody>${rows}</tbody></table>
<h2>每位委員</h2>${lists}
<h2>出處</h2>
<p>公報${esc(v.source.kind || '院會紀錄')} <span class="num">${esc(v.source.agenda)}</span>，處理後文字第 ${esc(v.source.line)} 行。${page ? `<a href="${esc(page)}" rel="noopener">看立法院公報原文</a>` : ''}</p>
<p class="muted">「未出現在名單」是在任但沒有出現在贊成、反對、棄權名單上，公報分不出是在場沒按還是不在場。</p>`;
}

async function main() {
  let all;
  try {
    all = await loadAllVotes();
  } catch (err) {
    missingData($('list'), err);
    return;
  }
  const id = param('id');
  if (id) {
    renderDetail(all, id);
    return;
  }
  const sessions = [...new Set(all.map((v) => v.session).filter((s) => s !== null))].sort((a, b) => a - b);
  for (const s of sessions) $('session').append(new Option(`第 ${s} 會期`, s));
  for (const [k, label] of Object.entries(TYPE_LABEL)) $('type').append(new Option(label, k));
  for (const k of ['q', 'session', 'type', 'result', 'quality']) $(k).addEventListener('input', () => filter(all));
  $('prev').addEventListener('click', () => { pageNo -= 1; renderPage(); scrollTo(0, 0); });
  $('next').addEventListener('click', () => { pageNo += 1; renderPage(); scrollTo(0, 0); });
  filter(all);
}
main();
