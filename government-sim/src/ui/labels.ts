import type { Axis, GroupId, Lean, PartyId, StatId, Tier, Tone } from '../engine';

export const GROUP_NAMES: Record<GroupId, string> = {
  labor: '勞工', middle: '中產階級', youth: '青年學生', rural: '農村居民', public: '軍公教', business: '企業主',
};
export const PARTY_NAMES: Record<PartyId, string> = {
  ruling: '執政黨', ally: '執政盟友', opposition: '最大在野黨', minor: '在野小黨',
};
export const STAT_NAMES: Record<StatId, string> = {
  trust: '政府信任', economy: '經濟', treasury: '國庫', liberty: '公民自由', stability: '社會穩定', checks: '權力制衡',
};
export const TIER_NAMES: Record<Tier, string> = { measure: '行政措施', law: '法案', reform: '重大改革' };
export const TONE_NAMES: Record<Tone, string> = { support: '支持', wait: '觀望', unhappy: '不滿', angry: '憤怒' };

export const SOURCE_NAMES: Record<string, string> = {
  decay: '熱度消退', tax: '稅收', deficit: '國庫赤字', 'public-opinion': '民意影響',
};

const AXIS_ENDS: Record<Axis, [negative: string, positive: string]> = {
  economy: ['重分配', '自由市場'], authority: ['自由', '威權'],
};

/** 政策方向，例如「重分配 3」。沒有傾向時回傳「中性」。 */
export function directionText(lean: Lean): string {
  const parts = (['economy', 'authority'] as const).filter((a) => lean[a] !== 0)
    .map((a) => `${AXIS_ENDS[a][lean[a] < 0 ? 0 : 1]} ${Math.abs(lean[a])}`);
  return parts.join('、') || '中性';
}

/** 全國傾向，例如「略偏自由」。 */
export function leanText(axis: Axis, value: number): string {
  const size = Math.abs(value);
  if (size < 3) return '中間';
  return `${size < 20 ? '略偏' : size < 50 ? '偏' : '極偏'}${AXIS_ENDS[axis][value < 0 ? 0 : 1]}`;
}

export function monthText(month: number): string {
  return `第 ${Math.ceil(month / 12)} 年 ${((month - 1) % 12) + 1} 月`;
}

/** 帶正負號，最多一位小數。 */
export function signed(value: number): string {
  const n = Math.round(value * 10) / 10;
  if (n === 0) return '±0';
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}
