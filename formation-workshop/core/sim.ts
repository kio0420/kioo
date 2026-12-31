// 編制工坊 core：72 小時模擬引擎（T05）。
// 純函式、固定種子、不讀檔、不碰畫面、禁止 Math.random 與系統時間。
// 公式見 docs/MODEL.md 第 4 節與 8.2 第 3 點（稀缺補給依 exposure 優先分配）。

import {
  CAPS,
  FormationError,
  computeFormation,
  splitHeadcount,
  type Cap,
  type Component,
  type Echelon,
  type Formation,
} from './formation.ts';

export const RESOURCES = ['fuel', 'ammo', 'maintenance'] as const;
export type Resource = (typeof RESOURCES)[number];

export interface Phase {
  from: number;
  to: number;
  label: string;
}

export interface Segment {
  from: number;
  to: number;
  value: number;
}

export interface ResupplySegment {
  from: number;
  to: number;
  fuel: number;
  ammo: number;
  maintenance: number;
}

export interface BorrowOption {
  capability: Cap;
  amount: number;
  delay_hours: number;
  contention: number;
}

export interface Scenario {
  id: string;
  name: string;
  echelon: Echelon;
  hours: number;
  status: 'draft' | 'final';
  phases: Phase[];
  min_level: Record<Cap, number>;
  demand: Record<Cap, Segment[]>;
  demand_rationale: Record<Cap, string>;
  infantry_required: Segment[];
  weights: Record<Cap, number>;
  protect_weights: Partial<Record<Cap, number>>;
  spill: Partial<Record<Cap, Partial<Record<Cap, number>>>>;
  attrition_rate: Segment[];
  consumption_scale: Record<Resource, number>;
  resupply: ResupplySegment[];
  borrow: BorrowOption[];
  terrain_note: string;
}

export interface SimConstants {
  theta: number;
  tau: number;
  fMin: number;
  sFloor: number;
  restRatio: number;
  kLoad: number;
  kPair: number;
  eMin: number;
  attritionMult: number;
  dominoThreshold: number;
  dominoHours: number;
  defaultCarryHours: number;
  borrowCooldownHours: number;
}

export const DEFAULT_CONSTANTS: Readonly<SimConstants> = {
  theta: 0.75,
  tau: 16,
  fMin: 0.5,
  sFloor: 0.2,
  restRatio: 0.3,
  kLoad: 0.1,
  kPair: 0.03,
  eMin: 0.5,
  attritionMult: 1.5,
  dominoThreshold: 0.3,
  dominoHours: 3,
  defaultCarryHours: 24,
  borrowCooldownHours: 6,
};

export interface SimOptions {
  seed?: number;
  constants?: Partial<SimConstants>;
  enableBorrow?: boolean;
}

export interface HourSnapshot {
  /** 1-indexed 小時（1 到 scenario.hours）。 */
  hour: number;
  phase: string;
  dismount: number;
  infantryRequired: number;
  infCoef: number;
  commandEfficiency: number;
  attritionMultiplier: number;
  supply: Record<Cap, number>;
  rawSupply: Record<Cap, number>;
  demand: Record<Cap, number>;
  baseDemand: Record<Cap, number>;
  shortage: Record<Cap, number>;
  pool: Record<Resource, number>;
  minSupplyCoef: number;
  minInfantryFatigueCoef: number | null;
  minFatigueCoef: number;
  cumulativeLoss: number;
  activeBorrows: Cap[];
}

export interface DominoItem {
  capability: Cap;
  shortage: number;
  reason: string;
}

export interface FirstDomino {
  /** 連續門檻達標的第 1 小時（1-indexed）。 */
  hour: number;
  items: DominoItem[];
}

export interface SingleSimResult {
  hours: HourSnapshot[];
  firstDomino: FirstDomino | null;
  totalLoss: number;
  /** 內部測試與平衡用分數（SPEC 8 節），不對玩家顯示為排名。 */
  balanceScore: number;
  initialPersonnel: number;
  initialDismount: number;
}

export type SimResult =
  | {
      simulatable: true;
      isRange: boolean;
      low: SingleSimResult;
      high: SingleSimResult;
    }
  | {
      simulatable: false;
      reasons: string[];
    };

const CAP_NAMES: Record<Cap, string> = {
  hold: '占領與固守',
  assault: '突擊',
  indirect: '間接火力',
  anti_armor: '反裝甲',
  air_def: '防空與反無人機',
  recon: '偵察',
  engineer: '工兵',
  sustain: '持續力',
  command: '指揮',
};

const RESOURCE_NAMES: Record<Resource, string> = {
  fuel: '油料',
  ammo: '彈藥',
  maintenance: '零件',
};

/** 固定種子 PRNG（Mulberry32），禁止使用 Math.random。 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function lookupSegment(segments: readonly Segment[], hour0: number, what: string): number {
  for (const s of segments) {
    if (hour0 >= s.from && hour0 < s.to) return s.value;
  }
  throw new FormationError(`${what} 缺少第 ${hour0} 小時的區段`);
}

function lookupPhase(phases: readonly Phase[], hour0: number): string {
  for (const p of phases) {
    if (hour0 >= p.from && hour0 < p.to) return p.label;
  }
  return '';
}

function lookupResupply(segments: readonly ResupplySegment[], hour0: number): Record<Resource, number> {
  for (const s of segments) {
    if (hour0 >= s.from && hour0 < s.to) {
      return { fuel: s.fuel, ammo: s.ammo, maintenance: s.maintenance };
    }
  }
  return { fuel: 0, ammo: 0, maintenance: 0 };
}

interface UnitState {
  component: Component;
  personnel: number;
  crewTotal: number;
  fatigue: number;
  load: number;
  supplyCoef: number;
  fatigueCoef: number;
  lackingResource: Resource | null;
}

interface BorrowTracker {
  option: BorrowOption;
  state: 'idle' | 'pending' | 'active' | 'cooldown';
  readyAtHour0: number;
}

/**
 * 依 exposure 由高到低分配稀缺存量（MODEL.md 8.2 第 3 點）。
 * 存量充足時所有組件取得 1.0；不足時高暴露前線組件先拿，避免全營同時墜崖。
 */
function allocateResourceRatios(
  units: readonly UnitState[],
  resource: Resource,
  poolAmount: number,
  scale: number,
  restRatio: number,
): number[] {
  const needs = units.map(
    (u) => (u.component.consumption[resource] * u.personnel) / 100 * (restRatio + (1 - restRatio) * u.load) * scale,
  );
  const totalNeed = needs.reduce((a, b) => a + b, 0);
  if (totalNeed <= 0) return units.map(() => 1);
  if (poolAmount >= totalNeed) return units.map(() => 1);

  // 依 exposure 分組由高到低分配，同 exposure 按需求比例分配
  const groups = new Map<number, number[]>();
  for (let i = 0; i < units.length; i++) {
    if (needs[i] <= 0) continue;
    const exp = units[i].component.exposure;
    const list = groups.get(exp);
    if (list) list.push(i);
    else groups.set(exp, [i]);
  }

  const ratios = units.map(() => 1);
  let remaining = Math.max(0, poolAmount);
  const sortedExposures = [...groups.keys()].sort((a, b) => b - a);
  for (const exp of sortedExposures) {
    const idxs = groups.get(exp)!;
    const groupNeed = idxs.reduce((s, i) => s + needs[i], 0);
    if (groupNeed <= 0) continue;
    const r = clamp(remaining / groupNeed, 0, 1);
    for (const i of idxs) ratios[i] = r;
    remaining = Math.max(0, remaining - groupNeed);
  }
  return ratios;
}

function buildDominoReason(
  cap: Cap,
  snap: HourSnapshot,
  prevShortage: Record<Cap, number>,
  scenario: Scenario,
  units: readonly UnitState[],
): string {
  const minLv = scenario.min_level[cap];
  // 1. 原始供給為 0
  if (snap.rawSupply[cap] <= 0) {
    return `沒有任何組件達到情境要求的 ${minLv} 級`;
  }
  // 2. 步兵係數 < 0.9（僅固守與突擊）
  if ((cap === 'hold' || cap === 'assault') && snap.infCoef < 0.9) {
    return `可下車步兵只有 ${Math.round(snap.dismount)} 人，任務要 ${Math.round(snap.infantryRequired)} 人`;
  }
  // 3. 需求轉嫁讓需求增加 20% 以上
  const spillMap = scenario.spill[cap];
  if (spillMap && snap.baseDemand[cap] > 0) {
    let totalBoost = 0;
    let topSrc: Cap | null = null;
    let topVal = 0;
    for (const [srcKey, w] of Object.entries(spillMap) as [Cap, number][]) {
      const contrib = w * prevShortage[srcKey];
      totalBoost += contrib;
      if (contrib > topVal) {
        topVal = contrib;
        topSrc = srcKey;
      }
    }
    if (totalBoost >= 0.2 && topSrc) {
      return `因為缺${CAP_NAMES[topSrc]}，需要多扛額外壓力`;
    }
  }
  // 4. 指揮效率 E < 0.8
  if (cap !== 'command' && snap.commandEfficiency < 0.8) {
    return '營部忙不過來';
  }
  // 5. 疲勞 F < 0.8
  const contributors = units.filter((u) => u.component.capabilities[cap] >= Math.max(1, minLv));
  const avgF =
    contributors.length > 0
      ? contributors.reduce((s, u) => s + u.fatigueCoef, 0) / contributors.length
      : snap.minFatigueCoef;
  if (avgF < 0.8) {
    return '人累了，沒有人能輪休';
  }
  // 6. 補給 S < 0.8
  const minUnitS =
    contributors.length > 0
      ? contributors.reduce((m, u) => (u.supplyCoef < m.supplyCoef ? u : m), contributors[0])
      : null;
  if (minUnitS && minUnitS.supplyCoef < 0.8) {
    const res = minUnitS.lackingResource ?? 'ammo';
    return `缺${RESOURCE_NAMES[res]}`;
  }
  return `${CAP_NAMES[cap]}供給低於需求`;
}

function runSinglePass(
  unitSpecs: readonly { component: Component; initialPersonnel: number; crewTotal: number }[],
  nonHqComponentTypes: number,
  scenario: Scenario,
  seed: number,
  cfg: SimConstants,
  enableBorrow: boolean,
): SingleSimResult {
  const rng = createRng(seed);
  const units: UnitState[] = unitSpecs.map((s) => ({
    component: s.component,
    personnel: s.initialPersonnel,
    crewTotal: s.crewTotal,
    fatigue: 0,
    load: 1,
    supplyCoef: 1,
    fatigueCoef: 1,
    lackingResource: null,
  }));

  const initialPersonnel = units.reduce((s, u) => s + u.personnel, 0);
  const initialDismount = units.reduce(
    (s, u) => s + (u.component.is_infantry ? splitHeadcount(u.personnel, u.crewTotal).dismount : 0),
    0,
  );

  // 開場存量（MODEL.md 4.4）
  const pool: Record<Resource, number> = { fuel: 0, ammo: 0, maintenance: 0 };
  for (const u of units) {
    const carry = u.component.carry_hours ?? cfg.defaultCarryHours;
    for (const r of RESOURCES) {
      pool[r] += (u.component.consumption[r] * u.personnel) / 100 * carry;
      if (u.component.carry_extra) {
        pool[r] += (u.component.carry_extra[r] * u.personnel) / 100;
      }
    }
  }

  const trackers: BorrowTracker[] = enableBorrow
    ? scenario.borrow.map((option) => ({ option, state: 'idle', readyAtHour0: -1 }))
    : [];

  const prevShortage: Record<Cap, number> = {
    hold: 0,
    assault: 0,
    indirect: 0,
    anti_armor: 0,
    air_def: 0,
    recon: 0,
    engineer: 0,
    sustain: 0,
    command: 0,
  };
  const streak: Record<Cap, number> = {
    hold: 0,
    assault: 0,
    indirect: 0,
    anti_armor: 0,
    air_def: 0,
    recon: 0,
    engineer: 0,
    sustain: 0,
    command: 0,
  };

  let cumulativeLoss = 0;
  let weightedShortageSum = 0;
  const hours: HourSnapshot[] = [];
  const unitSnapshotsPerHour: { units: UnitState[]; prevShortage: Record<Cap, number> }[] = [];

  for (let t = 0; t < scenario.hours; t++) {
    // 啟用到達的上級借用
    for (const tr of trackers) {
      if (tr.state === 'pending' && t >= tr.readyAtHour0) tr.state = 'active';
      else if (tr.state === 'cooldown' && t >= tr.readyAtHour0) tr.state = 'idle';
    }

    // 1. 算每個組件的補給係數 S 與疲勞係數 F
    const ratiosByRes: Record<Resource, number[]> = {
      fuel: allocateResourceRatios(units, 'fuel', pool.fuel, scenario.consumption_scale.fuel, cfg.restRatio),
      ammo: allocateResourceRatios(units, 'ammo', pool.ammo, scenario.consumption_scale.ammo, cfg.restRatio),
      maintenance: allocateResourceRatios(
        units,
        'maintenance',
        pool.maintenance,
        scenario.consumption_scale.maintenance,
        cfg.restRatio,
      ),
    };
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      let minR = 1;
      let lacking: Resource | null = null;
      for (const r of RESOURCES) {
        if (u.component.consumption[r] > 0 && ratiosByRes[r][i] < minR) {
          minR = ratiosByRes[r][i];
          lacking = r;
        }
      }
      u.supplyCoef = cfg.sFloor + (1 - cfg.sFloor) * minR;
      u.lackingResource = lacking;
      u.fatigueCoef = 1 - (1 - cfg.fMin) * u.fatigue;
    }

    // 2. 可下車步兵與步兵係數
    const dismount = units.reduce(
      (s, u) => s + (u.component.is_infantry ? splitHeadcount(u.personnel, u.crewTotal).dismount : 0),
      0,
    );
    const infantryRequired = lookupSegment(scenario.infantry_required, t, 'infantry_required');
    const infCoef = infantryRequired <= 0 ? 1 : Math.min(1, dismount / infantryRequired);

    // 3. 九種能力的原始供給（含已到達的借用資源）
    const rawSupply = {} as Record<Cap, number>;
    for (const cap of CAPS) {
      const minLv = Math.max(1, scenario.min_level[cap]);
      let sum = 0;
      for (const u of units) {
        const lv = u.component.capabilities[cap];
        if (lv >= minLv) {
          sum += (lv * u.personnel) / 100 * u.fatigueCoef * u.supplyCoef;
        }
      }
      for (const tr of trackers) {
        if (tr.state === 'active' && tr.option.capability === cap) {
          sum += tr.option.amount;
        }
      }
      rawSupply[cap] = Math.max(0, sum);
    }

    // 4. 指揮需求與指揮效率 E
    const baseCmd = lookupSegment(scenario.demand.command, t, 'demand.command');
    const totalCmdLoad = units.reduce((s, u) => s + u.component.command_load, 0);
    const pairPenalty = (cfg.kPair * nonHqComponentTypes * Math.max(0, nonHqComponentTypes - 1)) / 2;
    const cmdDemand = baseCmd + cfg.kLoad * totalCmdLoad + pairPenalty;
    const E = cmdDemand > 0 ? clamp(rawSupply.command / cmdDemand, cfg.eMin, 1) : 1;

    // 5. 需求（含 4.7 需求轉嫁）、供給與短缺度
    const baseDemand = {} as Record<Cap, number>;
    const demand = {} as Record<Cap, number>;
    const supply = {} as Record<Cap, number>;
    const shortage = {} as Record<Cap, number>;

    for (const cap of CAPS) {
      const base = cap === 'command' ? cmdDemand : lookupSegment(scenario.demand[cap], t, `demand.${cap}`);
      baseDemand[cap] = base;
      let d = base;
      const spillMap = scenario.spill[cap];
      if (spillMap) {
        let mult = 1;
        for (const [src, w] of Object.entries(spillMap) as [Cap, number][]) {
          mult += w * prevShortage[src];
        }
        d *= mult;
      }
      const coefInf = cap === 'hold' || cap === 'assault' ? infCoef : 1;
      const coefCmd = cap === 'command' ? 1 : E;
      const s = Math.max(0, rawSupply[cap] * coefInf * coefCmd);
      demand[cap] = d;
      supply[cap] = s;
      shortage[cap] = d <= 0 ? 0 : Math.max(0, 1 - s / d);
      weightedShortageSum += (scenario.weights[cap] ?? 0) * shortage[cap];
    }

    // 6. 每個組件的負荷 L
    const util = {} as Record<Cap, number>;
    for (const cap of CAPS) {
      util[cap] = demand[cap] <= 0 ? 0 : supply[cap] <= 0 ? 1 : Math.min(1, demand[cap] / supply[cap]);
    }
    for (const u of units) {
      let maxUtil = 0;
      let hasWork = false;
      for (const cap of CAPS) {
        if (demand[cap] > 0 && u.component.capabilities[cap] >= Math.max(1, scenario.min_level[cap])) {
          hasWork = true;
          if (util[cap] > maxUtil) maxUtil = util[cap];
        }
      }
      let L = hasWork ? maxUtil : 0.2;
      if (u.component.is_infantry && infantryRequired > 0) {
        const infLoad = dismount > 0 ? Math.min(1, infantryRequired / dismount) : 1;
        L = Math.max(L, infLoad);
      }
      u.load = clamp(L, 0, 1);
    }

    // 保存本小時計算用的狀態快照（給第一張骨牌原因句用）
    unitSnapshotsPerHour.push({
      units: units.map((u) => ({ ...u })),
      prevShortage: { ...prevShortage },
    });

    // 7. 損耗並扣人
    let protectGap = 0;
    for (const [cap, w] of Object.entries(scenario.protect_weights) as [Cap, number][]) {
      protectGap += w * shortage[cap];
    }
    const M = 1 + cfg.attritionMult * protectGap;
    const baseAttr = lookupSegment(scenario.attrition_rate, t, 'attrition_rate');
    for (const u of units) {
      const activity = cfg.restRatio + (1 - cfg.restRatio) * u.load;
      const loss = u.personnel * baseAttr * M * u.component.exposure * activity;
      const actualLoss = Math.min(u.personnel, Math.max(0, loss));
      u.personnel = Math.max(0, u.personnel - actualLoss);
      cumulativeLoss += actualLoss;
    }

    // 8. 更新疲勞與存量（扣消耗、加到達補給）
    for (const u of units) {
      u.fatigue = clamp(u.fatigue + (u.load - cfg.theta) / cfg.tau, 0, 1);
    }
    const resup = lookupResupply(scenario.resupply, t);
    for (const r of RESOURCES) {
      const cons = units.reduce(
        (s, u) =>
          s +
          (u.component.consumption[r] * u.personnel) /
            100 *
            (cfg.restRatio + (1 - cfg.restRatio) * u.load) *
            scenario.consumption_scale[r],
        0,
      );
      pool[r] = Math.max(0, pool[r] - cons) + resup[r] * (1 - shortage.sustain);
    }

    // 9. 更新短缺連續小時數與借用申請（MODEL.md 4.9）
    for (const cap of CAPS) {
      streak[cap] = shortage[cap] >= cfg.dominoThreshold ? streak[cap] + 1 : 0;
    }
    for (const tr of trackers) {
      if (tr.state === 'idle' && streak[tr.option.capability] >= cfg.dominoHours) {
        const roll = rng();
        if (roll < tr.option.contention) {
          tr.state = 'cooldown';
          tr.readyAtHour0 = t + cfg.borrowCooldownHours;
        } else {
          tr.state = 'pending';
          tr.readyAtHour0 = t + tr.option.delay_hours;
        }
      }
    }

    const infUnits = units.filter((u) => u.component.is_infantry);
    const snap: HourSnapshot = {
      hour: t + 1,
      phase: lookupPhase(scenario.phases, t),
      dismount,
      infantryRequired,
      infCoef,
      commandEfficiency: E,
      attritionMultiplier: M,
      supply,
      rawSupply,
      demand,
      baseDemand,
      shortage,
      pool: { ...pool },
      minSupplyCoef: units.length ? Math.min(...units.map((u) => u.supplyCoef)) : 1,
      minInfantryFatigueCoef: infUnits.length ? Math.min(...infUnits.map((u) => u.fatigueCoef)) : null,
      minFatigueCoef: units.length ? Math.min(...units.map((u) => u.fatigueCoef)) : 1,
      cumulativeLoss,
      activeBorrows: trackers.filter((tr) => tr.state === 'active').map((tr) => tr.option.capability),
    };
    hours.push(snap);
    for (const cap of CAPS) prevShortage[cap] = shortage[cap];
  }

  // 第一張骨牌（MODEL.md 4.10）
  let firstDomino: FirstDomino | null = null;
  const k = cfg.dominoHours;
  for (let t = 0; t <= hours.length - k; t++) {
    const hit: Cap[] = [];
    for (const cap of CAPS) {
      let ok = true;
      for (let j = 0; j < k; j++) {
        if (hours[t + j].shortage[cap] < cfg.dominoThreshold) {
          ok = false;
          break;
        }
      }
      if (ok) hit.push(cap);
    }
    if (hit.length > 0) {
      hit.sort((a, b) => hours[t].shortage[b] - hours[t].shortage[a]);
      const ctx = unitSnapshotsPerHour[t];
      firstDomino = {
        hour: t + 1,
        items: hit.map((cap) => ({
          capability: cap,
          shortage: hours[t].shortage[cap],
          reason: buildDominoReason(cap, hours[t], ctx.prevShortage, scenario, ctx.units),
        })),
      };
      break;
    }
  }

  return {
    hours,
    firstDomino,
    totalLoss: cumulativeLoss,
    balanceScore: scenario.hours > 0 ? weightedShortageSum / scenario.hours : 0,
    initialPersonnel,
    initialDismount,
  };
}

/**
 * 執行 72 小時編制模擬（T05）。
 * - 層級不符直接拋出 FormationError。
 * - 員額或車組為 null 的編制回傳 simulatable: false。
 * - 人數或數量為範圍時，以相同種子分別跑下限與上限。
 */
export function simulateFormation(
  formation: Formation,
  components: ReadonlyMap<string, Component>,
  scenario: Scenario,
  options: SimOptions = {},
): SimResult {
  if (formation.echelon !== scenario.echelon) {
    throw new FormationError(
      `層級不符：編制 ${formation.id} 是 ${formation.echelon}，情境 ${scenario.id} 是 ${scenario.echelon}`,
    );
  }

  const calc = computeFormation(formation, components);
  if (!calc.simulatable) {
    return { simulatable: false, reasons: calc.reasons };
  }

  const cfg: SimConstants = { ...DEFAULT_CONSTANTS, ...options.constants };
  const seed = options.seed ?? 1;
  const enableBorrow = options.enableBorrow ?? true;

  const isRange = calc.lines.some(
    (l) =>
      l.count.min !== l.count.max ||
      l.each.min !== l.each.max ||
      l.crew.min !== l.crew.max,
  );

  const buildUnitSpecs = (bound: 'low' | 'high') => {
    const specs: { component: Component; initialPersonnel: number; crewTotal: number }[] = [];
    const nonHqTypes = new Set<string>();
    for (const line of calc.lines) {
      const comp = components.get(line.component_id)!;
      const count = bound === 'low' ? line.count.min : line.count.max;
      const initialPersonnel = bound === 'low' ? line.each.min : line.each.max;
      // 下限用車組上限（保守）、上限用車組下限（MODEL.md 4.8）
      const crewTotal = bound === 'low' ? line.crew.max : line.crew.min;
      if (count > 0 && comp.command_load > 0) nonHqTypes.add(comp.id);
      for (let i = 0; i < count; i++) {
        specs.push({ component: comp, initialPersonnel, crewTotal });
      }
    }
    return { specs, nonHqTypes: nonHqTypes.size };
  };

  const lowSpec = buildUnitSpecs('low');
  const low = runSinglePass(lowSpec.specs, lowSpec.nonHqTypes, scenario, seed, cfg, enableBorrow);
  if (!isRange) {
    return { simulatable: true, isRange: false, low, high: low };
  }

  const highSpec = buildUnitSpecs('high');
  const high = runSinglePass(highSpec.specs, highSpec.nonHqTypes, scenario, seed, cfg, enableBorrow);
  return { simulatable: true, isRange: true, low, high };
}
