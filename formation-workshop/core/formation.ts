// 編制工坊 core：編制計算（T04）。純函式，不讀檔、不碰畫面、不用亂數。
// 規則見 docs/MODEL.md 4.8：可下車步兵 = Σ 步兵組件 max(0, 現有人數 − 駕駛 − 車長 − 射手)。
// 可下車步兵一律在這裡算，不存檔。

export const CAPS = ['hold', 'assault', 'indirect', 'anti_armor', 'air_def', 'recon', 'engineer', 'sustain', 'command'] as const;
export type Cap = (typeof CAPS)[number];

/** 人數範圍。單一數字時 min 與 max 相同；查不到時為 null。 */
export interface Range { min: number | null; max: number | null }
/** 已知的範圍（兩端都有數字）。 */
export interface Known { min: number; max: number }

export type Echelon = 'battalion' | 'brigade';

export interface Component {
  id: string;
  name: string;
  basis: 'sourced' | 'game';
  is_infantry: boolean;
  personnel: Range | null;
  crew?: { driver: Range | null; commander: Range | null; gunner: Range | null };
  capabilities: Record<Cap, number>;
  consumption: { fuel: number; ammo: number; maintenance: number };
  command_load: number;
  exposure: number;
  carry_hours?: number;
  carry_extra?: { fuel: number; ammo: number; maintenance: number } | null;
}

export interface Formation {
  id: string;
  name: string;
  echelon: Echelon;
  basis: 'sourced' | 'game';
  status: 'standing' | 'task_organized' | 'planned';
  year: number;
  confidence: 'high' | 'medium' | 'low';
  manning?: { min: number; max: number };
  components: { component_id: string; count: Range }[];
}

/** 一個組件在編制裡的計算結果。 */
export interface ComponentLine {
  component_id: string;
  name: string;
  is_infantry: boolean;
  count: Known;
  /** 每個組件開場的人數（已乘編現比）。 */
  each: Known;
  /** 每個組件的車組人數（駕駛 + 車長 + 射手），非步兵為 0。 */
  crew: Known;
  /** 每個組件的可下車步兵，非步兵為 0。 */
  dismountEach: Known;
  /** 這一行全部的人數與可下車步兵（已乘數量）。 */
  personnel: Known;
  dismount: Known;
  commandLoad: Known;
}

export type FormationResult =
  | {
      simulatable: true;
      personnel: Known;
      dismount: Known;
      commandLoad: Known;
      /** 組件種類數（不含數量為 0 的）。 */
      componentTypes: number;
      lines: ComponentLine[];
    }
  | {
      simulatable: false;
      /** 介面要顯示的原因，例如「員額未公開」。 */
      reasons: string[];
      lines: null;
    };

export class FormationError extends Error {}

const isKnown = (r: Range | null | undefined): r is Known =>
  !!r && typeof r.min === 'number' && typeof r.max === 'number';

const add = (a: Known, b: Known): Known => ({ min: a.min + b.min, max: a.max + b.max });
const times = (a: Known, n: Known): Known => ({ min: a.min * n.min, max: a.max * n.max });
const ZERO: Known = { min: 0, max: 0 };

function checkOrder(r: Known, what: string): void {
  if (r.min > r.max) throw new FormationError(`${what}：min ${r.min} 大於 max ${r.max}`);
  if (r.min < 0) throw new FormationError(`${what}：不可為負數`);
}

/** 車組人數的範圍：下限加三個下限，上限加三個上限。任何一個是 null 就回傳 null。 */
export function crewRange(c: Component): Known | null {
  if (!c.is_infantry) return ZERO;
  if (!c.crew) return null;
  const parts = [c.crew.driver, c.crew.commander, c.crew.gunner];
  if (!parts.every(isKnown)) return null;
  return parts.reduce<Known>((s, p) => add(s, p as Known), ZERO);
}

/**
 * 某個步兵組件目前的人數裡，車組和下車人員各有多少。
 * 缺員或損失先扣下車人員，車組保持滿編；下車人員扣完後才扣車組（MODEL.md 4.6、4.8）。
 */
export function splitHeadcount(current: number, crewTotal: number): { crew: number; dismount: number } {
  const now = Math.max(0, current);
  return { crew: Math.min(now, crewTotal), dismount: Math.max(0, now - crewTotal) };
}

/**
 * 算出編制的總人數、可下車步兵與指揮負擔（都是範圍）。
 * 下限：數量下限 ×（人數下限 × 編現比下限，無條件捨去）− 車組上限。
 * 上限：數量上限 ×（人數上限 × 編現比上限，無條件捨去）− 車組下限。
 * 有任何一個用到的組件人數或步兵車組是 null，整個編制只展示、不模擬。
 */
export function computeFormation(f: Formation, components: ReadonlyMap<string, Component>): FormationResult {
  const manning: Known = f.manning ?? { min: 1, max: 1 };
  checkOrder(manning, `${f.id} 的編現比`);
  if (manning.max > 1) throw new FormationError(`${f.id} 的編現比不可大於 1`);

  const reasons: string[] = [];
  const lines: ComponentLine[] = [];
  for (const entry of f.components) {
    const c = components.get(entry.component_id);
    if (!c) throw new FormationError(`${f.id}：找不到組件 ${entry.component_id}`);
    if (!isKnown(entry.count)) { reasons.push(`${c.name}的數量未公開`); continue; }
    checkOrder(entry.count, `${f.id} 的 ${c.id} 數量`);
    if (entry.count.max === 0) continue;
    if (!isKnown(c.personnel)) { reasons.push(`${c.name}員額未公開`); continue; }
    checkOrder(c.personnel, `${c.id} 的人數`);
    const crew = crewRange(c);
    if (!crew) { reasons.push(`${c.name}車組人數未公開`); continue; }

    const each: Known = {
      min: Math.floor(c.personnel.min * manning.min),
      max: Math.floor(c.personnel.max * manning.max),
    };
    const dismountEach: Known = c.is_infantry
      ? { min: splitHeadcount(each.min, crew.max).dismount, max: splitHeadcount(each.max, crew.min).dismount }
      : ZERO;
    lines.push({
      component_id: c.id,
      name: c.name,
      is_infantry: c.is_infantry,
      count: entry.count,
      each,
      crew,
      dismountEach,
      personnel: times(each, entry.count),
      dismount: times(dismountEach, entry.count),
      commandLoad: times({ min: c.command_load, max: c.command_load }, entry.count),
    });
  }

  if (reasons.length) return { simulatable: false, reasons: [...new Set(reasons)], lines: null };

  return {
    simulatable: true,
    personnel: lines.reduce((s, l) => add(s, l.personnel), ZERO),
    dismount: lines.reduce((s, l) => add(s, l.dismount), ZERO),
    commandLoad: lines.reduce((s, l) => add(s, l.commandLoad), ZERO),
    componentTypes: new Set(lines.filter((l) => l.count.max > 0).map((l) => l.component_id)).size,
    lines,
  };
}

/** 並排比較只能放同一層級、最多三個編制（SPEC 第 3 節、第 6 節）。 */
export function canCompare(formations: readonly Pick<Formation, 'id' | 'echelon'>[]): { ok: true } | { ok: false; reason: string } {
  if (formations.length < 2) return { ok: false, reason: '至少要選兩個編制' };
  if (formations.length > 3) return { ok: false, reason: '最多比較三個編制' };
  const echelons = new Set(formations.map((f) => f.echelon));
  if (echelons.size > 1)
    return {
      ok: false,
      reason: '營和旅不能直接比較。BCT 是旅，BTG 是營級特遣隊，人數和任務的規模不同，請改選同一層級的編制。',
    };
  return { ok: true };
}
