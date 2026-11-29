// 分頁 B：同選區比較
import { hueOf, el, clear, n0, pct, pp, partyColor, seqScale, divColor, niceCeil, catColor, mix, pearson, theme, div } from './util.js';
import { geoRows } from './data.js';
import { makeTable } from './tables.js';
import { legendDiv } from './map.js';
import { mapBlock, panelDistrictRow, sectionTitle, note, badgeIndig, candLabel } from './common.js';

export function renderB(ctx, root) {
  const { d, geo, T, state } = ctx, V = d.villages;
  root.append(badgeIndig(d));
  if (d.nc < 2) { root.append(note('本選區僅 1 位候選人，無法比較。')); return; }
  const rate = (i, j) => (V.valid[i] > 0 ? V.votes[i][j] / V.valid[i] : null);
  const rows = geoRows(geo, V);

  // 預設 A = 目前候選人；B = 得票最高的其他候選人
  let a = ctx.j;
  let b = state.bNo != null && d.candByNo.has(String(state.bNo)) && d.candByNo.get(String(state.bNo)) !== a ? d.candByNo.get(String(state.bNo))
    : d.cands.map((_, k) => k).filter((k) => k !== a).sort((x, y) => d.total.votes[y] - d.total.votes[x])[0];

  const sel = (val, onch) => el('select', { onchange: onch }, d.cands.map((c, k) => el('option', { value: k, selected: k === val }, candLabel(c))));
  const rerender = () => { clear(root); renderB(ctx, root); };
  root.append(sectionTitle('兩人比較'), el('div', { class: 'controls' },
    el('label', null, 'A　', sel(a, (e) => { ctx.setCand(d.cands[+e.target.value].no); })),
    el('label', null, 'B　', sel(b, (e) => { state.bNo = d.cands[+e.target.value].no; rerender(); }))));
  if (b === a) b = (a + 1) % d.nc;
  const A = d.cands[a], B = d.cands[b];
  let cA = partyColor(A.party), cB = partyColor(B.party);
  const hd = Math.abs(hueOf(cA) - hueOf(cB)); if (A.party === B.party || Math.min(hd, 360 - hd) < 50) { cA = '#7b3fa0'; cB = '#e07b00'; }

  const R = V.town.map((t, i) => {
    const ra = rate(i, a), rb = rate(i, b);
    return { i, town: t, name: V.village[i], members: V.members[i], va: V.votes[i][a], vb: V.votes[i][b], ra, rb, dv: V.votes[i][a] - V.votes[i][b], dp: ra == null ? null : ra - rb };
  }).filter((r) => r.ra != null);
  const winA = R.filter((r) => r.dv > 0).length, winB = R.filter((r) => r.dv < 0).length, tie = R.length - winA - winB;
  root.append(el('div', { class: 'cards' },
    el('div', { class: 'card' }, el('div', { class: 'k' }, `${A.name} 贏`), el('div', { class: 'v' }, `${winA} 里`), el('div', { class: 'sub' }, el('i', { class: 'dot', style: { background: cA } }), ' A')),
    el('div', { class: 'card' }, el('div', { class: 'k' }, `${B.name} 贏`), el('div', { class: 'v' }, `${winB} 里`), el('div', { class: 'sub' }, el('i', { class: 'dot', style: { background: cB } }), ' B')),
    el('div', { class: 'card' }, el('div', { class: 'k' }, '平手'), el('div', { class: 'v' }, `${tie} 里`), el('div', { class: 'sub' }, `共 ${R.length} 個有效單元`)),
    el('div', { class: 'card' }, el('div', { class: 'k' }, '全選區得票'), el('div', { class: 'v sm' }, `${n0(d.total.votes[a])} vs ${n0(d.total.votes[b])}`), el('div', { class: 'sub' }, `${pct(d.total.votes[a] / d.total.valid)} vs ${pct(d.total.votes[b] / d.total.valid)}`))));

  // 差距地圖
  const M = niceCeil(Math.max(0.005, ...R.map((r) => Math.abs(r.dp))));
  const byI = new Map(R.map((r) => [r.i, r]));
  const rowOf = (gk) => { const i = rows.get(gk); return i === undefined ? null : byI.get(i) || null; };
  root.append(sectionTitle('得票率差距地圖', `${A.name}（A）− ${B.name}（B），單位：百分點`));
  const mb = mapBlock(ctx, {
    label: 'A、B 得票率差距地圖',
    cls: (gk) => (rowOf(gk) ? 'data' : geo.noDataSet.has(gk) ? 'nodata' : 'ctx'),
    fill: (gk) => divColor(rowOf(gk).dp, M, cB, cA, T.neutral),
    tip: (gk) => { const r = rowOf(gk); return r ? `${gk.replace('|', ' ')}\nA ${pct(r.ra)}　B ${pct(r.rb)}\n差 ${pp(r.dp)} 百分點（${r.dv > 0 ? 'A' : r.dv < 0 ? 'B' : '平手'}）` : `${gk.replace('|', ' ')}\n非本選區／無資料`; },
    legend: legendDiv(M, `B 較強：${B.name}`, cB, `A 較強：${A.name}`, cA, T.neutral, (v) => (v * 100).toFixed(0) + ' pp', '差距'),
    panelFn: (gk) => { const i = rows.get(gk); return i === undefined ? el('p', null, '非本選區') : panelDistrictRow(d, V, i, a); },
  });
  root.append(mb.root);
  const selRow = (r) => { const gk = (geo.byUnit.get(`${r.town}|${r.name}`) || [])[0]; if (gk) mb.select(gk); };

  const th = el('div'); root.append(sectionTitle('逐里比較'), th);
  makeTable(th, [
    { key: 'town', label: '行政區', get: (r) => r.town }, { key: 'name', label: '村里', get: (r) => r.name, title: (r) => r.members.join('、') },
    { key: 'va', label: 'A 票', get: (r) => r.va, fmt: n0, num: true }, { key: 'vb', label: 'B 票', get: (r) => r.vb, fmt: n0, num: true },
    { key: 'dv', label: '差票數', get: (r) => r.dv, fmt: (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + n0(Math.abs(v)), num: true },
    { key: 'ra', label: 'A 率', get: (r) => r.ra, fmt: (v) => pct(v), num: true }, { key: 'rb', label: 'B 率', get: (r) => r.rb, fmt: (v) => pct(v), num: true },
    { key: 'dp', label: '差（百分點）', get: (r) => r.dp, fmt: (v) => pp(v), num: true },
    { key: 'w', label: '勝方', get: (r) => (r.dv > 0 ? 'A' : r.dv < 0 ? 'B' : '平'), fmt: (v, r) => (v === 'A' ? A.name : v === 'B' ? B.name : '平手') },
  ], R, { sortKey: 'dp', filterText: (r) => r.town + r.name + r.members.join(''), onRow: selRow });

  // ---- 同黨配票 ----
  root.append(sectionTitle('同黨配票', '同一政黨在本選區有 2 位以上候選人時才適用'));
  const pc = new Map(); d.cands.forEach((c, k) => { if (!pc.has(c.party)) pc.set(c.party, []); pc.get(c.party).push(k); });
  const multi = [...pc].filter(([, v]) => v.length >= 2);
  if (!multi.length) root.append(note('本選區沒有任何政黨提名 2 位以上候選人。'));
  else {
    if (!state.party2 || !pc.has(state.party2) || pc.get(state.party2).length < 2) state.party2 = (pc.get(A.party) || []).length >= 2 ? A.party : multi[0][0];
    const party = state.party2, js = pc.get(party), pcol = partyColor(party);
    if (state.sortJ == null || !js.includes(state.sortJ)) state.sortJ = js[0];
    const host = el('div');
    root.append(el('div', { class: 'controls' },
      el('label', null, '政黨　', el('select', { onchange: (e) => { state.party2 = e.target.value; state.sortJ = null; rerender(); } }, multi.map(([p, v]) => el('option', { value: p, selected: p === party }, `${p}（${v.length} 人）`)))),
      el('label', null, '依此人占比排序　', el('select', { onchange: (e) => { state.sortJ = +e.target.value; draw(); } }, js.map((k) => el('option', { value: k, selected: k === state.sortJ }, d.cands[k].name))))), host);
    const shade = (k) => mix(pcol, '#ffffff', js.length > 1 ? (k / (js.length - 1)) * 0.62 : 0);
    const P = [];
    V.town.forEach((t, i) => { const tot = js.reduce((s, k) => s + V.votes[i][k], 0); if (tot > 0) P.push({ i, tot, town: t, name: V.village[i] }); });
    let showAll = false;
    const draw = () => {
      clear(host);
      host.append(el('div', { class: 'legend' }, js.map((k, x) => el('span', { class: 'lg' }, el('i', { style: { background: shade(x) } }), d.cands[k].name))),
        el('p', { class: 'note' }, `長條 = 各候選人占「${party}」在該村里總得票的比例；共 ${P.length} 個村里（單元）有該黨票。`));
      const sj = state.sortJ;
      const sorted = [...P].sort((p, q) => V.votes[q.i][sj] / q.tot - V.votes[p.i][sj] / p.tot);
      const shown = showAll ? sorted : sorted.slice(0, 120);
      const list = el('div', { class: 'sbars' });
      for (const p of shown) {
        const bar = el('span', { class: 'sbar' });
        js.forEach((k, x) => { const v = V.votes[p.i][k]; if (v > 0) bar.append(el('i', { style: { width: (v / p.tot * 100) + '%', background: shade(x) }, title: `${d.cands[k].name}：${n0(v)} 票（${(v / p.tot * 100).toFixed(1)}%）` })); });
        list.append(el('div', { class: 'srow' }, el('span', { class: 'sl', title: V.members[p.i].join('、') }, `${p.town} ${p.name}`), bar, el('span', { class: 'sv' }, n0(p.tot))));
      }
      host.append(list);
      if (sorted.length > shown.length) host.append(el('button', { class: 'btn', type: 'button', onclick: () => { showAll = true; draw(); } }, `顯示全部（${sorted.length}）`));
      // 相關矩陣
      const ok = V.town.map((_, i) => i).filter((i) => V.valid[i] > 0);
      const sh = js.map((k) => ok.map((i) => V.votes[i][k] / V.valid[i]));
      const mt = el('table', { class: 'dt corr' }, el('thead', null, el('tr', null, el('th'), js.map((k) => el('th', { class: 'num' }, d.cands[k].name)))));
      const tb = el('tbody');
      js.forEach((k, x) => tb.append(el('tr', null, el('th', { scope: 'row' }, d.cands[k].name), js.map((k2, y) => {
        if (x === y) return el('td', { class: 'num dim' }, '—');
        const r = pearson(sh[x], sh[y]);
        const bg = r == null ? null : mix(theme().neutral, r >= 0 ? '#3b6ea8' : '#d9822b', Math.min(1, Math.abs(r)) * 0.85);
        return el('td', { class: 'num', style: bg ? { background: bg, color: Math.abs(r) > 0.55 ? '#fff' : null } : null }, r == null ? '—' : r.toFixed(2));
      }))));
      host.append(el('h3', null, '候選人村里得票占比相關係數（Pearson r）'), el('div', { class: 'tablewrap' }, el('table', { class: 'dt corr' }, mt.children[0], tb)),
        el('p', { class: 'note' }, `n = ${ok.length} 個村里（單元），變數為各候選人得票占該村里有效票之比例。r 為負（橘色）代表在村里間此消彼長，可能互相搶票；r 為正（藍色）代表支持區重疊、同升同降。相關不等於因果，僅供參考。`));
    };
    draw();
  }

  // ---- 各里第一名 ----
  root.append(sectionTitle('各里第一名', '色相 = 第一名候選人；明度 = 領先幅度（與第二名得票率差）'));
  const W = V.town.map((_, i) => {
    if (!(V.valid[i] > 0)) return null;
    let w = 0, s = -1; for (let k = 1; k < d.nc; k++) if (V.votes[i][k] > V.votes[i][w]) w = k;
    for (let k = 0; k < d.nc; k++) if (k !== w && V.votes[i][k] > s) s = V.votes[i][k];
    return { w, margin: d.nc > 1 ? (V.votes[i][w] - Math.max(0, s)) / V.valid[i] : 1 };
  });
  const wrow = (gk) => { const i = rows.get(gk); return i === undefined || !W[i] ? null : W[i]; };
  const lvl = (m) => (m < 0.02 ? 0 : m < 0.05 ? 1 : 2);
  const surf = T.surface.startsWith('#') ? T.surface : '#ffffff';
  const light = [0.58, 0.3, 0];
  const colOf = (w, m) => mix(catColor(w), surf, light[lvl(m)]);
  const cnt = new Map(); W.forEach((x) => { if (x) cnt.set(x.w, (cnt.get(x.w) || 0) + 1); });
  const lg = el('div', { class: 'legend' }, [...cnt].sort((x, y) => y[1] - x[1]).map(([w, n]) => el('span', { class: 'lg' }, el('i', { style: { background: catColor(w) } }), `${d.cands[w].name}（${n} 里）`)),
    el('span', { class: 'lg dim' }, '領先幅度：'), ['< 2 pp', '2–5 pp', '> 5 pp'].map((t, k) => el('span', { class: 'lg' }, el('i', { style: { background: mix('#808080', surf, light[k]) } }), t)),
    el('span', { class: 'lg' }, el('i', { class: 'hatch' }), '無資料'), el('span', { class: 'lg' }, el('i', { class: 'ctxsw' }), '選區外'));
  const mb2 = mapBlock(ctx, {
    label: '各里第一名地圖',
    cls: (gk) => (wrow(gk) ? 'data' : geo.noDataSet.has(gk) ? 'nodata' : 'ctx'),
    fill: (gk) => { const x = wrow(gk); return colOf(x.w, x.margin); },
    tip: (gk) => { const x = wrow(gk); return x ? `${gk.replace('|', ' ')}\n第一名：${d.cands[x.w].name}（${d.cands[x.w].party}）\n領先 ${(x.margin * 100).toFixed(2)} 百分點` : `${gk.replace('|', ' ')}\n非本選區／無資料`; },
    legend: lg,
    panelFn: (gk) => { const i = rows.get(gk); return i === undefined ? el('p', null, '非本選區') : panelDistrictRow(d, V, i, a); },
  });
  root.append(mb2.root);
}
