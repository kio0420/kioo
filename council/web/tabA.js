// 分頁 A：候選人個人
import { el, n0, pct, partyColor, seqScale, rankOf, div, outcomesOf, outcomeNote, OUTCOME_ZH } from './util.js';
import { geoRows } from './data.js';
import { makeTable } from './tables.js';
import { legendSeq } from './map.js';
import { mapBlock, panelDistrictRow, sectionTitle, note, badgeIndig, totalRanks } from './common.js';

export function renderA(ctx, root) {
  const { d, j, geo } = ctx, c = d.cands[j], color = partyColor(c.party), T = ctx.T;
  const V = d.villages, S = d.stations;
  const tv = d.total.votes[j], rate = div(tv, d.total.valid), rk = totalRanks(d)[j];
  const outcome = d.seats == null ? null : outcomesOf(d)[j];

  root.append(badgeIndig(d));
  const sum = el('div', { class: 'cards' });
  const card = (k, v, extra) => el('div', { class: 'card' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v), extra || null);
  sum.append(card('候選人', `${c.no} 號 ${c.name}`, el('div', { class: 'sub' }, el('i', { class: 'dot', style: { background: color } }), ' ', c.party)),
    card('全選區得票', n0(tv)), card('得票率（占選區有效票）', pct(rate)),
    card('名次', `第 ${rk} 名 / ${d.nc} 人`),
    card(d.official ? '結果' : '結果（推估）', d.seats == null ? '席次未設定' : el('span', { class: 'badge ' + (outcome === 'elected' ? 'ok' : outcome === 'tie' ? 'warn' : 'no') }, OUTCOME_ZH[outcome]),
      d.seats == null ? el('div', { class: 'sub' }, '請於 config/districts.csv 設定') : el('div', { class: 'sub' }, `應選 ${d.seats} 席；${outcomeNote(d)}`)));
  root.append(sum);

  // ---- 逐里 / 逐所 資料 ----
  const vrows = V.town.map((t, i) => {
    const valid = V.valid[i], v = V.votes[i][j];
    return { i, town: t, name: V.village[i], members: V.members[i], votes: v, valid, rate: valid > 0 ? v / valid : null, rank: valid > 0 ? rankOf(V.votes[i], j) : null };
  });
  const srows = S.town.map((t, i) => {
    const valid = S.valid[i], v = S.votes[i][j];
    return { i, town: t, name: S.village[i], st: S.st[i], votes: v, valid, rate: valid > 0 ? v / valid : null, rank: valid > 0 ? rankOf(S.votes[i], j) : null };
  });

  // ---- 地圖 ----
  root.append(sectionTitle('村里地圖', `${c.name} 得票率`));
  const rows = geoRows(geo, V);
  const valid = vrows.filter((r) => r.rate != null);
  const scale = seqScale(valid.map((r) => r.rate), color, T, 6);
  const rowOf = (gk) => { const i = rows.get(gk); return i === undefined || V.valid[i] <= 0 ? null : vrows[i]; };
  const mb = mapBlock(ctx, {
    label: `${c.name} 逐里得票率地圖`,
    cls: (gk) => (rowOf(gk) ? 'data' : geo.noDataSet.has(gk) ? 'nodata' : 'ctx'),
    fill: (gk) => scale.color(rowOf(gk).rate),
    tip: (gk) => { const r = rowOf(gk); const nm = gk.replace('|', ' '); return r ? `${nm}${r.members.length > 1 ? '（合併單元）' : ''}\n${c.name}：${n0(r.votes)} 票，${pct(r.rate)}，里內第 ${r.rank} 名` : `${nm}\n${rows.has(gk) ? '無有效票' : geo.noDataSet.has(gk) ? '無資料' : '非本選區'}`; },
    legend: legendSeq(scale, color, (v) => pct(v, 1), '得票率'),
    panelFn: (gk) => { const i = rows.get(gk); return i === undefined ? el('p', null, '非本選區') : panelDistrictRow(d, V, i, j); },
  });
  root.append(mb.root);
  const selRow = (r) => { const gk = (geo.byUnit.get(`${r.town}|${r.name}`) || [])[0]; if (gk) { mb.select(gk); mb.root.scrollIntoView({ block: 'nearest' }); } };

  // ---- 強弱區 ----
  root.append(sectionTitle('強區／弱區', '以村里（地圖單元）計，僅含有有效票者'));
  const grid = el('div', { class: 'grid2' });
  const byRate = [...valid].sort((a, b) => b.rate - a.rate);
  const byRank = [...valid].sort((a, b) => a.rank - b.rank || b.rate - a.rate);
  const list = (title, arr) => {
    const t = el('table', { class: 'dt mini' }, el('thead', null, el('tr', null, ['#', '行政區 村里', '得票率', '里內排名'].map((h, k) => el('th', { class: k > 1 ? 'num' : null }, h)))));
    const tb = el('tbody');
    arr.forEach((r, k) => tb.append(el('tr', { class: 'click', onclick: () => selRow(r), title: r.members.join('、') },
      el('td', null, k + 1), el('td', null, `${r.town} ${r.name}`), el('td', { class: 'num' }, pct(r.rate)), el('td', { class: 'num' }, r.rank))));
    t.append(tb);
    return el('div', null, el('h3', null, title), el('div', { class: 'tablewrap' }, t));
  };
  grid.append(list('得票率最高 10 里', byRate.slice(0, 10)), list('得票率最低 10 里', byRate.slice(-10).reverse()),
    list('里內排名最佳 10 里（同名次以得票率高者優先）', byRank.slice(0, 10)), list('里內排名最差 10 里（同名次以得票率低者優先）', [...byRank].reverse().slice(0, 10)));
  root.append(grid);

  // ---- 表格 ----
  const cols = (kind) => [
    { key: 'town', label: '行政區', get: (r) => r.town },
    { key: 'name', label: kind === 'v' ? '村里（單元）' : '村里', get: (r) => r.name, title: (r) => (r.members && r.members.length > 1 ? '合併單元成員：' + r.members.join('、') : null) },
    ...(kind === 's' ? [{ key: 'st', label: '所號', get: (r) => +r.st || 0, fmt: (v, r) => r.st, num: true }] : []),
    { key: 'votes', label: '得票', get: (r) => r.votes, fmt: n0, num: true },
    { key: 'valid', label: '有效票', get: (r) => r.valid, fmt: n0, num: true },
    { key: 'rate', label: '得票率', get: (r) => r.rate, fmt: (v) => pct(v), num: true },
    { key: 'rank', label: kind === 'v' ? '里內排名' : '所內排名', get: (r) => r.rank, fmt: (v) => (v == null ? '—' : v), num: true },
  ];
  root.append(sectionTitle('逐里得票', `${vrows.length} 個地圖單元（合併投開票所的村里併為一列）`));
  const vh = el('div'); root.append(vh);
  makeTable(vh, cols('v'), vrows, { sortKey: 'rate', filterText: (r) => r.town + r.name + r.members.join(''), onRow: selRow });
  root.append(sectionTitle('逐所得票', `${srows.length} 個投開票所`));
  const sh = el('div'); root.append(sh);
  makeTable(sh, cols('s'), srows, { sortKey: 'rate', filterText: (r) => r.town + r.name + r.st });
  root.append(note('里內排名：該候選人在本選區所有候選人中，於該村里（單元）或投開票所的得票名次；同票同名次。'));
}
