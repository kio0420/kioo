// 分頁 D：選區整體
import { el, clear, n0, pct, partyColor, seqScale, mean, sd, median, div, outcomesOf, outcomeNote } from './util.js';
import { loadAllDistricts, geoRows, typeLabel } from './data.js';
import { makeTable } from './tables.js';
import { legendSeq } from './map.js';
import { mapBlock, panelDistrictRow, sectionTitle, note, badgeIndig } from './common.js';
import { rankedBars } from './charts.js';

export async function renderD(ctx, root) {
  const { cinfo, d, geo, T } = ctx;
  root.append(badgeIndig(d));
  root.append(el('p', { class: 'dim loading' }, '載入全縣資料…'));
  const dists = await loadAllDistricts(cinfo);
  if (ctx.stale()) return;
  clear(root); root.append(badgeIndig(d));

  // ---- 全縣選區表 ----
  root.append(sectionTitle(`${cinfo.name}　各選區概況`, '含原住民選區（已標示類型）；點選列可切換選區'));
  const drows = dists.map((x) => {
    const tv = [...x.total.votes].sort((a, b) => b - a), valid = x.total.valid, n = x.seats;
    return { id: x.id, type: x.type, seats: n, nc: x.nc, valid, turnout: div(x.total.cast, x.total.electors), inv: div(x.total.invalid, x.total.cast), top1: div(tv[0], valid), topN: n == null ? null : div(tv.slice(0, n).reduce((s, v) => s + v, 0), valid) };
  });
  const h = el('div'); root.append(h);
  makeTable(h, [
    { key: 'id', label: '選區', get: (r) => +r.id.replace(/\D/g, ''), fmt: (v, r) => r.id },
    { key: 'type', label: '類型', get: (r) => typeLabel(r.type) },
    { key: 'seats', label: '應選席次', get: (r) => r.seats, fmt: (v) => (v == null ? '未設定' : v), num: true },
    { key: 'nc', label: '候選人數', get: (r) => r.nc, num: true }, { key: 'valid', label: '有效票', get: (r) => r.valid, fmt: n0, num: true },
    { key: 'turnout', label: '投票率', get: (r) => r.turnout, fmt: (v) => pct(v), num: true }, { key: 'inv', label: '無效票率', get: (r) => r.inv, fmt: (v) => pct(v), num: true },
    { key: 'top1', label: '第一名得票占比', get: (r) => r.top1, fmt: (v) => pct(v), num: true },
    { key: 'topN', label: '前N名合計占比', get: (r) => r.topN, fmt: (v) => (v == null ? '未設定' : pct(v)), num: true },
  ], drows, { sortKey: 'id', sortDir: 1, rowCls: (r) => (r.id === d.id ? 'sel' : ''), onRow: (r) => ctx.setDistrict(r.id) });
  root.append(note('投票率 = 投票數 ÷ 選舉人數；無效票率 = 無效票 ÷ 投票數；前 N 名 = 該選區應選席次 N 的前 N 名得票合計占有效票比例。'));

  // ---- 當選線 ----
  root.append(sectionTitle(`${d.id}　候選人得票排名`));
  const order = d.cands.map((_, j) => j).sort((a, b) => d.total.votes[b] - d.total.votes[a]);
  const oc = outcomesOf(d);
  const items = order.map((j) => ({ outcome: oc ? oc[j] : null, name: `${d.cands[j].no} ${d.cands[j].name}`, party: d.cands[j].party, color: partyColor(d.cands[j].party), votes: d.total.votes[j], rate: d.total.votes[j] / d.total.valid, rank: 1 + d.total.votes.filter((v) => v > d.total.votes[j]).length }));
  if (d.seats == null) root.append(el('p', { class: 'badge warn' }, '應選席次未設定，請在 config/districts.csv 填寫後重新執行 build.py'));
  rankedBars(root, items, d.seats);
  if (d.seats != null) root.append(note(outcomeNote(d)));
  const ties = items.filter((x) => x.outcome === 'tie');
  if (ties.length) {
    root.append(el('p', { class: 'kv' }, `${ties.map((x) => x.name).join('、')} 同為 ${n0(ties[0].votes)} 票，並列在當選線上，依法以抽籤決定。`));
  } else if (d.seats != null && d.seats > 0 && d.seats < items.length) {
    // 依實際（或推估）結果找最後一名當選與落選頭：婦女保障名額可能讓兩者不在當選線兩側
    const won = items.filter((x) => x.outcome === 'elected'), lost = items.filter((x) => x.outcome !== 'elected');
    const last = won[won.length - 1] || items[d.seats - 1], head = lost[0] || items[d.seats];
    root.append(el('p', { class: 'kv' }, `最後一名當選：${last.name}（${n0(last.votes)} 票，${pct(last.rate)}）；落選頭：${head.name}（${n0(head.votes)} 票，${pct(head.rate)}）。差距 ${n0(last.votes - head.votes)} 票、${((last.rate - head.rate) * 100).toFixed(2)} 百分點。`));
  } else if (d.seats != null) root.append(note('應選席次不少於候選人數，全數當選。'));

  // ---- 投開票所 ----
  const S = d.stations;
  const st = S.town.map((t, i) => ({ i, town: t, village: S.village[i], st: S.st[i], el: S.electors[i], cast: S.cast[i], inv: S.invalid[i], turnout: div(S.cast[i], S.electors[i]), ir: div(S.invalid[i], S.cast[i]) }));
  const irs = st.filter((r) => r.ir != null).map((r) => r.ir);
  const m = irs.length ? mean(irs) : 0, s = irs.length ? sd(irs) : 0, med = irs.length ? median(irs) : 0;
  const mad = irs.length ? median(irs.map((x) => Math.abs(x - med))) : 0;
  const thr = m + 3 * s;
  for (const r of st) {
    r.z = r.ir != null && mad > 0 ? 0.6745 * (r.ir - med) / mad : null;
    const f1 = r.ir != null && r.ir > thr, f2 = r.z != null && r.z > 3.5;
    r.flag = f1 && f2 ? '兩者' : f1 ? '平均＋3 SD' : f2 ? '穩健 z' : '';
  }
  const flagged = st.filter((r) => r.flag).sort((a, b) => b.ir - a.ir);
  root.append(sectionTitle(`${d.id}　投開票所投票率與無效票率`, `${st.length} 個投開票所`));
  root.append(note(`異常判定規則（任一成立即標示）：(1) 無效票率 > 本選區各所平均 + 3 倍標準差（此處門檻 ${pct(thr)}，平均 ${pct(m)}，SD ${pct(s)}）；(2) 穩健 z = 0.6745 × (x − 中位數) ÷ MAD > 3.5（中位數 ${pct(med)}，MAD ${pct(mad, 3)}）。此為統計提示，並不代表舞弊。`));
  root.append(el('h3', null, `異常無效票率投開票所（${flagged.length}）`));
  if (!flagged.length) root.append(note('無投開票所符合上述規則。'));
  else { const fh = el('div'); root.append(fh); makeTable(fh, stCols(true), flagged, { sortKey: 'ir' }); }
  function stCols(withFlag) {
    return [{ key: 'town', label: '行政區', get: (r) => r.town }, { key: 'village', label: '村里', get: (r) => r.village }, { key: 'st', label: '所號', get: (r) => +r.st || 0, fmt: (v, r) => r.st, num: true },
      { key: 'el', label: '選舉人', get: (r) => r.el, fmt: n0, num: true }, { key: 'turnout', label: '投票率', get: (r) => r.turnout, fmt: (v) => pct(v), num: true },
      { key: 'inv', label: '無效票', get: (r) => r.inv, fmt: n0, num: true }, { key: 'ir', label: '無效票率', get: (r) => r.ir, fmt: (v) => pct(v), num: true },
      { key: 'z', label: '穩健 z', get: (r) => r.z, fmt: (v) => (v == null ? '—' : v.toFixed(1)), num: true },
      { key: 'flag', label: '標示', get: (r) => r.flag, fmt: (v) => v || '' }];
  }
  root.append(el('h3', null, '全部投開票所'));
  const sh = el('div'); root.append(sh);
  makeTable(sh, stCols(), st, { sortKey: 'ir', filterText: (r) => r.town + r.village + r.st, rowCls: (r) => (r.flag ? 'flag' : '') });

  // ---- 投票率地圖 ----
  root.append(sectionTitle('村里投票率地圖', '投票數 ÷ 選舉人數（地圖單元）'));
  const V = d.villages, rows = geoRows(geo, V);
  const tr = V.town.map((_, i) => div(V.cast[i], V.electors[i]));
  const sc = seqScale(tr.filter((v) => v != null), '#2f6f9f', T, 6);
  const rowOf = (gk) => { const i = rows.get(gk); return i === undefined || tr[i] == null ? null : i; };
  const mb = mapBlock(ctx, {
    label: '村里投票率地圖',
    cls: (gk) => (rowOf(gk) != null ? 'data' : geo.noDataSet.has(gk) ? 'nodata' : 'ctx'),
    fill: (gk) => sc.color(tr[rowOf(gk)]),
    tip: (gk) => { const i = rowOf(gk); return i != null ? `${gk.replace('|', ' ')}\n投票率 ${pct(tr[i])}（${n0(V.cast[i])} / ${n0(V.electors[i])}）` : `${gk.replace('|', ' ')}\n非本選區／無資料`; },
    legend: legendSeq(sc, '#2f6f9f', (v) => pct(v, 1), '投票率'),
    panelFn: (gk) => { const i = rows.get(gk); return i === undefined ? el('p', null, '非本選區') : panelDistrictRow(d, V, i, ctx.j); },
  });
  root.append(mb.root);
}
