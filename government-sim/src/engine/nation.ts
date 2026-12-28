import { CONFIG } from './config';
import { nextRandom } from './rng';
import { mixOf } from './people';
import { groupEntries } from './types';
import type { BaseGroupId, DistrictKind, GameState, GroupId } from './types';

export interface District {
  id: string;
  name: string;
  /** 占全國選票的比例（%），全部合計 100 */
  weight: number;
  /** 六個基本群體在這一區的人口相對全國的倍數；其他群體見 people.ts */
  mix: Record<BaseGroupId, number>;
  kind: DistrictKind;
  /** 固定的地方政治傾向（百分點，正值偏執政陣營） */
  bias: number;
}

const even: Record<BaseGroupId, number> = { labor: 1, middle: 1, youth: 1, rural: 1, public: 1, business: 1 };
export const MIX: Record<DistrictKind, Record<BaseGroupId, number>> = {
  capital: { ...even, middle: 1.5, public: 2, rural: 0.1 },
  industry: { ...even, labor: 1.8, rural: 0.4 },
  farm: { ...even, rural: 3.5, middle: 0.6, business: 0.4 },
  campus: { ...even, youth: 2.6 },
  port: { ...even, labor: 1.4, business: 2.4, rural: 0.5 },
  suburb: { ...even, middle: 1.8, rural: 0.6 },
};
const DISTRICTS: { name: string; kind: DistrictKind }[] = [
  { name: '京曜', kind: 'capital' }, { name: '鐵崗', kind: 'industry' }, { name: '禾豐', kind: 'farm' },
  { name: '鹿鳴', kind: 'campus' }, { name: '霧港', kind: 'port' }, { name: '銀灣', kind: 'suburb' },
  { name: '赤岩', kind: 'industry' }, { name: '青穗', kind: 'farm' }, { name: '雲澤', kind: 'farm' },
  { name: '星渡', kind: 'suburb' }, { name: '石橋', kind: 'suburb' }, { name: '曙津', kind: 'port' },
];
const MAX_BIAS = 7;

/** 由種子產生的虛構國家。相同種子永遠得到相同的選區。 */
export function createNation(seed: number): District[] {
  let rng = seed ^ 0x2f6b1c3d;
  const random = () => { const r = nextRandom(rng); rng = r.state; return r.value; };
  const raw = DISTRICTS.map(({ kind }) => (kind === 'farm' ? 4 : 7) + random() * 6);
  const total = raw.reduce((a, b) => a + b, 0);
  return DISTRICTS.map(({ name, kind }, i) => ({
    id: `d${i}`, name, kind, weight: (raw[i] / total) * 100, mix: MIX[kind], bias: (random() * 2 - 1) * MAX_BIAS,
  }));
}

/**
 * 這一局目前的選區：對外戰爭失去的選區、地方分權 DLC 獨立出去的選區拿掉，得到的領土變成新選區，選票比例重新算到合計 100。
 * 沒有領土變動時和 createNation 完全一樣。
 */
export function nationOf(state: GameState): District[] {
  const base = createNation(state.seed);
  const war = state.ext?.war;
  const left = state.ext?.local?.left ?? [];
  const lost = war?.lost ?? [];
  const gained = war?.gained ?? [];
  if (lost.length === 0 && gained.length === 0 && left.length === 0) return base;
  const kept = base.filter((d) => !lost.includes(d.id) && !left.includes(d.id));
  const added: District[] = gained.filter((t) => !left.includes(t.id)).map((t) => ({ id: t.id, name: t.name, kind: t.kind, weight: t.weight, mix: MIX[t.kind], bias: t.bias }));
  const all = [...kept, ...added];
  const total = all.reduce((sum, d) => sum + d.weight, 0);
  return all.map((d) => ({ ...d, weight: (d.weight / total) * 100 }));
}

/** 第 n 次到同一區拜票增加的百分點，逐次遞減。 */
const stopPoints = (n: number) => CONFIG.election.stopPoints / n;

/** 拜票在某一區累積的加成（百分點）。 */
export function rallyBonus(stops: string[], district: string): number {
  let bonus = 0;
  stops.filter((id) => id === district).forEach((_, i) => { bonus += stopPoints(i + 1); });
  return bonus;
}

/** 拜票對全國得票率的加成。 */
export function nationalRallyBonus(nation: District[], stops: string[]): number {
  return nation.reduce((sum, d) => sum + (d.weight * rallyBonus(stops, d.id)) / 100, 0);
}

/**
 * 各區的執政陣營得票率。各區依選票加權平均後剛好等於 share（全國得票率），
 * 所以地圖與全國結果永遠一致。boost 是選戰對各群體的加減，extra 是手牌對特定選區的加成。
 */
export function districtShares(nation: District[], groups: GameState['groups'], stops: string[], share: number,
  boost: Partial<Record<GroupId, number>> = {}, extra: Record<string, number> = {}): Record<string, number> {
  const local = nation.map((d) => {
    const mix = (g: GroupId) => mixOf(g, d.kind) ?? d.mix[g as BaseGroupId];
    const size = groupEntries(groups).reduce((sum, [g, x]) => sum + x.share * mix(g), 0);
    const support = size > 0 ? groupEntries(groups).reduce((sum, [g, x]) => sum + x.share * mix(g) * (x.support + (boost[g] ?? 0)), 0) / size : 0;
    return support + d.bias + rallyBonus(stops, d.id) + (extra[d.id] ?? 0);
  });
  const mean = nation.reduce((sum, d, i) => sum + (d.weight * local[i]) / 100, 0);
  return Object.fromEntries(nation.map((d, i) => [d.id, share + local[i] - mean]));
}
