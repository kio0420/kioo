// 資訊隔離層（RULES 第 1 節）。真相只在事實層；對手只拿得到這裡定義的兩種紀錄。
import { sha256 } from '../../../constitution-workshop/core/rng.ts';

export type Sector = 'north' | 'center' | 'south';
export type Channel = 'air' | 'radio' | 'pow' | 'ground';

/** 巴格拉基昂：敵方看得到的一份證據。沒有真假欄位，只有看得出來的破綻。 */
export type Evidence = {
  day: number; // 送到情報官手上的日子，不是事情發生的日子
  sector: Sector;
  channel: Channel;
  sign: 1 | -1; // 1 像在集結，-1 一切照常
  points: 1 | 2 | 3;
  flaw: number; // 破綻點數
};

/** 庫斯克：敵方看得到的一個估計。沒有真實值，也沒有誤差值。 */
export type Estimate = { week: number; subject: string; value: number; spread: number };

/** 0 以上、小於 1 的骰子，只看種子與事件名稱，和擲的順序無關。 */
export const roll = (seed: number, name: string): number => sha256(`${seed}|${name}`)[0] / 2 ** 32;

/** 從事實層取出證據：只抄列出的欄位，多帶的（真假、真實部署）一律丟掉。 */
export const toEvidence = ({ day, sector, channel, sign, points, flaw }: Evidence): Evidence => ({ day, sector, channel, sign, points, flaw });

/** 誤差裡整局不變的比例：把每週報告平均，也消不掉這一部分。 */
const BIAS = 0.7;

/** 看到的數字 = 真實值 ×（1 + 誤差）。誤差不超過 ±spread，大半整局偏向同一邊，其餘每週重擲。 */
export const estimate = (seed: number, week: number, subject: string, truth: number, spread: number): Estimate => {
  const swing = (name: string) => 2 * roll(seed, `${name}|${subject}`) - 1;
  const error = BIAS * swing('bias') + (1 - BIAS) * swing(`estimate|${week}`);
  return { week, subject, spread, value: truth * (1 + spread * error) };
};
