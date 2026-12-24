// The beta's trip planner with the light rail and the Airport MRT (moved from the gamma on
// 2026-12-23). The data file lives in web-gamma/ (scripts/build_transit_extra.py writes it
// there) and the beta publishes that copy (build_pages.GAMMA_DATA).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildNetwork, plan, mrtRouteDirs } from "./planner.js";
import { legClass, optionHtml } from "./plan-view.js";
import { buildStationIndex, searchStations } from "./mrt-station.js";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const trtc = read("./mrt-trtc.json");
const rail = read("../web-gamma/rail-extra.json");
const WEEKDAY_10 = { min: 600, holiday: false };
const byCode = (c) => Object.values(rail.stations).find((s) => s.code === c);
const net = buildNetwork([...mrtRouteDirs(trtc), ...mrtRouteDirs(rail)]);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

test("trip planner rides the Danhai light rail and the Airport MRT", () => {
  // 紅樹林 to 崁頂 (V01 -> V11): the green line, light rail label, estimated times.
  const r1 = plan(net, byCode("V01"), byCode("V11"), { clock: WEEKDAY_10 });
  assert.equal(r1.status, "ok");
  const ride1 = r1.options[0].legs.find((l) => l.type === "ride");
  assert.equal(ride1.label, "輕軌");
  assert.equal(ride1.timesEstimated, true);
  assert.equal(legClass(ride1), "c-mrt-V");
  // 台北車站 (A1) to 機場第一航廈 (A12): the express is used, well under an hour.
  const r2 = plan(net, byCode("A1"), byCode("A12"), { clock: WEEKDAY_10 });
  assert.equal(r2.status, "ok");
  const top = r2.options[0];
  assert.ok(top.legs.some((l) => l.type === "ride" && l.label === "機捷"));
  assert.ok(top.total < 3600, `total ${top.total}`);
});

test("a metro trip continues on the light rail", () => {
  // 捷運竹圍站 to 崁頂: the Tamsui line to 紅樹林, then the light rail.
  const tamsui = trtc.stations["竹圍"];
  const r = plan(net, tamsui, byCode("V11"), { clock: WEEKDAY_10 });
  assert.equal(r.status, "ok");
  const rides = r.options[0].legs.filter((l) => l.type === "ride");
  assert.deepEqual(rides.map((l) => l.label), ["捷運", "輕軌"]);
  const html = optionHtml(r.options[0], 0, { esc, startMin: 600, selected: false, mapLinks: false, stopsBetween: () => [] });
  assert.ok(html.includes("c-mrt-V"), html);
});

test("station search finds light rail and Airport MRT stations", () => {
  const index = buildStationIndex([trtc, rail]);
  const names = (q) => searchStations(index, q).map((s) => s.name);
  assert.ok(names("崁頂").some((n) => n.includes("崁頂")), names("崁頂").join());
  assert.ok(names("機場第一航廈").length > 0);
});
