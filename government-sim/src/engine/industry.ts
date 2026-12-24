import { CONFIG } from './config';
import { apply } from './politics';
import type { GameState, GroupId, Industry, SectorId } from './types';

export const SECTORS: SectorId[] = ['farm', 'factory', 'tech', 'service'];
/** 產業萎縮時最痛的群體 */
export const WORKERS: Record<SectorId, GroupId> = { farm: 'rural', factory: 'labor', tech: 'youth', service: 'middle' };

export const createIndustry = (): Industry => ({ mix: { farm: 18, factory: 34, tech: 16, service: 32 }, start: { farm: 18, factory: 34, tech: 16, service: 32 }, focus: null, months: 0 });

/** 決定扶植哪個產業，null 代表停止。改變方向要花政治資本。 */
export function setFocus(previous: GameState, focus: SectorId | null): GameState {
  const { politics } = previous;
  if (!politics || politics.industry.focus === focus) return previous;
  if (focus && politics.capital < CONFIG.industry.capital) throw new Error('政治資本不足');
  const state = structuredClone(previous);
  if (focus) state.politics!.capital -= CONFIG.industry.capital;
  Object.assign(state.politics!.industry, { focus, months: 0 });
  return state;
}

/** 扶植會從占比最大的其他產業移走人力。 */
export function updateIndustry(state: GameState): void {
  const { industry, market } = state.politics!;
  const { mix, start, focus } = industry;
  const c = CONFIG.industry;
  if (focus) {
    const donor = SECTORS.filter((s) => s !== focus).sort((a, b) => mix[b] / start[b] * 10 + mix[b] - (mix[a] / start[a] * 10 + mix[a]))[0];
    const step = mix[donor] > c.floor && mix[focus] < c.ceiling ? c.step : 0;
    mix[focus] = Math.round((mix[focus] + step) * 10) / 10;
    mix[donor] = Math.round((mix[donor] - step) * 10) / 10;
    industry.months += 1;
    apply(state, { effects: { treasury: -c.cost }, ...(step > 0 ? { reactions: { [WORKERS[donor]]: -c.pain } } : {}) }, 'transition');
  }
  const grown = (s: SectorId) => (mix[s] - start[s]) / 10;
  const effects = { economy: grown('tech') * 0.5 + grown('service') * 0.25 - grown('farm') * 0.15, treasury: grown('service') * 0.2 + grown('factory') * 0.15, stability: grown('farm') * 0.3 };
  const reactions = { labor: grown('factory') * 0.25, youth: grown('tech') * 0.25, rural: grown('farm') * 0.4, middle: grown('service') * 0.15 };
  if (SECTORS.some((s) => mix[s] !== start[s])) apply(state, { effects, reactions }, 'industry');
  market.gap = Math.min(80, Math.max(10, market.gap + grown('tech') * 0.08 - grown('factory') * 0.04));
}
