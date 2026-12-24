import { CONFIG, DEFAULT_GROUPS } from './config';
import { BASE_GROUPS, groupEntries } from './types';
import type { BaseGroupId, GroupId, Groups, GroupState, Lean } from './types';

/**
 * 開局可以多選的群體。題庫的政策卡只寫了六個基本群體的反應，
 * 新群體的反應由 blend 指定的基本群體加權而來（例如科技業 = 企業主一半 + 青年一半）。
 */
export interface Profile {
  /** 加入時建議的人口占比（%） */
  share: number;
  support: number;
  lean: Lean;
  blend: Partial<Record<BaseGroupId, number>>;
  /** 民生投票：對經濟與穩定的敏感度 */
  sensitivity: { economy: number; stability: number };
  /** 各類選區的人口倍數，沒寫的是 1 */
  mix: Partial<Record<'capital' | 'industry' | 'farm' | 'campus' | 'port' | 'suburb', number>>;
}

export const PROFILES: Record<Exclude<GroupId, BaseGroupId>, Profile> = {
  military: { share: 5, support: 60, lean: { economy: 0, authority: 35 }, blend: { public: 1 }, sensitivity: { economy: 0.4, stability: 1.4 }, mix: { capital: 1.6, port: 1.3, campus: 0.5 } },
  civil: { share: 5, support: 60, lean: { economy: -5, authority: 5 }, blend: { public: 1 }, sensitivity: { economy: 0.5, stability: 1 }, mix: { capital: 2.2, suburb: 1.2 } },
  elderly: { share: 8, support: 58, lean: { economy: -15, authority: 25 }, blend: { rural: 0.5, public: 0.5 }, sensitivity: { economy: 0.6, stability: 1.1 }, mix: { farm: 1.5, campus: 0.4, suburb: 1.1 } },
  migrant: { share: 4, support: 50, lean: { economy: -25, authority: -20 }, blend: { labor: 0.7, youth: 0.3 }, sensitivity: { economy: 1.2, stability: 0.6 }, mix: { industry: 1.7, port: 1.5, farm: 0.7 } },
  indigenous: { share: 3, support: 50, lean: { economy: -20, authority: 5 }, blend: { rural: 0.8, labor: 0.2 }, sensitivity: { economy: 0.9, stability: 0.7 }, mix: { farm: 2.6, capital: 0.3, suburb: 0.6 } },
  faith: { share: 5, support: 55, lean: { economy: 5, authority: 35 }, blend: { rural: 0.5, middle: 0.5 }, sensitivity: { economy: 0.5, stability: 1.2 }, mix: { suburb: 1.3, farm: 1.2, campus: 0.6 } },
  smallbiz: { share: 6, support: 55, lean: { economy: 30, authority: 5 }, blend: { business: 0.6, middle: 0.4 }, sensitivity: { economy: 1.5, stability: 0.7 }, mix: { port: 1.4, suburb: 1.3 } },
  tech: { share: 6, support: 55, lean: { economy: 25, authority: -35 }, blend: { business: 0.5, youth: 0.5 }, sensitivity: { economy: 1.3, stability: 0.5 }, mix: { campus: 1.8, suburb: 1.4, farm: 0.3 } },
  medical: { share: 4, support: 55, lean: { economy: -10, authority: -5 }, blend: { middle: 0.6, public: 0.4 }, sensitivity: { economy: 0.7, stability: 1 }, mix: { capital: 1.4, campus: 1.2 } },
  fisher: { share: 3, support: 52, lean: { economy: -5, authority: 20 }, blend: { rural: 1 }, sensitivity: { economy: 1, stability: 0.8 }, mix: { port: 2.5, farm: 1.5, capital: 0.2 } },
};

/** 開局可以勾選的群體，不含拆分軍公教的兩群。 */
export const OPTIONAL_GROUPS = ['elderly', 'migrant', 'indigenous', 'faith', 'smallbiz', 'tech', 'medical', 'fisher'] as const satisfies readonly GroupId[];
export type OptionalGroupId = (typeof OPTIONAL_GROUPS)[number];
export const MAX_GROUPS = 12;

const isBase = (g: GroupId): g is BaseGroupId => (BASE_GROUPS as readonly GroupId[]).includes(g);

/** 這一局的群體名單：六個基本群體（可拆分軍公教），加上勾選的群體，最多 12 個。 */
export function peopleOf(extras: readonly GroupId[] = [], split = false): GroupId[] {
  const base: GroupId[] = BASE_GROUPS.flatMap((g) => (g === 'public' && split ? ['military', 'civil'] as GroupId[] : [g]));
  const more = OPTIONAL_GROUPS.filter((g) => extras.includes(g));
  const all = [...base, ...more];
  if (all.length > MAX_GROUPS) throw new Error(`群體最多 ${MAX_GROUPS} 個`);
  return all;
}

/** 一個群體的開局狀態。 */
export function startingGroup(g: GroupId): GroupState {
  if (isBase(g)) return structuredClone(DEFAULT_GROUPS[g]);
  const p = PROFILES[g];
  return { share: p.share, support: p.support, lean: { ...p.lean } };
}

/** 新群體對一組反應的值：有寫就用，沒寫就用 blend 的基本群體加權。 */
export function reactionOf(reactions: Partial<Record<GroupId, number>> | undefined, g: GroupId): number {
  if (!reactions) return 0;
  const own = reactions[g];
  if (own !== undefined || isBase(g)) return own ?? 0;
  return Object.entries(PROFILES[g].blend).reduce((sum, [base, w]) => sum + (reactions[base as BaseGroupId] ?? 0) * w, 0);
}

/** 民生投票的敏感度。 */
export const sensitivityOf = (g: GroupId) => (isBase(g) ? CONFIG.livelihood.sensitivity[g] : PROFILES[g].sensitivity);

/** 代表軍方的群體：拆分軍公教時是軍人。 */
export const armyOf = (groups: Groups): GroupId => (groups.military ? 'military' : 'public');
/** 代表軍方的群體的支持度。 */
export const armySupport = (groups: Groups) => groups[armyOf(groups)]?.support ?? 50;

/** 新群體在某類選區的人口倍數。 */
export const mixOf = (g: GroupId, kind: keyof Profile['mix']) => (isBase(g) ? null : PROFILES[g].mix[kind] ?? 1);

/**
 * 依名單與占比建立群體。shares 省略時用預設值，再依比例湊成 100。
 * 拆分軍公教時，原本軍公教的占比由兩群平分。
 */
export function makeGroups(people: readonly GroupId[], shares?: Partial<Record<GroupId, number>>): Groups {
  const groups: Groups = Object.fromEntries(people.map((g) => [g, startingGroup(g)]));
  if (shares) {
    for (const [g, x] of groupEntries(groups)) x.share = shares[g] ?? 0;
    return groups;
  }
  if (groups.military && groups.civil) {
    const half = DEFAULT_GROUPS.public.share / 2;
    groups.military.share = half;
    groups.civil.share = half;
  }
  const raw = groupEntries(groups).map(([, x]) => x.share);
  const fitted = fitHundred(raw);
  groupEntries(groups).forEach(([, x], i) => { x.share = fitted[i]; });
  return groups;
}

/** 依比例縮放成合計 100 的整數（最大餘數法）。 */
export function fitHundred(values: readonly number[], total = 100): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum <= 0) return values.map((_, i) => (i === 0 ? total : 0));
  const exact = values.map((v) => (v / sum) * total);
  const floors = exact.map(Math.floor);
  let left = total - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => [v - floors[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; floors[i] += 1; left -= 1; }
  return floors;
}

/** 新群體說話時借用哪個基本群體的通用民意：blend 裡權重最高的那個。 */
export function voiceOf(g: GroupId): BaseGroupId {
  if (isBase(g)) return g;
  return (Object.entries(PROFILES[g].blend) as [BaseGroupId, number][]).sort((a, b) => b[1] - a[1])[0][0];
}

/** 由一局的群體反推開局選項，用來重建同樣組成的開局（例如極化雷達的比較基準）。 */
export function peopleOptions(groups: Groups): { people: GroupId[]; split: boolean; shares: Partial<Record<GroupId, number>> } {
  const ids = groupEntries(groups);
  return {
    people: ids.map(([g]) => g).filter((g) => (OPTIONAL_GROUPS as readonly GroupId[]).includes(g)),
    split: groups.military !== undefined,
    shares: Object.fromEntries(ids.map(([g, x]) => [g, x.share])),
  };
}
