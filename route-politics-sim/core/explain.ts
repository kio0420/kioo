// 「每個數字都能點開看算法」（規格第 6 節）。回傳公式與代入的數字，畫面只負責顯示。
// 遊戲進行中不洩漏玩家看不到的真實值（真實運量、真實經費），結算時才顯示。
import { electionOf, relevance } from './sim.ts';
import { annuity } from './finance.ts';
import type { Content, Project, State } from './types.ts';

export interface Explanation { title: string; formula: string; lines: string[] }
const f1 = (x: number) => x.toFixed(1);
const f2 = (x: number) => x.toFixed(2);

export function explainElection(s: State, c: Content): Explanation {
  const p = c.params;
  const r = electionOf(s, c);
  const lines = [...c.scenario.zones, ...c.scenario.voters].map((z) => `${z.name}：${z.seats} 席，支持度 ${f1(s.support[z.id])}，貢獻 ${f2(p.kappa * (z.seats / p.seats_total) * (s.support[z.id] - 50))}`);
  return {
    title: '如果現在選舉',
    formula: `得票 = 全國背景 ${f1(s.background)} + κ ${p.kappa} × Σ（席次 / ${p.seats_total}）×（支持度 − 50）= ${f2(r.vote)}；連任機率 = Φ((得票 − 50) / ${p.sigma_e}) = ${(r.p_win * 100).toFixed(0)}%`,
    lines,
  };
}

export function explainSupport(s: State, c: Content, zoneId: string): Explanation {
  const p = c.params;
  const z = c.scenario.zones.find((x) => x.id === zoneId) ?? c.scenario.voters.find((x) => x.id === zoneId)!;
  const zone = c.scenario.zones.find((x) => x.id === zoneId);
  const rel = zone ? c.scenario.candidates.map((cd) => `${c.scenario.stations.find((st) => st.id === cd.station)!.name}站相關度 ${relevance(zone, cd.station, c)}`).join('、') : '外縣市，只受全國背景影響';
  return {
    title: `${z.name}的支持度 ${f1(s.support[zoneId])}`,
    formula: `下一季 = 本季 + 好處 − 徵收衝擊 − 施工不便 − 延宕失望 + 承諾兌現 − 否決失望 − ${p.lambda} ×（本季 − 50）`,
    lines: [
      `好處只在宣布（${p.pulse_announce}）、核定（${p.pulse_approve}）、動工（${p.pulse_break}）、通車（${p.pulse_open}）時出現，乘上相關度。`,
      `相關度：同縣且 20 分鐘內 = 1，同縣 = 0.5，外縣 = 0。${rel}。`,
      zone ? `期待設站的程度 ${f2(s.expect[zone.id])}：否決時扣 ${p.veto} × 期待，之後期待打 ${p.expect_decay} 折。` : '',
    ].filter(Boolean),
  };
}

export function explainStall(s: State, c: Content, pr: Project): Explanation {
  const p = c.params;
  return {
    title: '這一季卡住的機率',
    formula: `基礎 ${p.stall_base} ×（1 + 反對團體影響力）×（1 + (60 − 信任 ${f1(s.trust)}) / 40）${pr.phase === 'build' ? ` + 地質風險 ${f2(pr.risks.settlement)}` : ''}`,
    lines: ['反對團體：立場低於 −30 而且在意這個階段的團體（環評看環保團體、徵收與施工看被徵收戶、核定看財政機關、首長看自己的縣）。', '信任越低，之後每個案子越容易卡住。'],
  };
}

export function explainReport(pr: Project, c: Content): Explanation {
  const p = c.params;
  return {
    title: '顧問報告怎麼來的',
    formula: '報告運量 = 真實期望 ×（1 + 樂觀偏誤）；報告經費 = 真實經費 ×（1 − 低估偏誤）',
    lines: [
      `樂觀偏誤 = ${p.bias_base}，委託時地方首長立場高於 50 再加 ${p.bias_press}，加上隨機誤差。國外研究：十個鐵路案有九個高估運量，平均高估 106%（M-02）。`,
      pr.consulted_twice ? `你請了第二家顧問：誤差變成標準差 ${p.consult2_sigma} 的隨機值，經費低估縮小到三分之一。` : '請第二家顧問可以縮小誤差，要花 0.3 億和 1 季。',
      `報告自償率 = （政府拿到的票收 + 站區開發收入）現值 ÷（報告經費 + 用地）；財政機關看這個數字，低於 ${(p.sl_threshold * 100).toFixed(0)}% 會退回。`,
    ],
  };
}

export function explainSelfLiquidation(c: Content, station: string, newRiders: number, trueSl: number): Explanation {
  const p = c.params;
  const cd = c.scenario.candidates.find((x) => x.station === station)!;
  const fare = ((newRiders * p.avg_fare * 365 * p.gov_fare_share) / 1e8) * annuity(p);
  return {
    title: '實際自償率',
    formula: `（票收 ${f2(fare)} 億 + 站區收入 ${cd.area_rev_report} 億 × 實現率 ${p.rev_real}）÷（站體 ${cd.true_cost} 億 + 用地 ${cd.land} 億）= ${(trueSl * 100).toFixed(1)}%`,
    lines: [
      `票收 = 新增旅客 ${Math.round(newRiders)} 人/日 × 平均票價 ${p.avg_fare} × 365 × 歸政府 ${p.gov_fare_share} × ${p.horizon} 年年金現值（折現率 ${p.discount}）。`,
      '站區收入實現率的下限參考：監察院查到高鐵站區聯外計畫自償收入只達成 2.94%（F-267）。',
    ],
  };
}

export function explainThroughLoss(c: Content, open: string[]): Explanation {
  const p = c.params;
  const lines = c.scenario.candidates.filter((cd) => open.includes(cd.station)).map((cd) =>
    `${c.scenario.stations.find((s) => s.id === cd.station)!.name}站：${p.through} 人 × ${cd.stops_per_day}/${p.trains_day} 班停靠 × ${p.dwell} 分 ÷ 60 = ${Math.round((p.through * (cd.stops_per_day / p.trains_day) * p.dwell) / 60)} 人時`);
  return {
    title: '過路旅客每天多花的時間',
    formula: '每站：過路旅客 × 停靠比例 × 每站延誤 ÷ 60',
    lines: lines.length ? lines : ['沒有新站通車，沒有損失。'],
  };
}

export function explainTimeGain(c: Content): Explanation {
  return {
    title: '劇本地區省下的時間',
    formula: 'Σ 各區各方向旅次 ×（設站後的 logsum − 沒設站的 logsum）÷ 時間係數 a ÷ 60',
    lines: [`logsum 是巢式 logit 所有選項的綜合吸引力；除以時間係數 a = ${c.params.a} 換成分鐘。票價和轉乘的改變也會換算成分鐘。`],
  };
}

export function explainFairness(): Explanation {
  return {
    title: '公平',
    formula: '各區到最近一個營運中高鐵站的分鐘，依人口加權平均；另外列出最遠的一區',
    lines: ['接駁會讓離既有站超過 30 分鐘的地區縮短時間。'],
  };
}
