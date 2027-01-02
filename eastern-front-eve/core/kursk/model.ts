// 裁判用的真實世界。照 docs/paper-exercise/kursk.py 移植，兩邊各寫一份互相核對，公式來歷見 docs/RULES.md 第 2 節。
import { roll } from '../shared/evidence.ts';

type Curve = readonly number[]; // 依序是 4/15、5/4、6/12、7/5，占 7/5 的比例
export type Params = {
  recv: Curve; old: Curve; new0: number; new1: number; newhalf: number;
  gmen: Curve; ggun: Curve; conc: Curve; train: Curve;
  stank: Curve; smen: Curve; sgun: Curve; step: Curve;
  wt: number; half: number; works: number; rweight: number; sgrow: number; drain: number; scale: number; hold: number;
};

// 直接寫天數（7/5 是第 0 天）：核心禁止用系統的日期物件
const APR1 = -95, APR15 = -81, MAY4 = -62, JUN12 = -23, JUN28 = -7, JUL10 = 5;
const ANCHOR = [APR15, MAY4, JUN12, 0];
const LEDGER = 3147, PANTHER = 200, FERDINAND = 89, RECEIVED = 1200;
const STEPPE = 0.46; // 草原軍區 ÷ 兩方面軍

export const BASE: Params = {
  recv: [.35, .5, 1, 1], old: [.75, .80, .86, .85], new0: .24, new1: .65, newhalf: 4,
  gmen: [.80, .85, .95, 1], ggun: [.85, .88, .95, 1], conc: [.75, .90, .98, 1], train: [.93, .96, 1, 1],
  stank: [.50, .63, .82, 1], smen: [.68, .86, .98, 1], sgun: [.68, .86, .98, 1], step: [.45, .60, .85, 1],
  wt: .4, half: 5, works: .8, rweight: .5, sgrow: .01, drain: .02, scale: 91, hold: .092,
};

/** 定錨之間直線內插；第一個之前與 7/5 之後維持兩端的值。 */
export function at(v: Curve, t: number): number {
  if (t <= ANCHOR[0]) return v[0];
  for (let i = 1; i < ANCHOR.length; i++) {
    const a = ANCHOR[i - 1], b = ANCHOR[i];
    if (t <= b) return v[i - 1] + (v[i] - v[i - 1]) * (t - a) / (b - a);
  }
  return v[v.length - 1];
}

export function tanks(t: number, p: Params): number {
  const old = LEDGER - PANTHER - RECEIVED * (1 - at(p.recv, t)) - FERDINAND * Number(t < JUN12);
  const fresh = PANTHER * Math.min(1, Math.max(0, (t - JUN28) / -JUN28));
  const ready = p.new1 - (p.new1 - p.new0) * 2 ** (-Math.max(0, t) / 7 / p.newhalf);
  return old * at(p.old, t) + fresh * ready;
}

export function attack(t: number, p: Params): number {
  const w = p.wt, o = (1 - p.wt) / 2;
  const mix = (tanks(t, p) / tanks(0, p)) ** w * at(p.gmen, t) ** o * at(p.ggun, t) ** o;
  const left = (1 - p.drain) ** (Math.max(0, t - JUL10) / 7);
  return p.scale * mix * at(p.conc, t) * at(p.train, t) * left;
}

/** 工事進度，0 到 1 以上；7/5 是 1。 */
export const works = (t: number, p: Params): number => dug(t, p) / dug(0, p);
const dug = (t: number, p: Params) => 1 - 2 ** (-(t - APR1) / 7 / p.half);

export function defense(t: number, p: Params): number {
  const w = p.wt, o = (1 - p.wt) / 2;
  const grow = (1 + p.sgrow) ** (Math.max(0, t) / 7);
  const front = at(p.stank, t) ** w * at(p.smen, t) ** o * at(p.sgun, t) ** o * grow;
  const f = (fr: number, x: number, st: number) => fr * (1 + p.works * works(x, p)) + p.rweight * STEPPE * st;
  return 100 * f(front, t, at(p.step, t) * grow) / f(1, 0, 1);
}

/** 攻防比。守側翼與肩部的兵力是固定的，攻勢再小也省不掉；剩下的才是矛頭。 */
export const ratio = (t: number, p: Params): number => (attack(t, p) - p.hold * p.scale) / defense(t, p);

/** 每個假設在合理範圍內平均分布。每個數字用自己的骰子名稱，增減參數不會改變其他參數的運氣。 */
export function drawParams(seed: number): Params {
  const u = (name: string, lo: number, hi: number, i = 0) => lo + (hi - lo) * roll(seed, `kursk|${name}|${i}`);
  // 後一個時間點不會低於前一個
  const rise = (name: string, ...ranges: [number, number][]) => {
    const out: number[] = [];
    ranges.forEach(([lo, hi], i) => out.push(Math.max(u(name, lo, hi, i), out[i - 1] ?? 0)));
    return [...out, 1];
  };
  return {
    recv: rise('recv', [.2, .45], [.35, .65], [1, 1]),
    old: [u('old', .65, .85, 0), u('old', .7, .88, 1), u('old', .78, .9, 2), u('old', .8, .88, 3)],
    new0: u('new0', .1, .5), new1: u('new1', .5, .8), newhalf: u('newhalf', 2, 8),
    gmen: rise('gmen', [.72, .86], [.80, .90], [.91, .98]),
    ggun: rise('ggun', [.78, .9], [.83, .93], [.91, .98]),
    conc: rise('conc', [.6, .9], [.75, 1], [.94, 1]),
    train: rise('train', [.85, 1], [.88, 1], [.96, 1]),
    stank: rise('stank', [.4, .6], [.55, .75], [.75, .92]),
    smen: rise('smen', [.58, .78], [.78, .92], [.93, 1]),
    sgun: rise('sgun', [.5, .8], [.7, .95], [.88, 1]),
    step: rise('step', [.3, .6], [.4, .8], [.7, 1]),
    wt: u('wt', .25, .55), half: u('half', 3, 15), works: u('works', .4, 1.2), rweight: u('rweight', .25, .75),
    sgrow: u('sgrow', 0, .02), drain: u('drain', 0, .04), scale: 91, hold: u('hold', .05, .2),
  };
}

const FIRST_DAY = -77; // 4/19
export const dayOf = (week: number): number => FIRST_DAY + 7 * week;
export const WEEKS: readonly number[] = Array.from({ length: 16 }, (_, w) => w); // 到 8/2
export const EARLIEST_WEEK = 2; // 5/3，來源最早可進攻日
