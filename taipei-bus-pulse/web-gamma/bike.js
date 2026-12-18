// Gamma: YouBike 2.0 in the trip planner. Pure functions (no DOM, no fetch), unit tested
// with node like planner.js.
//
// Three kinds of option are added to plan()'s own:
//   - bike all the way: walk to a station near A, ride, return near B, walk;
//   - bike to a rail station (first mile): ride from near A to a station by the metro, light
//     rail or Airport MRT, then plan() from there;
//   - rail, then bike (last mile): plan() to a station by the rail, then ride to near B.
// Riding time is straight-line distance x bikeDetour at bikeKmh, plus renting and returning.
// Live counts (Taipei only) keep a station without bikes out as a start and a full one out as
// the end; with no live count a station is assumed usable.

import { DEFAULTS, distM, plan, walkSecFor } from "./planner.js";

export const BIKE_DEFAULTS = {
  bikeKmh: 12, // relaxed city riding speed, stops at lights included
  bikeDetour: 1.3, // straight line to street distance
  rentSec: 60, // unlock at the dock
  returnSec: 60, // dock and end the ride
  bikeWalkR: 400, // walk from A / to B to a YouBike station (straight line, m)
  dockR: 250, // a YouBike station counts as "at" a rail station within this (m)
  bikeMinM: 800, // shorter than this: walking is as good
  bikeMaxM: 8000, // longer than this: not offered as bike all the way
  accessMinM: 900, // first / last mile rides shorter than this are left to walking
  accessMaxM: 5000, // ... and longer than this are not offered
  accessK: 3, // rail stations tried at each end
  bikePenaltySec: 120, // in the ranking: a bike option must save this much over transit
  bikeSlackSec: 300, // a bike option is listed only if at most this much slower than transit
  maxBikeOptions: 2,
};

const CELL = 0.005; // ~500 m
const cellKey = (x, y) => x * 100003 + y;

// youbike-stations.json (scripts/build_transit_extra.py) -> index for nearest-station lookups.
export function buildBikeIndex(data) {
  const f = data?.fields ?? ["sno", "name", "lon", "lat", "city", "docks"];
  const at = (k) => f.indexOf(k);
  const stations = [];
  const grid = new Map();
  for (const row of data?.stations ?? []) {
    const s = { sno: String(row[at("sno")]), name: row[at("name")], lon: row[at("lon")], lat: row[at("lat")], city: row[at("city")], docks: row[at("docks")], live: null };
    if (!Number.isFinite(s.lon) || !Number.isFinite(s.lat)) continue;
    const k = cellKey(Math.floor(s.lon / CELL), Math.floor(s.lat / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(stations.length);
    stations.push(s);
  }
  return { stations, grid, bySno: new Map(stations.map((s) => [s.sno, s])), liveAt: null };
}

// Taipei's live feed (youbike_immediate.json) -> live counts on the index. Returns how many
// stations got a count.
export function applyLive(index, feed, at = null) {
  let n = 0;
  for (const r of Array.isArray(feed) ? feed : []) {
    const s = index.bySno.get(String(r.sno));
    if (!s) continue;
    const bikes = Number(r.available_rent_bikes ?? r.sbi);
    const free = Number(r.available_return_bikes ?? r.bemp);
    if (!Number.isFinite(bikes) || !Number.isFinite(free)) continue;
    s.live = { bikes, free, act: String(r.act ?? "1") === "1" };
    n++;
  }
  index.liveAt = at;
  return n;
}

export function clearLive(index) {
  for (const s of index.stations) s.live = null;
  index.liveAt = null;
}

const canRent = (s) => !s.live || (s.live.act && s.live.bikes > 0);
const canReturn = (s) => !s.live || (s.live.act && s.live.free > 0);

// Stations within r metres of the point, nearest first: [{s, d}].
export function nearbyBikes(index, lon, lat, r) {
  const cx = Math.floor(lon / CELL);
  const cy = Math.floor(lat / CELL);
  const span = Math.ceil(r / 450);
  const out = [];
  for (let dx = -span; dx <= span; dx++) {
    for (let dy = -span; dy <= span; dy++) {
      for (const i of index.grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
        const s = index.stations[i];
        const d = distM(lon, lat, s.lon, s.lat);
        if (d <= r) out.push({ s, d });
      }
    }
  }
  return out.sort((a, b) => a.d - b.d);
}

export const bikeSecFor = (straightM, o = BIKE_DEFAULTS) => (straightM * o.bikeDetour) / ((o.bikeKmh * 1000) / 3600);

// The bike part of a trip: walk to a usable station near `from`, ride, return at a usable
// station near `to`. Null when there is none at either end or both ends are one station.
export function bikeHop(index, from, to, o = { ...DEFAULTS, ...BIKE_DEFAULTS }, { walkFrom = o.bikeWalkR, walkTo = o.bikeWalkR } = {}) {
  const a = nearbyBikes(index, from.lon, from.lat, walkFrom).find((x) => canRent(x.s));
  const b = nearbyBikes(index, to.lon, to.lat, walkTo).find((x) => canReturn(x.s));
  if (!a || !b || a.s === b.s) return null;
  const rideM = distM(a.s.lon, a.s.lat, b.s.lon, b.s.lat);
  const legs = [
    { type: "walk", kind: "toBike", from: [from.lon, from.lat], to: [a.s.lon, a.s.lat], dist: a.d, sec: walkSecFor(a.d, o), toName: a.s.name },
    {
      type: "bike",
      from: [a.s.lon, a.s.lat],
      to: [b.s.lon, b.s.lat],
      fromName: a.s.name,
      toName: b.s.name,
      fromSno: a.s.sno,
      toSno: b.s.sno,
      fromLive: a.s.live,
      toLive: b.s.live,
      dist: rideM,
      rideSec: bikeSecFor(rideM, o),
      sec: o.rentSec + bikeSecFor(rideM, o) + o.returnSec,
    },
    { type: "walk", kind: "fromBike", from: [b.s.lon, b.s.lat], to: [to.lon, to.lat], dist: b.d, sec: walkSecFor(b.d, o), fromName: b.s.name },
  ];
  return { legs, sec: legs.reduce((t, l) => t + l.sec, 0), rideM };
}

// Rail stations (metro, light rail, Airport MRT) with a YouBike station by them, between
// accessMinM and accessMaxM from the point: [{st: {lon, lat, name, key}, d}], nearest first,
// one per station key.
function railStationsAround(net, index, pt, o) {
  const seen = new Map();
  for (const rd of net.rds) {
    if (!rd.mrt) continue;
    for (const s of rd.stops) {
      const key = s.stop_id;
      if (seen.has(key)) continue;
      const d = distM(pt.lon, pt.lat, s.lon, s.lat);
      if (d < o.accessMinM || d > o.accessMaxM) {
        seen.set(key, null);
        continue;
      }
      seen.set(key, nearbyBikes(index, s.lon, s.lat, o.dockR).length ? { st: s, d } : null);
    }
  }
  return [...seen.values()].filter(Boolean).sort((a, b) => a.d - b.d);
}

// Score for picking which rail stations to try: the ride there plus the remaining straight
// line at a typical rail speed (30 km/h), so stations on the way win over ones behind A.
const pickScore = (x, far, o) => bikeSecFor(x.d, o) + distM(x.st.lon, x.st.lat, far.lon, far.lat) / (30 / 3.6);

const shiftClock = (clock, sec) => (clock ? { ...clock, min: clock.min + sec / 60 } : clock);
const sumWalk = (legs) => legs.filter((l) => l.type === "walk").reduce((t, l) => t + l.sec, 0);
const ridesOf = (opt) => opt.legs.filter((l) => l.type === "ride");

// plan() with YouBike: the transit options of plan() (base, already computed by the caller
// or computed here) plus the bike options above, ranked together. Options that use a bike
// carry bike: true. opts as for plan(); bikeOpts override BIKE_DEFAULTS. Bike legs never use
// live bus arrivals (their times are shifted by the ride), so opts.waitFn is not passed on.
export function planWithBike(net, index, origin, dest, opts = {}, base = null, bikeOpts = {}) {
  const o = { ...DEFAULTS, ...BIKE_DEFAULTS, ...opts, ...bikeOpts };
  const result = base ?? plan(net, origin, dest, opts);
  if (!index || result.status === "same") return result;
  const sub = { ...opts, waitFn: undefined, maxOptions: 3 };
  delete sub.waitFn;
  const extra = [];
  const direct = distM(origin.lon, origin.lat, dest.lon, dest.lat);

  // Bike all the way.
  if (direct >= o.bikeMinM && direct <= o.bikeMaxM) {
    const hop = bikeHop(index, origin, dest, o);
    if (hop) extra.push({ transfers: 0, bike: true, bikeOnly: true, total: hop.sec, walkSec: sumWalk(hop.legs), legs: hop.legs, routes: [] });
  }

  // First mile: bike to a rail station, then transit.
  if (direct > o.accessMinM) {
    const firsts = railStationsAround(net, index, origin, o)
      .sort((a, b) => pickScore(a, dest, o) - pickScore(b, dest, o))
      .slice(0, o.accessK);
    for (const f of firsts) {
      const hop = bikeHop(index, origin, f.st, o, { walkTo: o.dockR });
      if (!hop) continue;
      const drop = { lon: hop.legs[1].to[0], lat: hop.legs[1].to[1] };
      const r = plan(net, drop, dest, { ...sub, clock: shiftClock(opts.clock, hop.sec - hop.legs[2].sec) });
      for (const opt of r.options) {
        if (opt.walkOnly || !ridesOf(opt)[0]?.mrt) continue;
        const legs = [hop.legs[0], hop.legs[1], ...opt.legs];
        extra.push({ ...opt, bike: true, legs, total: hop.legs[0].sec + hop.legs[1].sec + opt.total, walkSec: sumWalk(legs) });
      }
    }
  }

  // Last mile: transit to a rail station, then bike.
  if (direct > o.accessMinM) {
    const lasts = railStationsAround(net, index, dest, o)
      .sort((a, b) => pickScore(a, origin, o) - pickScore(b, origin, o))
      .slice(0, o.accessK);
    for (const l of lasts) {
      const hop = bikeHop(index, l.st, dest, o, { walkFrom: o.dockR });
      if (!hop) continue;
      const pick = { lon: hop.legs[0].to[0], lat: hop.legs[0].to[1] };
      const r = plan(net, origin, pick, sub);
      for (const opt of r.options) {
        const rides = ridesOf(opt);
        if (opt.walkOnly || !rides.at(-1)?.mrt) continue;
        const legs = [...opt.legs, hop.legs[1], hop.legs[2]];
        extra.push({ ...opt, bike: true, legs, total: opt.total + hop.legs[1].sec + hop.legs[2].sec, walkSec: sumWalk(legs) });
      }
    }
  }

  if (!extra.length) return result;
  for (const x of extra) x.rank = x.total + o.transferPenaltySec * x.transfers + o.bikePenaltySec;
  // One bike option per sequence of rides (the best); at most maxBikeOptions of them, and only
  // when they are not much slower than the best trip without a bike (nor than walking).
  const key = (opt) => (opt.bikeOnly ? "bike" : `bike|${ridesOf(opt).map((l) => `${l.city}:${l.route_id}`).join(">")}`);
  const bestExtra = new Map();
  for (const x of extra) if (!bestExtra.has(key(x)) || x.rank < bestExtra.get(key(x)).rank) bestExtra.set(key(x), x);
  const transitBest = result.options.filter((x) => !x.walkOnly).reduce((m, x) => Math.min(m, x.total), Infinity);
  const walk = result.options.find((x) => x.walkOnly);
  const keep = [...bestExtra.values()]
    .filter((x) => x.total < transitBest + o.bikeSlackSec && (!walk || x.total < walk.total - 60))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, o.maxBikeOptions);
  if (!keep.length) return result;
  const options = [...result.options.map((x) => ({ ...x, fastest: undefined })), ...keep]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, o.maxOptions);
  let fastest = 0;
  options.forEach((x, i) => {
    if (x.total < options[fastest].total - 30) fastest = i;
  });
  if (fastest > 0) options[fastest].fastest = true;
  const status = options.some((x) => !x.walkOnly) ? "ok" : result.status;
  return { ...result, status, options };
}
