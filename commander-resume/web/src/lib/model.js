/**
 * Pure statistical & formatting functions matching src/train_model.py exactly.
 */

/**
 * Replace non-standard JSON NaN/Infinity literals in JSON property values with null.
 * Does not alter string contents.
 * @param {string} rawText
 * @returns {string}
 */
export function sanitizeBundleJsonText(rawText) {
  return rawText.replace(
    /(:[ \t]*)(?:-?Infinity|NaN)(?=[ \t]*(?:,|\r?\n|\}|\]))/g,
    "$1null"
  );
}

/**
 * Numerically safe logistic sigmoid.
 * @param {number} z
 * @returns {number}
 */
export function sigmoid(z) {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

/**
 * Compute expected score p_hat for the commander's side using exported GLM coefficients.
 * Matches src/train_model.py (prepare_modeling_dataframe + compute_commander_shrinkage).
 *
 * @param {object} battle
 * @param {object} modelSpec - meta.models.full or meta.models.simple
 * @param {"full"|"simple"} [modelType="full"]
 * @returns {number|null}
 */
export function computeBattleExpectedScore(battle, modelSpec, modelType = "full") {
  if (!battle || !battle.model_eligible) {
    return null;
  }
  const lfrSide = battle.log_side_force_ratio;
  if (typeof lfrSide !== "number" || !Number.isFinite(lfrSide)) {
    return null;
  }
  if (!modelSpec || !modelSpec.coefficients) {
    return null;
  }
  const coefs = modelSpec.coefficients;
  const getCoef = (key) => {
    const entry = coefs[key];
    if (!entry || typeof entry.coef !== "number") {
      throw new Error(`Missing coefficient: ${key}`);
    }
    return entry.coef;
  };

  // Model is parameterized from the attacker perspective.
  const isAttacker = battle.role === "attacker";
  const lfrAttacker = isAttacker ? lfrSide : -lfrSide;

  let z = getCoef("const") + getCoef("log_force_ratio") * lfrAttacker;

  if (modelType === "full") {
    const hasFort = battle.has_fortification ? 1 : 0;
    // Missing terra1 (null/undefined/NaN) was imputed to 'R' (Rolling -> non-flat = 1.0)
    const terrainNonFlat = battle.terra1 === "F" ? 0 : 1;
    const year = Number(battle.year);
    const era1800 = year >= 1800 && year < 1900 ? 1 : 0;
    const era1900 = year >= 1900 ? 1 : 0;

    z +=
      getCoef("has_fortification") * hasFort +
      getCoef("terrain_non_flat") * terrainNonFlat +
      getCoef("era_1800_1899") * era1800 +
      getCoef("era_1900_plus") * era1900;
  }

  const pAttacker = sigmoid(z);
  return isAttacker ? pAttacker : 1 - pAttacker;
}

/**
 * Compute single-battle residual (actual side_score - expected_score).
 * @param {object} battle
 * @param {object} modelSpec
 * @param {"full"|"simple"} [modelType="full"]
 * @returns {number|null}
 */
export function computeBattleResidual(battle, modelSpec, modelType = "full") {
  const expected = computeBattleExpectedScore(battle, modelSpec, modelType);
  if (expected === null || typeof battle.side_score !== "number") {
    return null;
  }
  return battle.side_score - expected;
}

/**
 * Compute weighted raw mean residual across model-eligible battles.
 * @param {Array<object>} battles
 * @param {object} modelSpec
 * @param {"full"|"simple"} [modelType="full"]
 * @returns {number|null}
 */
export function computeCommanderRawMean(battles, modelSpec, modelType = "full") {
  let num = 0;
  let den = 0;
  for (const battle of battles) {
    if (!battle.model_eligible) continue;
    const res = computeBattleResidual(battle, modelSpec, modelType);
    if (res === null) continue;
    const w = typeof battle.battle_weight === "number" ? battle.battle_weight : 1;
    num += w * res;
    den += w;
  }
  return den > 0 ? num / den : null;
}

/**
 * Default assumption slider settings (reproduces exact empirical Full Model + EB shrinkage).
 */
export function getDefaultAssumptions(meta) {
  return {
    forceRatioScale: 1.0,
    fortificationDelta: 0.0,
    terrainDelta: 0.0,
    eraScale: 1.0,
    shrinkageK: Number((meta?.shrinkage?.k ?? 3.32).toFixed(2)),
  };
}

/**
 * Recompute a commander's expected battle scores, shrunk mean, and 95% credible interval
 * under user-adjusted assumption sliders (pure client-side JS, zero AI/backend).
 *
 * @param {object} commander
 * @param {object} meta
 * @param {object} assumptions
 * @param {"full"|"simple"} [modelType="full"]
 */
export function recomputeCommanderWithAssumptions(
  commander,
  meta,
  assumptions,
  modelType = "full"
) {
  const baseSpec = modelType === "simple" ? meta.models.simple : meta.models.full;
  const coefs = baseSpec.coefficients;

  const adjustedCoefs = {
    const: { coef: coefs.const.coef },
    log_force_ratio: { coef: coefs.log_force_ratio.coef * assumptions.forceRatioScale },
  };

  if (modelType === "full") {
    adjustedCoefs.has_fortification = {
      coef: coefs.has_fortification.coef + assumptions.fortificationDelta,
    };
    adjustedCoefs.terrain_non_flat = {
      coef: coefs.terrain_non_flat.coef + assumptions.terrainDelta,
    };
    adjustedCoefs.era_1800_1899 = {
      coef: coefs.era_1800_1899.coef * assumptions.eraScale,
    };
    adjustedCoefs.era_1900_plus = {
      coef: coefs.era_1900_plus.coef * assumptions.eraScale,
    };
  }

  const adjSpec = { coefficients: adjustedCoefs };
  const rawMean = computeCommanderRawMean(commander.battles, adjSpec, modelType);
  if (rawMean === null) return commander;

  const n = commander.effective_battles;
  const k = Math.max(0.5, Number(assumptions.shrinkageK));
  const mu0 = meta.shrinkage.prior_mean_mu_0 ?? 0;
  const sigma2 = meta.shrinkage.sigma2_within;
  const z95 = meta.shrinkage.z_critical_95 ?? 1.959964;

  const shrunk = (n / (n + k)) * rawMean + (k / (n + k)) * mu0;
  const tau2Eff = sigma2 / k;
  const postVar = (sigma2 * tau2Eff) / (n * tau2Eff + sigma2);
  const se = Math.sqrt(Math.max(postVar, 0));

  const updatedBattles = commander.battles.map((b) => ({
    ...b,
    expected_score: computeBattleExpectedScore(b, adjSpec, modelType),
  }));

  return {
    ...commander,
    raw_mean: rawMean,
    shrunk_mean: shrunk,
    ci_low: shrunk - z95 * se,
    ci_high: shrunk + z95 * se,
    battles: updatedBattles,
  };
}

/**
 * Format signed percentage points (e.g. +21.4%, -16.9%).
 * @param {number} value - proportion in [-1, 1]
 * @param {number} [decimals=1]
 * @returns {string}
 */
export function formatSignedPct(value, decimals = 1) {
  const pct = value * 100;
  const rounded = Number(pct.toFixed(decimals));
  const prefix = rounded > 0 ? "+" : "";
  return `${prefix}${rounded.toFixed(decimals)}%`;
}

/**
 * Format probability as percentage (e.g. 68.4%).
 * @param {number} value
 * @param {number} [decimals=1]
 * @returns {string}
 */
export function formatProbabilityPct(value, decimals = 1) {
  return `${(value * 100).toFixed(decimals)}%`;
}

/**
 * Format effective battle count without trailing .0 when integer.
 * @param {number} n
 * @returns {string}
 */
export function formatBattleCount(n) {
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(2)).toString();
}

/**
 * Format side force ratio as "X.XX : 1".
 * @param {number} ratio
 * @returns {string}
 */
export function formatForceRatio(ratio) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return "無資料";
  return `${ratio.toFixed(2)} : 1`;
}

/**
 * Human-readable Traditional Chinese label for terra1 code.
 * @param {string|null|undefined} terra1
 * @returns {string}
 */
export function formatTerrainLabel(terra1) {
  if (terra1 === "F") return "平坦地形 (F)";
  if (terra1 === "R") return "起伏丘陵 (R)";
  if (terra1 === "G") return "崎嶇山地 (G)";
  return "未登錄（模型預設為非平坦 R）";
}

/**
 * Human-readable Traditional Chinese label for battle outcome.
 * @param {number} sideScore
 * @returns {string}
 */
export function formatOutcomeLabel(sideScore) {
  if (sideScore === 1) return "勝 (1.0)";
  if (sideScore === 0.5) return "不分／平手 (0.5)";
  if (sideScore === 0) return "敗 (0.0)";
  return String(sideScore);
}
