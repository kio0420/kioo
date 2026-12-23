import { nameOf } from '../../games/hoi4/world';
import type { Issue, Rule } from '../types';

// Map rules look only at states the project changed: the base game is assumed consistent.

const patched = (c: Parameters<Rule>[0]) => Object.keys(c.p.states).map(Number).filter((id) => c.world.states[id] && Object.keys(c.p.states[id]!).length > 1);
const label = (c: Parameters<Rule>[0], id: number) => `${nameOf(c.p, c.base, c.world.states[id]!.name)}（州 ${id}）`;
const T = (id: number, field?: string) => ({ kind: 'state' as const, id, field });

/** MAP-001 省份不屬於任何州，或屬於兩個以上的州 */
export const MAP001: Rule = (c) => {
  if (!c.base) return [];
  const touched = new Set<number>();
  for (const id of patched(c)) {
    if (!c.p.states[id]!.provinces) continue;
    for (const pr of c.world.states[id]!.provinces) touched.add(pr);
    for (const pr of c.base.states[id]?.provinces ?? []) touched.add(pr);
  }
  if (!touched.size) return [];
  const count = new Map<number, number[]>();
  for (const s of Object.values(c.world.states)) for (const pr of s.provinces) if (touched.has(pr)) (count.get(pr) ?? count.set(pr, []).get(pr)!).push(s.id);
  const out: Issue[] = [];
  for (const pr of touched) {
    if (c.base.provinces[pr]?.type !== 'land') continue;
    const in_ = count.get(pr) ?? [];
    if (in_.length === 0) out.push({ code: 'MAP-001', level: 'error', message: `省份 ${pr} 不屬於任何州`, target: { kind: 'province', id: pr } });
    else if (in_.length > 1) out.push({ code: 'MAP-001', level: 'error', message: `省份 ${pr} 同時屬於州 ${in_.join('、')}`, target: T(in_[0]!) });
  }
  return out;
};

/** MAP-002 同一州的省份分屬不同戰略區 */
export const MAP002: Rule = (c) => {
  if (!c.base) return [];
  const out: Issue[] = [];
  for (const id of patched(c)) {
    if (!c.p.states[id]!.provinces) continue;
    const regions = new Set(c.world.states[id]!.provinces.map((pr) => c.base!.provinceRegion[pr]).filter((r) => r !== undefined));
    if (regions.size > 1) out.push({ code: 'MAP-002', level: 'error', message: `${label(c, id)} 的省份分屬 ${regions.size} 個戰略區，遊戲會出錯`, target: T(id, 'provinces') });
  }
  return out;
};

/** MAP-003 州裡沒有省份 */
export const MAP003: Rule = (c) => patched(c).filter((id) => c.world.states[id]!.provinces.length === 0)
  .map((id) => ({ code: 'MAP-003', level: 'error', message: `州 ${id} 裡沒有任何省份`, target: T(id, 'provinces') }));

/** MAP-005 州的省份不相連（飛地） */
export const MAP005: Rule = (c) => {
  if (!c.base) return [];
  const out: Issue[] = [];
  for (const id of patched(c)) {
    if (!c.p.states[id]!.provinces) continue;
    const ps = c.world.states[id]!.provinces;
    if (ps.length < 2) continue;
    const set = new Set(ps);
    const seen = new Set([ps[0]!]);
    const q = [ps[0]!];
    while (q.length) for (const nb of c.base.adjacency[q.pop()!] ?? []) if (set.has(nb) && !seen.has(nb)) { seen.add(nb); q.push(nb); }
    if (seen.size < set.size) out.push({ code: 'MAP-005', level: 'warning', message: `${label(c, id)} 的省份沒有連在一起（有飛地）。遊戲允許，但多半是誤操作`, target: T(id, 'provinces') });
  }
  return out;
};

/** MAP-006 勝利點設在不屬於該州的省份 */
export const MAP006: Rule = (c) => {
  const out: Issue[] = [];
  for (const id of patched(c)) {
    const s = c.world.states[id]!;
    for (const [pr] of s.victoryPoints) if (!s.provinces.includes(pr)) out.push({ code: 'MAP-006', level: 'error', message: `${label(c, id)} 的勝利點設在省份 ${pr}，但那個省份不在這個州`, target: T(id, 'victoryPoints') });
  }
  return out;
};

/** MAP-007 州沒有擁有者 */
export const MAP007: Rule = (c) => patched(c).filter((id) => !c.world.states[id]!.owner && !c.world.states[id]!.impassable)
  .map((id) => ({ code: 'MAP-007', level: 'error', message: `${label(c, id)} 沒有擁有者`, target: T(id, 'owner') }));

/** MAP-008 建築超過上限（只算基本上限，不含科技與加成，所以只是警告） */
export const MAP008: Rule = (c) => {
  if (!c.base) return [];
  const out: Issue[] = [];
  for (const id of patched(c)) {
    const s = c.world.states[id]!;
    const slots = c.base.stateCategories[s.category]?.slots;
    let shared = 0;
    for (const [b, v] of Object.entries(s.buildings)) {
      const d = c.base.buildings[b];
      if (!d) continue;
      if (d.sharesSlots) shared += v;
      else if (d.maxLevel && v > d.maxLevel) out.push({ code: 'MAP-008', level: 'warning', message: `${label(c, id)} 的 ${b} 是 ${v}，超過上限 ${d.maxLevel}`, target: T(id, 'buildings') });
    }
    if (slots !== undefined && shared > slots) out.push({ code: 'MAP-008', level: 'warning', message: `${label(c, id)} 的工廠和船塢共 ${shared} 座，超過「${s.category}」州的 ${slots} 格建築位（未計科技加成）`, target: T(id, 'buildings') });
  }
  return out;
};

/** MAP-009 州缺名稱的本地化 */
export const MAP009: Rule = (c) => {
  const out: Issue[] = [];
  for (const id of patched(c)) {
    const k = c.p.states[id]!.name;
    if (k && !c.p.strings[k]?.en && !c.p.strings[k]?.['zh-Hant']) out.push({ code: 'MAP-009', level: 'error', message: `州 ${id} 改了名稱，但名稱是空白的`, target: T(id, 'name') });
  }
  return out;
};
