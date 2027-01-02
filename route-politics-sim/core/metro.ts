// 劇本 B 的捷運運量（docs/MODEL.md 第 13 節）：都市通勤，每區往每一區的旅次在捷運和其他運具之間選。
// 和劇本 A 共用巢式 logit（nestedShares）與時間、費用、轉乘係數 a、b、c。
import { nestedShares, type DemandResult, type ZoneDirResult } from './demand.ts';
import type { Content, Form, ZoneDef } from './types.ts';

/** 兩區中心的直線距離（公里）。同一區內用 m_intra_km。 */
export function distanceKm(a: ZoneDef, b: ZoneDef, content: Content): number {
  if (a.id === b.id) return content.params.m_intra_km;
  return Math.hypot(a.xy![0] - b.xy![0], a.xy![1] - b.xy![1]) * content.params.m_km_per_unit;
}

export interface MetroOption { key: string; lines: string[]; ride_km: number; transfers: number; time: number; cost: number; u: number }

/** i 區到 j 區可以搭的捷運（同一條線直達，或在轉乘區換線一次）。 */
export function metroOptions(content: Content, i: ZoneDef, j: ZoneDef, open: ReadonlySet<string>): MetroOption[] {
  if (i.id === j.id) return [];
  const p = content.params;
  const sc = content.scenario;
  const t = sc.zones.find((z) => z.id === sc.transfer_zone);
  const out: MetroOption[] = [];
  const make = (key: string, lines: string[], ride: number, transfers: number): MetroOption => {
    const time = i.access[lines[0]] + p.m_wait + (ride / p.m_speed) * 60 + transfers * p.m_transfer_min + j.access[lines[lines.length - 1]];
    const cost = Math.min(p.m_fare_max, p.m_fare_base + p.m_fare_km * ride);
    return { key, lines, ride_km: ride, transfers, time, cost, u: p.m_asc - p.a * time - p.b * cost - p.c * transfers };
  };
  for (const L of sc.stations.map((s) => s.id)) {
    if (!open.has(L) || i.line_km?.[L] === undefined || j.line_km?.[L] === undefined) continue;
    out.push(make(L, [L], Math.abs(i.line_km[L] - j.line_km[L]), 0));
  }
  if (!out.length && t) {
    for (const A of sc.stations.map((s) => s.id)) for (const B of sc.stations.map((s) => s.id)) {
      if (A === B || !open.has(A) || !open.has(B)) continue;
      const ia = i.line_km?.[A], ta = t.line_km?.[A], tb = t.line_km?.[B], jb = j.line_km?.[B];
      if (ia === undefined || ta === undefined || tb === undefined || jb === undefined) continue;
      out.push(make(`${A}>${B}`, [A, B], Math.abs(ia - ta) + Math.abs(tb - jb), 1));
    }
  }
  return out;
}

/** 其他運具（機車、汽車、公車合成一個選項）。 */
export function otherUtility(content: Content, km: number): { time: number; cost: number; u: number } {
  const p = content.params;
  const time = (km / p.m_speed_other) * 60 + p.m_other_fixed;
  const cost = p.m_other_cost_km * km;
  return { time, cost, u: -p.a * time - p.b * cost };
}

/**
 * 施工期交通衝擊（劇本 B）：一條線施工的每一季，沿線各區的旅次有 m_build_share 要繞路或塞車，
 * 每次多花 m_build_delay_min 分鐘；全地下（路面開挖）和全高架（只占分隔島）各乘一個倍數。回傳人時/日。
 */
export function constructionDelayPerDay(content: Content, line: string, form: Form | null): number {
  const p = content.params;
  const f = form === 'underground' ? p.form_impact_under : form === 'elevated' ? p.form_impact_elev : 1;
  const trips = content.scenario.zones.filter((z) => z.access[line] !== undefined).reduce((x, z) => x + z.pop * 1e4 * p.m_trip_rate, 0);
  return (trips * p.m_build_share * p.m_build_delay_min * f) / 60;
}

/** 成熟後的每日運量。entries 是各線的搭乘人次（轉乘旅客兩條線都算一次）；hsr 欄位放捷運旅次。 */
export function metroDemand(content: Content, open: ReadonlySet<string>): DemandResult {
  const p = content.params;
  const zones = content.scenario.zones;
  const entries: Record<string, number> = Object.fromEntries(content.scenario.stations.map((s) => [s.id, 0]));
  let other = 0, metro = 0;
  const out: DemandResult['zones'] = {};
  for (const i of zones) {
    const T = i.pop * 1e4 * p.m_trip_rate;
    const w = zones.map((j) => (j.jobs ?? 0) * Math.exp(-distanceKm(i, j, content) / p.m_d0));
    const W = w.reduce((a, b) => a + b, 0);
    const per: Record<string, ZoneDirResult> = {};
    zones.forEach((j, k) => {
      const trips = W ? (T * w[k]) / W : 0;
      const opts = metroOptions(content, i, j, open);
      const o = otherUtility(content, distanceKm(i, j, content));
      const { shares, logsum } = nestedShares(opts.map((x) => ({ key: x.key, u: x.u })), o.u, p.mu);
      for (const x of opts) {
        const n = trips * (shares[x.key] ?? 0);
        metro += n;
        for (const L of x.lines) entries[L] += n;
      }
      other += trips * (shares.other ?? 0);
      per[j.id] = { trips, shares, logsum };
    });
    out[i.id] = per;
  }
  return { entries, other, hsr: metro, zones: out, through_loss_hours: 0 };
}
