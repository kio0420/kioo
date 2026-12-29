import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  sanitizeBundleJsonText,
  sigmoid,
  computeBattleExpectedScore,
  computeBattleResidual,
  computeCommanderRawMean,
  getDefaultAssumptions,
  recomputeCommanderWithAssumptions,
  formatSignedPct,
  formatBattleCount,
  formatForceRatio,
} from "../src/lib/model.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(__dirname, "../../data/site/commanders_bundle.json");
const bundle = JSON.parse(sanitizeBundleJsonText(fs.readFileSync(bundlePath, "utf-8")));

test("sanitizeBundleJsonText converts literal NaN values to null without corrupting strings", () => {
  const sample = '{"terra1": NaN, "note": "Keep NaN inside string", "x": -Infinity}';
  const cleaned = sanitizeBundleJsonText(sample);
  const parsed = JSON.parse(cleaned);
  assert.equal(parsed.terra1, null);
  assert.equal(parsed.note, "Keep NaN inside string");
  assert.equal(parsed.x, null);
});

test("sigmoid satisfies symmetry and bounds", () => {
  assert.equal(sigmoid(0), 0.5);
  assert.ok(Math.abs(sigmoid(2) + sigmoid(-2) - 1) < 1e-15);
  assert.ok(sigmoid(100) <= 1 && sigmoid(100) > 0.999999);
  assert.ok(sigmoid(-100) >= 0 && sigmoid(-100) < 1e-10);
});

test("computeBattleExpectedScore reproduces raw_mean to < 1e-12 across all 30 commanders", () => {
  const fullModel = bundle.meta.models.full;
  assert.equal(bundle.commanders.length, 30);

  let maxError = 0;
  for (const cmd of bundle.commanders) {
    const computedRaw = computeCommanderRawMean(cmd.battles, fullModel, "full");
    assert.ok(computedRaw !== null, `Expected non-null raw_mean for ${cmd.commander_id}`);
    const err = Math.abs(computedRaw - cmd.raw_mean);
    if (err > maxError) maxError = err;
    assert.ok(err < 1e-12, `${cmd.commander_id}: error=${err}`);
  }
  assert.ok(maxError < 1e-12);
});

test("computeBattleExpectedScore returns null for ineligible battles", () => {
  const rommel = bundle.commanders.find((c) => c.commander_id === "Q14060");
  assert.ok(rommel);
  const ineligible = rommel.battles.filter((b) => !b.model_eligible);
  assert.equal(ineligible.length, 2);
  for (const b of ineligible) {
    assert.equal(computeBattleExpectedScore(b, bundle.meta.models.full, "full"), null);
    assert.equal(computeBattleResidual(b, bundle.meta.models.full, "full"), null);
  }
});

test("computeBattleExpectedScore handles null terra1 (imputed to non-flat) and simple model", () => {
  const nullTerraBattle = {
    isqno: 999,
    year: 1806,
    role: "defender",
    side_score: 1.0,
    log_side_force_ratio: -0.5,
    has_fortification: false,
    terra1: null,
    battle_weight: 1.0,
    model_eligible: true,
  };
  const explicitR = { ...nullTerraBattle, terra1: "R" };
  const fullSpec = bundle.meta.models.full;
  const simpleSpec = bundle.meta.models.simple;

  assert.equal(
    computeBattleExpectedScore(nullTerraBattle, fullSpec, "full"),
    computeBattleExpectedScore(explicitR, fullSpec, "full")
  );
  const pSimple = computeBattleExpectedScore(nullTerraBattle, simpleSpec, "simple");
  assert.ok(pSimple > 0 && pSimple < 1);
});

test("formatting helpers format signed percentages, counts, and force ratios", () => {
  assert.equal(formatSignedPct(0.2143), "+21.4%");
  assert.equal(formatSignedPct(-0.1694), "-16.9%");
  assert.equal(formatSignedPct(0), "0.0%");
  assert.equal(formatBattleCount(25), "25");
  assert.equal(formatBattleCount(2.5), "2.5");
  assert.equal(formatForceRatio(0.43), "0.43 : 1");
});

test("recomputeCommanderWithAssumptions reproduces empirical scores at defaults and reacts to sliders", () => {
  const napoleon = bundle.commanders.find((c) => c.commander_id === "Q517");
  const defaults = getDefaultAssumptions(bundle.meta);
  const recomputed = recomputeCommanderWithAssumptions(napoleon, bundle.meta, defaults, "full");
  assert.ok(Math.abs(recomputed.shrunk_mean - napoleon.shrunk_mean) < 1e-3);
  assert.ok(Math.abs(recomputed.ci_low - napoleon.ci_low) < 1e-3);

  const highK = recomputeCommanderWithAssumptions(
    napoleon,
    bundle.meta,
    { ...defaults, shrinkageK: 15.0 },
    "full"
  );
  assert.ok(Math.abs(highK.shrunk_mean) < Math.abs(recomputed.shrunk_mean));

  const strongerForce = recomputeCommanderWithAssumptions(
    napoleon,
    bundle.meta,
    { ...defaults, forceRatioScale: 2.0 },
    "full"
  );
  assert.notEqual(strongerForce.raw_mean, recomputed.raw_mean);
});
