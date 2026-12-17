// 各分頁共用：地圖區塊、側欄、徽章、表格小工具
import { el, clear, n0, pct, partyColor, rankOf, theme } from './util.js';
import { createMap } from './map.js';
import { unmatchedCount, typeLabel, getRound, CURRENT } from './data.js';

export const INDIG_NOTE = '原住民選區：與一般選區範圍重疊，地圖以村里呈現該選區原住民選票';
export const badgeIndig = (d) => (d.indig ? el('div', { class: 'badge warn' }, INDIG_NOTE, d.type.includes('待確認') ? '（類型為推斷，待確認平地／山地）' : '') : document.createDocumentFragment());

export function sectionTitle(t, sub) { return el('h2', { class: 'sec' }, t, sub ? el('small', null, sub) : null); }
export function note(...t) { return el('p', { class: 'note' }, ...t); }

export function emptyPanel() { return el('p', { class: 'dim' }, '點選（或輕觸）地圖上的村里，於此顯示該村里所有候選人得票。'); }

/** 地圖 + 圖例 + 側欄。cfg: {cls, fill, tip, hl, legend, panelFn(gk)->Node, dataKeys} */
export function mapBlock(ctx, cfg) {
  const panel = el('aside', { class: 'panel', 'aria-live': 'polite' }, emptyPanel());
  const mcol = el('div', { class: 'mapcol' });
  const root = el('div', { class: 'mapgrid' }, mcol, panel);
  const nn = el('p', { class: 'note' }, `圖資 2021 年（taiwan-atlas）；`);
  const m = createMap(mcol, {
    geo: ctx.geo, cls: cfg.cls, fill: cfg.fill, tip: cfg.tip, hl: cfg.hl, dataKeys: cfg.dataKeys, label: cfg.label,
    onSelect: (gk) => { clear(panel); panel.append(cfg.panelFn(gk)); },
  });
  mcol.append(cfg.legend, nn);
  const um = getRound() === CURRENT ? 'data/unmatched.csv' : `data/history/${getRound()}/unmatched.csv`;
  unmatchedCount(ctx.cinfo.name).then((n) => { nn.textContent = `圖資 2021 年（taiwan-atlas），${n} 個村里無法對應，見 ${um}。`; });
  return { root, map: m, select: (gk) => { m.select(gk); clear(panel); panel.append(cfg.panelFn(gk)); } };
}

/** 單一村里（議員選區資料列 i）的所有候選人得票 */
export function panelDistrictRow(d, tbl, i, selJ) {
  const box = el('div');
  const nm = tbl.village[i];
  box.append(el('h3', null, `${tbl.town[i]} ${nm}`));
  if (tbl.members && tbl.members[i].length > 1) box.append(el('p', { class: 'dim' }, `合併單元，成員：${tbl.members[i].join('、')}`));
  const valid = tbl.valid[i], cast = tbl.cast[i], el_ = tbl.electors[i];
  box.append(el('p', { class: 'kv' }, `有效票 ${n0(valid)}　無效票 ${n0(tbl.invalid[i])}　投票數 ${n0(cast)}　投票率 ${el_ ? pct(cast / el_) : '—'}`));
  const order = d.cands.map((_, j) => j).sort((a, b) => tbl.votes[i][b] - tbl.votes[i][a]);
  const t = el('table', { class: 'dt mini' }, el('thead', null, el('tr', null, ['號', '姓名', '黨', '得票', '得票率'].map((h, k) => el('th', { class: k > 2 ? 'num' : null }, h)))));
  const tb = el('tbody');
  for (const j of order) {
    const c = d.cands[j];
    tb.append(el('tr', { class: j === selJ ? 'sel' : null }, el('td', null, c.no), el('td', null, c.name),
      el('td', null, el('i', { class: 'dot', style: { background: partyColor(c.party) }, title: c.party })),
      el('td', { class: 'num' }, n0(tbl.votes[i][j])), el('td', { class: 'num' }, valid ? pct(tbl.votes[i][j] / valid) : '—')));
  }
  t.append(tb);
  box.append(el('div', { class: 'tablewrap' }, t));
  return box;
}

export function candLabel(c) { return `${c.no} ${c.name}　${c.party}`; }
export function distLabel(dd) { return `${dd.id}（${typeLabel(dd.type)}，${dd.seats == null ? '席次未設定' : dd.seats + ' 席'}）`; }

/** 各候選人總得票排名（競賽排名） */
export function totalRanks(d) { return d.cands.map((_, j) => rankOf(d.total.votes, j)); }
export function themeNow() { return theme(); }
