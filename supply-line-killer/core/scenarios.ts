import { runCampaignSimulation } from './simulation';
import type {
  MarchOrder,
  SimulationConfig,
  SimulationResult,
} from './types';

/**
 * Pure, campaign-agnostic operational scenario evaluator (T10).
 * Never scores or gamifies human casualties; evaluates clear operational
 * criteria (reach, hold duration, intact supply chain, surviving combat force).
 */

export interface PlayerPlan {
  readonly targetDistanceKm: number;
  readonly advancePaceKmPerDay: number;
  readonly holdDays: number;
  readonly retreatPaceKmPerDay: number;
  readonly depotCount: number;
}

export interface PlanBounds {
  readonly minTargetKm: number;
  readonly maxTargetKm: number;
  readonly minAdvancePace: number;
  readonly maxAdvancePace: number;
  readonly minHoldDays: number;
  readonly maxHoldDays: number;
  readonly minRetreatPace: number;
  readonly maxRetreatPace: number;
  readonly minDepots: number;
  readonly maxDepots: number;
}

export interface ScenarioObjective {
  readonly minPeakDistanceKm: number;
  readonly minHoldDaysAtTarget: number;
  readonly requireReturnToBase: boolean;
  readonly maxReturnDistanceKm?: number;
  readonly requireNoChainBreak: boolean;
  readonly minFinalFrontTroops: number;
  readonly minFinalTotalTroops?: number;
}

export interface ObjectiveCheck {
  readonly key: string;
  readonly passed: boolean;
  readonly actual: number;
  readonly required: number;
}

export interface ScenarioEvaluation {
  readonly passed: boolean;
  readonly checks: readonly ObjectiveCheck[];
  readonly simulation: SimulationResult;
  readonly depotDistancesKm: readonly number[];
  readonly orders: readonly MarchOrder[];
}

export function clampPlan(plan: PlayerPlan, bounds: PlanBounds): PlayerPlan {
  const clamp = (v: number, lo: number, hi: number): number =>
    Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
  return {
    targetDistanceKm: Math.round(clamp(plan.targetDistanceKm, bounds.minTargetKm, bounds.maxTargetKm)),
    advancePaceKmPerDay: Number(clamp(plan.advancePaceKmPerDay, bounds.minAdvancePace, bounds.maxAdvancePace).toFixed(2)),
    holdDays: Math.round(clamp(plan.holdDays, bounds.minHoldDays, bounds.maxHoldDays)),
    retreatPaceKmPerDay: Number(clamp(plan.retreatPaceKmPerDay, bounds.minRetreatPace, bounds.maxRetreatPace).toFixed(2)),
    depotCount: Math.round(clamp(plan.depotCount, bounds.minDepots, bounds.maxDepots)),
  };
}

export function buildOrdersFromPlan(
  plan: PlayerPlan,
  requireReturnToBase: boolean,
  maxTotalDays = 240,
): MarchOrder[] {
  const advanceDays =
    plan.targetDistanceKm <= 0 || plan.advancePaceKmPerDay <= 0
      ? 0
      : Math.min(maxTotalDays, Math.ceil(plan.targetDistanceKm / plan.advancePaceKmPerDay));

  const orders: MarchOrder[] = [];
  if (advanceDays > 0) {
    orders.push({
      action: 'advance',
      days: advanceDays,
      paceKmPerDay: plan.advancePaceKmPerDay,
      targetKm: plan.targetDistanceKm,
    });
  }

  const remainingAfterAdv = Math.max(0, maxTotalDays - advanceDays);
  const holdDays = Math.min(remainingAfterAdv, Math.max(0, plan.holdDays));
  if (holdDays > 0) {
    orders.push({ action: 'hold', days: holdDays });
  }

  if (requireReturnToBase && plan.targetDistanceKm > 0 && plan.retreatPaceKmPerDay > 0) {
    const remainingAfterHold = Math.max(0, maxTotalDays - advanceDays - holdDays);
    // Allow generous retreat days (1.4x) to account for seasonal slowdown
    const retreatDays = Math.min(
      remainingAfterHold,
      Math.ceil((plan.targetDistanceKm / plan.retreatPaceKmPerDay) * 1.45),
    );
    if (retreatDays > 0) {
      orders.push({
        action: 'retreat',
        days: retreatDays,
        paceKmPerDay: plan.retreatPaceKmPerDay,
        targetKm: 0,
      });
    }
  }

  if (orders.length === 0) {
    orders.push({ action: 'hold', days: 1 });
  }

  return orders;
}

export function buildEvenDepots(targetDistanceKm: number, depotCount: number): number[] {
  if (depotCount <= 0 || targetDistanceKm <= 0) return [];
  const step = targetDistanceKm / (depotCount + 1);
  return Array.from({ length: depotCount }, (_, i) => Math.round(step * (i + 1)));
}

export function evaluateScenario(
  baseConfig: Omit<SimulationConfig, 'depotDistancesKm' | 'orders'>,
  plan: PlayerPlan,
  bounds: PlanBounds,
  objective: ScenarioObjective,
): ScenarioEvaluation {
  const safePlan = clampPlan(plan, bounds);
  const depotDistancesKm = buildEvenDepots(safePlan.targetDistanceKm, safePlan.depotCount);
  const orders = buildOrdersFromPlan(safePlan, objective.requireReturnToBase);

  const simulation = runCampaignSimulation({
    ...baseConfig,
    depotDistancesKm,
    orders,
  });

  const holdDaysAtTarget = simulation.days.filter(
    (d) => d.action === 'hold' && d.positionKm >= objective.minPeakDistanceKm - 1,
  ).length;

  const checks: ObjectiveCheck[] = [
    {
      key: 'peak_distance',
      passed: simulation.summary.peakDistanceKm >= objective.minPeakDistanceKm - 1,
      actual: Math.round(simulation.summary.peakDistanceKm),
      required: objective.minPeakDistanceKm,
    },
    {
      key: 'hold_days',
      passed: holdDaysAtTarget >= objective.minHoldDaysAtTarget,
      actual: holdDaysAtTarget,
      required: objective.minHoldDaysAtTarget,
    },
    {
      key: 'final_front_troops',
      passed: simulation.summary.finalFrontTroops >= objective.minFinalFrontTroops,
      actual: Math.round(simulation.summary.finalFrontTroops),
      required: objective.minFinalFrontTroops,
    },
  ];

  if (objective.minFinalTotalTroops !== undefined) {
    checks.push({
      key: 'final_total_troops',
      passed: simulation.summary.finalTotalTroops >= objective.minFinalTotalTroops,
      actual: Math.round(simulation.summary.finalTotalTroops),
      required: objective.minFinalTotalTroops,
    });
  }

  if (objective.requireReturnToBase) {
    const maxRet = objective.maxReturnDistanceKm ?? 10;
    checks.push({
      key: 'return_to_base',
      passed: simulation.summary.finalDistanceKm <= maxRet,
      actual: Math.round(simulation.summary.finalDistanceKm),
      required: maxRet,
    });
  }

  if (objective.requireNoChainBreak) {
    checks.push({
      key: 'no_chain_break',
      passed: simulation.summary.firstChainBreakDay === null,
      actual: simulation.summary.firstChainBreakDay ?? 0,
      required: 0,
    });
  }

  return {
    passed: checks.every((c) => c.passed),
    checks,
    simulation,
    depotDistancesKm,
    orders,
  };
}
