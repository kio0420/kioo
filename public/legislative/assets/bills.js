import { TERM, esc, loadJson, missingData, param, showUpdated } from './common.js';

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

async function renderDetail(index, id) {
  $('list').hidden = true;
  const el = $('detail');
  el.hidden = false;
  const entry = index.find((b) => b.i === id);
  if (!entry) {
    el.innerHTML = '<p class="notice">找不到這個議案。</p><p><a href="./">回議案列表</a></p>';
    return;
  }
  let bill = entry;
  try {
    const shard = await loadJson(`bills/${TERM}-${entry.s ?? 'x'}.json`);
    bill = shard.bills.find((b) => b.id === id) || entry;
  } catch { /* 只顯示索引裡的欄位 */ }
  document.title = `${bill.name || entry.n}｜立法院觀測站`;
  const flow = (bill.flow || []).map((f) => `<li><span class="d num">${esc(f.date || '')}</span>${esc(f.status || '')}`
    + `${f.where ? ` <span class="muted">（${esc(f.where)}）</span>` : ''}</li>`).join('');
  const people = (list) => (list || []).map(esc).join('、') || '—';
  el.innerHTML = `<p><a href="./">← 議案列表</a></p>
<h1>${esc(bill.name || entry.n)}</h1>
<p class="lead">${statusTag(bill.status || entry.st)}</p>
<div class="card"><dl class="kv">
<dt>議案編號</dt><dd class="num">${esc(id)}</dd>
<dt>會期</dt><dd>${esc(bill.session ?? entry.s ?? '—')}</dd>
<dt>類別</dt><dd>${esc(bill.type || entry.t || '—')}</dd>
<dt>來源</dt><dd>${esc(bill.source || entry.src || '—')}</dd>
<dt>提案</dt><dd>${people(bill.proposer || (entry.p ? [entry.p] : []))}</dd>
<dt>連署</dt><dd>${people(bill.cosigners)}</dd>
<dt>相關法律</dt><dd class="num">${people(bill.lawIds)}</dd>
</dl></div>
<h2>審議歷程</h2>
${flow ? `<ol class="timeline">${flow}</ol>` : '<p class="muted">沒有歷程資料</p>'}
<h2>相關表決</h2><p class="notice">開發中：公報表決解析接上後，這裡會列出每條修正動議的結果與各黨票數。</p>`;
}

async function main() {
  let data;
  try {
    data = await loadJson(`bills-${TERM}-index.json`);
  } catch (err) {
    missingData($('list'), err);
    return;
  }
  const all = data.bills;
  const id = param('id');
  if (id) {
    renderDetail(all, id);
    return;
  }
  const uniq = (f) => [...new Set(all.map(f).filter((v) => v !== null && v !== undefined && v !== ''))];
  fillSelect($('session'), uniq((b) => String(b.s)).sort((a, b) => a - b), (v) => `第 ${v} 會期`);
  fillSelect($('status'), uniq((b) => b.st).sort((a, b) => a.localeCompare(b, 'zh-Hant')));
  fillSelect($('source'), uniq((b) => b.src).sort((a, b) => a.localeCompare(b, 'zh-Hant')));
  const q = param('q');
  if (q) $('q').value = q;
  for (const k of ['q', 'session', 'status', 'source']) $(k).addEventListener('input', () => filter(all));
  $('prev').addEventListener('click', () => { pageNo -= 1; renderPage(); scrollTo(0, 0); });
  $('next').addEventListener('click', () => { pageNo += 1; renderPage(); scrollTo(0, 0); });
  filter(all);
}
main();
