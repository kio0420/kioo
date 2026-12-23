import type { Axis, GroupId, Policy, Tier } from './types';

export interface CardDraft {
  title: string;
  description: string;
  category: string;
  tier: Exclude<Tier, 'reform'>;
  /** 各 -3 到 3 */
  economy: number;
  authority: number;
  /** 國庫，-6 到 6 */
  treasury: number;
  fan: GroupId;
  foe: GroupId;
}
export const CUSTOM_LIMITS = { title: 12, description: 40, cards: 12, lean: 3, treasury: 6 };
const clampInt = (n: number, limit: number) => Math.max(-limit, Math.min(limit, Math.round(n)));

/**
 * 把玩家的草稿變成一張正式的政策卡。數值由固定公式算出，玩家只能選方向，做不出只有好處的卡：
 * 花錢越多，好處越大；收錢就要付出民意。
 */
export function buildCard(draft: CardDraft, number: number): Policy {
  const { title, description, category, tier, fan, foe } = draft;
  const law = tier === 'law';
  const [economy, authority, treasury] = [clampInt(draft.economy, CUSTOM_LIMITS.lean), clampInt(draft.authority, CUSTOM_LIMITS.lean), clampInt(draft.treasury, CUSTOM_LIMITS.treasury)];
  const generous = Math.round(-treasury / 2);
  const mainAxis: Axis | null = economy === 0 && authority === 0 ? null : Math.abs(economy) >= Math.abs(authority) ? 'economy' : 'authority';
  const effects: Policy['effects'] = { treasury, ...(authority ? { liberty: -authority, stability: Math.sign(authority) * Math.min(2, Math.abs(authority)) } : {}), ...(economy ? { economy: Math.sign(economy) } : {}) };
  const like = Math.max(1, Math.min(3, 1 + Math.max(0, generous - 1)));
  const hate = Math.max(-3, Math.min(-1, -2 + Math.min(1, generous) + (treasury > 0 ? -1 : 0)));
  return {
    id: `custom-${tier}-${String(number).padStart(3, '0')}`, title: title.trim().slice(0, CUSTOM_LIMITS.title), description: description.trim().slice(0, CUSTOM_LIMITS.description),
    category, tier, implementationMonths: law ? 3 : 0, effects: Object.fromEntries(Object.entries(effects).filter(([, n]) => n !== 0)), mainAxis,
    lean: { economy, authority }, reactions: fan === foe ? { [fan]: like } : { [fan]: like, [foe]: hate }, delayed: [], requires: [], excludes: [],
    quotes: { support: `「${title.trim()}」早就該做了，這次我給政府加分。`, oppose: `「${title.trim()}」是誰想出來的？根本沒問過我們。` },
  };
}
/** 草稿能不能用；不能時回傳原因。 */
export const draftProblem = (draft: CardDraft, titles: ReadonlySet<string>): 'title' | 'description' | 'taken' | null =>
  (!draft.title.trim() ? 'title' : !draft.description.trim() ? 'description' : titles.has(draft.title.trim()) ? 'taken' : null);
