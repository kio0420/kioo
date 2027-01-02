// 庫斯克一局：玩家是德軍，每週下一次令。整局由種子與命令重算，所以存檔只要存這兩樣。
import { estimate, type Estimate } from '../shared/evidence.ts';
import { aftermath, battle, pullRisk, SOUTH_TANKS, SPLIT, type Aftermath, type Battle } from './battle.ts';
import { decideSoviet, type Side, type Sighting } from './enemy-soviet.ts';
import { attack, dayOf, defense, drawParams, EARLIEST_WEEK, WEEKS, works } from './model.ts';
import { OWN_SPREAD, SOVIET_SPREAD } from './sim.ts';

/** focus 是集結重心，center 是史實部署；改了之後下一週才到位。 */
export type Order = { act: 'wait' | 'attack' | 'cancel'; effort: 'recon' | 'train'; focus: Side };
type Axis = 'north' | 'south';
type Both<T> = Record<Axis, T>;
/** 玩家看得到的一週。沒有任何真實的蘇軍數字。own 是扣掉守側翼兵力之後能進攻的部分。 */
export type WeekView = {
  week: number; day: number;
  own: Both<Estimate>; soviet: Both<Estimate>; works: Both<Estimate>;
  reserve: Side | null; // 上週的蘇軍預備隊位置；沒有偵察就不知道
  recon: number; trained: number; focus: Side; // focus：目前已到位的重心
  pull: { low: number; high: number };
};
export type Truth = { week: number; own: Both<number>; soviet: Both<number>; digNorth: number; reserve: Side };
export type Ending = {
  kind: 'attack' | 'cancel' | 'preempted'; // preempted：蘇軍先動手
  day: number; battle: Battle | null; aftermath: Aftermath; truth: Truth[];
};
export type Game = { weeks: WeekView[]; canAttack: boolean; canWait: boolean; ending: Ending | null };

// 以下都是假設，見 RULES 2.8
const SHIFT = 0.05; // 改重心時搬動全軍的幾成
const TRAIN = 0.01, TRAIN_MAX = 6; // 每投入一週整訓，攻擊力加多少；最多幾週
const DIG = 0.4, RESERVE = 0.06; // 工事重心與預備隊位置對一路防禦力的影響
const SHARE_SPREAD = 0.2; // 蘇軍看德軍重心的誤差
const LAST = WEEKS[WEEKS.length - 1];

const germanNorth = (focus: Side) => 1 - SOUTH_TANKS + (focus === 'north' ? SHIFT : focus === 'south' ? -SHIFT : 0);
const both = <T>(f: (a: Axis) => T): Both<T> => ({ north: f('north'), south: f('south') });

export function play(seed: number, orders: readonly Order[]): Game {
  const p = drawParams(seed);
  const weeks: WeekView[] = [], truth: Truth[] = [], seen: Sighting[] = [];
  let focus: Side = 'center', reserve: Side = 'center', trained = 0;
  let dug = 0.5 * 2, digWeeks = 2; // 開局前兩週平均挖；4/1 起算
  const finish = (kind: Ending['kind'], day: number, fought: Battle | null): Game => ({
    weeks, canAttack: false, canWait: false, ending: { kind, day, battle: fought, aftermath: aftermath(day, p, fought, seed), truth },
  });

  for (const week of WEEKS) {
    const day = dayOf(week), t = day;
    const north = germanNorth(focus), digNorth = dug / digWeeks;
    const force = { north: north / (1 - SOUTH_TANKS), south: (1 - north) / SOUTH_TANKS };
    const guard = both((a) => (1 + DIG * ((a === 'north' ? digNorth : 1 - digNorth) - 0.5)) * (1 + (reserve === 'center' ? 0 : reserve === a ? RESERVE : -RESERVE)));
    const drill = 1 + TRAIN * Math.min(trained, TRAIN_MAX);
    const A = attack(t, p) * drill, D = defense(t, p);
    const spear = A - p.hold * p.scale * drill; // 扣掉守側翼的固定兵力，和 ratio 的算法相同
    const own = both((a) => spear * SPLIT[a] * force[a]), soviet = both((a) => D * guard[a]);
    const recon = orders.slice(Math.max(0, week - 3), week).filter((o) => o.effort === 'recon').length;
    const spread = SOVIET_SPREAD / (1 + recon);
    weeks.push({
      week, day, recon, trained, focus, pull: pullRisk(day),
      own: both((a) => estimate(seed, week, `德軍攻擊力|${a}`, own[a], OWN_SPREAD)),
      soviet: both((a) => estimate(seed, week, `蘇軍防禦力|${a}`, soviet[a], spread)),
      works: both((a) => estimate(seed, week, `工事|${a}`, works(t, p) * 2 * (a === 'north' ? digNorth : 1 - digNorth), spread)),
      reserve: recon > 0 && week > 0 ? truth[week - 1].reserve : null,
    });
    truth.push({ week, own, soviet, digNorth, reserve });

    // 蘇軍本週的決定只用它看到的估計，而且和玩家同時下令
    seen.push({
      german: estimate(seed, week, '蘇軍看德軍攻擊力', A, SOVIET_SPREAD / 2),
      northShare: estimate(seed, week, '蘇軍看德軍重心', north, SHARE_SPREAD),
      own: estimate(seed, week, '蘇軍看自己', D, OWN_SPREAD),
    });
    const plan = decideSoviet(seen);

    const order = orders[week];
    const canAttack = week >= EARLIEST_WEEK, canWait = week < LAST;
    if (!order) return { weeks, canAttack, canWait, ending: null };
    if (order.act === 'attack') {
      if (!canAttack) throw new RangeError(`第 ${week} 週還不能進攻`);
      const edge = both((a) => drill * force[a] / guard[a]);
      return finish('attack', day, battle(day, p, seed, edge));
    }
    if (order.act === 'cancel') return finish('cancel', day, null);
    if (!canWait) throw new RangeError('最後一週只能進攻或取消');
    if (plan.strike) return finish('preempted', day + 7, null);

    focus = order.focus;
    reserve = plan.reserve;
    dug += plan.digNorth;
    digWeeks++;
    if (order.effort === 'train') trained++;
  }
  throw new Error('不會走到這裡');
}

/** 一路的攻防比估計範圍：最壞是自己高估、蘇軍低估。 */
export function odds(own: Estimate, soviet: Estimate): { low: number; high: number } {
  const range = (e: Estimate) => [e.value / (1 + e.spread), e.value / (1 - e.spread)];
  const [a0, a1] = range(own), [d0, d1] = range(soviet);
  return { low: a0 / d1, high: a1 / d0 };
}
