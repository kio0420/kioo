import {
  CURRENT_TERM, TERM, TYPE_LABEL, esc, loadAllVotes, loadJson, missingData, param, partyBadge, photoUrl, resultTag, showUpdated,
  termAmp, termQs, termSwitcher,
} from './common.js';

showUpdated(document.getElementById('updated'));
termSwitcher();

const $ = (id) => document.getElementById(id);

function fillSelect(sel, values) {
  for (const v of values) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = v;
    sel.append(o);
  }
}

function photo(l) {
  const src = photoUrl(l.photo);
  return src
    ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : '<span class="photo-ph" aria-hidden="true"></span>';
}

function where(l) {
  if (l.seatType === '區域') return l.district || l.county || '區域';
  return l.seatType || l.district || '';
}

function card(l) {
  return `<a class="card member" href="?id=${encodeURIComponent(l.id)}">${photo(l)}<span>`
    + `<span class="nm">${esc(l.name)}</span>${l.endDate ? '<span class="left">已離職</span>' : ''}<br>`
    + `${partyBadge(l.party)}<br><span class="sub">${esc(where(l))}</span></span></a>`;
}

function renderList(all) {
  const q = $('q').value.trim();
  const party = $('party').value;
  const seat = $('seat').value;
  const county = $('county').value;
  const active = $('active').value;
  const shown = all.filter((l) => (!q || (l.name || '').includes(q) || (l.aliases || []).some((a) => a.includes(q)))
    && (!party || l.party === party) && (!seat || l.seatType === seat) && (!county || l.county === county)
    && (active === '' || (active === '1' ? !l.endDate : !!l.endDate)));
  $('count').textContent = `${shown.length} 位`;
  $('members').innerHTML = shown.map(card).join('');
}

async function renderDetail(all, id) {
  const l = all.find((x) => x.id === id);
  const el = $('detail');
  $('list').hidden = true;
  el.hidden = false;
  if (!l) {
    el.innerHTML = `<p class="notice">找不到這位委員。</p><p><a href="./${termQs}">回委員列表</a></p>`;
    return;
  }
  document.title = `${l.name}｜立法院觀測站`;
  const committees = (l.committees || []).map((c) => `<li>${c.session ? `第 ${c.session} 會期：` : ''}${esc(c.name)}</li>`).join('');
  const mapLink = [
    l.districtCode && TERM === CURRENT_TERM ? `<a href="../map/?d=${encodeURIComponent(l.districtCode)}">選區地圖</a>` : '',
    l.county ? `<a href="../../election-map/#${encodeURIComponent(l.county)}">在九合一選舉地圖看${esc(l.county)}</a>` : '',
  ].filter(Boolean).join('・');
  el.innerHTML = `<p><a href="./${termQs}">← 委員列表</a></p>
<div class="card member big">${photo(l)}
<div><h1>${esc(l.name)}${l.endDate ? ' <span class="left">已離職</span>' : ''}</h1>
${l.englishName ? `<div class="muted">${esc(l.englishName)}</div>` : ''}
<dl class="kv">
<dt>政黨</dt><dd>${partyBadge(l.party)}</dd>
<dt>黨團</dt><dd>${esc(l.caucus || '—')}</dd>
<dt>選區</dt><dd>${esc(where(l))} ${mapLink}</dd>
<dt>到職</dt><dd class="num">${esc(l.startDate || '—')}</dd>
${l.endDate ? `<dt>離職</dt><dd class="num">${esc(l.endDate)}${l.leaveReason ? `（${esc(l.leaveReason)}）` : ''}</dd>` : ''}
</dl></div></div>
<h2>委員會</h2>${committees ? `<ul>${committees}</ul>` : '<p class="muted">沒有資料</p>'}
${TERM === CURRENT_TERM ? '<h2>提案</h2><div id="props"><p class="muted">載入中…</p></div>' : ''}
<h2>表決紀錄</h2><div id="votestats"><p class="muted">載入中…</p></div>
<div id="history"></div>`;
  renderVoteStats(l, all);
  renderHistory(l);
  if (TERM !== CURRENT_TERM) return; // 歷屆沒有抓議案
  try {
    const p = (await loadJson(`bills-by-person-${TERM}.json`))[l.name];
    $('props').innerHTML = p && (p.first || p.co)
      ? `<p class="count">擔任第一提案人 ${p.first} 件、連署 ${p.co} 件（<a href="../bills/?q=${encodeURIComponent(l.name)}">在法案頁搜尋</a>）</p><ul>${
        p.recent.map(([id, n, d]) => `<li><a href="../bills/?id=${encodeURIComponent(id)}">${esc(n)}</a> <span class="muted num">${esc(d || '')}</span></li>`).join('')}</ul>`
      : '<p class="muted">沒有提案或連署紀錄。</p>';
  } catch (err) {
    missingData($('props'), err);
  }
}

// 這位委員在其他屆的紀錄（用立法院的歷屆委員編號對上）
async function renderHistory(l) {
  const el = $('history');
  let h;
  try {
    h = await loadJson('history.json');
  } catch {
    return;
  }
  const person = Object.entries(h.people).find(([, p]) => p.terms.some((t) => t.id === l.id));
  if (!person || person[1].terms.length < 2) return;
  const [key, p] = person;
  el.innerHTML = `<h2>歷屆紀錄</h2><table class="list"><thead><tr><th>屆次</th><th>黨團</th><th>投票參與率</th><th class="hide-sm">黨團一致率</th></tr></thead><tbody>${
    p.terms.map((t) => `<tr${t.id === l.id ? ' class="current"' : ''}><td>${t.id === l.id ? `第 ${t.term} 屆` : `<a href="?id=${encodeURIComponent(t.id)}">第 ${t.term} 屆</a>`}</td><td>${partyBadge(t.caucus || t.party)}</td><td class="num">${pct(t.participation)}</td><td class="num hide-sm">${pct(t.lineAgreement)}</td></tr>`).join('')
  }</tbody></table><p><a href="../history/?p=${encodeURIComponent(key)}">看跨屆曲線</a></p>`;
}

function pct(x) {
  return x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`;
}

async function renderVoteStats(l, all) {
  const el = $('votestats');
  let stats;
  let votes;
  try {
    [stats, votes] = await Promise.all([loadJson(`stats/legislators-${TERM}.json`), loadAllVotes()]);
  } catch (err) {
    el.innerHTML = `<p class="notice">表決統計還沒產生。資料管線解析完第 ${TERM} 屆公報後就會出現。</p>`;
    return;
  }
  const s = stats.legislators.find((x) => x.id === l.id);
  if (!s || !s.eligible) {
    el.innerHTML = '<p class="muted">在任期間沒有收錄到記名表決。</p>';
    return;
  }
  const byId = Object.fromEntries(all.map((x) => [x.id, x]));
  const voteById = Object.fromEntries(votes.map((v) => [v.voteId, v]));
  const who = (list) => list.map(([id, r]) => `<li><a href="?id=${encodeURIComponent(id)}">${esc(byId[id]?.name || id)}</a> ${partyBadge(byId[id]?.party)} <span class="num">${pct(r)}</span></li>`).join('');
  const breaks = s.breaks.map((id) => voteById[id]).filter(Boolean)
    .sort((a, b) => (b.time || b.date || '').localeCompare(a.time || a.date || ''));
  const mine = (v) => {
    const k = v.roster.indexOf(l.id);
    return { Y: '贊成', N: '反對', A: '棄權' }[v.b[k]] || '—';
  };
  el.innerHTML = `<div class="grid stats">
<div class="card stat"><b class="num">${pct(s.participation)}</b><span>投票參與率（${s.voted}／${s.eligible} 次）</span></div>
<div class="card stat"><b class="num">${pct(s.lineAgreement)}</b><span>和黨團多數相同（${s.lineVotes} 次可比）</span></div>
<div class="card stat"><b class="num">${s.breaks.length}</b><span>和黨團多數不同</span></div>
<div class="card stat"><b class="num">${s.abstain}</b><span>棄權</span></div>
</div>
<p class="muted">投票參與率是在任期間有出現在名單上的比例，公報分不出在場沒按和不在場，所以不叫出席率。院長、副院長主持院會，依慣例很少投票。</p>
<h3>和黨團多數不同的表決</h3>
${breaks.length ? `<table class="list"><thead><tr><th>議題</th><th>這位委員</th><th>結果</th><th class="hide-sm">日期</th></tr></thead><tbody>${breaks.slice(0, 50).map((v) => `<tr><td><a href="../votes/?id=${encodeURIComponent(v.voteId)}${termAmp}">${esc(v.motion || '（議題未載明）')}</a><br><span class="muted">${esc(TYPE_LABEL[v.motionType] || '')}</span></td><td>${mine(v)}</td><td>${resultTag(v.result)}</td><td class="d num hide-sm">${esc(v.date || '')}</td></tr>`).join('')}</tbody></table>${breaks.length > 50 ? `<p class="muted">只列最近 50 次，共 ${breaks.length} 次。</p>` : ''}` : '<p class="muted">沒有。</p>'}
<h3>投票最像的委員</h3>${s.mostSimilar.length ? `<ol>${who(s.mostSimilar)}</ol>` : '<p class="muted">共同表決太少，不計算。</p>'}
<h3>投票最不像的委員</h3>${s.leastSimilar.length ? `<ol>${who(s.leastSimilar)}</ol>` : '<p class="muted">—</p>'}
<p class="muted">相似度只看有人贊成也有人反對的表決，是兩人都有出現在名單上時投法相同的比例。</p>`;
}

async function main() {
  let data;
  try {
    data = await loadJson(`legislators-${TERM}.json`);
  } catch (err) {
    missingData($('members'), err);
    return;
  }
  const all = data.legislators;
  const id = param('id');
  if (id) {
    renderDetail(all, id);
    return;
  }
  const uniq = (f) => [...new Set(all.map(f).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  fillSelect($('party'), uniq((l) => l.party));
  fillSelect($('seat'), uniq((l) => l.seatType));
  fillSelect($('county'), uniq((l) => l.county));
  for (const id2 of ['q', 'party', 'seat', 'county', 'active']) $(id2).addEventListener('input', () => renderList(all));
  renderList(all);
}
main();
