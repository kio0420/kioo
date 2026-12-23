import { TERM, esc, loadJson, missingData, param, partyBadge, photoUrl, showUpdated } from './common.js';

showUpdated(document.getElementById('updated'));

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
    el.innerHTML = '<p class="notice">找不到這位委員。</p><p><a href="./">回委員列表</a></p>';
    return;
  }
  document.title = `${l.name}｜立法院觀測站`;
  const committees = (l.committees || []).map((c) => `<li>${c.session ? `第 ${c.session} 會期：` : ''}${esc(c.name)}</li>`).join('');
  const mapLink = l.county ? `<a href="../../election-map/#${encodeURIComponent(l.county)}">在九合一選舉地圖看${esc(l.county)}</a>` : '';
  el.innerHTML = `<p><a href="./">← 委員列表</a></p>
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
<h2>提案</h2><div id="props"><p class="muted">載入中…</p></div>
<h2>表決紀錄</h2><p class="notice">開發中：出席率、黨內一致率和倒戈清單要等公報表決解析接上第 11 屆資料後才會出現。</p>`;
  try {
    const bills = (await loadJson(`bills-${TERM}-index.json`)).bills.filter((b) => b.p === l.name);
    $('props').innerHTML = bills.length
      ? `<p class="count">擔任第一提案人的議案 ${bills.length} 件（<a href="../bills/?q=${encodeURIComponent(l.name)}">在法案頁搜尋</a>）</p><ul>${
        bills.slice(0, 15).map((b) => `<li><a href="../bills/?id=${encodeURIComponent(b.i)}">${esc(b.n)}</a> <span class="muted num">${esc(b.d || '')}</span></li>`).join('')}</ul>`
      : '<p class="muted">沒有擔任第一提案人的議案。</p>';
  } catch (err) {
    missingData($('props'), err);
  }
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
