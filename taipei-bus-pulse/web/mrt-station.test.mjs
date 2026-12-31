// Tests for mrt-station.js (node --test), on the committed network files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildStationIndex, searchStations, stationTimes, headwayAt, clock, ridership, crowdWord,
  nearbyBikes, taipeiNow, displayName,
} from "./mrt-station.js";

const read = (f) => JSON.parse(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"));
const mrt = read("mrt-trtc.json");
// The beta publishes the gamma copy's rail-extra.json (light rail, Airport MRT; build_pages
// GAMMA_DATA), so the functions are tested on that file.
const rail = read("../web-gamma/rail-extra.json");
const index = buildStationIndex([mrt, rail]);
const nameOf = (k) => displayName(index.get(k)?.name ?? k);

test("every station of both networks, with its lines", () => {
  assert.equal(index.size, Object.keys(mrt.stations).length + Object.keys(rail.stations).length);
  const tpe = index.get("台北車");
  assert.deepEqual(tpe.lines.map((l) => l.code).sort(), ["BL", "R"]);
  assert.ok(index.get("V:紅樹林").lines.some((l) => l.code === "V"));
});

test("search by name, with or without 捷運 and 站", () => {
  for (const q of ["台北車站", "臺北車站", "捷運台北車站", "台北車"]) {
    assert.equal(searchStations(index, q)[0]?.key, "台北車", q);
  }
  // 紅樹林 is both a metro and a light-rail station.
  assert.deepEqual(searchStations(index, "紅樹林").map((s) => s.key).sort(), ["V:紅樹林", "紅樹林"]);
  assert.deepEqual(searchStations(index, ""), []);
});

test("first and last trains and the headway now", () => {
  const rows = stationTimes(index.get("台北車"), { kind: "weekday", min: 8 * 60 }, nameOf);
  const toward = rows.map((r) => `${r.line}:${r.toward}`);
  assert.ok(toward.includes("R:淡水") && toward.includes("R:廣慈/奉天宮"));
  assert.ok(toward.includes("BL:南港展覽館") && toward.includes("BL:頂埔"));
  for (const r of rows) {
    assert.ok(r.first > 360 && r.first < 420, `${r.toward} first ${clock(r.first)}`);
    assert.ok(r.last > 1440 - 60 && r.last < 1440 + 60);
    assert.ok(r.headway > 0);
  }
  // A terminal has trains only one way.
  const tamsui = stationTimes(index.get("淡水"), { min: 600 }, nameOf);
  assert.ok(tamsui.every((r) => r.toward !== "淡水"));
  // At 03:00 nothing runs.
  assert.ok(stationTimes(index.get("台北車"), { min: 180 }).every((r) => r.headway == null));
  assert.equal(clock(1452), "00:12");
  assert.equal(headwayAt({ headways: { weekday: [[0, 600, 5]] } }, "holiday", 10), 5);
});

test("hourly riders and how crowded it is now", () => {
  const ride = { in_weekday: Array.from({ length: 24 }, (_, h) => (h === 8 ? 900 : 100)), out_weekday: Array(24).fill(100) };
  const r = ridership(ride, "weekday", 8);
  assert.equal(r.peakIn.hour, 8);
  assert.equal(r.totalIn, 900 + 23 * 100);
  assert.equal(r.now, 1);
  assert.equal(ridership(ride, "weekend"), null);
  assert.match(crowdWord(0.9), /很擠/);
  assert.equal(crowdWord(0.05), "人很少");
});

test("live YouBike near the station or an exit", () => {
  const feed = [
    { act: "1", sna: "YouBike2.0_近的", longitude: 121.5171, latitude: 25.0478, available_rent_bikes: 3, available_return_bikes: 7 },
    { act: "1", sna: "YouBike2.0_遠的", longitude: 121.53, latitude: 25.06, available_rent_bikes: 1, available_return_bikes: 1 },
    { act: "0", sna: "YouBike2.0_停用", longitude: 121.5171, latitude: 25.0478 },
  ];
  const near = nearbyBikes(feed, [[121.517, 25.0478]]);
  assert.deepEqual(near.map((b) => b.name), ["近的"]);
  assert.equal(near[0].rent, 3);
  assert.deepEqual(nearbyBikes(null, [[121.5, 25]]), []);
});

test("Taipei time", () => {
  const t = taipeiNow(new Date("2026-12-20T00:30:00Z")); // Sunday 08:30 in Taipei
  assert.deepEqual(t, { min: 8 * 60 + 30, hour: 8, weekend: true });
});
