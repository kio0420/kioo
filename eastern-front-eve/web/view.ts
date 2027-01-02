// 介面用的純函式：日期與範圍文字、圖表數字、網址與存檔的檢查。不碰 DOM。
import type { Order } from '../core/kursk/game.ts';
import type { Estimate } from '../core/shared/evidence.ts';

/** day 是距 1943-07-05 的天數（核心的算法）。 */
const dateOf = (day: number) => new Date(Date.UTC(1943, 6, 5 + day));
export const monthDay = (day: number) => `${dateOf(day).getUTCMonth() + 1} 月 ${dateOf(day).getUTCDate()} 日`;
export const slashDay = (day: number) => `${dateOf(day).getUTCMonth() + 1}/${dateOf(day).getUTCDate()}`;
export const fullDate = (day: number) => `1943 年 ${monthDay(day)}（週${'日一二三四五六'[dateOf(day).getUTCDay()]}）`;

/** 估計值的誤差上下限。 */
export const bounds = ({ value, spread }: Estimate) => ({ low: value / (1 + spread), high: value / (1 - spread) });

export const percentRange = (low: number, high: number) => `${Math.round(low * 100)}–${Math.round(high * 100)}%`;

/** 6 道防禦帶各挖了幾成。從前線往後逐道挖，works = 1（7 月 5 日的程度）時全部挖滿。 */
export const belts = (works: number): number[] => Array.from({ length: 6 }, (_, i) => Math.min(1, Math.max(0, works * 6 - i)));

/** 兩個線末端標籤的 y 座標太近時，上下推開到至少 gap。 */
export function apart(a: number, b: number, gap: number): [number, number] {
  if (Math.abs(a - b) >= gap) return [a, b];
  const mid = (a + b) / 2, half = gap / 2;
  return a <= b ? [mid - half, mid + half] : [mid + half, mid - half];
}

const isSeed = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;

export function seedFromHash(hash: string): number | null {
  const m = /^#s=(\d{1,10})$/.exec(hash);
  return m && isSeed(Number(m[1])) ? Number(m[1]) : null;
}

export type Save = { seed: number; orders: Order[] };

/** 讀回存檔。任何欄位不合法就回 null（整局丟掉重來）。 */
export function parseSave(text: string | null): Save | null {
  let data: unknown;
  try { data = JSON.parse(text ?? 'null'); } catch { return null; }
  const { seed, orders } = (data ?? {}) as { seed?: unknown; orders?: unknown };
  if (!isSeed(seed) || !Array.isArray(orders) || orders.length > 16) return null;
  const ok = orders.every((o, i) => o !== null && typeof o === 'object'
    && ['wait', 'attack', 'cancel'].includes(o.act) && ['recon', 'train'].includes(o.effort) && ['north', 'center', 'south'].includes(o.focus)
    && (o.act === 'wait' || i === orders.length - 1));
  return ok ? { seed, orders: orders.map(({ act, effort, focus }) => ({ act, effort, focus })) } : null;
}
