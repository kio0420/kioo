import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sanitizeBundleJsonText } from "../src/lib/model.js";
import {
  intervalsOverlap,
  isWesternCommander,
  isCrossCultural,
  getActiveEraSpan,
  getEraGapYears,
  isCrossCentury,
  hasLowSampleForComparison,
  hasSurvivorBiasWarning,
  evaluateComparisonGuardrails,
} from "../src/lib/comparison.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(__dirname, "../../data/site/commanders_bundle.json");
const bundle = JSON.parse(sanitizeBundleJsonText(fs.readFileSync(bundlePath, "utf-8")));
const byId = new Map(bundle.commanders.map((c) => [c.commander_id, c]));

test("intervalsOverlap handles overlapping, disjoint, and touching closed intervals", () => {
  assert.equal(
    intervalsOverlap({ ci_low: 0.066, ci_high: 0.362 }, { ci_low: 0.027, ci_high: 0.406 }),
    true
  );
  assert.equal(
    intervalsOverlap({ ci_low: -0.4, ci_high: -0.05 }, { ci_low: 0.05, ci_high: 0.3 }),
    false
  );
  assert.equal(
    intervalsOverlap({ ci_low: -0.1, ci_high: 0.1 }, { ci_low: 0.1, ci_high: 0.4 }),
    true
  );
});

test("Napoleon vs Frederick II: high sample, same culture, <=100yr, intervals overlap", () => {
  const napoleon = byId.get("Q517");
  const frederick = byId.get("Q33550");
  assert.ok(napoleon && frederick);

  const res = evaluateComparisonGuardrails(napoleon, frederick);
  assert.equal(res.crossCultural, false);
  assert.equal(res.crossCentury, false);
  assert.equal(res.lowSampleAny, false);
  assert.equal(res.overlap, true);
  assert.equal(res.canDrawDirectionalConclusion, false);
  assert.equal(res.verdictCode, "INTERVAL_OVERLAP");
  assert.match(res.verdictMessage, /兩條不確定範圍重疊，資料不足以區分誰比較強/);
});

test("Cross-cultural comparison locks by default and unlocks only with explicit opt-in", () => {
  const napoleon = byId.get("Q517"); // Europe
  const kuribayashi = byId.get("Q297013"); // East Asia
  const rommel = byId.get("Q14060"); // Europe
  const montgomery = byId.get("Q152025"); // Europe

  assert.equal(isWesternCommander(napoleon), true);
  assert.equal(isWesternCommander(kuribayashi), false);
  assert.equal(isCrossCultural(napoleon, kuribayashi), true);
  assert.equal(isCrossCultural(rommel, montgomery), false);

  const locked = evaluateComparisonGuardrails(napoleon, kuribayashi, {
    allowCrossCultural: false,
  });
  assert.equal(locked.crossCulturalLocked, true);
  assert.equal(locked.verdictCode, "CROSS_CULTURAL_LOCKED");
  assert.equal(locked.canDrawDirectionalConclusion, false);

  const unlocked = evaluateComparisonGuardrails(napoleon, kuribayashi, {
    allowCrossCultural: true,
  });
  assert.equal(unlocked.crossCulturalLocked, false);
  // Active eras are ~1805.5 vs 1945 -> >100y
  assert.equal(unlocked.crossCentury, true);
  assert.equal(unlocked.verdictCode, "CROSS_CENTURY_BLOCKED");
});

test("Cross-century comparison (> 100 years) blocks direct analogy", () => {
  const marlborough = byId.get("Q153803"); // 1704-1709
  const montgomery = byId.get("Q152025"); // 1942
  assert.ok(marlborough && montgomery);

  const spanM = getActiveEraSpan(marlborough);
  assert.equal(spanM.minYear, 1704);
  assert.ok(getEraGapYears(marlborough, montgomery) > 100);
  assert.equal(isCrossCentury(marlborough, montgomery), true);

  const res = evaluateComparisonGuardrails(marlborough, montgomery);
  assert.equal(res.crossCentury, true);
  assert.equal(res.verdictCode, "CROSS_CENTURY_BLOCKED");
  assert.equal(res.canDrawDirectionalConclusion, false);
  assert.match(res.verdictMessage, /跨世代戰爭形態不同，不可直接類比/);
});

test("Low sample (n < 3) blocks directional comparison and n < 5 triggers survivor bias", () => {
  const davout = byId.get("Q158778"); // n = 1
  const napoleon = byId.get("Q517"); // n = 25
  const cronje = byId.get("Q591879"); // n = 2.5
  const bolivar = byId.get("Q8605"); // n = 4.0

  assert.equal(hasLowSampleForComparison(davout, napoleon), true);
  assert.equal(hasLowSampleForComparison(cronje, napoleon), true);
  assert.equal(hasSurvivorBiasWarning(bolivar), true);
  assert.equal(hasSurvivorBiasWarning(napoleon), false);

  const res = evaluateComparisonGuardrails(davout, napoleon);
  assert.equal(res.lowSampleA, true);
  assert.equal(res.lowSampleAny, true);
  assert.equal(res.verdictCode, "LOW_SAMPLE_BLOCKED");
  assert.equal(res.canDrawDirectionalConclusion, false);
});

test("Non-overlapping same-culture same-era high-sample pair reports separated intervals with caveats", () => {
  const simA = {
    commander_id: "SIM_A",
    name_zh: "甲將軍",
    region_group: "Europe",
    birth_year: 1850,
    death_year: 1920,
    effective_battles: 20,
    shrunk_mean: 0.25,
    ci_low: 0.12,
    ci_high: 0.38,
    battles: [{ year: 1916, model_eligible: true }],
  };
  const simB = {
    commander_id: "SIM_B",
    name_zh: "乙將軍",
    region_group: "Europe",
    birth_year: 1855,
    death_year: 1925,
    effective_battles: 18,
    shrunk_mean: -0.22,
    ci_low: -0.36,
    ci_high: -0.08,
    battles: [{ year: 1917, model_eligible: true }],
  };
  const res = evaluateComparisonGuardrails(simA, simB);
  assert.equal(res.overlap, false);
  assert.equal(res.crossCultural, false);
  assert.equal(res.crossCentury, false);
  assert.equal(res.lowSampleAny, false);
  assert.equal(res.canDrawDirectionalConclusion, true);
  assert.equal(res.verdictCode, "SEPARATED_WITH_CAVEATS");
});
