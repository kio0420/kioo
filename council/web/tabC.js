// 分頁 C：政黨層級
import { el, clear, n0, pct, pp, num, partyColor, seqScale, divColor, niceCeil, complement, pearson, mean, div } from './util.js';
import { loadAllDistricts, loadCounty, geoRows, unitKeyOf, resolveUnit } from './data.js';
import { makeTable } from './tables.js';
import { legendSeq, legendDiv } from './map.js';
import { mapBlock, sectionTitle, note, badgeIndig, INDIG_NOTE } from './common.js';
import { scatter } from './charts.js';

export async function renderC(ctx, root) {
  const { cinfo, geo, T, state } = ctx;
  root.append(el('p', { class: 'dim loading' }, '載入全縣資料…'));
  const [dists, cj] = await Promise.all([loadAllDistricts(cinfo), loadCounty(cinfo.name)]);
  if (ctx.stale()) return;
  clear(root);
  const inc = !!state.incIndig;
  const used = dists.filter((d) => inc || !d.indig);
  const exc = dists.length - used.length;

  // 政黨清單（依全縣議員得票）
  const pv = new Map();
  for (const d of used) d.cands.forEach((c, j) => pv.set(c.party, (pv.get(c.party) || 0) + d.total.votes[j]));
  for (const c of cj.mayor.cands) if (!pv.has(c.party)) pv.set(c.party, 0);
  const parties = [...pv].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  if (!parties.includes(state.party)) state.party = parties.includes(ctx.cand.party) ? ctx.cand.party : parties[0];
  const party = state.party, color = partyColor(party);

  root.append(el('div', { class: 'controls' },
    el('label', null, '政黨　', el('select', { onchange: (e) => { state.party = e.target.value; ctx.rerender(); } }, parties.map((p) => el('option', { value: p, selected: p === party }, p)))),
    el('label', { class: 'chk' }, el('input', { type: 'checkbox', checked: inc, onchange: (e) => { state.incIndig = e.target.checked; ctx.rerender(); } }), '納入原住民選區')),
    inc ? el('div', { class: 'badge warn' }, `已納入原住民選區（${dists.filter((d) => d.indig).length} 個）。${INDIG_NOTE}。原住民與一般選區的投開票所重疊，村里層級加總為一般＋原住民選區票之和。`)
      : el('p', { class: 'dim' }, `目前僅含一般選區（${used.length} 個）；已排除 ${exc} 個原住民選區。勾選「納入原住民選區」可加入。`));

  // ---- 聚合（村里層級；以圖資單元碼為鍵）----
  const agg = new Map();
  const get = (map, k, t, nm, mem) => { let o = map.get(k); if (!o) map.set(k, (o = { key: k, town: t, name: nm, members: mem || [], valid: 0, by: new Map(), cp: new Set() })); return o; };
  for (const d of used) {
    const V = d.villages;
    V.town.forEach((t, i) => {
      const k = unitKeyOf(geo, V, i), o = get(agg, k, t, k.split('|')[1], V.members[i]);
      o.valid += V.valid[i];
      d.cands.forEach((c) => o.cp.add(c.party));
      d.cands.forEach((c, j) => o.by.set(c.party, (o.by.get(c.party) || 0) + V.votes[i][j]));
    });
  }
  const mayor = new Map(), mc = cj.mayor.cands, MV = cj.mayor.villages;
  MV.town.forEach((t, i) => { const k = unitKeyOf(geo, MV, i), o = get(mayor, k, t, k.split('|')[1], MV.members[i]); o.valid += MV.valid[i]; mc.forEach((c, j) => o.by.set(c.party, (o.by.get(c.party) || 0) + MV.votes[i][j])); });
  const ref = new Map(), RV = cj.referendum ? cj.referendum.villages : null; // 歷屆資料沒有公投
  if (RV) RV.town.forEach((t, i) => { const k = unitKeyOf(geo, RV, i), o = get(ref, k, t, k.split('|')[1], RV.members[i]); o.valid += RV.valid[i]; o.agree = (o.agree || 0) + RV.agree[i]; o.dis = (o.dis || 0) + RV.disagree[i]; });

  // ---- 選區層級 ----
  root.append(sectionTitle('選區層級', `${party} 占各選區議員有效票`));
  const drows = used.map((d) => { let v = 0, n = 0; d.cands.forEach((c, j) => { if (c.party === party) { v += d.total.votes[j]; n++; } }); return { id: d.id, type: d.type, n, v, valid: d.total.valid, r: div(v, d.total.valid) }; });
  const th1 = el('div'); root.append(th1);
  const tv = drows.reduce((s, r) => s + r.v, 0), tvalid = drows.reduce((s, r) => s + r.valid, 0);
  makeTable(th1, [
    { key: 'id', label: '選區', get: (r) => r.id, sort: 1 }, { key: 'type', label: '類型', get: (r) => (r.type.startsWith('原住民') ? '原住民' : r.type) },
    { key: 'n', label: '該黨候選人數', get: (r) => r.n, num: true }, { key: 'v', label: '該黨得票', get: (r) => r.v, fmt: n0, num: true },
    { key: 'valid', label: '有效票', get: (r) => r.valid, fmt: n0, num: true }, { key: 'r', label: '得票率', get: (r) => r.r, fmt: (v) => pct(v), num: true }], drows, { sortKey: 'r' });
  root.append(note(`合計（所列選區）：${n0(tv)} / ${n0(tvalid)} = ${pct(div(tv, tvalid))}`));

  // ---- 行政區層級 ----
  root.append(sectionTitle('行政區層級'));
  const trow = new Map();
  for (const d of used) { const T_ = d.towns; T_.town.forEach((t, i) => { let o = trow.get(t); if (!o) trow.set(t, (o = { town: t, v: 0, valid: 0 })); o.valid += T_.valid[i]; d.cands.forEach((c, j) => { if (c.party === party) o.v += T_.votes[i][j]; }); }); }
  const tr_ = [...trow.values()].map((o) => ({ ...o, r: div(o.v, o.valid) }));
  const th2 = el('div'); root.append(th2);
  makeTable(th2, [{ key: 'town', label: '行政區', get: (r) => r.town }, { key: 'v', label: '該黨得票', get: (r) => r.v, fmt: n0, num: true }, { key: 'valid', label: '有效票', get: (r) => r.valid, fmt: n0, num: true }, { key: 'r', label: '得票率', get: (r) => r.r, fmt: (v) => pct(v), num: true }], tr_, { sortKey: 'r', filterText: (r) => r.town });

  // ---- 村里層級 ----
  root.append(sectionTitle('村里層級', `${party} 議員得票率（${used.length} 個選區加總）`));
  const vrows = [...agg.values()].filter((o) => o.valid > 0 && o.cp.has(party)).map((o) => ({ ...o, v: o.by.get(party) || 0, r: (o.by.get(party) || 0) / o.valid }));
  const vby = new Map(vrows.map((r) => [r.key, r]));
  if (!vrows.length) { root.append(note(`${party} 在所選選區沒有任何候選人，無村里資料可顯示。`)); return; }
  root.append(note('僅顯示該黨在所屬選區有提名候選人的村里；其餘村里以斜線表示（該黨在該選區無候選人，並非 0 票）。'));
  const scale = seqScale(vrows.map((r) => r.r), color, T, 6);
  const rowOf = (gk) => vby.get(geo.unit(gk)) || null;
  const mayorOf = (key) => { const o = mayor.get(key); return o && o.valid > 0 ? o : null; };
  const panelFn = (gk) => {
    const key = geo.unit(gk), o = agg.get(key), box = el('div');
    box.append(el('h3', null, key.replace('|', ' ')));
    if (!o) { box.append(el('p', { class: 'dim' }, '無議員選舉資料（或不在所選選區範圍內）')); return box; }
    if (o.members.length > 1) box.append(el('p', { class: 'dim' }, `合併單元，成員：${o.members.join('、')}`));
    const sec = (title, valid, entries) => {
      const t = el('table', { class: 'dt mini' }, el('thead', null, el('tr', null, el('th', null, title), el('th', { class: 'num' }, '得票'), el('th', { class: 'num' }, '率'))));
      const tb = el('tbody');
      for (const [nm, v, col] of entries) tb.append(el('tr', { class: nm === party ? 'sel' : null }, el('td', null, col ? el('i', { class: 'dot', style: { background: col } }) : null, ' ' + nm), el('td', { class: 'num' }, n0(v)), el('td', { class: 'num' }, valid ? pct(v / valid) : '—')));
      t.append(tb); return el('div', { class: 'tablewrap' }, t);
    };
    box.append(el('p', { class: 'kv' }, `議員有效票 ${n0(o.valid)}`), sec('議員（依政黨）', o.valid, [...o.by].sort((a, b) => b[1] - a[1]).map(([p, v]) => [p, v, partyColor(p)])));
    const m = mayorOf(key);
    if (m) box.append(el('p', { class: 'kv' }, `縣市長有效票 ${n0(m.valid)}`), sec('縣市長（依政黨）', m.valid, [...m.by].sort((a, b) => b[1] - a[1]).map(([p, v]) => [p, v, partyColor(p)])));
    const r = ref.get(key);
    if (r && r.valid > 0) box.append(el('p', { class: 'kv' }, `公投第22案：同意 ${n0(r.agree)}（${pct(r.agree / r.valid)}），不同意 ${n0(r.dis)}；有效票 ${n0(r.valid)}`));
    return box;
  };
  const mb = mapBlock(ctx, {
    label: `${party} 村里得票率地圖`,
    cls: (gk) => (rowOf(gk) ? 'data' : geo.noDataSet.has(gk) || agg.has(geo.unit(gk)) ? 'nodata' : 'ctx'),
    fill: (gk) => scale.color(rowOf(gk).r),
    tip: (gk) => { const r = rowOf(gk); return r ? `${gk.replace('|', ' ')}\n${party}：${n0(r.v)} / ${n0(r.valid)} = ${pct(r.r)}` : `${gk.replace('|', ' ')}\n${agg.has(geo.unit(gk)) ? '該黨在此選區無候選人' : '無資料'}`; },
    legend: legendSeq(scale, color, (v) => pct(v, 1), `${party} 得票率`), panelFn,
  });
  root.append(mb.root);
  const selRow = (r) => { const gk = (geo.byUnit.get(r.key) || [])[0]; if (gk) mb.select(gk); };
  const th3 = el('div'); root.append(th3);
  makeTable(th3, [{ key: 'town', label: '行政區', get: (r) => r.town }, { key: 'name', label: '村里', get: (r) => r.name, title: (r) => r.members.join('、') },
    { key: 'v', label: '該黨得票', get: (r) => r.v, fmt: n0, num: true }, { key: 'valid', label: '有效票', get: (r) => r.valid, fmt: n0, num: true }, { key: 'r', label: '得票率', get: (r) => r.r, fmt: (v) => pct(v), num: true }],
  vrows, { sortKey: 'r', filterText: (r) => r.town + r.name, onRow: selRow });

  // ---- 跨層級 ----
  root.append(sectionTitle('跨層級：議員得票率 − 縣市長得票率', `${party}，單位：百分點`));
  const hasMayor = mc.some((c) => c.party === party);
  if (!hasMayor) root.append(note(`${party} 在本縣市沒有縣市長候選人，無法進行議員／縣市長跨層級比較。`));
  else {
    root.append(note(inc ? '已納入原住民選區議員票；縣市長含全部選民。' : '注意：此處議員票僅含一般選區有效票，不含原住民選民在原住民選區的議員選票，而縣市長有效票含全部選民；原住民人口多的村里，比較結果會有偏差。勾選「納入原住民選區」可加入。'));
    const dr = [];
    for (const r of vrows) { const m = mayorOf(r.key); if (!m) continue; const mp = (m.by.get(party) || 0) / m.valid; dr.push({ ...r, mp, df: r.r - mp }); }
    const M = niceCeil(Math.max(0.005, ...dr.map((r) => Math.abs(r.df))));
    const top = [...dr].sort((a, b) => Math.abs(b.df) - Math.abs(a.df)).slice(0, 10);
    const dby = new Map(dr.map((r) => [r.key, r])), topSet = new Set(top.map((r) => r.key));
    const negC = complement(color);
    const hl = new Set(); for (const r of top) for (const gk of geo.byUnit.get(r.key) || []) hl.add(gk);
    const dof = (gk) => dby.get(geo.unit(gk)) || null;
    const mb2 = mapBlock(ctx, {
      label: '議員與縣市長得票率差距地圖', hl,
      cls: (gk) => (dof(gk) ? 'data' : geo.noDataSet.has(gk) ? 'nodata' : 'ctx'),
      fill: (gk) => divColor(dof(gk).df, M, negC, color, T.neutral),
      tip: (gk) => { const r = dof(gk); return r ? `${gk.replace('|', ' ')}\n議員 ${pct(r.r)}　縣市長 ${pct(r.mp)}\n差 ${pp(r.df)} 百分點${topSet.has(r.key) ? '（前 10 大）' : ''}` : `${gk.replace('|', ' ')}\n無資料`; },
      legend: legendDiv(M, '議員低於縣市長', negC, '議員高於縣市長', color, T.neutral, (v) => (v * 100).toFixed(0) + ' pp', '差距'),
      panelFn,
    });
    root.append(mb2.root, el('p', { class: 'note' }, '地圖上粗外框為 |差距| 最大的前 10 個村里。n = ' + dr.length + ' 個村里。'));
    const cols = [{ key: 'town', label: '行政區', get: (r) => r.town }, { key: 'name', label: '村里', get: (r) => r.name, title: (r) => r.members.join('、') },
      { key: 'r', label: '議員率', get: (r) => r.r, fmt: (v) => pct(v), num: true }, { key: 'mp', label: '縣市長率', get: (r) => r.mp, fmt: (v) => pct(v), num: true },
      { key: 'df', label: '差（百分點）', get: (r) => r.df, fmt: (v) => pp(v), num: true }, { key: 'ab', label: '|差|', get: (r) => Math.abs(r.df), fmt: (v) => (v * 100).toFixed(2), num: true }];
    const selR = (r) => { const gk = (geo.byUnit.get(r.key) || [])[0]; if (gk) mb2.select(gk); };
    root.append(el('h3', null, '|差距| 最大的 10 個村里'));
    const t10 = el('div'); root.append(t10); makeTable(t10, cols, top, { sortKey: 'ab', onRow: selR });
    root.append(el('h3', null, '全部村里'));
    const tall = el('div'); root.append(tall); makeTable(tall, cols, dr, { sortKey: 'ab', filterText: (r) => r.town + r.name, onRow: selR });
  }

  // ---- 散佈圖 ----
  if (!RV) return;
  root.append(sectionTitle('公投同意率 vs 政黨議員得票率', '全國性公民投票第22案；每點為一個村里（單元）'));
  const pts = [];
  for (const r of vrows) { const o = ref.get(r.key); if (!o || !(o.valid > 0)) continue; pts.push({ i: pts.length, x: o.agree / o.valid, y: r.r, label: r.key.replace('|', ' ') }); }
  if (pts.length < 3) root.append(note('可配對的村里不足，無法繪製散佈圖。'));
  else {
    const r = pearson(pts.map((p) => p.x), pts.map((p) => p.y));
    const mx = mean(pts.map((p) => p.x)), my = mean(pts.map((p) => p.y));
    let sxy = 0, sxx = 0; for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; }
    const b = sxx ? sxy / sxx : 0, a = my - b * mx;
    root.append(el('p', { class: 'kv' }, `Pearson r = ${r == null ? '—' : r.toFixed(3)}　n = ${pts.length} 個村里`));
    scatter(root, pts, { xl: '公投同意率', yl: `${party} 議員得票率`, color, label: '公投同意率與政黨議員得票率散佈圖', fit: r == null ? null : { a, b } });
    root.append(note('同意率 = 同意票 ÷ 有效票；議員得票率 = 該黨議員得票 ÷ 村里議員有效票。虛線為最小平方法趨勢線。村里層級相關為生態相關，不能直接推論個人投票行為。'));
  }
}
