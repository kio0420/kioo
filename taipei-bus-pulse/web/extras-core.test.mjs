import test from "node:test";
import assert from "node:assert/strict";
import { parseFavs, serializeFavs, toggleFav, favId, FAV_MAX, checkReminder, serviceNow, routeAlert, stopAlert, alertText } from "./extras-core.js";

const fav = (stop_id, extra = {}) => ({ city: "TPE", route_id: 10, go_back: 0, stop_id, route: "307", stop: `站${stop_id}`, toward: "板橋", ...extra });
const eta = (s) => (s == null ? undefined : typeof s === "number" ? { eta_code: 0, eta_seconds: s, text: `${Math.round(s / 60)} 分` } : { eta_code: s.code, eta_seconds: null });

test("favourites: round trip, dedupe, bad rows dropped, limit", () => {
  const list = [fav(1), fav(2), fav(1), { city: "XX", route_id: 1, go_back: 0, stop_id: 3 }, { ...fav(4), route_id: "7" }, null];
  const parsed = parseFavs(serializeFavs(list));
  assert.deepEqual(parsed.map((f) => f.stop_id), [1, 2]);
  assert.deepEqual(parseFavs("not json"), []);
  assert.deepEqual(parseFavs(null), []);
  let favs = [];
  let r = toggleFav(favs, fav(5));
  assert.equal(r.added, true);
  r = toggleFav(r.favs, fav(5));
  assert.equal(r.added, false);
  assert.equal(r.favs.length, 0);
  favs = Array.from({ length: FAV_MAX }, (_, i) => fav(100 + i));
  r = toggleFav(favs, fav(999));
  assert.equal(r.full, true);
  assert.equal(r.favs.length, FAV_MAX);
  assert.equal(favId(fav(5)), "TPE:10:0:5");
});

test("reminder fires once the bus is within the minutes", () => {
  const rem = { minutes: 3 };
  assert.deepEqual(checkReminder(rem, eta(400)), { fire: false, done: false });
  assert.deepEqual(checkReminder(rem, eta(180)), { fire: true, done: true });
  assert.deepEqual(checkReminder(rem, eta({ code: -1 })), { fire: false, done: false });
  assert.deepEqual(checkReminder(rem, undefined), { fire: false, done: false });
});

const sched = { weekday: { first: 330, last: 1380, peak: 8, off: 15 }, holiday: { first: 360, last: 1350, peak: null, off: 20 } };

test("serviceNow: hours and headways from the timetable", () => {
  assert.deepEqual(serviceNow(sched, { min: 8 * 60, holiday: false }), { running: true, headwayMin: 8 });
  assert.deepEqual(serviceNow(sched, { min: 14 * 60, holiday: false }), { running: true, headwayMin: 15 });
  assert.deepEqual(serviceNow(sched, { min: 8 * 60, holiday: true }), { running: true, headwayMin: 20 });
  assert.equal(serviceNow(sched, { min: 3 * 60, holiday: false }).running, false);
  assert.equal(serviceNow(sched, { min: 23 * 60 + 30, holiday: false }).running, true); // last bus still on the way
  assert.deepEqual(serviceNow(null, { min: 0, holiday: false }), { running: null, headwayMin: null });
});

test("routeAlert: a gap of several headways is 連續脫班", () => {
  // stops 0..9; a bus just passed stop 4 and the next one is 45 min behind; headway 10 min
  const etas = [100, 220, 340, 2600, 2700, 60, 180, 300, 420, 540].map(eta);
  const a = routeAlert(etas, 10, true);
  assert.equal(a.kind, "missed");
  assert.equal(a.at, 4);
  assert.equal(a.missed, 4); // 2700 s = 4.5 headways
  const text = alertText(a, 10, ["s0", "s1", "s2", "s3", "s4"]);
  assert.match(text, /^連續脫班：在s4附近/);
  assert.match(text, /少了 4 班/);
});

test("routeAlert: normal spacing, one missed bus, no data, out of service", () => {
  const normal = [100, 300, 500, 60, 260, 460, 40, 240].map(eta);
  assert.equal(routeAlert(normal, 10, true), null);
  const one = [100, 300, 1100, 60, 260].map(eta);
  const a = routeAlert(one, 10, true);
  assert.equal(a.kind, "missed");
  assert.equal(a.missed, 1);
  assert.match(alertText(a, 10), /^可能脫班/);
  assert.equal(routeAlert(one, 10, false), null);
  assert.equal(routeAlert(one, null, true), null);
  // the whole direction says "not departed" while it should run
  const none = [{ code: -1 }, { code: -1 }, { code: -1 }].map(eta);
  assert.deepEqual(routeAlert(none, 10, true), { kind: "none" });
  assert.equal(routeAlert(none, 10, null), null);
  // the nearest bus is far off everywhere (no drop to measure)
  const far = [2400, 2500, 2600].map(eta);
  assert.equal(routeAlert(far, 10, true).kind, "long");
  assert.equal(routeAlert([600, 700].map(eta), 10, true), null);
});

test("stopAlert: a long wait at one stop", () => {
  assert.equal(stopAlert(eta(3000), 10, true).kind, "long");
  assert.equal(stopAlert(eta(900), 10, true), null);
  assert.equal(stopAlert(eta(1300), 5, true).kind, "long"); // floor 20 min
  assert.equal(stopAlert(eta(3000), 10, false), null);
  assert.equal(stopAlert(eta({ code: -3 }), 10, true), null);
  assert.match(alertText({ kind: "long", sec: 3000 }, 10), /很久沒車：下一班約 50 分後才到，平常約 10 分一班/);
});
