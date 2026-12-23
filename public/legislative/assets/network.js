import { TERM, esc, loadJson, missingData, partyBadge, partyClass, showUpdated } from './common.js';

showUpdated(document.getElementById('updated'));

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

function el(name, attrs, parent) {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
}

function plot(points, byId) {
  const svg = $('plot');
  const W = 640;
  const H = 440;
  const P = 30;
  const ids = Object.keys(points);
  if (!ids.length) {
    svg.replaceWith(Object.assign(document.createElement('p'), { className: 'muted', textContent: '有爭議的表決還太少，不畫座標。' }));
    return;
  }
  const xs = ids.map((id) => points[id][0]);
  const ys = ids.map((id) => points[id][1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x) => P + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const sy = (y) => H - P - ((y - y0) / (y1 - y0 || 1)) * (H - 2 * P);
  el('line', { x1: P, x2: W - P, y1: H - P, y2: H - P, class: 'axis' }, svg);
  el('line', { x1: P, x2: P, y1: P, y2: H - P, class: 'axis' }, svg);
  el('text', { x: W - P, y: H - 8, 'text-anchor': 'end', class: 'axis-label' }, svg).textContent = '第一維 →';
  el('text', { x: 6, y: P - 10, class: 'axis-label' }, svg).textContent = '↑ 第二維';
  const counts = new Map();
  for (const id of ids) {
    const l = byId[id] || { name: id };
    const a = el('a', { href: `../members/?id=${encodeURIComponent(id)}` }, svg);
    const c = el('circle', { cx: sx(points[id][0]).toFixed(1), cy: sy(points[id][1]).toFixed(1), r: 6, class: `dot ${partyClass(l.caucus || l.party)}` }, a);
    el('title', {}, c).textContent = `${l.name}（${l.caucus || l.party || ''}）`;
    const g = l.caucus || l.party || '其他';
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  $('legend').innerHTML = [...counts].sort((a, b) => b[1] - a[1]).map(([g, n]) => `${partyBadge(g)} ${n}`).join('　');
}

function pairRows(list, roster, byId) {
  const name = (k) => {
    const l = byId[roster[k]] || { name: roster[k] };
    return `<a href="../members/?id=${encodeURIComponent(roster[k])}">${esc(l.name)}</a> ${partyBadge(l.caucus || l.party)}`;
  };
  return list.map(([i, j, r, n]) => `<tr><td>${name(i)}</td><td>${name(j)}</td><td class="num">${(r * 100).toFixed(1)}%</td><td class="num hide-sm">${n}</td></tr>`).join('')
    || '<tr><td colspan="4" class="muted">沒有資料</td></tr>';
}

async function main() {
  let legs;
  let pts;
  let sim;
  try {
    [legs, pts, sim] = await Promise.all([
      loadJson(`legislators-${TERM}.json`), loadJson(`stats/ideal-points-${TERM}.json`), loadJson(`stats/similarity-${TERM}.json`),
    ]);
  } catch (err) {
    missingData($('plot').parentElement, err);
    return;
  }
  const byId = Object.fromEntries(legs.legislators.map((l) => [l.id, l]));
  plot(pts.points, byId);
  const group = (k) => byId[sim.roster[k]]?.caucus || byId[sim.roster[k]]?.party || '';
  const cross = sim.pairs.filter(([i, j]) => group(i) !== group(j)).sort((a, b) => b[2] - a[2]).slice(0, 20);
  const inner = sim.pairs.filter(([i, j]) => group(i) === group(j)).sort((a, b) => a[2] - b[2]).slice(0, 20);
  $('pairs').innerHTML = pairRows(cross, sim.roster, byId);
  $('inner').innerHTML = pairRows(inner, sim.roster, byId);
}
main();
