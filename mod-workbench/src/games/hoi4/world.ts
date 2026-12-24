import type { Project, RGB, StatePatch, Tag } from '../../model/types';
import type { BaseIndex, BaseState } from './base';

// The base game with the project's changes applied: what the map, the forms and the
// validators look at.

export type EffState = BaseState & { patched: boolean; isNew: boolean };

export interface World {
  states: Record<number, EffState>;
  provinceState: Record<number, number>;
  owners: Record<Tag, number[]>;           // tag → state ids it owns
  colors: Record<Tag, RGB>;
  tags: Set<Tag>;
}

export function applyPatch(b: BaseState | undefined, p: StatePatch | undefined): EffState | null {
  if (!b && !p) return null;
  const s: BaseState = b ? structuredClone(b) : {
    id: p!.id, file: '', name: `STATE_${p!.id}`, provinces: [], owner: null, cores: [], claims: [], manpower: 0, category: 'rural',
    buildings: {}, provinceBuildings: {}, resources: {}, victoryPoints: [], impassable: false,
  };
  if (p) {
    if (p.provinces) s.provinces = [...p.provinces];
    if (p.owner !== undefined) s.owner = p.owner || null;
    if (p.cores) s.cores = [...p.cores];
    if (p.claims) s.claims = [...p.claims];
    if (p.manpower !== undefined) s.manpower = p.manpower;
    if (p.category) s.category = p.category;
    if (p.buildings) s.buildings = { ...p.buildings };
    if (p.provinceBuildings) s.provinceBuildings = structuredClone(p.provinceBuildings);
    if (p.resources) s.resources = { ...p.resources };
    if (p.victoryPoints) s.victoryPoints = p.victoryPoints.map((v) => [v[0], v[1]] as [number, number]);
    if (p.localSupplies !== undefined) s.localSupplies = p.localSupplies;
    if (p.name) s.name = p.name;
  }
  return { ...s, patched: !!p && Object.keys(p).length > 1, isNew: !b };
}

export function buildWorld(p: Project, base: BaseIndex | null): World {
  const states: Record<number, EffState> = {};
  const ids = new Set<number>([...Object.keys(base?.states ?? {}).map(Number), ...Object.keys(p.states).map(Number)]);
  for (const id of ids) {
    const s = applyPatch(base?.states[id], p.states[id]);
    if (s) states[id] = s;
  }
  const provinceState: Record<number, number> = {};
  const owners: Record<Tag, number[]> = {};
  for (const s of Object.values(states)) {
    for (const pr of s.provinces) provinceState[pr] = s.id;
    if (s.owner) (owners[s.owner] ??= []).push(s.id);
  }
  const colors: Record<Tag, RGB> = {};
  const tags = new Set<Tag>();
  for (const c of Object.values(base?.countries ?? {})) { tags.add(c.tag); if (c.colorMap) colors[c.tag] = c.colorMap; }
  for (const c of Object.values(p.countries)) { tags.add(c.tag); colors[c.tag] = c.colorMap; }
  return { states, provinceState, owners, colors, tags };
}

/** Text of a localisation key: project strings first, then the base game's names. */
export function nameOf(p: Project, base: BaseIndex | null, key: string, lang: 'zh' | 'en' = 'zh'): string {
  const s = p.strings[key];
  if (lang === 'zh') return s?.['zh-Hant'] || base?.names.zh[key] || s?.en || base?.names.en[key] || key;
  return s?.en || base?.names.en[key] || s?.['zh-Hant'] || key;
}

export const stateName = (p: Project, base: BaseIndex | null, s: { id: number; name: string }) => nameOf(p, base, s.name);
export const countryName = (p: Project, base: BaseIndex | null, tag: Tag) => nameOf(p, base, tag);
