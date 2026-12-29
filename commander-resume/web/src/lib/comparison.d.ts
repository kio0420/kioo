import type { CommanderRecord } from "../types/bundle";

export const WESTERN_REGION_GROUPS: Set<string>;
export const CROSS_CENTURY_THRESHOLD_YEARS: number;
export const MIN_COMPARISON_BATTLES: number;
export const SURVIVOR_BIAS_THRESHOLD: number;

export interface ActiveEraSpan {
  minYear: number;
  maxYear: number;
  midpoint: number;
}

export interface ComparisonEvaluation {
  sameCommander: boolean;
  crossCultural: boolean;
  crossCulturalLocked: boolean;
  spanA: ActiveEraSpan;
  spanB: ActiveEraSpan;
  eraGapYears: number;
  crossCentury: boolean;
  lowSampleA: boolean;
  lowSampleB: boolean;
  lowSampleAny: boolean;
  survivorBiasA: boolean;
  survivorBiasB: boolean;
  overlap: boolean;
  canDrawDirectionalConclusion: boolean;
  verdictCode:
    | "SAME_COMMANDER"
    | "CROSS_CULTURAL_LOCKED"
    | "CROSS_CENTURY_BLOCKED"
    | "LOW_SAMPLE_BLOCKED"
    | "INTERVAL_OVERLAP"
    | "SEPARATED_WITH_CAVEATS";
  verdictMessage: string;
}

export function isWesternCommander(commander: Pick<CommanderRecord, "region_group">): boolean;
export function isCrossCultural(
  cmdA: Pick<CommanderRecord, "region_group">,
  cmdB: Pick<CommanderRecord, "region_group">
): boolean;
export function getActiveEraSpan(
  commander: Pick<CommanderRecord, "battles" | "birth_year" | "death_year">
): ActiveEraSpan;
export function getEraGapYears(
  cmdA: Pick<CommanderRecord, "battles" | "birth_year" | "death_year">,
  cmdB: Pick<CommanderRecord, "battles" | "birth_year" | "death_year">
): number;
export function isCrossCentury(
  cmdA: Pick<CommanderRecord, "battles" | "birth_year" | "death_year">,
  cmdB: Pick<CommanderRecord, "battles" | "birth_year" | "death_year">,
  threshold?: number
): boolean;
export function intervalsOverlap(
  cmdA: Pick<CommanderRecord, "ci_low" | "ci_high">,
  cmdB: Pick<CommanderRecord, "ci_low" | "ci_high">
): boolean;
export function hasLowSampleForComparison(
  cmdA: Pick<CommanderRecord, "effective_battles">,
  cmdB: Pick<CommanderRecord, "effective_battles">,
  minN?: number
): boolean;
export function hasSurvivorBiasWarning(
  commander: Pick<CommanderRecord, "effective_battles">,
  threshold?: number
): boolean;
export function evaluateComparisonGuardrails(
  cmdA: CommanderRecord,
  cmdB: CommanderRecord,
  options?: { allowCrossCultural?: boolean }
): ComparisonEvaluation;
