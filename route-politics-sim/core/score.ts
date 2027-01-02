// 結算：四面成績單，不給總分（docs/MODEL.md 第 8 節）。
import { demand, timeGainMinutes } from './demand.ts';
import { selfLiquidation, stationAlone } from './finance.ts';
import { constructionDelayPerDay } from './metro.ts';

/** 一季的天數（施工期交通衝擊換算用）。 */
export const DAYS_PER_Q = 91;
import { ridership } from './sim.ts';
import type { Content, State } from './types.ts';

export interface Scorecard {
  transport: {
    new_hsr_riders: number; local_gain_hours: number; through_loss_hours: number; net_hours: number; entries: Record<string, number>;
    /** 劇本 B：施工期間沿線多花的時間（人時，整段施工合計）與各線施工季數；劇本 A 都是 0。 */
    construction_hours: number; construction_q: Record<string, number>;
  };
  finance: { spent: number; balance: number; stations: { station: string; spent: number; reported_sl: number; true_sl: number }[] };
  fairness: { mean_access: number; worst_zone: string; worst_access: number };
  politics: { won: number; held: number; trust: number; successor_changes: number };
  ledger: { who: string; gain: string }[];
}

/** 每個地區到最近已營運高鐵站的分鐘。 */
export function nearestAccess(content: Content, open: ReadonlySet<string>, shuttles: readonly string[] = []): Record<string, number> {
  const out: Record<string, number> = {};
  for (const z of content.scenario.zones) {
    let best = Infinity;
    for (const s of content.scenario.stations) {
      const t = z.access[s.id];
      if (t === undefined || (!s.existing && !open.has(s.id))) continue;
      const cut = shuttles.includes(z.county) && s.existing && t > 30 ? content.params.shuttle_cut : 0;
      best = Math.min(best, t - cut);
    }
    out[z.id] = best === Infinity ? content.params.no_access : best; // 劇本 B 通車前沒有捷運站
  }
  return out;
}

export function scorecard(s: State, content: Content): Scorecard {
  const p = content.params;
  const r = ridership(s, content);
  const open = new Set(r.open);
  const base = demand(content, new Set());
  const now = demand(content, open, { shuttles: s.shuttles });
  const local = timeGainMinutes(base, now, p) / 60;
  const spent = s.projects.reduce((x, pr) => x + pr.spent, 0) + s.other_spent;
  const acc = nearestAccess(content, open, s.shuttles);
  const zones = content.scenario.zones;
  const pop = zones.reduce((x, z) => x + z.pop, 0);
  const worst = zones.reduce((a, z) => (acc[z.id] > acc[a.id] ? z : a), zones[0]);
  const stations = s.projects.filter((pr) => pr.spent > 0).map((pr) => {
    const c = content.scenario.candidates.find((x) => x.station === pr.station)!;
    const alone = stationAlone(content, pr.station);
    return { station: pr.station, spent: pr.spent, reported_sl: pr.reported_sl, true_sl: selfLiquidation(c, alone.new_riders, 0, c.true_cost, p).true_sl };
  });
  const construction_q: Record<string, number> = {};
  let construction_hours = 0;
  if (content.scenario.kind === 'metro') for (const pr of s.projects) {
    if (!pr.build_q) continue;
    construction_q[pr.station] = pr.build_q;
    construction_hours += pr.build_q * DAYS_PER_Q * constructionDelayPerDay(content, pr.station, pr.form);
  }
  const ledger: Scorecard['ledger'] = [];
  for (const z of zones) {
    const before = nearestAccess(content, new Set())[z.id];
    if (acc[z.id] < before) ledger.push({ who: z.name, gain: content.scenario.kind === 'metro' && before === p.no_access ? `有捷運可以搭，到站約 ${acc[z.id]} 分鐘` : `到高鐵站從 ${before} 分鐘縮短到 ${acc[z.id]} 分鐘` });
  }
  if (r.through_loss_hours > 0) ledger.push({ who: '經過新站的停靠列車旅客', gain: `每天合計多花 ${Math.round(r.through_loss_hours)} 人時` });
  if (construction_hours > 0) ledger.push({ who: '施工期間的沿線通勤者', gain: `施工期間合計多花約 ${Math.round(construction_hours / 1e4)} 萬人時` });
  if (spent > 0) ledger.push({ who: content.scenario.kind === 'metro' ? '中央與市府的納稅人' : '全國納稅人', gain: `付了 ${spent.toFixed(1)} 億元` });
  const forced = s.projects.filter((pr) => pr.k === 1 && pr.land_paid).length;
  if (forced) ledger.push({ who: '被徵收戶', gain: `${forced} 個站用公告現值強制徵收` });
  const land = s.projects.filter((pr) => pr.phase === 'open').length;
  if (land) ledger.push({ who: '站區地主與開發商', gain: `${land} 個站區地價上漲的機會` });
  return {
    transport: { new_hsr_riders: now.hsr - base.hsr, local_gain_hours: local, through_loss_hours: r.through_loss_hours, net_hours: local - r.through_loss_hours, entries: r.entries, construction_hours, construction_q },
    finance: { spent, balance: s.budget, stations },
    fairness: { mean_access: zones.reduce((x, z) => x + acc[z.id] * z.pop, 0) / pop, worst_zone: worst.name, worst_access: acc[worst.id] },
    politics: { won: s.elections.filter((e) => e.won).length, held: s.elections.length, trust: s.trust, successor_changes: s.successor_changes },
    ledger,
  };
}
