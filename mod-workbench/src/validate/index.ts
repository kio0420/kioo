import type { BaseIndex } from '../games/hoi4/base';
import { buildWorld, type World } from '../games/hoi4/world';
import type { Project } from '../model/types';
import * as country from './rules/country';
import * as event from './rules/event';
import * as loc from './rules/loc';
import * as map from './rules/map';
import * as mod from './rules/mod';
import type { Issue, Rule } from './types';

export const RULES: Record<string, Rule> = {
  ...pick(mod), ...pick(map), ...pick(country), ...pick(loc), ...pick(event),
};

function pick(m: Record<string, unknown>): Record<string, Rule> {
  return Object.fromEntries(Object.entries(m).filter(([k, v]) => /^[A-Z]{3}\d{3}$/.test(k) && typeof v === 'function')) as Record<string, Rule>;
}

const ORDER = { error: 0, warning: 1, info: 2 };

export function validate(p: Project, base: BaseIndex | null, world: World = buildWorld(p, base)): Issue[] {
  const ctx = { p, base, world };
  const out: Issue[] = [];
  for (const rule of Object.values(RULES)) {
    try { out.push(...rule(ctx)); } catch (e) { out.push({ code: 'INTERNAL', level: 'warning', message: `驗證程式出錯：${(e as Error).message}`, target: { kind: 'mod', id: 'meta' } }); }
  }
  return out.sort((a, b) => ORDER[a.level] - ORDER[b.level] || a.code.localeCompare(b.code));
}

export type { Issue } from './types';
