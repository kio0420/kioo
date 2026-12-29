import type { BattleRecord, BundleMeta, CommanderRecord, ModelSpec } from "../types/bundle";

export interface AssumptionSettings {
  forceRatioScale: number;
  fortificationDelta: number;
  terrainDelta: number;
  eraScale: number;
  shrinkageK: number;
}

export function sanitizeBundleJsonText(rawText: string): string;
export function sigmoid(z: number): number;
export function computeBattleExpectedScore(
  battle: BattleRecord,
  modelSpec: ModelSpec,
  modelType?: "full" | "simple"
): number | null;
export function computeBattleResidual(
  battle: BattleRecord,
  modelSpec: ModelSpec,
  modelType?: "full" | "simple"
): number | null;
export function computeCommanderRawMean(
  battles: BattleRecord[],
  modelSpec: ModelSpec,
  modelType?: "full" | "simple"
): number | null;
export function getDefaultAssumptions(meta: BundleMeta): AssumptionSettings;
export function recomputeCommanderWithAssumptions(
  commander: CommanderRecord,
  meta: BundleMeta,
  assumptions: AssumptionSettings,
  modelType?: "full" | "simple"
): CommanderRecord;
export function formatSignedPct(value: number, decimals?: number): string;
export function formatProbabilityPct(value: number, decimals?: number): string;
export function formatBattleCount(n: number): string;
export function formatForceRatio(ratio: number): string;
export function formatTerrainLabel(terra1: string | null | undefined): string;
export function formatOutcomeLabel(sideScore: number): string;
