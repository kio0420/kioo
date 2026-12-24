// 世界設定：規模預設、預設值與檢查。設定檔格式見規格書附錄 B（這裡用 JSON）。

import { hash32 } from './rng.ts';
import { PERSONAS, type Industry, type Persona } from './types.ts';

export type PresetName = 'tiny' | 'small' | 'medium' | 'large';

export interface WorldConfig {
  world: { name: string; seed: number; preset: PresetName; start: string; months: number };
  population: {
    persons: number;
    companies: number;
    persona_mix: Record<Persona, number>;
    industry_mix: Record<Industry, number>;
    /** 期間內新開戶的帳戶比例（人頭帳戶從這裡挑，正常新戶也在裡面）。 */
    new_account_ratio: number;
    /** 靜止戶比例。 */
    dormant_ratio: number;
  };
  injection: {
    laundering_instances: number;
    decoy_ratio: number;
    difficulty: Record<string, number>;
    scenario_mix: Record<string, number>;
    decoy_mix: Record<string, number>;
  };
}

export const PRESETS: Record<PresetName, { persons: number; companies: number; months: number; instances: number }> = {
  tiny: { persons: 200, companies: 20, months: 1, instances: 6 },
  small: { persons: 2000, companies: 200, months: 3, instances: 40 },
  medium: { persons: 20000, companies: 2000, months: 6, instances: 200 },
  large: { persons: 200000, companies: 20000, months: 12, instances: 1000 },
};

/** 已實作的情境。設定檔裡其他代號會被忽略並列在警告中。 */
export const IMPLEMENTED_SCENARIOS = ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16'];
export const IMPLEMENTED_DECOYS = ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09'];

const DEFAULT_PERSONA_MIX: Record<Persona, number> = {
  上班族: 0.42,
  公務員: 0.08,
  夜市攤商: 0.05,
  學生: 0.12,
  退休: 0.15,
  外籍移工: 0.04,
  家管: 0.06,
  無業: 0.04,
  醫師工程師: 0.04,
};

const DEFAULT_INDUSTRY_MIX: Record<Industry, number> = {
  餐飲: 0.2,
  零售: 0.25,
  貿易: 0.15,
  營造: 0.1,
  科技: 0.1,
  不動產: 0.05,
  珠寶銀樓: 0.03,
  旅行社: 0.04,
  非營利團體: 0.05,
  境外公司: 0.03,
};

export const DEFAULT_SCENARIO_MIX: Record<string, number> = {
  S01: 0.12, S02: 0.15, S03: 0.06, S04: 0.07, S05: 0.07, S06: 0.1,
  S07: 0.06, S08: 0.07, S09: 0.05, S10: 0.05, S11: 0.05, S12: 0.03, S13: 0.05, S14: 0.03, S15: 0.02, S16: 0.02,
};

export interface PartialConfig {
  world?: Partial<WorldConfig['world']>;
  population?: Partial<WorldConfig['population']>;
  injection?: Partial<WorldConfig['injection']>;
}

export function buildConfig(partial: PartialConfig = {}): { config: WorldConfig; warnings: string[] } {
  const warnings: string[] = [];
  const preset = (partial.world?.preset ?? 'tiny') as PresetName;
  if (!(preset in PRESETS)) throw new Error(`未知的規模預設：${preset}（可用 ${Object.keys(PRESETS).join('、')}）`);
  const p = PRESETS[preset];
  const config: WorldConfig = {
    world: {
      name: partial.world?.name ?? `${preset}-${partial.world?.seed ?? 42}`,
      seed: partial.world?.seed ?? 42,
      preset,
      start: partial.world?.start ?? '2026-01-01',
      months: partial.world?.months ?? p.months,
    },
    population: {
      persons: partial.population?.persons ?? p.persons,
      companies: partial.population?.companies ?? p.companies,
      persona_mix: { ...DEFAULT_PERSONA_MIX, ...(partial.population?.persona_mix ?? {}) },
      industry_mix: { ...DEFAULT_INDUSTRY_MIX, ...(partial.population?.industry_mix ?? {}) },
      new_account_ratio: partial.population?.new_account_ratio ?? 0.04,
      dormant_ratio: partial.population?.dormant_ratio ?? 0.02,
    },
    injection: {
      laundering_instances: partial.injection?.laundering_instances ?? p.instances,
      decoy_ratio: partial.injection?.decoy_ratio ?? 3,
      difficulty: partial.injection?.difficulty ?? { 1: 0.2, 2: 0.3, 3: 0.3, 4: 0.15, 5: 0.05 },
      scenario_mix: partial.injection?.scenario_mix ?? DEFAULT_SCENARIO_MIX,
      decoy_mix: partial.injection?.decoy_mix ?? { D01: 1, D02: 1, D03: 1, D04: 1, D05: 1, D06: 1, D07: 1, D08: 0.5, D09: 0.5 },
    },
  };

  const c = config;
  if (!Number.isInteger(c.world.seed) || c.world.seed < 0) throw new Error('world.seed 要是非負整數');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.world.start)) throw new Error('world.start 要是 YYYY-MM-DD');
  if (!Number.isInteger(c.world.months) || c.world.months < 1 || c.world.months > 24) throw new Error('world.months 要在 1–24');
  if (c.population.persons < 50) throw new Error('population.persons 至少 50');
  if (c.population.companies < 5) throw new Error('population.companies 至少 5');
  for (const k of Object.keys(c.population.persona_mix)) {
    if (!PERSONAS.includes(k as Persona)) throw new Error(`未知的人設：${k}`);
  }
  if (c.injection.laundering_instances < 0) throw new Error('injection.laundering_instances 不可為負');
  if (c.injection.decoy_ratio < 0) throw new Error('injection.decoy_ratio 不可為負');
  for (const [d, w] of Object.entries(c.injection.difficulty)) {
    if (!['1', '2', '3', '4', '5'].includes(d) || w < 0) throw new Error(`difficulty 的鍵要是 1–5、權重不可為負：${d}`);
  }

  const skipped = Object.keys(c.injection.scenario_mix).filter((s) => !IMPLEMENTED_SCENARIOS.includes(s));
  if (skipped.length) warnings.push(`情境 ${skipped.join('、')} 不存在，這次不注入`);
  const usable = Object.entries(c.injection.scenario_mix).filter(([s, w]) => IMPLEMENTED_SCENARIOS.includes(s) && w > 0);
  if (c.injection.laundering_instances > 0 && usable.length === 0) throw new Error('scenario_mix 沒有任何已實作的情境');
  const skippedDecoys = Object.keys(c.injection.decoy_mix).filter((s) => !IMPLEMENTED_DECOYS.includes(s));
  if (skippedDecoys.length) warnings.push(`干擾案例 ${skippedDecoys.join('、')} 不存在，這次不注入`);
  return { config, warnings };
}

/** 設定的穩定 JSON（鍵排序），用來算雜湊。 */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function configHash(config: WorldConfig): string {
  const s = stableJson(config);
  return hash32(s).toString(16).padStart(8, '0') + hash32('x' + s).toString(16).padStart(8, '0');
}
