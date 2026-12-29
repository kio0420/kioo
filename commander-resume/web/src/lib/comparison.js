/**
 * Pure comparison guardrail rules implementing docs/RULES.md.
 */

export const WESTERN_REGION_GROUPS = new Set([
  "Europe",
  "North America",
  "Europe / Eurasia",
]);

export const CROSS_CENTURY_THRESHOLD_YEARS = 100;
export const MIN_COMPARISON_BATTLES = 3;
export const SURVIVOR_BIAS_THRESHOLD = 5;

/**
 * Determine if a commander belongs to the Western / Euro-American (or Russo-Soviet) system.
 * @param {{ region_group: string }} commander
 * @returns {boolean}
 */
export function isWesternCommander(commander) {
  return WESTERN_REGION_GROUPS.has(commander.region_group);
}

/**
 * Cross-cultural comparison occurs when one commander is Western and the other is Non-Western.
 * @param {{ region_group: string }} cmdA
 * @param {{ region_group: string }} cmdB
 * @returns {boolean}
 */
export function isCrossCultural(cmdA, cmdB) {
  return isWesternCommander(cmdA) !== isWesternCommander(cmdB);
}

/**
 * Compute active service battle span { minYear, maxYear, midpoint }.
 * Uses model_eligible battles when present, otherwise all battles with numeric years,
 * falling back to birth_year/death_year.
 * @param {{ battles?: Array<{ year?: number, model_eligible?: boolean }>, birth_year: number, death_year: number }} commander
 * @returns {{ minYear: number, maxYear: number, midpoint: number }}
 */
export function getActiveEraSpan(commander) {
  const battles = Array.isArray(commander.battles) ? commander.battles : [];
  const eligibleYears = battles
    .filter((b) => b.model_eligible && typeof b.year === "number" && Number.isFinite(b.year))
    .map((b) => b.year);
  const allYears =
    eligibleYears.length > 0
      ? eligibleYears
      : battles
          .filter((b) => typeof b.year === "number" && Number.isFinite(b.year))
          .map((b) => b.year);

  if (allYears.length > 0) {
    const minYear = Math.min(...allYears);
    const maxYear = Math.max(...allYears);
    return {
      minYear,
      maxYear,
      midpoint: (minYear + maxYear) / 2,
    };
  }

  const minYear = commander.birth_year + 25;
  const maxYear = commander.death_year;
  return {
    minYear,
    maxYear,
    midpoint: (minYear + maxYear) / 2,
  };
}

/**
 * Absolute gap in years between two commanders' active battle era midpoints.
 * @param {object} cmdA
 * @param {object} cmdB
 * @returns {number}
 */
export function getEraGapYears(cmdA, cmdB) {
  const spanA = getActiveEraSpan(cmdA);
  const spanB = getActiveEraSpan(cmdB);
  return Math.abs(spanA.midpoint - spanB.midpoint);
}

/**
 * Return true if the two commanders' active eras differ by more than 100 years.
 * @param {object} cmdA
 * @param {object} cmdB
 * @param {number} [threshold=100]
 * @returns {boolean}
 */
export function isCrossCentury(cmdA, cmdB, threshold = CROSS_CENTURY_THRESHOLD_YEARS) {
  return getEraGapYears(cmdA, cmdB) > threshold;
}

/**
 * Return true if two closed 95% intervals [ci_low, ci_high] overlap.
 * @param {{ ci_low: number, ci_high: number }} cmdA
 * @param {{ ci_low: number, ci_high: number }} cmdB
 * @returns {boolean}
 */
export function intervalsOverlap(cmdA, cmdB) {
  return Math.max(cmdA.ci_low, cmdB.ci_low) <= Math.min(cmdA.ci_high, cmdB.ci_high);
}

/**
 * Return true if either commander has fewer than 3 effective battles.
 * @param {{ effective_battles: number }} cmdA
 * @param {{ effective_battles: number }} cmdB
 * @param {number} [minN=3]
 * @returns {boolean}
 */
export function hasLowSampleForComparison(cmdA, cmdB, minN = MIN_COMPARISON_BATTLES) {
  return cmdA.effective_battles < minN || cmdB.effective_battles < minN;
}

/**
 * Return true if a commander has fewer than 5 effective battles (survivor bias warning).
 * @param {{ effective_battles: number }} commander
 * @param {number} [threshold=5]
 * @returns {boolean}
 */
export function hasSurvivorBiasWarning(commander, threshold = SURVIVOR_BIAS_THRESHOLD) {
  return commander.effective_battles < threshold;
}

/**
 * Evaluate all docs/RULES.md comparison guardrails for a pair of commanders.
 * @param {object} cmdA
 * @param {object} cmdB
 * @param {{ allowCrossCultural?: boolean }} [options]
 */
export function evaluateComparisonGuardrails(cmdA, cmdB, options = {}) {
  const allowCrossCultural = Boolean(options.allowCrossCultural);
  const sameCommander = cmdA.commander_id === cmdB.commander_id;
  const crossCultural = isCrossCultural(cmdA, cmdB);
  const crossCulturalLocked = crossCultural && !allowCrossCultural;
  const spanA = getActiveEraSpan(cmdA);
  const spanB = getActiveEraSpan(cmdB);
  const eraGapYears = Math.round(Math.abs(spanA.midpoint - spanB.midpoint) * 10) / 10;
  const crossCentury = eraGapYears > CROSS_CENTURY_THRESHOLD_YEARS;
  const lowSampleA = cmdA.effective_battles < MIN_COMPARISON_BATTLES;
  const lowSampleB = cmdB.effective_battles < MIN_COMPARISON_BATTLES;
  const lowSampleAny = lowSampleA || lowSampleB;
  const survivorBiasA = hasSurvivorBiasWarning(cmdA);
  const survivorBiasB = hasSurvivorBiasWarning(cmdB);
  const overlap = intervalsOverlap(cmdA, cmdB);

  const canDrawDirectionalConclusion =
    !sameCommander && !crossCulturalLocked && !crossCentury && !lowSampleAny && !overlap;

  let verdictCode = "INTERVAL_OVERLAP";
  let verdictMessage = "兩條不確定範圍重疊，資料不足以區分誰比較強。";

  if (sameCommander) {
    verdictCode = "SAME_COMMANDER";
    verdictMessage = "請選擇兩位不同的將領進行比較。";
  } else if (crossCulturalLocked) {
    verdictCode = "CROSS_CULTURAL_LOCKED";
    verdictMessage =
      "兩位將領分屬歐美與非歐美戰區；因資料偏重 73.3% 歐美戰區，跨文化直接比較預設鎖定關閉。";
  } else if (crossCentury) {
    verdictCode = "CROSS_CENTURY_BLOCKED";
    verdictMessage =
      "跨世代戰爭形態不同，不可直接類比；系統僅並列呈現各自區間與背景，不提供直接比較結論。";
  } else if (lowSampleAny) {
    verdictCode = "LOW_SAMPLE_BLOCKED";
    verdictMessage =
      "任一方有效戰役數少於 3 場，樣本過低；系統僅呈現各自區間與背景，不輸出「誰優於誰」之結論。";
  } else if (overlap) {
    verdictCode = "INTERVAL_OVERLAP";
    verdictMessage = "兩條不確定範圍重疊，資料不足以區分誰比較強。";
  } else {
    verdictCode = "SEPARATED_WITH_CAVEATS";
    const higher = cmdA.shrunk_mean > cmdB.shrunk_mean ? cmdA.name_zh : cmdB.name_zh;
    const lower = cmdA.shrunk_mean > cmdB.shrunk_mean ? cmdB.name_zh : cmdA.name_zh;
    verdictMessage = `在目前模型與有限樣本下，${higher} 與 ${lower} 的 95% 不確定範圍未重疊；惟此數值仍受未觀測戰場因素與資料庫收錄偏差影響，不可視為絕對排名。`;
  }

  return {
    sameCommander,
    crossCultural,
    crossCulturalLocked,
    spanA,
    spanB,
    eraGapYears,
    crossCentury,
    lowSampleA,
    lowSampleB,
    lowSampleAny,
    survivorBiasA,
    survivorBiasB,
    overlap,
    canDrawDirectionalConclusion,
    verdictCode,
    verdictMessage,
  };
}
