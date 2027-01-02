// 歷史空運調度 T08（Opus 設計）：共用機隊妥善率、維修積欠、機組疲勞與事故風險模型
// 公式（SPEC §5.1）：
//   可用飛機 = 機隊 − 維修中 − 損失
//   事故風險 = 基礎 × 機型 × 天氣 × 疲勞 × 維修積欠
// 核心設計約束：不存在免費提高噸數的方法；延後維修或壓榨機組短期增產，幾週後故障與事故必然追上來。

export interface FleetOpsState {
  readonly fleet_total: number;
  readonly in_maintenance: number;
  readonly lost: number;
  /** 累積維修積欠（0 = 正常，> 0 代表延後檢修的未完成檢修機次） */
  readonly maintenance_debt: number;
  /** 機組疲勞度 0..1 */
  readonly crew_fatigue: number;
  /** 累積飛時（供定期大檢追蹤） */
  readonly accumulated_flight_hours: number;
}

export interface OpsPolicy {
  /** 維修人力投入係數 0.4（壓縮檢修拼架次）.. 1.5（加派檢修） */
  readonly maintenance_effort: number;
  /** 機組休息比例 0（連飛不休）.. 1（充裕輪休） */
  readonly crew_rest_level: number;
  /** 單架平均每趟飛時（h） */
  readonly hours_per_sortie: number;
  /** 機型風險倍數（例如 C-47 = 1.0、C-46 = 1.35、C-87 = 4.8、C-54 = 0.7） */
  readonly aircraft_risk_multiplier: number;
  /** 單趟基礎事故率（例如早期 0.0018、成熟期 0.00045） */
  readonly base_accident_rate_per_sortie: number;
  /** 每飛行多少小時需要進廠檢修（預設 50 h） */
  readonly inspection_interval_h?: number;
}

export interface OpsStepResult {
  readonly next_state: FleetOpsState;
  readonly available_aircraft: number;
  readonly accident_prob_per_sortie: number;
  readonly expected_accidents: number;
  readonly maintenance_debt_multiplier: number;
  readonly fatigue_multiplier: number;
}

export function availableAircraft(state: FleetOpsState): number {
  return Math.max(0, state.fleet_total - state.in_maintenance - state.lost);
}

/**
 * 計算單日結束後的維修排程、疲勞累積與當日單趟事故風險。
 * @param state 當日開盤機隊狀態
 * @param sortiesFlown 當日實際出勤架次
 * @param weatherRiskMult 天氣風險係數（1.0 起跳）
 * @param policy 玩家或戰役設定的後勤與休息政策
 * @param newLosses 當日實際發生的損失架數（由呼叫端依固定種子擲骰決定）
 */
export function stepFleetOperations(
  state: FleetOpsState,
  sortiesFlown: number,
  weatherRiskMult: number,
  policy: OpsPolicy,
  newLosses = 0,
): OpsStepResult {
  const intervalH = policy.inspection_interval_h ?? 50;
  const eff = Math.max(0.35, Math.min(1.6, policy.maintenance_effort));
  const rest = Math.max(0, Math.min(1, policy.crew_rest_level));

  const availBefore = availableAircraft(state);
  const activeFleet = Math.max(1, state.fleet_total - state.lost);
  const utilization = Math.min(2.5, sortiesFlown / Math.max(1, availBefore));

  // 1. 疲勞更新：高出勤率且低休息時迅速累積，低出勤且高休息時緩慢恢復
  const fatigueGain = utilization * 0.085 * (1.25 - 0.75 * rest);
  const fatigueRecovery = 0.03 + 0.065 * rest;
  const nextFatigue = Math.max(0, Math.min(1, state.crew_fatigue + fatigueGain - fatigueRecovery));

  // 2. 維修與檢修積欠：每飛滿 intervalH 小時產生 1 單位檢修需求；維修人力不足時先積欠（短期可多飛），積欠高了會觸發非計畫故障強制停飛
  const dailyHours = sortiesFlown * policy.hours_per_sortie;
  const requiredInspections = dailyHours / intervalH;
  const scheduledMaintenance = requiredInspections * eff;
  const newDebt = Math.max(0, state.maintenance_debt + (requiredInspections - scheduledMaintenance));
  // 若維修人力 > 1.0 且有積欠，多餘人力逐步消化積欠
  const debtCleared = eff > 1.0 ? Math.min(newDebt, (eff - 1.0) * Math.max(1, activeFleet * 0.04)) : 0;
  const nextDebt = Math.max(0, newDebt - debtCleared);

  // 非計畫故障停飛：積欠相對於機隊規模越大，越多飛機被迫停飛大修
  const debtRatio = nextDebt / activeFleet;
  const unscheduledBreakdowns = Math.floor(activeFleet * Math.min(0.45, debtRatio * 0.55));
  const routineInMaint = Math.round(
    Math.min(activeFleet * 0.35, activeFleet * 0.08 + scheduledMaintenance * 1.2),
  );

  const nextLost = Math.min(state.fleet_total, state.lost + Math.max(0, newLosses));
  const surviving = state.fleet_total - nextLost;
  const nextInMaint = Math.min(surviving, Math.max(0, routineInMaint + unscheduledBreakdowns));

  // 3. 事故風險倍數（疲勞與維修積欠皆呈非線性放大）
  const fatigueMult = 1 + 2.4 * nextFatigue * nextFatigue;
  const maintDebtMult = 1 + 3.2 * debtRatio + 4.0 * debtRatio * debtRatio;
  const accidentProb = Math.min(
    0.25,
    policy.base_accident_rate_per_sortie *
      policy.aircraft_risk_multiplier *
      weatherRiskMult *
      fatigueMult *
      maintDebtMult,
  );

  const nextState: FleetOpsState = {
    fleet_total: state.fleet_total,
    in_maintenance: nextInMaint,
    lost: nextLost,
    maintenance_debt: +nextDebt.toFixed(3),
    crew_fatigue: +nextFatigue.toFixed(4),
    accumulated_flight_hours: +(state.accumulated_flight_hours + dailyHours).toFixed(2),
  };

  return {
    next_state: nextState,
    available_aircraft: availableAircraft(nextState),
    accident_prob_per_sortie: accidentProb,
    expected_accidents: sortiesFlown * accidentProb,
    maintenance_debt_multiplier: +maintDebtMult.toFixed(3),
    fatigue_multiplier: +fatigueMult.toFixed(3),
  };
}
