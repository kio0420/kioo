import {
  TERM, billBucket, billSessions, esc, loadBillIndex, loadJson, missingData, param, showUpdated,
} from './common.js';

showUpdated(document.getElementById('updated'));

const $ = (id) => document.getElementById(id);
const PAGE = 50;
let pageNo = 0;
let shown = [];

const DONE = /三讀|公布|議決|通過/;

function fillSelect(sel, values, label = (v) => v) {
  for (const v of values) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = label(v);
    sel.append(o);
  }
}

function statusTag(s) {
  return `<span class="status${DONE.test(s || '') ? ' done' : ''}">${esc(s || '—')}</span>`;
}

function renderPage() {
  const rows = shown.slice(pageNo * PAGE, (pageNo + 1) * PAGE).map((b) => `<tr>
<td><a href="?id=${encodeURIComponent(b.i)}">${esc(b.n)}</a></td>
<td class="hide-sm">${esc(b.p || b.src || '')}</td>
<td>${statusTag(b.st)}</td>
<td class="d num hide-sm">${esc(b.d || '')}</td></tr>`).join('');
  $('bills').innerHTML = rows || '<tr><td colspan="4" class="muted">沒有符合的議案</td></tr>';
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  $('page').textContent = `${pageNo + 1} / ${pages}`;
  $('prev').disabled = pageNo === 0;
  $('next').disabled = pageNo >= pages - 1;
}

function filter(all) {
  const q = $('q').value.trim();
  const s = $('session').value;
  const st = $('status').value;
  const src = $('source').value;
  shown = all.filter((b) => (!q || (b.n || '').includes(q) || (b.p || '').includes(q))
    && (!s || String(b.s) === s) && (!st || b.st === st) && (!src || b.src === src));
  $('count').textContent = `${shown.length.toLocaleString('zh-TW')} 件`;
  pageNo = 0;
  renderPage();
}

async function renderDetail(id) {
  $('list').hidden = true;
  const el = $('detail');
  el.hidden = false;
  let bill;
  try {
    const shard = await loadJson(`bills/${TERM}-${billBucket(id)}.json`);
    bill = shard.bills.find((b) => b.id === id);
  } catch (err) {
    missingData(el, err);
    return;
  }
  if (!bill) {
    el.innerHTML = '<p class="notice">找不到這個議案。</p><p><a href="./">回議案列表</a></p>';
    return;
  }
  document.title = `${bill.name}｜立法院觀測站`;
  const flow = (bill.flow || []).map((f) => `<li><span class="d num">${esc(f.date || '')}</span>${esc(f.status || '')}`
    + `${f.where ? ` <span class="muted">（${esc(f.where)}）</span>` : ''}</li>`).join('');
  const people = (list) => (list || []).map(esc).join('、') || '—';
  el.innerHTML = `<p><a href="./">← 議案列表</a></p>
<h1>${esc(bill.name)}</h1>
<p class="lead">${statusTag(bill.status)}</p>
<div class="card"><dl class="kv">
<dt>議案編號</dt><dd class="num">${esc(id)}</dd>
<dt>會期</dt><dd>${esc(bill.session ?? '—')}</dd>
<dt>類別</dt><dd>${esc(bill.type || '—')}</dd>
<dt>來源</dt><dd>${esc(bill.source || '—')}</dd>
<dt>提案日期</dt><dd class="num">${esc(bill.proposedDate || '—')}</dd>
<dt>提案</dt><dd>${people(bill.proposer)}</dd>
<dt>連署</dt><dd>${people(bill.cosigners)}</dd>
<dt>相關法律</dt><dd class="num">${people(bill.lawIds)}</dd>
</dl></div>
<h2>審議歷程</h2>
${flow ? `<ol class="timeline">${flow}</ol>` : '<p class="muted">沒有歷程資料</p>'}
<h2>相關表決</h2><p class="notice">開發中：表決和議案的對應還沒做，之後這裡會列出每條修正動議的結果與各黨票數。</p>`;
}

let all = [];
const loaded = new Map();

async function loadSessions(list) {
  await Promise.all(list.filter((s) => !loaded.has(s)).map(async (s) => loaded.set(s, await loadBillIndex(s))));
  all = list.flatMap((s) => loaded.get(s));
  all.sort((a, b) => (b.d || '').localeCompare(a.d || ''));
  const statuses = [...new Set(all.map((b) => b.st).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const sources = [...new Set(all.map((b) => b.src).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  for (const [sel, vals] of [[$('status'), statuses], [$('source'), sources]]) {
    const keep = sel.value;
    sel.length = 1;
    fillSelect(sel, vals);
    sel.value = vals.includes(keep) ? keep : '';
  }
}

async function main() {
  const id = param('id');
  if (id) {
    renderDetail(id);
    return;
  }
  let sessions;
  try {
    sessions = await billSessions();
  } catch (err) {
    missingData($('list'), err);
    return;
  }
  // 議案很多，預設只載入最新會期；選「全部」才載入所有會期
  const sel = $('session');
  sel.options[0].textContent = '全部會期';
  fillSelect(sel, sessions.map(String), (v) => `第 ${v} 會期`);
  sel.value = String(sessions[sessions.length - 1]);
  const q = param('q');
  if (q) {
    $('q').value = q;
    sel.value = '';
  }
  const refresh = async () => {
    $('count').textContent = '載入中…';
    await loadSessions(sel.value ? [Number(sel.value)] : sessions);
    filter(all);
  };
  sel.addEventListener('input', refresh);
  for (const k of ['q', 'status', 'source']) $(k).addEventListener('input', () => filter(all));
  $('prev').addEventListener('click', () => { pageNo -= 1; renderPage(); scrollTo(0, 0); });
  $('next').addEventListener('click', () => { pageNo += 1; renderPage(); scrollTo(0, 0); });
  await refresh();
}
main();
