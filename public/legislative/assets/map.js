// 選區地圖：用九合一選舉地圖的鄉鎮市區圖形，依選區組成著色。
import { TERM, esc, loadJson, partyBadge, partyClass, showUpdated } from './common.js';

showUpdated(document.getElementById('updated'));

const SVG = 'http://www.w3.org/2000/svg';
const GEO_URL = new URL('../../election-map/geo.json', import.meta.url).href;
const $ = (id) => document.getElementById(id);

function s(tag, attrs = {}) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });

// 每個圖層：圖例與分級（q0 淺 → q4 深）
const LAYERS = {
  party: { title: '黨籍' },
  participation: {
    title: '投票參與率',
    bins: [[0, 0.7, '未滿 70%'], [0.7, 0.9, '70–90%'], [0.9, 0.95, '90–95%'], [0.95, 0.98, '95–98%'], [0.98, 2, '98% 以上']],
    value: (st) => st?.participation,
  },
  breaks: {
    title: '跟黨團多數不同調的次數',
    bins: [[0, 1, '0 次'], [1, 2, '1 次'], [2, 3, '2 次'], [3, 6, '3–5 次'], [6, 1e9, '6 次以上']],
    value: (st) => (st ? st.breaks.length : null),
  },
};

function binOf(layer, v) {
  if (v == null) return null;
  const i = layer.bins.findIndex(([lo, hi]) => v >= lo && v < hi);
  return i < 0 ? null : i;
}

function districtLabel(code) {
  const [county, no] = code.split('-');
  return `${county}第 ${Number(no)} 選區`;
}

function fillClass(layerId, d) {
  const lg = d.holder;
  if (!lg) return 'nodata';
  if (layerId === 'party') return 'f-' + partyClass(lg.party).slice(2);
  const L = LAYERS[layerId];
  const b = binOf(L, L.value(d.stats));
  return b == null ? 'nodata' : `q${b}`;
}

async function main() {
  let geo, table, legs, stats;
  try {
    [geo, table, legs, stats] = await Promise.all([
      fetch(GEO_URL).then((r) => { if (!r.ok) throw new Error(`${r.status} geo.json`); return r.json(); }),
      loadJson(`districts-${TERM}.json`),
      loadJson(`legislators-${TERM}.json`),
      loadJson(`stats/legislators-${TERM}.json`).catch(() => ({ legislators: [] })),
    ]);
  } catch (err) {
    $('detail').innerHTML = `<div class="notice">地圖資料還沒準備好（${esc(err.message)}）。</div>`;
    return;
  }
  const statById = Object.fromEntries(stats.legislators.map((x) => [x.id, x]));

  // 每個選區的立委：還在任的優先；都不在任就留最後一位，標成出缺
  const byCode = {};
  for (const lg of legs.legislators) {
    if (lg.seatType !== '區域' || !lg.districtCode) continue;
    (byCode[lg.districtCode] ||= []).push(lg);
  }
  const districts = Object.entries(table.districts).map(([code, info]) => {
    const people = (byCode[code] || []).sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
    const current = people.filter((p) => !p.endDate || p.endDate > today);
    const holder = current[current.length - 1] || null;
    const past = people.filter((p) => !current.includes(p));
    return { code, info, people, holder, past, stats: holder ? statById[holder.id] : null };
  });
  const byDistrict = Object.fromEntries(districts.map((d) => [d.code, d]));

  // 鄉鎮市區 → 屬於哪些選區（被分開的區會有兩個）
  const townOwners = {};
  const wholeCounty = {};
  for (const d of districts) {
    if (!d.info.towns.length) { wholeCounty[d.info.county] = d.code; continue; }
    for (const t of d.info.towns) (townOwners[`${d.info.county}|${t.town}`] ||= []).push(d.code);
  }

  const svg = $('map');
  svg.setAttribute('viewBox', geo.viewBox);
  const defs = s('defs');
  const gShapes = s('g', { class: 'shapes' });
  const gCounty = s('g', { class: 'county-lines' });
  const gInset = s('g', { class: 'insets' });
  svg.append(defs, gShapes, gCounty, gInset);

  const shapes = []; // { el, codes, parts }
  for (const [county, c] of Object.entries(geo.counties)) {
    if (wholeCounty[county]) {
      const el = s('path', { d: c.d });
      shapes.push({ el, codes: [wholeCounty[county]] });
    }
    gCounty.append(s('path', { d: c.d }));
  }
  let patternNo = 0;
  for (const [key, t] of Object.entries(geo.towns)) {
    const codes = townOwners[key];
    if (!codes) continue;
    const el = s('path', { d: t.d });
    const shape = { el, codes };
    if (codes.length > 1) {
      // 斜線：兩個選區的顏色交錯
      const id = `split${patternNo++}`;
      const pat = s('pattern', { id, width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      shape.parts = codes.map((_, i) => {
        const r = s('rect', { x: i * 4, y: 0, width: 4, height: 8 });
        pat.append(r);
        return r;
      });
      defs.append(pat);
      el.setAttribute('fill', `url(#${id})`);
      el.classList.add('split');
    }
    shapes.push(shape);
  }
  for (const sh of shapes) {
    sh.el.classList.add('district');
    sh.el.setAttribute('tabindex', '0');
    sh.el.setAttribute('role', 'button');
    sh.el.setAttribute('aria-label', sh.codes.map(districtLabel).join('、'));
    sh.el.addEventListener('click', () => show(sh.codes));
    sh.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(sh.codes); } });
    const title = s('title');
    title.textContent = sh.codes.map((c) => `${districtLabel(c)}：${byDistrict[c].holder?.name || '出缺'}`).join('\n');
    sh.el.append(title);
    gShapes.append(sh.el);
  }
  for (const i of geo.insets || []) {
    gInset.append(s('rect', { x: i.x, y: i.y, width: i.w, height: i.h }));
    const t = s('text', { x: i.x + 6, y: i.y + 18 }); // 放在框的左上角，避開島嶼
    t.textContent = `${i.label}（示意）`;
    gInset.append(t);
  }

  function paint() {
    const layerId = $('layer').value;
    const all = ['nodata', 'q0', 'q1', 'q2', 'q3', 'q4', 'f-kmt', 'f-dpp', 'f-tpp', 'f-ind', 'f-other'];
    for (const sh of shapes) {
      const targets = sh.parts || [sh.el];
      targets.forEach((el, i) => {
        el.classList.remove(...all);
        el.classList.add(fillClass(layerId, byDistrict[sh.codes[i] || sh.codes[0]]));
      });
    }
    const L = LAYERS[layerId];
    const items = layerId === 'party'
      ? [...new Set(districts.filter((d) => d.holder).map((d) => d.holder.party))]
        .map((p) => [`f-${partyClass(p).slice(2)}`, `${p}（${districts.filter((d) => d.holder?.party === p).length}）`])
      : L.bins.map(([, , label], i) => [`q${i}`, label]);
    if (districts.some((d) => !d.holder)) items.push(['nodata', '出缺']);
    $('legend').innerHTML = items.map(([cls, label]) => `<li><svg viewBox="0 0 14 14" aria-hidden="true"><rect class="${cls}" width="14" height="14" rx="3"/></svg>${esc(label)}</li>`).join('');
  }

  function card(d) {
    const lg = d.holder;
    const leaving = lg && lg.endDate ? `<p class="notice">${esc(lg.name)}委員${lg.leaveReason ? `因${esc(lg.leaveReason)}` : ''}將於 ${esc(lg.endDate)} 離職。</p>` : '';
    const past = d.past.length ? `<p class="muted">本屆曾任：${d.past.map((p) => `<a href="../members/?id=${encodeURIComponent(p.id)}">${esc(p.name)}</a>（${esc(p.endDate || '')}${p.leaveReason ? ` ${esc(p.leaveReason)}` : ''}）`).join('、')}</p>` : '';
    const towns = d.info.towns.length
      ? d.info.towns.map((t) => esc(t.town) + (t.villages ? `（${t.villages} 里）` : '')).join('、')
      : `${esc(d.info.county)}全境`;
    if (!lg) return `<h3>${esc(districtLabel(d.code))}</h3><p>目前出缺。</p>${past}<p class="muted">範圍：${towns}</p>`;
    const st = d.stats;
    return `<h3>${esc(districtLabel(d.code))}</h3>
<p><a href="../members/?id=${encodeURIComponent(lg.id)}"><b>${esc(lg.name)}</b></a> ${partyBadge(lg.party)}</p>
${leaving}
<dl class="facts"><dt>投票參與率</dt><dd class="num">${pct(st?.participation)}</dd>
<dt>黨團一致率</dt><dd class="num">${pct(st?.lineAgreement)}</dd>
<dt>跟黨團多數不同調</dt><dd class="num">${st ? `${st.breaks.length} 次` : '—'}</dd></dl>
${past}<p class="muted">範圍：${towns}</p>`;
  }

  function show(codes) {
    $('detail').innerHTML = codes.map((c) => card(byDistrict[c])).join('<hr>');
    for (const sh of shapes) sh.el.classList.toggle('selected', sh.codes.some((c) => codes.includes(c)));
  }

  $('rows').innerHTML = districts.map((d) => {
    const lg = d.holder;
    return `<tr><td><button type="button" class="linkish" data-code="${esc(d.code)}">${esc(districtLabel(d.code))}</button></td>
<td>${lg ? `<a href="../members/?id=${encodeURIComponent(lg.id)}">${esc(lg.name)}</a> ${partyBadge(lg.party)}` : '出缺'}</td>
<td class="num">${pct(d.stats?.participation)}</td><td class="num hide-sm">${d.stats ? d.stats.breaks.length : '—'}</td></tr>`;
  }).join('');
  $('rows').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-code]');
    if (!b) return;
    show([b.dataset.code]);
    $('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  $('layer').addEventListener('change', paint);
  paint();
  const want = new URLSearchParams(location.search).get('d');
  if (want && byDistrict[want]) show([want]);
}

main();
