import {
  TERM, esc, loadJson, missingData, partyBadge, partyClass, showUpdated, termSwitcher,
} from './common.js';

showUpdated(document.getElementById('updated'));
termSwitcher();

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
  svg.textContent = '';
  const W = 640;
  const H = 440;
  const P = 30;
  const ids = Object.keys(points);
  if (!ids.length) {
    $('legend').textContent = '有爭議的表決還太少，不畫座標。';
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

// 力導向排版（簡單的彈簧＋斥力模擬，固定初始位置，每次結果一樣）
function layout(n, edges, W, H) {
  const pos = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: W / 2 + Math.cos(a) * W * 0.35, y: H / 2 + Math.sin(a) * H * 0.35, vx: 0, vy: 0 };
  });
  const k = Math.sqrt((W * H) / Math.max(n, 1)) * 0.5;
  for (let it = 0; it < 300; it += 1) {
    const t = 1 - it / 300;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = pos[i].x - pos[j].x;
        const dy = pos[i].y - pos[j].y;
        const d2 = Math.max(dx * dx + dy * dy, 0.01);
        const f = (k * k) / d2 * 0.02;
        pos[i].vx += dx * f; pos[i].vy += dy * f;
        pos[j].vx -= dx * f; pos[j].vy -= dy * f;
      }
    }
    for (const [i, j, w] of edges) {
      const dx = pos[i].x - pos[j].x;
      const dy = pos[i].y - pos[j].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = ((d - k) / d) * 0.05 * w;
      pos[i].vx -= dx * f; pos[i].vy -= dy * f;
      pos[j].vx += dx * f; pos[j].vy += dy * f;
    }
    for (const p of pos) {
      p.vx += (W / 2 - p.x) * 0.08; p.vy += (H / 2 - p.y) * 0.08; // 往中間拉，避免散開
      const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 1;
      const cap = Math.min(v, 12 * t + 0.5);
      p.x += (p.vx / v) * cap;
      p.y += (p.vy / v) * cap;
      p.vx *= 0.5; p.vy *= 0.5;
    }
  }
  // 最後縮放到畫布裡（模擬時不設邊界，避免點被擠到角落）
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((W - 40) / (x1 - x0 || 1), (H - 40) / (y1 - y0 || 1));
  for (const p of pos) {
    p.x = 20 + (p.x - x0) * s + ((W - 40) - (x1 - x0) * s) / 2;
    p.y = 20 + (p.y - y0) * s + ((H - 40) - (y1 - y0) * s) / 2;
  }
  return pos;
}

function drawNetwork(sim, byId, comms) {
  const svg = $('net');
  svg.textContent = '';
  const th = Number($('threshold').value);
  $('thv').textContent = `${Math.round(th * 100)}%`;
  const colorBy = $('colorby').value;
  const used = [...new Set(sim.pairs.flatMap(([i, j]) => [i, j]))].sort((a, b) => a - b);
  const local = new Map(used.map((k, x) => [k, x]));
  const edges = sim.pairs.filter((p) => p[2] >= th).map(([i, j, r]) => [local.get(i), local.get(j), (r - th) / (1 - th) + 0.2]);
  const pos = layout(used.length, edges, 640, 520);
  for (const [i, j] of edges) {
    el('line', { x1: pos[i].x.toFixed(1), y1: pos[i].y.toFixed(1), x2: pos[j].x.toFixed(1), y2: pos[j].y.toFixed(1) }, svg);
  }
  used.forEach((k, x) => {
    const id = sim.roster[k];
    const l = byId[id] || { name: id };
    const g = comms?.members?.[id];
    const cls = colorBy === 'community' && g !== undefined ? `dot g${g % 5}` : `dot ${partyClass(l.caucus || l.party)}`;
    const a = el('a', { href: `../members/?id=${encodeURIComponent(id)}` }, svg);
    const c = el('circle', { cx: pos[x].x.toFixed(1), cy: pos[x].y.toFixed(1), r: 6, class: cls }, a);
    el('title', {}, c).textContent = `${l.name}（${l.caucus || l.party || ''}${g !== undefined ? `，第 ${g + 1} 群` : ''}）`;
  });
  $('netinfo').textContent = `${used.length} 位委員、${edges.length} 條線（相同比例 ≥ ${Math.round(th * 100)}%）`;
}

function showCommunities(comms) {
  const el2 = $('communities');
  if (!comms || !comms.sizes) {
    el2.innerHTML = '<p class="muted">資料還不夠，不做分群。</p>';
    return;
  }
  const rows = Object.entries(comms.makeup).sort((a, b) => Number(a[0]) - Number(b[0])).map(([g, mk]) => `<li>第 ${Number(g) + 1} 群（${comms.sizes[g]} 人）：${
    Object.entries(mk).sort((a, b) => b[1] - a[1]).map(([party, n]) => `${partyBadge(party)} ${n}`).join('、')}</li>`).join('');
  el2.innerHTML = `<p>只看投票、完全不看黨籍，用 Louvain 演算法把委員分成 ${Object.keys(comms.sizes).length} 群：</p><ul>${rows}</ul>
<p class="muted">分群和黨團的吻合度（Adjusted Rand Index）是 <span class="num">${comms.ari}</span>，1 代表完全一樣，0 代表跟隨機分差不多。連線用的是相同比例高於所有配對中位數（${Math.round(comms.threshold * 100)}%）的組合。</p>`;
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
  const comms = await loadJson(`stats/communities-${TERM}.json`).catch(() => null);
  const byId = Object.fromEntries(legs.legislators.map((l) => [l.id, l]));
  const sessions = Object.keys(pts.sessions || {}).sort((a, b) => a - b);
  for (const s of sessions) $('session').append(new Option(`第 ${s} 會期（${pts.sessions[s].votes} 次）`, s));
  const show = () => plot($('session').value ? pts.sessions[$('session').value].points : pts.points, byId);
  $('session').addEventListener('input', show);
  let timer = null;
  $('play').addEventListener('click', () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
      $('play').textContent = '逐會期播放';
      return;
    }
    let k = 0;
    $('play').textContent = '停止';
    const step = () => {
      $('session').value = sessions[k];
      show();
      k += 1;
      if (k >= sessions.length) {
        clearInterval(timer);
        timer = null;
        $('play').textContent = '逐會期播放';
      }
    };
    step();
    timer = setInterval(step, 1500);
  });
  show();
  showCommunities(comms);
  const redraw = () => drawNetwork(sim, byId, comms);
  $('threshold').addEventListener('change', redraw);
  $('threshold').addEventListener('input', () => { $('thv').textContent = `${Math.round(Number($('threshold').value) * 100)}%`; });
  $('colorby').addEventListener('input', redraw);
  redraw();
  const group = (k) => byId[sim.roster[k]]?.caucus || byId[sim.roster[k]]?.party || '';
  const cross = sim.pairs.filter(([i, j]) => group(i) !== group(j)).sort((a, b) => b[2] - a[2]).slice(0, 20);
  const inner = sim.pairs.filter(([i, j]) => group(i) === group(j)).sort((a, b) => a[2] - b[2]).slice(0, 20);
  $('pairs').innerHTML = pairRows(cross, sim.roster, byId);
  $('inner').innerHTML = pairRows(inner, sim.roster, byId);
}
main();
