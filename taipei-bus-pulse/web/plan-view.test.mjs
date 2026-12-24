// Gamma: the route option cards and their timeline (plan-view.js).
import test from "node:test";
import assert from "node:assert/strict";
import { tripTimes, tripSegments, optionHtml, legClass, clockText } from "./plan-view.js";

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const stop = (name, lon = 121.5, lat = 25.0) => ({ name, lon, lat, stop_id: name });

// The trip in kioo's screenshot: walk 2, 705 (live, 5 min), 8 stops, same-stop transfer,
// 947 (headway), 42 stops, walk 9; 92 minutes in all.
const trip = {
  transfers: 1,
  total: 5520,
  walkSec: 660,
  legs: [
    { type: "walk", kind: "start", sec: 120, dist: 140, from: [121.4, 25.0], to: [121.41, 25.0] },
    { type: "ride", city: "NTPC", route_id: 705, name: "705", headsign: "三峽二站", board: stop("光復橋"), alight: stop("新北板橋公車站"), boardIdx: 3, alightIdx: 11, stopsCount: 8, waitSec: 180, live: true, waitKind: "live", rideSec: 480, legIndex: 0, rd: 0 },
    { type: "walk", kind: "transfer", sec: 0, dist: 5, fromName: "新北板橋公車站", toName: "新北板橋公車站" },
    { type: "ride", city: "NTPC", route_id: 947, name: "947", headsign: "新市站", board: stop("新北板橋公車站"), alight: stop("水碓子"), boardIdx: 0, alightIdx: 42, stopsCount: 42, waitSec: 540, waitKind: "headway", headwaySec: 1080, rideSec: 3660, legIndex: 1, rd: 1 },
    { type: "walk", kind: "end", sec: 540, dist: 600, from: [121.5, 25.0], to: [121.51, 25.0] },
  ],
};
const view = (o = {}) => ({ esc, startMin: 11 * 60, slowSec: 7200, selected: true, stopsBetween: (l) => Array.from({ length: l.stopsCount - 1 }, (_, i) => `${l.name}站${i + 1}`), ...o });

test("clock times along the trip add up to the total", () => {
  const t = tripTimes(trip, 11 * 60);
  assert.equal(clockText(t.start), "11:00");
  assert.equal(clockText(t.legs[1].start), "11:02"); // at the stop
  assert.equal(clockText(t.legs[1].board), "11:05"); // 705 comes
  assert.equal(clockText(t.legs[1].end), "11:13"); // off at 板橋
  assert.equal(clockText(t.legs[3].board), "11:22");
  assert.equal(t.legs.at(-1).end, t.end);
  assert.equal(clockText(t.end), "12:32");
});

test("the bar merges walks, skips the same-stop transfer and colours each ride", () => {
  const segs = tripSegments(trip);
  assert.deepEqual(
    segs.map((s) => [s.kind, s.sec, s.cls]),
    [
      ["walk", 120, "c-walk"],
      ["wait", 180, "c-wait"],
      ["ride", 480, "c-leg-0"],
      ["wait", 540, "c-wait"],
      ["ride", 3660, "c-leg-1"],
      ["walk", 540, "c-walk"],
    ],
  );
  assert.equal(segs.reduce((t, s) => t + s.sec, 0), trip.total);
});

test("card summary: total on one line, clock span, route chips, next bus", () => {
  const html = optionHtml(trip, 0, view());
  assert.match(html, /<span class="pl-dur"><b>92<\/b> 分<\/span>/);
  assert.match(html, /11:00 → 12:32/);
  assert.match(html, /<span class="chip c-leg-0"><small>新北<\/small>705<\/span>/);
  assert.match(html, /<span class="chip c-leg-1"><small>新北<\/small>947<\/span>/);
  assert.match(html, /轉乘 1 次/);
  assert.match(html, /候車 12 分/);
  assert.match(html, /慢的時候約 120 分/);
  assert.match(html, /705 約 5 分後到站 <span class="live-tag">即時<\/span>/);
  assert.match(html, /data-s="3660"/);
  assert.equal((html.match(/class="chip chip-walk"/g) ?? []).length, 2); // no chip for the same-stop transfer
});

test("timeline: selected card is open, with times, waits, passed stops and map links", () => {
  const html = optionHtml(trip, 0, view());
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /<div class="pl-tl-wrap" id="pl-tl-0">/);
  assert.match(html, /<span class="tl-time">11:05<\/span><span class="tl-dot c-leg-0"/);
  assert.match(html, /data-lon="121.5" data-lat="25"[^>]*>光復橋<\/button> <span class="tl-sub">上車<\/span>/);
  assert.match(html, /預估候車 9 分（班距約 18 分）/);
  assert.match(html, /同站轉乘/);
  assert.match(html, /<summary>中間經過 41 站<\/summary>/);
  assert.match(html, /<span class="tl-time">12:32<\/span><span class="tl-dot dot-b"/);
  const closed = optionHtml(trip, 2, view({ selected: false }));
  assert.match(closed, /aria-expanded="false"/);
  assert.match(closed, /id="pl-tl-2" hidden>/);
  assert.doesNotMatch(optionHtml(trip, 0, view({ mapLinks: false })), /class="tl-stop"/);
});

test("names are escaped", () => {
  const bad = structuredClone(trip);
  bad.legs[1].name = "<img src=x>";
  bad.legs[1].board.name = '"><b>';
  const html = optionHtml(bad, 0, view());
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&quot;&gt;&lt;b&gt;/);
});

test("metro, parallel routes, walking only and YouBike", () => {
  const mrt = { type: "ride", mrt: true, line: "BL", label: "捷運", city: "MRT", name: "板南線", headsign: "南港展覽館", board: stop("府中"), alight: stop("忠孝復興"), stopsCount: 9, waitSec: 240, rideSec: 1200, legIndex: 0, boardIdx: 0, alightIdx: 9 };
  assert.equal(legClass(mrt), "c-mrt-BL");
  const m = optionHtml({ transfers: 0, total: 1800, walkSec: 360, legs: [{ type: "walk", kind: "start", sec: 240, dist: 200, extraSec: 60 }, mrt, { type: "walk", kind: "end", sec: 120, dist: 50, extraSec: 60 }] }, 0, view({ slowSec: 0 }));
  assert.match(m, /<span class="chip c-mrt-BL">板南線<\/span>/);
  assert.match(m, /往 南港展覽館/);
  assert.match(m, /步行 4 分進站/);
  assert.match(m, /出站後步行 2 分到目的地/);
  assert.doesNotMatch(m, /慢的時候/);

  const par = structuredClone(trip);
  par.legs[3].alts = ["947", "藍38", "綠1"].map((name) => ({ city: "NTPC", name }));
  const p = optionHtml(par, 0, view());
  assert.match(p, /947・藍38 等 3 線/);
  assert.match(p, /可搭：947、藍38、綠1/);

  const w = optionHtml({ walkOnly: true, transfers: 0, total: 900, walkSec: 900, legs: [{ type: "walk", kind: "direct", sec: 900, dist: 1200 }] }, 0, view({ slowSec: 0 }));
  assert.match(w, /直接走到目的地（直線約 1.2 公里）/);
  assert.match(w, /步行 15 分到目的地/);
  assert.doesNotMatch(w, /pl-next/);

  const bike = {
    bike: true,
    bikeOnly: true,
    transfers: 0,
    total: 1200,
    walkSec: 300,
    legs: [
      { type: "walk", kind: "toBike", sec: 120, dist: 100, toName: "A站" },
      { type: "bike", fromName: "A站", toName: "B站", from: [121.5, 25], to: [121.52, 25.01], dist: 2400, rideSec: 780, sec: 900, fromLive: { bikes: 3, free: 9 } },
      { type: "walk", kind: "fromBike", sec: 180, dist: 150, fromName: "B站" },
    ],
  };
  const b = optionHtml(bike, 1, view({ slowSec: 0 }));
  assert.match(b, /YouBike 全程/);
  assert.match(b, /借車/);
  assert.match(b, /即時：3 輛可借、9 個空位/);
  assert.match(b, /還車/);
  assert.match(b, /步行 3 分到目的地/);
});
