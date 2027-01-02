// T05 運量模組（docs/MODEL.md 第 3 節）：巢式 logit 選運具與車站、開通後爬升、過路旅客損失。
import type { Content, Dir, Params, StationDef, ZoneDef } from './types.ts';
import { DIRS } from './types.ts';
import { metroDemand } from './metro.ts';

const EGRESS = 15; // 離站時間（分鐘），高鐵與其他運具相同
const OTHER_ACCESS = 10; // 到台鐵站或客運站
const OTHER_WAIT = 15;

export interface DemandOptions {
  /** 新站讓停靠列車變慢，回饋到經過該站的旅客（第 3.3 節）。紙上推演沒有算這一項。 */
  feedback?: boolean;
  /** 做了台中站快捷接駁的縣。 */
  shuttles?: readonly string[];
}

export interface Alternative { key: string; time: number; cost: number; transfers: number; u: number }

export interface ZoneDirResult {
  trips: number; // 該方向每日長途出發旅次
  shares: Record<string, number>; // 'other' 或 stationId
  logsum: number;
}

export interface DemandResult {
  entries: Record<string, number>; // 各站每日進站（只算劇本裡的地區出發）
  other: number;
  hsr: number; // 劇本 B 是捷運旅次
  /** 地區 → 方向（劇本 A 是北、南；劇本 B 是目的地區）→ 結果。 */
  zones: Record<string, Record<string, ZoneDirResult>>;
  through_loss_hours: number; // 每日
}

export const stopShare = (stopsPerDay: number, p: Params) => stopsPerDay / p.trains_day;

/** 巢式 logit：高鐵各站一巢，其他運具單獨一巢。mu = 1 等於多項 logit。 */
export function nestedShares(hsr: { key: string; u: number }[], uOther: number, mu: number): { shares: Record<string, number>; logsum: number } {
  const shares: Record<string, number> = {};
  if (!hsr.length) return { shares: { other: 1 }, logsum: uOther };
  const top = Math.max(...hsr.map((h) => h.u / mu)); // 數值穩定
  const sum = hsr.reduce((s, h) => s + Math.exp(h.u / mu - top), 0);
  const iHsr = mu * (Math.log(sum) + top);
  const m = Math.max(iHsr, uOther);
  const pHsr = Math.exp(iHsr - m) / (Math.exp(iHsr - m) + Math.exp(uOther - m));
  shares.other = 1 - pHsr;
  for (const h of hsr) shares[h.key] = (pHsr * Math.exp(h.u / mu - top)) / sum;
  return { shares, logsum: m + Math.log(Math.exp(iHsr - m) + Math.exp(uOther - m)) };
}

/** 在 stations 裡，從 index 往 dir 方向要經過的新開站讓停靠列車多花的分鐘。 */
function feedbackMinutes(content: Content, open: ReadonlySet<string>, index: number, dir: Dir): number {
  const { scenario, params } = content;
  let extra = 0;
  scenario.stations.forEach((s, j) => {
    if (s.existing || !open.has(s.id)) return;
    if (dir === 'north' ? j < index : j > index) {
      const cand = scenario.candidates.find((c) => c.station === s.id);
      extra += params.dwell * stopShare(cand?.stops_per_day ?? params.stops_chw, params);
    }
  });
  return extra;
}

function access(zone: ZoneDef, station: StationDef, content: Content, shuttles: readonly string[]): number {
  let t = zone.access[station.id];
  if (shuttles.includes(zone.county) && station.existing) {
    // 接駁只幫到離既有站最遠、超過 30 分鐘的地區，而且只針對最近的既有站
    const nearest = Math.min(...content.scenario.stations.filter((s) => s.existing && zone.access[s.id] !== undefined).map((s) => zone.access[s.id]));
    if (t === nearest && t > 30) t -= content.params.shuttle_cut;
  }
  return t;
}

export function alternatives(content: Content, zone: ZoneDef, dir: Dir, open: ReadonlySet<string>, opts: DemandOptions = {}): { hsr: Alternative[]; other: Alternative } {
  const p = content.params;
  const shuttles = opts.shuttles ?? [];
  const hsr: Alternative[] = [];
  content.scenario.stations.forEach((s, i) => {
    if (zone.access[s.id] === undefined) return;
    if (!s.existing && !open.has(s.id)) return;
    const acc = access(zone, s, content, shuttles);
    const ivt = s.ivt![dir] + (opts.feedback === false ? 0 : feedbackMinutes(content, open, i, dir));
    const time = acc + s.wait + ivt + EGRESS;
    const cost = s.fare![dir] + p.acc_cost * acc;
    hsr.push({ key: s.id, time, cost, transfers: 1, u: p.asc_hsr - p.a * time - p.b * cost - p.c * 1 });
  });
  const o = zone.other![dir];
  const time = OTHER_ACCESS + OTHER_WAIT + o.ivt + EGRESS;
  const cost = o.fare + p.acc_cost * OTHER_ACCESS;
  return { hsr, other: { key: 'other', time, cost, transfers: 0, u: -p.a * time - p.b * cost } };
}

/** 成熟後（不含爬升與背景成長）的每日運量。open = 已開通的新站。 */
export function demand(content: Content, open: ReadonlySet<string>, opts: DemandOptions = {}): DemandResult {
  if (content.scenario.kind === 'metro') return metroDemand(content, open);
  const p = content.params;
  const entries: Record<string, number> = {};
  for (const s of content.scenario.stations) entries[s.id] = 0;
  let other = 0;
  const zones: DemandResult['zones'] = {};
  for (const z of content.scenario.zones) {
    const perDir = {} as Record<Dir, ZoneDirResult>;
    for (const dir of DIRS) {
      const trips = z.pop * 1e4 * p.g * (dir === 'north' ? p.split_n : 1 - p.split_n);
      const alt = alternatives(content, z, dir, open, opts);
      const { shares, logsum } = nestedShares(alt.hsr, alt.other.u, p.mu);
      for (const [k, sh] of Object.entries(shares)) {
        if (k === 'other') other += trips * sh;
        else entries[k] += trips * sh;
      }
      perDir[dir] = { trips, shares, logsum };
    }
    zones[z.id] = perDir;
  }
  let loss = 0;
  for (const c of content.scenario.candidates) {
    if (open.has(c.station)) loss += (p.through * stopShare(c.stops_per_day, p) * p.dwell) / 60;
  }
  const hsr = Object.values(entries).reduce((s, v) => s + v, 0);
  return { entries, other, hsr, zones, through_loss_hours: loss };
}

/** 開通後第 q 季的實際運量比例：爬升 × 背景成長。 */
export function rampFactor(quartersOpen: number, p: Params): number {
  if (quartersOpen <= 0) return 0;
  return (1 - Math.exp(-quartersOpen / p.tau)) * (1 + p.g_bg) ** (quartersOpen / 4);
}

/**
 * 兩個方案之間，劇本地區旅客的時間得失（分鐘/日，正值 = 省時間）。
 * 用巢式 logit 的 logsum 差除以時間係數，這是運具選擇模型的標準做法。
 */
export function timeGainMinutes(before: DemandResult, after: DemandResult, p: Params): number {
  let total = 0;
  for (const [zid, dirs] of Object.entries(after.zones)) {
    for (const [dir, r] of Object.entries(dirs)) total += (r.trips * (r.logsum - before.zones[zid][dir].logsum)) / p.a;
  }
  return total;
}
