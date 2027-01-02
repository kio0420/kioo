// 裁判用的攻勢推演：14 天推進、損失、外部事件，以及夏季反攻前夕的態勢。來歷見 docs/RULES.md 2.5 至 2.7。
import { roll } from '../shared/evidence.ts';
import { ratio, tanks, type Params } from './model.ts';

export type EventName = 'sicily' | 'orel' | 'north-stops' | 'south-stops';
export type Day = { day: number; north: number; south: number; events: EventName[] }; // 深度是累計公里
export type Front = '退過聶伯河' | '退到聶伯河以東' | '大致守在原線';
export type Aftermath = { ratio: number; pulled: number; front: Front };
export type Battle = {
  days: Day[]; north: number; south: number; linked: boolean;
  germanDamaged: number; germanLost: number; sovietLost: number; // 全線，輛
  southSide: { ready: number; shop: number; damaged: number }; // 態勢只比南面，因為 7 月下旬的史料只有南面
};

const DAYS = 14;
const SICILY = 5, OREL = 7; // 7/10、7/12（C-KU-119、120）
// 各路強弱：戰車與人數之比，南北互為倒數（C-KU-030、038、039、041、066 至 069）
export const SPLIT = { north: 0.839, south: 1.192 };
export const SOUTH_TANKS = 1707 / 2637;
const GAP = 185; // 南北出發線相距公里數（通俗讀物推算）

// 只用史實前五天校準的三個數字
const KM = 15, MARGIN = 0.406, FRICTION = 0.066;
// 損失只有整場總數，無法只用前五天校準：南面到 7/16 損傷 1,536 輛次、7/20 帳面約半數堪用（C-KU-139、146）
const HIT = 0.131, REPAIR = 0.054, LOST = 0.15; // 每天損傷占堪用、每天修好占待修、損傷中全損
const EXCHANGE = 2471 / 1536, SOVIET_LOST = 0.43; // C-KU-139 至 141

const spread = (seed: number, name: string, lo: number, hi: number) => lo + (hi - lo) * roll(seed, `battle|${name}`);

/** edge 是玩家與蘇軍部署造成的各路加減，1 是史實部署。start 是距 7/5 的天數。seed 是 null 時用中間值，不擲骰。 */
export function battle(start: number, p: Params, seed: number | null, edge = { north: 1, south: 1 }): Battle {
  const vary = (name: string, mid: number, half: number) => (seed === null ? mid : spread(seed, name, mid - half, mid + half));
  // 推不動的門檻以「這一局的 7/5」為準：史實那天的結果是校準點，不隨其他假設漂移
  const stall = ratio(0, p) - vary('margin', MARGIN, 0.04);
  const friction = vary('friction', FRICTION, 0.015);
  const r = ratio(start, p), total = tanks(start, p);
  const force = {
    north: { ready: total * (1 - SOUTH_TANKS), shop: 0, damaged: 0, km: 0 },
    south: { ready: total * SOUTH_TANKS, shop: 0, damaged: 0, km: 0 },
  };
  // 蘇軍要先備妥反攻，再等德軍預備隊被牽制（攻勢滿 7 天）
  const orel = Math.max(start + 7, vary('orel', OREL, 7));
  // 希特勒在兩件事都發生後才喊停；5 天是 7/12 到 7/17 撤出的間隔
  const stop = { north: orel, south: Math.max(orel, SICILY) + 5 };
  const days: Day[] = [];
  for (let n = 0; n < DAYS; n++) {
    const t = start + n, events: EventName[] = [];
    const first = (at: number) => t >= at && (n === 0 ? t < at + 1 : t - 1 < at);
    if (first(SICILY)) events.push('sicily');
    if (first(orel)) events.push('orel');
    for (const axis of ['north', 'south'] as const) {
      const f = force[axis], on = t < stop[axis];
      if (!on && first(stop[axis])) events.push(`${axis}-stops`);
      if (on) f.km += KM * Math.max(0, r * SPLIT[axis] * edge[axis] - stall - friction * n);
      const fixed = f.shop * REPAIR, hit = on ? f.ready * HIT : 0;
      f.damaged += hit;
      f.ready += fixed - hit;
      f.shop += hit * (1 - LOST) - fixed;
    }
    days.push({ day: t, north: force.north.km, south: force.south.km, events });
  }
  const { ready, shop, damaged } = force.south;
  const germanDamaged = force.north.damaged + damaged;
  return {
    days, north: force.north.km, south: force.south.km, linked: force.north.km + force.south.km >= GAP,
    germanDamaged, germanLost: germanDamaged * LOST, sovietLost: germanDamaged * EXCHANGE * SOVIET_LOST,
    southSide: { ready, shop, damaged },
  };
}

const EVE = 15; // 7/20，南面雙方戰車史料的日期（C-KU-146）
const SOVIET_FULL = 2.31; // 蘇軍沒有損失時，7/20 的戰車是德軍南面開戰時的幾倍：(2,872 + 防禦戰全損) ÷ 1,707
const GERMAN_HALF = 8, SOVIET_HALF = 3; // 假設：補回全損的一半要幾週
const MOVED = 0.21; // 交戰中的部隊被調離南面的比例：帳面應有 1,476，7/20 只剩 1,161

/** 取消攻勢或提早打完的部隊會被調走幾成。這是玩家看得見的估計，只吃日期。 */
export const pullRisk = (t: number): { low: number; high: number } =>
  t < SICILY ? { low: 0, high: 0.3 } : { low: 0.1, high: 0.75 };

/** 7/20（更晚開戰則為打完隔天）南面的德蘇堪用戰車比，再換成三個月後的戰線。b 是 null 時為取消攻勢。 */
export function aftermath(start: number, p: Params, b: Battle | null, seed: number | null): Aftermath {
  const full = tanks(0, p) * SOUTH_TANKS, end = start + DAYS;
  const eve = b ? Math.max(EVE, end) : EVE;
  const { low, high } = pullRisk(eve);
  // 西西里登陸時還在交戰的部隊抽不開身，但仍有一部分轉往其他戰線
  const pulled = b && end > SICILY ? MOVED : seed === null ? (low + high) / 2 : spread(seed, 'pull', low, high);
  let german = full, enemy = full * SOVIET_FULL;
  if (b) {
    const { shop, damaged } = b.southSide, rest = eve - end;
    german -= shop * (1 - REPAIR) ** rest + damaged * LOST * 2 ** (-rest / 7 / GERMAN_HALF);
    enemy -= damaged * EXCHANGE * SOVIET_LOST * 2 ** (-rest / 7 / SOVIET_HALF);
  }
  const left = german * (1 - pulled) / enemy;
  return { ratio: left, pulled, front: left < 0.28 ? '退過聶伯河' : left < 0.38 ? '退到聶伯河以東' : '大致守在原線' };
}
