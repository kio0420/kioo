import { toneOf } from '../engine';
import { signed, TONE_NAMES } from './labels';

/** 盲測模式：進行中的局只用文字與四格長條，不顯示精確數值。換局時由 main.ts 設定。 */
let on = false;
export const setBlind = (value: boolean) => { on = value; };
export const isBlind = () => on;

const level = (n: number, cuts: number[]) => cuts.filter((c) => n >= c).length;
const STAT_WORDS = ['危急', '吃緊', '普通', '不錯', '很好'];

/** 國家數值：盲測時是五種說法之一。 */
export const statText = (n: number) => (on ? STAT_WORDS[level(n, [20, 40, 55, 70])] : String(Math.round(n)));
/** 群體支持度：盲測時是支持、觀望、不滿或憤怒。 */
export const supportText = (n: number) => (on ? TONE_NAMES[toneOf(n)] : String(Math.round(n)));
/** 變化量：盲測時只說方向。 */
export const changeText = (n: number) => (!on ? signed(n) : Math.abs(n) < 0.5 ? '持平' : n > 0 ? '上升' : '下降');
/** 長條長度：盲測時只有幾種固定長度。 */
export const barValue = (n: number) => (on ? [12, 32, 52, 72, 92][level(n, [20, 40, 55, 70])] : n);
