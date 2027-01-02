// 顯示用名稱。
import type { Faction, Gauge, Party, Term, ZoneRight } from '../../core/types.ts';

export const FACTION_NAME: Record<Faction, string> = { russia: '俄國', japan: '日本', qing: '清朝' };
export const PARTY_NAME: Record<Party, string> = { ...FACTION_NAME, britain: '英國', france: '法國', germany: '德國', usa: '美國', domestic: '國內' };
export const GAUGE_NAME: Record<Gauge, string> = { 1524: '1,524 mm 寬軌', 1435: '1,435 mm 標準軌', 1067: '1,067 mm 窄軌' };
export const TERM_NAME: Record<Term, string> = { short: '短期（20 回合）', long: '長期（72 回合）', lease: '租借（整個遊戲）' };
export const ZONE_NAME: Record<ZoneRight, string> = { police: '警察', tax: '稅', mine: '礦' };
export const TERRAIN_NAME = { plain: '平原', hill: '丘陵', mount: '山地' } as const;
export const RIGHT_NAME = { route: '路線同意權', procurement: '採購權', advisor: '財政顧問', priority: '優先借款權' } as const;
export const COLLATERAL_NAME = (c: string | null): string => c === null ? '無擔保' : c === 'customs' ? '關稅' : c === 'salt' ? '鹽稅' : c === 'mine' ? '礦權' : c.startsWith('edge:') ? `${c.slice(5)} 收入` : c;

/** 第 t 回合的年份與上下半年（§0）。 */
export function turnLabel(t: number): string {
  const year = 1896 + Math.floor((t - 1) / 2);
  return `${year} 年${t % 2 === 1 ? '上' : '下'}半年`;
}

export function partyName(p: string): string {
  return (PARTY_NAME as Record<string, string>)[p] ?? p;
}
