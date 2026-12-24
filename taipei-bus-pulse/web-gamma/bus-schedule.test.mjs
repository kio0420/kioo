// node --test web-gamma/bus-schedule.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

import {
  carTypeName,
  clock,
  dayValue,
  headwayText,
  indexSemiTable,
  indexTimeTable,
  nextDepartures,
  routeTimetable,
  summaryLine,
} from "./bus-schedule.js";

test("car types: only the codes the official list gives", () => {
  assert.equal(carTypeName("1"), "低底盤公車");
  assert.equal(carTypeName(2), "大復康巴士");
  assert.equal(carTypeName("0"), "一般公車");
  assert.equal(carTypeName("3"), "狗狗友善公車");
  assert.equal(carTypeName("5"), null);
  assert.equal(carTypeName(""), null);
  assert.equal(carTypeName(undefined), null);
  assert.equal(carTypeName("constructor"), null);
});

test("headways and clock", () => {
  assert.equal(headwayText("0406"), "4–6 分");
  assert.equal(headwayText("1215"), "12–15 分");
  assert.equal(headwayText("1010"), "10 分");
  assert.equal(headwayText("10"), "10 分");
  assert.equal(headwayText("0000"), null);
  assert.equal(headwayText("依實際"), null);
  assert.equal(clock(0), "00:00");
  assert.equal(clock(1450), "00:10");
});

test("day of week in Taipei: 1 = Sunday", () => {
  // 2026-12-22 is a Tuesday; 2026-12-19 23:30 UTC is Sunday 07:30 in Taipei.
  assert.equal(dayValue(new Date("2026-12-22T04:00:00Z")), 3);
  assert.equal(dayValue(new Date("2026-12-19T23:30:00Z")), 1);
});

const TT = [
  { PathAttributeId: 10742, DateType: "0", DateValue: "3", DepartureTime: "0810", IsLastBus: "0" },
  { PathAttributeId: 10742, DateType: "0", DateValue: "3", DepartureTime: "0600", IsLastBus: "0" },
  { PathAttributeId: 10742, DateType: "0", DateValue: "3", DepartureTime: "2330", IsLastBus: "0" },
  { PathAttributeId: 10742, DateType: "0", DateValue: "3", DepartureTime: "0000", IsLastBus: "1" },
  { PathAttributeId: 10742, DateType: "0", DateValue: "1", DepartureTime: "0700", IsLastBus: "0" },
  { PathAttributeId: 10742, DateType: "1", DateValue: "3", DepartureTime: "0900", IsLastBus: "0" },
  { PathAttributeId: 10742, DateType: "0", DateValue: "3", DepartureTime: "xx", IsLastBus: "0" },
];

test("timetable index and the next departures (midnight counts as late evening)", () => {
  const idx = indexTimeTable(TT);
  const tue = idx.get(10742).get(3);
  assert.deepEqual(tue.map((d) => d.min), [0, 360, 490, 1410]);
  assert.equal(idx.get(10742).get(1).length, 1);
  const next = nextDepartures(tue, 8 * 60, 3);
  assert.deepEqual(next.map((d) => clock(d.min)), ["08:10", "23:30", "00:00"]);
  assert.equal(next[2].last, true);
  assert.deepEqual(nextDepartures(tue, 23 * 60 + 45).map((d) => clock(d.min)), ["00:00"]);
  assert.deepEqual(nextDepartures(tue, 30), []);
});

test("headway bands", () => {
  const idx = indexSemiTable([
    { PathAttributeId: 10942, StartTime: "1500", EndTime: "1600", LongHeadway: "12", LowHeadway: "15", DateType: "0", DateValue: "3" },
    { PathAttributeId: 10942, StartTime: "0600", EndTime: "0700", LongHeadway: "15", LowHeadway: "12", DateType: "0", DateValue: "3" },
    { PathAttributeId: 10942, StartTime: "0700", EndTime: "0800", LongHeadway: "", LowHeadway: "", DateType: "0", DateValue: "3" },
  ]);
  assert.deepEqual(idx.get(10942).get(3), [
    { start: 360, end: 420, lo: 12, hi: 15 },
    { start: 900, end: 960, lo: 12, hi: 15 },
  ]);
});

test("route timetable: GetRoute times plus fixed departures of each sub route", () => {
  const route = {
    subs: [
      { id: 10742, name: "棕6" },
      { id: 159516, name: "棕6狗狗公車" },
    ],
    times: {
      goFirstBusTime: "0540",
      goLastBusTime: "0000",
      backFirstBusTime: "0550",
      backLastBusTime: "2350",
      holidayGoFirstBusTime: "0610",
      holidayGoLastBusTime: "2330",
      peakHeadway: "1215",
      offPeakHeadway: "2025",
    },
  };
  const tue8 = new Date("2026-12-22T00:00:00Z"); // Tuesday 08:00 in Taipei
  const tt = indexTimeTable(TT);
  const r = routeTimetable(route, 0, tue8, tt, null);
  assert.equal(r.holiday, false);
  assert.equal(r.nowMin, 480);
  assert.equal(clock(r.first), "05:40");
  assert.equal(clock(r.last), "00:00");
  assert.equal(summaryLine(r), "首班 05:40・末班 00:00・尖峰每 12–15 分、離峰每 20–25 分");
  assert.equal(r.fixed.length, 1);
  assert.equal(r.fixed[0].name, "棕6");
  assert.equal(r.fixed[0].count, 4);
  assert.equal(clock(r.fixed[0].last.min), "00:00");
  assert.equal(clock(routeTimetable(route, 1, tue8, tt, null).last), "23:50");
  // Sunday: the holiday first/last bus, the weekday headways (the route has no holiday ones).
  const sun = routeTimetable(route, 0, new Date("2026-12-20T00:00:00Z"), tt, null);
  assert.equal(sun.holiday, true);
  assert.equal(clock(sun.first), "06:10");
  assert.equal(sun.peak, "12–15 分");
  assert.deepEqual(sun.fixed[0].next.map((d) => clock(d.min)), []);
  // Two sub routes with the same bands are shown once.
  const semi = indexSemiTable(
    [157462, 157463].map((pid) => ({ PathAttributeId: pid, StartTime: "0730", EndTime: "1530", LongHeadway: "5", LowHeadway: "10", DateType: "0", DateValue: "3" })),
  );
  const r307 = { subs: [{ id: 157462, name: "307往板橋" }, { id: 157463, name: "307往撫遠街" }], times: {} };
  const b = routeTimetable(r307, 0, tue8, null, semi).bands;
  assert.equal(b.length, 1);
  assert.equal(b[0].name, "307往板橋、307往撫遠街");
  assert.deepEqual(b[0].now, { start: 450, end: 930, lo: 5, hi: 10 });
  // No timetable files: still the GetRoute line.
  assert.deepEqual(routeTimetable(route, 0, tue8, null, null).fixed, []);
});
