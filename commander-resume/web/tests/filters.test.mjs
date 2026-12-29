import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sanitizeBundleJsonText } from "../src/lib/model.js";
import {
  REGION_FILTER_OPTIONS,
  SORT_OPTIONS_NO_RANK,
  filterCommanders,
  sortCommandersWithoutRank,
  getRegionZhLabel,
} from "../src/lib/filters.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(__dirname, "../../data/site/commanders_bundle.json");
const bundle = JSON.parse(sanitizeBundleJsonText(fs.readFileSync(bundlePath, "utf-8")));

test("region filter buckets partition all 30 commanders cleanly", () => {
  const bucketIds = REGION_FILTER_OPTIONS.filter((o) => o.id !== "all").map((o) => o.id);
  let total = 0;
  for (const id of bucketIds) {
    const matched = filterCommanders(bundle.commanders, { region: id });
    assert.ok(matched.length > 0, `Expected commanders in region ${id}`);
    total += matched.length;
  }
  assert.equal(total, 30);
});

test("memoir filter matches wrote_memoirs counts (15 yes, 15 no)", () => {
  const yes = filterCommanders(bundle.commanders, { memoir: "yes" });
  const no = filterCommanders(bundle.commanders, { memoir: "no" });
  assert.equal(yes.length, 15);
  assert.equal(no.length, 15);
});

test("keyword filter matches Chinese name, English name, battle name, and allegiance", () => {
  const byName = filterCommanders(bundle.commanders, { keyword: "拿破崙" });
  assert.ok(byName.some((c) => c.commander_id === "Q517"));
  const exactName = filterCommanders(bundle.commanders, { keyword: "拿破崙一世" });
  assert.equal(exactName.length, 1);
  assert.equal(exactName[0].commander_id, "Q517");

  const byBattle = filterCommanders(bundle.commanders, { keyword: "AUERSTADT" });
  assert.ok(byBattle.some((c) => c.commander_id === "Q158778"));

  const byEnglish = filterCommanders(bundle.commanders, { keyword: "Kuribayashi" });
  assert.equal(byEnglish.length, 1);
});

test("directory provides NO score-based ranking sort options", () => {
  for (const opt of SORT_OPTIONS_NO_RANK) {
    assert.doesNotMatch(opt.id, /rank|score|shrunk|raw/i);
  }
  const byEraAsc = sortCommandersWithoutRank(bundle.commanders, "era_asc");
  assert.equal(byEraAsc[0].commander_id, "Q52938"); // Gustavus Adolphus (1594)
  for (let i = 1; i < byEraAsc.length; i++) {
    assert.ok(byEraAsc[i].birth_year >= byEraAsc[i - 1].birth_year);
  }
});

test("region Chinese labels map all 7 region_group values", () => {
  for (const c of bundle.commanders) {
    const label = getRegionZhLabel(c.region_group);
    assert.ok(label && label !== c.region_group);
  }
});
