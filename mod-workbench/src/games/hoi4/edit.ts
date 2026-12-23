import { statePatch } from '../../model/project';
import type { Project, Tag } from '../../model/types';
import type { BaseIndex } from './base';
import { buildWorld } from './world';

// Map editing operations. Each one changes the project in place and returns a message when it
// refuses (the UI shows it); a refused operation leaves the project unchanged.

const eff = (p: Project, base: BaseIndex | null, id: number) => buildWorld(p, base).states[id];

/** Drop patch fields that equal the base again, so the project stays a pure diff. */
export function tidyState(p: Project, base: BaseIndex | null, id: number): void {
  const sp = p.states[id];
  const b = base?.states[id];
  if (!sp || !b) return;
  const same = (a: unknown, c: unknown) => JSON.stringify(a) === JSON.stringify(c);
  if (sp.owner !== undefined && sp.owner === (b.owner ?? '')) delete sp.owner;
  if (sp.cores && same([...sp.cores].sort(), [...b.cores].sort())) delete sp.cores;
  if (sp.claims && same([...sp.claims].sort(), [...b.claims].sort())) delete sp.claims;
  if (sp.provinces && same([...sp.provinces].sort((x, y) => x - y), [...b.provinces].sort((x, y) => x - y))) delete sp.provinces;
  if (sp.manpower !== undefined && sp.manpower === b.manpower) delete sp.manpower;
  if (sp.category !== undefined && sp.category === b.category) delete sp.category;
  if (sp.victoryPoints && same(sp.victoryPoints, b.victoryPoints)) delete sp.victoryPoints;
  if (sp.buildings && same(sp.buildings, b.buildings)) delete sp.buildings;
  if (sp.provinceBuildings && same(sp.provinceBuildings, b.provinceBuildings)) delete sp.provinceBuildings;
  if (sp.resources && same(sp.resources, b.resources)) delete sp.resources;
  if (sp.localSupplies !== undefined && sp.localSupplies === b.localSupplies) delete sp.localSupplies;
  if (Object.keys(sp).length <= 1) delete p.states[id];
}

export function setOwner(p: Project, base: BaseIndex | null, id: number, tag: Tag, addCore: boolean): string | null {
  const s = eff(p, base, id);
  if (!s) return `州 ${id} 不存在`;
  if (s.impassable) return '這是無法通行的州，不能交給國家';
  const sp = statePatch(p, id);
  sp.owner = tag;
  if (addCore && !s.cores.includes(tag)) sp.cores = [...s.cores, tag];
  tidyState(p, base, id);
  return null;
}

export function toggleCore(p: Project, base: BaseIndex | null, id: number, tag: Tag): string | null {
  const s = eff(p, base, id);
  if (!s) return `州 ${id} 不存在`;
  const sp = statePatch(p, id);
  sp.cores = s.cores.includes(tag) ? s.cores.filter((t) => t !== tag) : [...s.cores, tag];
  tidyState(p, base, id);
  return null;
}

export function toggleClaim(p: Project, base: BaseIndex | null, id: number, tag: Tag): string | null {
  const s = eff(p, base, id);
  if (!s) return `州 ${id} 不存在`;
  const sp = statePatch(p, id);
  sp.claims = s.claims.includes(tag) ? s.claims.filter((t) => t !== tag) : [...s.claims, tag];
  tidyState(p, base, id);
  return null;
}

/** Move a province to an adjacent state. Refused across strategic regions (MAP-002) and when it would empty a state. */
export function moveProvince(p: Project, base: BaseIndex | null, province: number, to: number): string | null {
  if (!base) return '要先讀取原版遊戲資料';
  const w = buildWorld(p, base);
  const from = w.provinceState[province];
  if (from === undefined) return `省份 ${province} 不屬於任何州`;
  if (from === to) return null;
  const a = w.states[from]!, b = w.states[to];
  if (!b) return `州 ${to} 不存在`;
  if (base.provinces[province]?.type !== 'land') return '只能搬移陸地省份';
  if (!b.provinces.some((pr) => base.adjacency[pr]?.includes(province))) return `省份 ${province} 和州 ${to} 不相鄰`;
  const r1 = base.provinceRegion[province], r2 = base.provinceRegion[b.provinces[0]!];
  if (r1 !== undefined && r2 !== undefined && r1 !== r2) return `不能搬：省份 ${province} 在戰略區 ${r1}，州 ${to} 在戰略區 ${r2}。同一州的省份必須在同一戰略區（MAP-002）`;
  if (a.provinces.length === 1) return `州 ${from} 只剩這個省份，搬走會變成空州`;
  const pa = statePatch(p, from), pb = statePatch(p, to);
  pa.provinces = a.provinces.filter((x) => x !== province);
  pb.provinces = [...b.provinces, province];
  // victory points and province buildings move with the province
  const vp = a.victoryPoints.find(([pr]) => pr === province);
  if (vp) { pa.victoryPoints = a.victoryPoints.filter(([pr]) => pr !== province); pb.victoryPoints = [...b.victoryPoints, vp]; }
  if (a.provinceBuildings[province]) {
    const { [province]: moved, ...rest } = a.provinceBuildings;
    pa.provinceBuildings = rest;
    pb.provinceBuildings = { ...b.provinceBuildings, [province]: moved! };
  }
  tidyState(p, base, from); tidyState(p, base, to);
  return null;
}

export function setVictoryPoint(p: Project, base: BaseIndex | null, province: number, value: number): string | null {
  const w = buildWorld(p, base);
  const id = w.provinceState[province];
  if (id === undefined) return `省份 ${province} 不屬於任何州`;
  const s = w.states[id]!;
  const rest = s.victoryPoints.filter(([pr]) => pr !== province);
  statePatch(p, id).victoryPoints = value > 0 ? [...rest, [province, Math.round(value)]] : rest;
  tidyState(p, base, id);
  return null;
}

export function setCapital(p: Project, base: BaseIndex | null, tag: Tag, stateId: number): string | null {
  const c = p.countries[tag];
  if (!c) return '原版國家的首都要在國家編輯器裡改（之後的版本才支援）';
  const s = eff(p, base, stateId);
  if (!s) return `州 ${stateId} 不存在`;
  if (s.owner !== tag) return `州 ${stateId} 不屬於 ${tag}，先把它交給 ${tag} 再設首都`;
  c.capitalState = stateId;
  return null;
}

/** Give every state of one country to another (batch tool). */
export function transferAll(p: Project, base: BaseIndex | null, from: Tag, to: Tag, addCore: boolean): number {
  const w = buildWorld(p, base);
  const ids = w.owners[from] ?? [];
  for (const id of ids) setOwner(p, base, id, to, addCore);
  return ids.length;
}
