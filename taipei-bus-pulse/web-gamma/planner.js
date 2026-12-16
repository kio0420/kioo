// Trip planner core: pure functions on plain data (no DOM, no fetch), so it can be
// unit tested with node. Buses and (gamma) Taipei Metro, at most two transfers,
// straight-line walking.
//
// A "route direction" (rd) is one ordered stop list of one route in one direction:
//   {city, route_id, go_back, name, stops: [{stop_id, name, lon, lat}, ...], sched?}
// sched (gamma, optional) is routeSchedule(): first/last bus and headways from GetRoute.
// mrt (gamma, optional) marks a metro service pattern, see mrtRouteDirs(): its ride times
// come from the timetable's station-to-station times instead of the bus speed.
// Routes are identified by (city, route_id): ids are not unique across the two cities.

export const DEFAULTS = {
  walkKmh: 4.8,
  walkDetour: 1.25, // straight-line walking distance x this
  rideDetour: 1.2, // stop-to-stop straight distance x this
  speedKmh: 18,
  dwellSec: 20, // per intermediate stop
  walkR: 600, // origin/destination to boarding/alighting stop (straight line, m)
  transferR: 250, // transfer walk (straight line, m)
  cap: 3, // nearest stops kept per route direction around each end (a global cap of ~25 stops starves dense areas)
  defaultWaitSec: 360,
  nearM: 400, // closer than this: suggest walking
  transferPenaltySec: 300, // a direct trip wins unless the transfer saves more than this
  maxOptions: 5,
  maxDownstream: 80, // stops after the boarding stop considered as transfer points
  // gamma
  peakHours: [7, 8, 17, 18], // same peak hours as the collector (derive/headways.py)
  minWaitSec: 60, // a scheduled wait is never shorter than this
  lastBusGraceSec: 300, // a stop still counts as served this long after the last bus is due there
  firstBusMaxWaitSec: 1800, // before the first bus: offer the route only if it comes within this
  samePointM: 30, // origin and destination closer than this: nothing to plan
  walkOptionM: 2000, // offer "walk all the way" as an option up to this straight-line distance
  groupRideDiffSec: 180, // parallel routes are merged into one option if their rides differ less
  // gamma: metro and two transfers
  mrtEnterSec: 120, // street to platform (gates, stairs)
  mrtExitSec: 60, // platform to street
  mrtTransferR: 400, // walk between a metro station and a bus stop or another station (m)
  mrtSameLineTransferMin: 1, // two patterns of one line at one station (same platform)
  mrtOtherLineTransferMin: 3, // two lines at one station when the operator gives no time
  maxTransfers: 2,
  twoTransferCandidates: 8, // middle routes rebuilt in full for the two-transfer options
  twoTransferGainSec: 300, // a second transfer must save at least this much
};

const R_EARTH = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

// Fast equirectangular distance in metres (accurate to well under 1% at city scale).
export function distM(lon1, lat1, lon2, lat2) {
  const x = rad(lon2 - lon1) * Math.cos(rad((lat1 + lat2) / 2));
  const y = rad(lat2 - lat1);
  return R_EARTH * Math.hypot(x, y);
}

export const walkSecFor = (straightM, o = DEFAULTS) => (straightM * o.walkDetour) / ((o.walkKmh * 1000) / 3600);

// Grid cells a little larger than the biggest search radius, so a 3x3 lookup covers it.
const CELL_LON = 0.0065; // ~655 m at 25 N
const CELL_LAT = 0.006; // ~663 m
const cellKey = (cx, cy) => cx * 100003 + cy;
// Gamma: a finer grid of the bus stops for transfer lookups (250-400 m), so a lookup in the
// city centre does not scan thousands of stop entries.
const FINE_LON = 0.0029; // ~293 m at 25 N
const FINE_LAT = 0.0027; // ~298 m

export function routeKeyOf(rd) {
  return `${rd.city}:${rd.route_id}`;
}

// Index the network once: cumulative along-route distance per stop and a coarse stop grid.
export function buildNetwork(routeDirs, o = DEFAULTS) {
  const rds = [];
  for (const r of routeDirs) {
    const stops = (r.stops ?? []).filter((s) => Number.isFinite(s.lon) && Number.isFinite(s.lat));
    if (stops.length < 2) continue;
    const cum = new Float64Array(stops.length);
    for (let i = 1; i < stops.length; i++) {
      cum[i] = cum[i - 1] + distM(stops[i - 1].lon, stops[i - 1].lat, stops[i].lon, stops[i].lat) * o.rideDetour;
    }
    const rd = { ...r, stops, cum, id: rds.length, rkey: `${r.city}:${r.route_id}` };
    if (r.mrt) {
      if (stops.length !== r.stops.length) continue; // a metro pattern is all or nothing
      // arr[i]: arrival at stop i after leaving the first stop; dep[i]: leaving stop i.
      const arr = new Float64Array(stops.length);
      const dep = new Float64Array(stops.length);
      for (let i = 1; i < stops.length; i++) {
        arr[i] = dep[i - 1] + r.mrt.run[i - 1];
        dep[i] = arr[i] + (r.mrt.dwell[i] ?? 0);
      }
      rd.arr = arr;
      rd.dep = dep;
    }
    rds.push(rd);
  }
  const grid = new Map();
  const fine = new Map();
  const metro = []; // (rd, idx) pairs of metro stops
  for (const rd of rds) {
    rd.stops.forEach((s, i) => {
      const k = cellKey(Math.floor(s.lon / CELL_LON), Math.floor(s.lat / CELL_LAT));
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(rd.id, i);
      if (rd.mrt) {
        metro.push(rd.id, i);
        return;
      }
      const f = cellKey(Math.floor(s.lon / FINE_LON), Math.floor(s.lat / FINE_LAT));
      let b = fine.get(f);
      if (!b) fine.set(f, (b = []));
      b.push(rd.id, i);
    });
  }
  return { rds, grid, fine, metro, nbCache: new Map() };
}

// Gamma: every stop one can transfer to from a stop at (lon, lat): bus stops within
// transferR, metro stops within mrtTransferR, and from a metro stop (fromMetro) bus stops
// within mrtTransferR too. Static, so cached on the network. [{rd, idx, d}]
export function transferStops(net, lon, lat, fromMetro, o = DEFAULTS) {
  const key = `${fromMetro ? "M" : "B"}${lon},${lat}`;
  const hit = net.nbCache.get(key);
  if (hit) return hit;
  const out = [];
  const busR = fromMetro ? o.mrtTransferR : o.transferR;
  const reach = Math.ceil(busR / 280);
  const cx = Math.floor(lon / FINE_LON);
  const cy = Math.floor(lat / FINE_LAT);
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dy = -reach; dy <= reach; dy++) {
      const a = net.fine?.get(cellKey(cx + dx, cy + dy));
      if (!a) continue;
      for (let j = 0; j < a.length; j += 2) {
        const s = net.rds[a[j]].stops[a[j + 1]];
        const d = distM(lon, lat, s.lon, s.lat);
        if (d <= busR) out.push({ rd: a[j], idx: a[j + 1], d });
      }
    }
  }
  const m = net.metro ?? [];
  for (let j = 0; j < m.length; j += 2) {
    const s = net.rds[m[j]].stops[m[j + 1]];
    const d = distM(lon, lat, s.lon, s.lat);
    if (d <= o.mrtTransferR) out.push({ rd: m[j], idx: m[j + 1], d });
  }
  net.nbCache.set(key, out);
  return out;
}

// ------------------------------------------------------------------ metro (gamma)

// mrt-trtc.json (scripts/build_mrt.py) -> route directions for buildNetwork(): every service
// pattern in both directions, stops at the station centroids (mean of the exits).
export function mrtRouteDirs(data) {
  const out = [];
  if (!data?.services || !data?.stations) return out;
  const xfer = {
    transfer: new Map(Object.entries(data.transfer_min ?? {})),
    links: new Map(),
  };
  for (const [a, b, min] of data.links ?? []) {
    xfer.links.set(`${a}|${b}`, min);
    xfer.links.set(`${b}|${a}`, min);
  }
  for (const s of data.services) {
    const line = data.lines?.[s.line] ?? {};
    const n = s.stations.length;
    if (n < 2 || s.run.length !== n - 1) continue;
    for (const gb of [0, 1]) {
      const keys = gb ? [...s.stations].reverse() : s.stations;
      const stops = keys.map((k) => {
        const st = data.stations[k];
        return st ? { stop_id: `MRT:${k}`, name: st.name, lon: st.lon, lat: st.lat, key: k } : null;
      });
      if (stops.some((x) => !x)) continue;
      out.push({
        city: "MRT",
        route_id: s.id,
        go_back: gb,
        name: line.name ?? s.line,
        line: s.line,
        color: line.color ?? "#555555",
        stops,
        mrt: {
          run: gb ? [...s.run].reverse() : s.run,
          dwell: gb ? [...(s.dwell ?? [])].reverse() : s.dwell ?? [],
          hours: s.hours ?? [360, 1440],
          headways: s.headways ?? {},
          estimated: !!s.headways_estimated,
          xfer,
        },
      });
    }
  }
  return out;
}

// Wait for a metro train at stop idx (same contract as scheduledWait). The headway spans
// are by departure time from the pattern's first station; a span with headway 0 has no
// train of this pattern (a short turn outside the peaks).
export function mrtWait(rd, idx, arriveSec, clock, o = DEFAULTS) {
  const m = rd.mrt;
  const spans = (clock?.holiday ? m.headways.holiday : m.headways.weekday) ?? m.headways.weekday ?? [];
  const at = (hw) => ({ sec: Math.max(o.minWaitSec, (hw * 60) / 2), kind: "headway", headwaySec: hw * 60 });
  if (!clock) {
    const hw = spans.find((x) => x[2] > 0)?.[2];
    return hw ? at(hw) : { sec: o.defaultWaitSec, kind: "default", headwaySec: null };
  }
  const t = clock.min + arriveSec / 60;
  const off = (rd.dep ? rd.dep[idx] : 0) / 60;
  const [first, last] = m.hours ?? [360, 1440];
  for (const tt of [t, t + 1440, t - 1440]) {
    const t0 = tt - off; // when a train standing here now left the first station
    if (t0 < first || t0 > last) continue;
    const span = spans.find((x) => t0 >= x[0] && (t0 < x[1] || (x[1] === last && t0 <= last)));
    if (!span || !(span[2] > 0)) return null;
    return at(span[2]);
  }
  for (const tt of [t, t - 1440]) {
    const t0 = tt - off;
    if (t0 < first && (first - t0) * 60 <= o.firstBusMaxWaitSec) {
      const span = spans.find((x) => first >= x[0] && first < x[1]);
      if (!span || !(span[2] > 0)) return null;
      return { sec: Math.max(o.minWaitSec, (first - t0) * 60), kind: "first", headwaySec: span[2] * 60 };
    }
  }
  return null;
}

const enterSec = (rd, o) => (rd.mrt ? o.mrtEnterSec : 0);
const exitSec = (rd, o) => (rd.mrt ? o.mrtExitSec : 0);

// Seconds from leaving rd1 at stop x to standing at rd2's stop y, d metres away: inside a
// metro station the operator's transfer time, otherwise the walk plus leaving/entering.
export function transferSecFor(rd1, x, rd2, y, d, o = DEFAULTS) {
  if (rd1.mrt && rd2.mrt) {
    const k1 = rd1.stops[x].key;
    const k2 = rd2.stops[y].key;
    const xfer = rd1.mrt.xfer;
    if (k1 === k2) {
      const min = xfer?.transfer.get(k1) ?? (rd1.line === rd2.line ? o.mrtSameLineTransferMin : o.mrtOtherLineTransferMin);
      return { sec: min * 60, inStation: true };
    }
    const link = xfer?.links.get(`${k1}|${k2}`);
    if (link) return { sec: link * 60, inStation: true };
  }
  return { sec: walkSecFor(d, o) + exitSec(rd1, o) + enterSec(rd2, o), inStation: false };
}

// Every (rd, stop index) within radiusM of the point (radiusM must not exceed ~600).
export function nearby(net, lon, lat, radiusM) {
  const cx = Math.floor(lon / CELL_LON);
  const cy = Math.floor(lat / CELL_LAT);
  const out = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const a = net.grid.get(cellKey(cx + dx, cy + dy));
      if (!a) continue;
      for (let j = 0; j < a.length; j += 2) {
        const rd = net.rds[a[j]];
        const s = rd.stops[a[j + 1]];
        const d = distM(lon, lat, s.lon, s.lat);
        if (d <= radiusM) out.push({ rd: a[j], idx: a[j + 1], d });
      }
    }
  }
  return out;
}

// Stops within walkR, the `cap` nearest per route direction, grouped by route direction.
function candidates(net, pt, o) {
  const found = nearby(net, pt.lon, pt.lat, o.walkR).sort((a, b) => a.d - b.d);
  const byRd = new Map();
  for (const e of found) {
    let list = byRd.get(e.rd);
    if (!list) byRd.set(e.rd, (list = []));
    if (list.length < o.cap) list.push(e);
  }
  return { byRd, count: found.length };
}


// ------------------------------------------------------------------ schedules (gamma)

// "0440" / "440" -> minutes after midnight (values up to 47:59 for services past midnight).
export function parseHhmm(v) {
  const s = String(v ?? "").trim();
  if (!/^\d{3,4}$/.test(s)) return null;
  const n = s.padStart(4, "0");
  const h = Number(n.slice(0, 2));
  const m = Number(n.slice(2));
  if (h > 47 || m > 59) return null;
  return h * 60 + m;
}

// Headway field -> minutes. "10" is 10 minutes; "0715" is a 7-15 minute range (midpoint);
// same rule as parse_headway_minutes() in src/tbp/feeds/models.py.
export function parseHeadwayMin(v) {
  const s = String(v ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  let min;
  if (s.length === 4) {
    const a = Number(s.slice(0, 2));
    const b = Number(s.slice(2));
    min = Math.round((a + b) / 2);
  } else if (s.length <= 3) min = Number(s);
  else return null;
  return min >= 1 && min <= 240 ? min : null;
}

// Schedule of one direction from a route's GetRoute fields (raw strings, see app.js):
// {weekday: {first, last, peak, off}, holiday: {...}} in minutes; null fields are unknown.
export function routeSchedule(t, goBack) {
  if (!t) return null;
  const dir = goBack === 1 ? "back" : "go";
  const Dir = goBack === 1 ? "Back" : "Go";
  const day = (pre) => ({
    first: parseHhmm(t[pre ? `holiday${Dir}FirstBusTime` : `${dir}FirstBusTime`]),
    last: parseHhmm(t[pre ? `holiday${Dir}LastBusTime` : `${dir}LastBusTime`]),
    peak: parseHeadwayMin(t[pre ? "holidayPeakHeadway" : "peakHeadway"]),
    off: parseHeadwayMin(t[pre ? "holidayOffPeakHeadway" : "offPeakHeadway"]),
  });
  return { weekday: day(false), holiday: day(true) };
}

// Wait at stop `idx` of `rd` for someone who gets there `arriveSec` after clock.min
// (clock = {min: minutes after midnight, holiday}). Returns {sec, kind, headwaySec} where
// kind is "headway" | "first" | "default", or null when no bus is due (before the first bus
// by more than firstBusMaxWaitSec, or after the last one). Without a schedule: default wait.
export function scheduledWait(rd, idx, arriveSec, clock, o = DEFAULTS) {
  if (rd.mrt) return mrtWait(rd, idx, arriveSec, clock, o);
  const dflt = { sec: o.defaultWaitSec, kind: "default", headwaySec: null };
  if (!clock || !rd.sched) return dflt;
  const w = rd.sched.weekday;
  const h = rd.sched.holiday;
  const pick = (k) => (clock.holiday && h?.[k] != null ? h[k] : w?.[k] ?? null);
  const first = pick("first");
  let last = pick("last");
  const t = clock.min + arriveSec / 60;
  const hourOf = (m) => Math.floor((((m % 1440) + 1440) % 1440) / 60);
  const peak = pick("peak");
  const off = pick("off");
  const headwayAt = (m) => (o.peakHours.includes(hourOf(m)) ? peak ?? off : off ?? peak);
  const byHeadway = (m) => {
    const hw = headwayAt(m);
    return hw ? { sec: Math.max(o.minWaitSec, (hw * 60) / 2), kind: "headway", headwaySec: hw * 60 } : { ...dflt };
  };
  if (first == null || last == null) return byHeadway(t);
  if (last < first) last += 1440; // last bus after midnight
  // Buses leave the first stop between first and last; they reach stop idx this much later.
  const speed = (o.speedKmh / 3.6) || 5;
  const offMin = (rd.cum ? rd.cum[idx] : 0) / speed / 60;
  const from = first + offMin;
  const to = last + offMin + o.lastBusGraceSec / 60;
  for (const tt of [t, t + 1440, t - 1440]) {
    if (tt >= from && tt <= to) return byHeadway(tt);
  }
  // Before the first bus of the day: wait for it if it is close enough.
  for (const tt of [t, t - 1440]) {
    if (tt < from && (from - tt) * 60 <= o.firstBusMaxWaitSec) {
      const hw = headwayAt(from);
      return { sec: Math.max(o.minWaitSec, (from - tt) * 60), kind: "first", headwaySec: hw ? hw * 60 : null };
    }
  }
  return null;
}

// Taipei clock for a Date: {min, holiday, label}. Weekends count as holidays (national
// holidays are not known to the feed).
export function taipeiClock(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const min = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
  return { min, holiday: parts.weekday === "Sat" || parts.weekday === "Sun" };
}

// "2026-12-16T08:30" (a datetime-local value, read as Taipei time) -> clock, or null.
export function clockFromLocal(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s ?? ""));
  if (!m) return null;
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return { min: Number(m[4]) * 60 + Number(m[5]), holiday: dow === 0 || dow === 6 };
}

// ------------------------------------------------------------------ planning

// waitFn result -> {sec, live, kind, headwaySec} or null (route not usable here and now).
const normWait = (w, fallback) => {
  if (w === null || w === false) return null;
  if (w && typeof w === "object") {
    if (w.skip) return null;
    return {
      sec: Number.isFinite(w.sec) ? w.sec : fallback,
      live: !!w.live,
      kind: w.kind ?? (w.live ? "live" : "default"),
      headwaySec: Number.isFinite(w.headwaySec) ? w.headwaySec : null,
    };
  }
  return Number.isFinite(w) ? { sec: w, live: false, kind: "default", headwaySec: null } : { sec: fallback, live: false, kind: "default", headwaySec: null };
};

// plan(net, origin, dest, opts)
//   origin/dest: {lon, lat}
//   opts: overrides of DEFAULTS plus
//     clock: {min, holiday}  departure time; with it, routes with a schedule are checked
//            against first/last bus and waits come from the headway (gamma)
//     waitFn(rd, stop, {legIndex, arriveSec, idx}) -> seconds | {sec, live, kind, headwaySec}
//            | null (not running)    default: scheduledWait() with opts.clock
// Returns {status, options, originMissing, destMissing, near, directWalkM, directWalkSec}
// status: "ok" | "walk" (only the walk-only option) | "no-stops" | "none" | "same"
// Options are in recommended order (a transfer counts transferPenaltySec extra); the one
// with the shortest total is marked fastest: true when it is not the first. A walk-only
// option ({walkOnly: true}) is listed when walking is at least as fast as any bus.
export function plan(net, origin, dest, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const speed = o.speedKmh / 3.6;
  const waitFn = opts.waitFn ?? ((rd, _stop, { arriveSec, idx }) => scheduledWait(rd, idx, arriveSec, o.clock, o));
  const directWalkM = distM(origin.lon, origin.lat, dest.lon, dest.lat);
  const result = {
    status: "ok",
    options: [],
    originMissing: false,
    destMissing: false,
    near: directWalkM < o.nearM,
    directWalkM,
    directWalkSec: walkSecFor(directWalkM, o),
  };
  if (!(directWalkM >= 0)) {
    result.status = "no-stops";
    result.originMissing = result.destMissing = true;
    return result;
  }
  if (directWalkM < o.samePointM) {
    result.status = "same";
    return result;
  }
  const walkOnly =
    directWalkM <= o.walkOptionM
      ? {
          transfers: 0,
          walkOnly: true,
          total: result.directWalkSec,
          walkSec: result.directWalkSec,
          legs: [{ type: "walk", kind: "direct", from: [origin.lon, origin.lat], to: [dest.lon, dest.lat], dist: directWalkM, sec: result.directWalkSec }],
          routes: [],
        }
      : null;

  const ob = candidates(net, origin, o);
  const de = candidates(net, dest, o);
  result.originMissing = ob.count === 0;
  result.destMissing = de.count === 0;
  if (result.originMissing || result.destMissing) {
    result.status = "no-stops";
    if (walkOnly) {
      walkOnly.rank = walkOnly.total;
      result.options.push(walkOnly);
    }
    return result;
  }

  const waitCache = new Map();
  const waitAt = (rd, idx, legIndex, arriveSec) => {
    const k = `${rd.id}:${idx}:${legIndex}:${Math.round(arriveSec / 30)}`;
    if (!waitCache.has(k)) waitCache.set(k, normWait(waitFn(rd, rd.stops[idx], { legIndex, arriveSec, idx }), o.defaultWaitSec));
    return waitCache.get(k);
  };
  // Bus: distance over the speed plus a dwell per intermediate stop; metro: the timetable.
  const rideSec = (rd, b, a) => (rd.mrt ? rd.arr[a] - rd.dep[b] : (rd.cum[a] - rd.cum[b]) / speed + o.dwellSec * (a - b - 1));
  // Ride time as "arrival at a" minus "departure from b", for the two-transfer scan.
  const arrRel = (rd, i) => (rd.mrt ? rd.arr[i] : rd.cum[i] / speed + o.dwellSec * i);
  const depRel = (rd, i) => (rd.mrt ? rd.dep[i] : rd.cum[i] / speed + o.dwellSec * (i + 1));
  const enter = (rd) => enterSec(rd, o);
  const exit = (rd) => exitSec(rd, o);
  const xferSec = (rd1, x, rd2, y, d) => transferSecFor(rd1, x, rd2, y, d, o);

  const best = new Map(); // dedupe key (route sequence) -> option
  const offer = (key, opt) => {
    opt.rank = opt.total + o.transferPenaltySec * opt.transfers;
    const cur = best.get(key);
    if (!cur || opt.rank < cur.rank) best.set(key, opt);
  };

  const rideLeg = (rd, b, a, w, legIndex) => ({
    type: "ride",
    rd: rd.id,
    city: rd.city,
    route_id: rd.route_id,
    go_back: rd.go_back,
    name: rd.name,
    headsign: rd.stops[rd.stops.length - 1].name,
    boardIdx: b,
    alightIdx: a,
    board: rd.stops[b],
    alight: rd.stops[a],
    stopsCount: a - b,
    waitSec: w.sec,
    waitKind: w.kind,
    headwaySec: w.headwaySec,
    live: w.live,
    rideSec: rideSec(rd, b, a),
    legIndex,
    ...(rd.mrt ? { mrt: true, line: rd.line, color: rd.color, estimated: rd.mrt.estimated } : {}),
  });
  // extraSec: entering or leaving a metro station (included in sec).
  const walkLeg = (kind, from, to, m, extraSec = 0, inStation = false) => ({
    type: "walk",
    kind,
    from: [from.lon, from.lat],
    to: [to.lon, to.lat],
    dist: m,
    sec: walkSecFor(m, o) + extraSec,
    ...(extraSec ? { extraSec } : {}),
    ...(inStation ? { inStation: true } : {}),
  });
  const transferLeg = (rd1, x, rd2, y, d) => {
    const t = xferSec(rd1, x, rd2, y, d);
    const leg = walkLeg("transfer", rd1.stops[x], rd2.stops[y], d, 0, t.inStation);
    leg.sec = t.sec;
    if (!t.inStation) leg.extraSec = exit(rd1) + enter(rd2) || undefined;
    leg.toName = rd2.stops[y].name;
    leg.fromName = rd1.stops[x].name;
    if (rd1.mrt) leg.fromMetro = true;
    if (rd2.mrt) leg.toMetro = true;
    return leg;
  };

  // ---- direct trips
  for (const [rdId, boards] of ob.byRd) {
    const alights = de.byRd.get(rdId);
    if (!alights) continue;
    const rd = net.rds[rdId];
    let pick = null;
    for (const b of boards) {
      const w = walkSecFor(b.d, o) + enter(rd);
      let wait;
      for (const a of alights) {
        if (a.idx <= b.idx) continue; // never ride backwards
        wait ??= waitAt(rd, b.idx, 0, w);
        if (!wait) break; // no bus at this stop now
        const total = w + wait.sec + rideSec(rd, b.idx, a.idx) + exit(rd) + walkSecFor(a.d, o);
        if (!pick || total < pick.total) pick = { b, a, w, wait, total };
      }
    }
    if (!pick) continue;
    const walkIn = walkLeg("start", origin, rd.stops[pick.b.idx], pick.b.d, enter(rd));
    const walkOut = walkLeg("end", rd.stops[pick.a.idx], dest, pick.a.d, exit(rd));
    const ride = rideLeg(rd, pick.b.idx, pick.a.idx, pick.wait, 0);
    offer(rd.rkey, {
      transfers: 0,
      total: pick.total,
      walkSec: walkIn.sec + walkOut.sec,
      legs: [walkIn, ride, walkOut],
      routes: [rd.rkey],
    });
  }

  // ---- one transfer: join "downstream of boarding" with "upstream of alighting".
  // Gamma: only stops that can still reach an alighting stop are indexed (a small grid of
  // the destination side), so each lookup scans a few entries instead of the whole network.
  const destGrid = new Map();
  for (const [rdId, alights] of de.byRd) {
    const rd = net.rds[rdId];
    const maxA = Math.max(...alights.map((a) => a.idx));
    for (let i = 0; i < maxA; i++) {
      const s = rd.stops[i];
      const k = cellKey(Math.floor(s.lon / CELL_LON), Math.floor(s.lat / CELL_LAT));
      let arr = destGrid.get(k);
      if (!arr) destGrid.set(k, (arr = []));
      arr.push(rdId, i);
    }
  }
  // Bus to bus within transferR; to or from a metro stop within mrtTransferR.
  const nearCache = new Map();
  const nearDest = (s, fromMetro) => {
    const key = `${fromMetro ? "M" : "B"}${s.lon},${s.lat}`;
    let out = nearCache.get(key);
    if (out) return out;
    out = [];
    const cx = Math.floor(s.lon / CELL_LON);
    const cy = Math.floor(s.lat / CELL_LAT);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const arr = destGrid.get(cellKey(cx + dx, cy + dy));
        if (!arr) continue;
        for (let j = 0; j < arr.length; j += 2) {
          const t = net.rds[arr[j]].stops[arr[j + 1]];
          const d = distM(s.lon, s.lat, t.lon, t.lat);
          if (d <= o.transferR || (d <= o.mrtTransferR && (fromMetro || net.rds[arr[j]].mrt))) out.push({ rd: arr[j], idx: arr[j + 1], d });
        }
      }
    }
    nearCache.set(key, out);
    return out;
  };
  const bestPair = new Map();
  // Gamma: the best arrival after one ride at each stop location, for the two-transfer search.
  const afterFirst = new Map(); // location key -> {t, rd1, b, x}
  for (const [rd1Id, boards] of ob.byRd) {
    const rd1 = net.rds[rd1Id];
    for (const b of boards) {
      const w1 = walkSecFor(b.d, o) + enter(rd1);
      const last = Math.min(rd1.stops.length - 1, b.idx + o.maxDownstream);
      if (last <= b.idx) continue;
      const wait1 = waitAt(rd1, b.idx, 0, w1);
      if (!wait1) continue;
      for (let x = b.idx + 1; x <= last; x++) {
        const sx = rd1.stops[x];
        const t1 = w1 + wait1.sec + rideSec(rd1, b.idx, x);
        const lk = `${rd1.mrt ? "M" : "B"}${sx.lon},${sx.lat}`;
        const cur1 = afterFirst.get(lk);
        if (!cur1 || t1 < cur1.t) afterFirst.set(lk, { t: t1, rd1, b, x, wait1 });
        for (const e of nearDest(sx, !!rd1.mrt)) {
          const rd2 = net.rds[e.rd];
          if (rd2.rkey === rd1.rkey) continue;
          if (e.d > o.transferR && !rd1.mrt && !rd2.mrt) continue;
          const y = e.idx;
          const tw = xferSec(rd1, x, rd2, y, e.d).sec;
          let wait2;
          for (const a of de.byRd.get(e.rd)) {
            if (a.idx <= y) continue;
            wait2 ??= waitAt(rd2, y, 1, t1 + tw);
            if (!wait2) break;
            const total = t1 + tw + wait2.sec + rideSec(rd2, y, a.idx) + exit(rd2) + walkSecFor(a.d, o);
            const k = `${rd1Id}|${e.rd}`;
            const cur = bestPair.get(k);
            if (!cur || total < cur.total) bestPair.set(k, { rd1, rd2, b, x, y, a, wait1, wait2, total, tm: e.d });
          }
        }
      }
    }
  }
  for (const p of bestPair.values()) {
    const { rd1, rd2 } = p;
    const walkIn = walkLeg("start", origin, rd1.stops[p.b.idx], p.b.d, enter(rd1));
    const mid = transferLeg(rd1, p.x, rd2, p.y, p.tm);
    const walkOut = walkLeg("end", rd2.stops[p.a.idx], dest, p.a.d, exit(rd2));
    offer(`${rd1.rkey}>${rd2.rkey}`, {
      transfers: 1,
      total: p.total,
      walkSec: walkIn.sec + mid.sec + walkOut.sec,
      legs: [
        walkIn,
        rideLeg(rd1, p.b.idx, p.x, p.wait1, 0),
        mid,
        rideLeg(rd2, p.y, p.a.idx, p.wait2, 1),
        walkOut,
      ],
      routes: [rd1.rkey, rd2.rkey],
    });
  }

  // ---- two transfers (gamma): a first ride from the origin side and a last ride to the
  // destination side, joined by a middle ride. Each stop where a middle route can be boarded
  // gets the earliest time one can stand there (one ride and a transfer); each stop where it
  // can be left gets the estimated time still needed from there (transfer, wait, last ride,
  // walk). One pass along every middle route then joins the two.
  if (o.maxTransfers >= 2 && afterFirst.size) {
    const boardAt = new Map(); // rd2 id -> Map(idx -> {t, f})
    for (const f of afterFirst.values()) {
      const sx = f.rd1.stops[f.x];
      for (const e of transferStops(net, sx.lon, sx.lat, !!f.rd1.mrt, o)) {
        const rd2 = net.rds[e.rd];
        if (rd2.rkey === f.rd1.rkey || e.idx >= rd2.stops.length - 1) continue;
        if (!rd2.mrt && !f.rd1.mrt && e.d > o.transferR) continue;
        const t = f.t + xferSec(f.rd1, f.x, rd2, e.idx, e.d).sec;
        let m = boardAt.get(e.rd);
        if (!m) boardAt.set(e.rd, (m = new Map()));
        const cur = m.get(e.idx);
        if (!cur || t < cur.t) m.set(e.idx, { t, f, d: e.d });
      }
    }
    // The last ride's wait is not known before the time one gets there: estimate it at
    // about half the straight walking time from the start, then check it exactly below.
    const estArrive = Math.min(result.directWalkSec * 0.5, 3600);
    const beforeLast = new Map(); // location key -> {rem, rd3, y, a}
    for (const [rd3Id, alights] of de.byRd) {
      const rd3 = net.rds[rd3Id];
      for (const a of alights) {
        const tail = exit(rd3) + walkSecFor(a.d, o);
        for (let y = Math.max(0, a.idx - o.maxDownstream); y < a.idx; y++) {
          const w = waitAt(rd3, y, 2, estArrive);
          if (!w) continue;
          const rem = w.sec + rideSec(rd3, y, a.idx) + tail;
          const sy = rd3.stops[y];
          const lk = `${rd3.mrt ? "M" : "B"}${sy.lon},${sy.lat}`;
          const cur = beforeLast.get(lk);
          if (!cur || rem < cur.rem) beforeLast.set(lk, { rem, rd3, y, a });
        }
      }
    }
    const leaveAt = new Map(); // rd2 id -> Map(idx -> {rem, g})
    for (const g of beforeLast.values()) {
      const sy = g.rd3.stops[g.y];
      for (const e of transferStops(net, sy.lon, sy.lat, !!g.rd3.mrt, o)) {
        if (!boardAt.has(e.rd)) continue;
        const rd2 = net.rds[e.rd];
        if (rd2.rkey === g.rd3.rkey || e.idx === 0) continue;
        if (!rd2.mrt && !g.rd3.mrt && e.d > o.transferR) continue;
        const rem = xferSec(rd2, e.idx, g.rd3, g.y, e.d).sec + g.rem;
        let m = leaveAt.get(e.rd);
        if (!m) leaveAt.set(e.rd, (m = new Map()));
        const cur = m.get(e.idx);
        if (!cur || rem < cur.rem) m.set(e.idx, { rem, g, d: e.d });
      }
    }
    const found = [];
    for (const [rd2Id, ups] of leaveAt) {
      const rd2 = net.rds[rd2Id];
      const downs = boardAt.get(rd2Id);
      let cur = null; // best boarding so far: {base, p, info}
      let bestHere = null;
      for (let i = 0; i < rd2.stops.length; i++) {
        const u = ups.get(i);
        if (u && cur && cur.info.f.rd1.rkey !== u.g.rd3.rkey) {
          const total = cur.base + arrRel(rd2, i) + u.rem;
          if (!bestHere || total < bestHere.total) bestHere = { total, rd2, p: cur.p, q: i, bi: cur.info, ai: u };
        }
        const dn = downs.get(i);
        // A wait is never negative, so skip the lookup when this stop cannot beat the best.
        if (dn && (!cur || dn.t - depRel(rd2, i) < cur.base)) {
          const w = waitAt(rd2, i, 1, dn.t);
          if (w) {
            const base = dn.t + w.sec - depRel(rd2, i);
            if (!cur || base < cur.base) cur = { base, p: i, info: dn };
          }
        }
      }
      if (bestHere) found.push(bestHere);
    }
    found.sort((a, b) => a.total - b.total);
    for (const c of found.slice(0, o.twoTransferCandidates)) {
      // Rebuild exactly, with the last wait at the real arrival time.
      const { f } = c.bi;
      const { g } = c.ai;
      const { rd1, b, x, wait1 } = f;
      const { rd2, p, q } = c;
      const { rd3, y, a } = g;
      const walkIn = walkLeg("start", origin, rd1.stops[b.idx], b.d, enter(rd1));
      const leg1 = rideLeg(rd1, b.idx, x, wait1, 0);
      const mid1 = transferLeg(rd1, x, rd2, p, c.bi.d);
      const t2 = walkIn.sec + wait1.sec + leg1.rideSec + mid1.sec;
      const wait2 = waitAt(rd2, p, 1, t2);
      if (!wait2) continue;
      const leg2 = rideLeg(rd2, p, q, wait2, 1);
      const mid2 = transferLeg(rd2, q, rd3, y, c.ai.d);
      const t3 = t2 + wait2.sec + leg2.rideSec + mid2.sec;
      const wait3 = waitAt(rd3, y, 2, t3);
      if (!wait3) continue;
      const leg3 = rideLeg(rd3, y, a.idx, wait3, 2);
      const walkOut = walkLeg("end", rd3.stops[a.idx], dest, a.d, exit(rd3));
      offer(`${rd1.rkey}>${rd2.rkey}>${rd3.rkey}`, {
        transfers: 2,
        total: t3 + wait3.sec + leg3.rideSec + walkOut.sec,
        walkSec: walkIn.sec + mid1.sec + mid2.sec + walkOut.sec,
        legs: [walkIn, leg1, mid1, leg2, mid2, leg3, walkOut],
        routes: [rd1.rkey, rd2.rkey, rd3.rkey],
      });
    }
  }

  // Gamma: walking all the way beats any bus that is not faster.
  let candidatesList = [...best.values()];
  if (walkOnly) {
    candidatesList = candidatesList.filter((opt) => opt.total < walkOnly.total);
    walkOnly.rank = walkOnly.total;
  }
  const grouped = groupParallel(candidatesList, o);
  if (walkOnly) grouped.push(walkOnly);

  // Best first; skip a transfer that only swaps the second route of one already listed
  // (same first route, same transfer stop), so the list stays varied.
  const sorted = grouped.sort((a, b) => a.rank - b.rank || a.transfers - b.transfers || a.walkSec - b.walkSec);
  const seenFirst = new Set();
  // A transfer onto a route that also runs direct from the origin area is a detour
  // (ride one stop, then catch the bus you could have boarded): drop it unless it is faster.
  // Metro patterns of one line (e.g. the short Banan service) count as the same route here.
  const rideKeys = (l) => (l.alts ?? [l]).map((r) => (r.line ? `MRT:${r.line}` : `${r.city}:${r.route_id}`));
  const directBy = new Map();
  for (const opt of sorted) {
    if (opt.walkOnly || opt.transfers) continue;
    const ride = opt.legs.find((l) => l.type === "ride");
    for (const k of rideKeys(ride)) if (!directBy.has(k) || directBy.get(k) > opt.total) directBy.set(k, opt.total);
  }
  // A second transfer must pay for itself: keep a two-transfer trip only when it is clearly
  // faster than the best trip with fewer transfers.
  let bestFewer = Infinity;
  for (const opt of sorted) if (opt.transfers < 2 && opt.total < bestFewer) bestFewer = opt.total;
  for (const opt of sorted) {
    if (opt.transfers >= 2 && opt.total > bestFewer - o.twoTransferGainSec) continue;
    if (opt.transfers) {
      const second = opt.legs.filter((l) => l.type === "ride")[1];
      const covered = (k) => directBy.has(k) && directBy.get(k) <= opt.total + 60;
      if (rideKeys(second).some(covered)) continue;
      const rides = opt.legs.filter((l) => l.type === "ride");
      // Same for the first ride: riding it all the way already gets there as fast.
      if (rideKeys(rides[0]).some(covered)) continue;
      const k = `${rides[0].city}:${rides[0].route_id}@${rides[0].alight.name}`;
      if (seenFirst.has(k)) continue;
      seenFirst.add(k);
    }
    result.options.push(opt);
    if (result.options.length >= o.maxOptions) break;
  }
  let fastest = 0;
  result.options.forEach((opt, i) => {
    if (opt.total < result.options[fastest].total - 30) fastest = i;
  });
  if (fastest > 0) result.options[fastest].fastest = true;
  if (!result.options.some((opt) => !opt.walkOnly)) result.status = result.options.length ? "walk" : "none";
  return result;
}

// Gamma: several routes between the same boarding and alighting stops (a bus corridor)
// become one option listing all of them ("212, 600 or 299"): the wait is for whichever comes
// first (the soonest live arrival, or the combined frequency), so it can only get shorter.
// Routes whose rides differ by more than groupRideDiffSec (e.g. an express) stay separate.
function groupParallel(options, o) {
  const sorted = [...options].sort((a, b) => a.rank - b.rank);
  const rideKey = (l) => `${l.board.name}@${l.board.lon.toFixed(4)},${l.board.lat.toFixed(4)}>${l.alight.name}@${l.alight.lon.toFixed(4)},${l.alight.lat.toFixed(4)}`;
  const groups = new Map();
  const out = [];
  for (const opt of sorted) {
    const rides = opt.legs.filter((l) => l.type === "ride");
    const key = rides.map(rideKey).join("|");
    const list = groups.get(key) ?? [];
    const host = list.find((g) => g.rides.every((r, i) => Math.abs(r.rideSec - rides[i].rideSec) <= o.groupRideDiffSec));
    if (!host) {
      const g = { opt, rides, members: [rides] };
      list.push(g);
      groups.set(key, list);
      out.push(g);
    } else host.members.push(rides);
  }
  return out.map(({ opt, rides, members }) => {
    if (members.length === 1) return opt;
    const legs = opt.legs.map((l) => ({ ...l }));
    const rideLegs = legs.filter((l) => l.type === "ride");
    let delta = 0;
    rideLegs.forEach((leg, i) => {
      const alts = [];
      const seen = new Set();
      for (const m of members) {
        const r = m[i];
        const k = `${r.city}:${r.route_id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        alts.push({ city: r.city, route_id: r.route_id, name: r.name, headsign: r.headsign, go_back: r.go_back, waitSec: r.waitSec, live: r.live, headwaySec: r.headwaySec, rd: r.rd, ...(r.mrt ? { mrt: true, line: r.line, color: r.color, estimated: r.estimated } : {}) });
      }
      if (alts.length < 2) return;
      let wait = Math.min(...alts.map((a) => a.waitSec));
      let live = alts.some((a) => a.live && a.waitSec === wait);
      // Live arrivals are real buses: the timetable average only stands in when none is known.
      if (!alts.some((a) => a.live) && alts.every((a) => a.headwaySec)) {
        const combined = Math.max(o.minWaitSec, 1 / alts.reduce((s, a) => s + 1 / a.headwaySec, 0) / 2);
        if (combined < wait) {
          wait = combined;
          live = false;
        }
      }
      delta += wait - leg.waitSec;
      leg.alts = alts;
      leg.waitSec = wait;
      leg.live = live;
      if (!live && leg.waitKind === "live") leg.waitKind = "headway";
    });
    const total = opt.total + delta;
    return { ...opt, legs, total, rank: total + o.transferPenaltySec * opt.transfers, routes: [...new Set(members.flatMap((m) => m.map((r) => `${r.city}:${r.route_id}`)))] };
  });
}

// ------------------------------------------------------------------ stop-name search

// Same rules as the map's route search: full-width -> half-width, no spaces, 台 == 臺.
export const normName = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").replaceAll("台", "臺").toLowerCase();

// Gamma: the name without its direction/road note ("市政府(市府)" -> "市政府") and the place an
// MRT stop is named after ("捷運西門站" -> "西門"), so a plain name matches them exactly.
export function baseNames(norm) {
  const out = new Set();
  const base = norm.replace(/\([^()]*\)$/, "");
  out.add(base);
  const mrt = /^捷運(.+?)站$/.exec(base);
  if (mrt) out.add(mrt[1]);
  return out;
}

// One entry per (name, place): stops with the same name within clusterM of each other (the
// two sides of a road, or one stop listed by both cities' feeds for a joint route) are one
// entry with every city; the same name farther away stays a separate entry.
export function buildStopIndex(net, clusterM = 300) {
  const byName = new Map(); // name -> entries
  for (const rd of net.rds) {
    for (const s of rd.stops) {
      if (!s.name) continue;
      const list = byName.get(s.name) ?? [];
      if (!list.length) byName.set(s.name, list);
      let e = list.find((x) => distM(x.lon, x.lat, s.lon, s.lat) <= clusterM);
      if (!e) {
        const norm = normName(s.name);
        e = { name: s.name, norm, bases: baseNames(norm), city: rd.city, cities: [], lon: s.lon, lat: s.lat, routeKeys: new Set() };
        list.push(e);
      }
      if (!e.cities.includes(rd.city)) e.cities.push(rd.city);
      e.routeKeys.add(rd.rkey);
    }
  }
  return [...byName.values()].flat().map(({ routeKeys, ...e }) => ({ ...e, routes: routeKeys.size }));
}

// exact name (or the name without its note / an MRT stop's place), then prefix, then contains;
// ties broken by distance to `near` ([lon, lat]). Gamma: a match farther than farM from `near`
// drops one and a half places, so "市政府" finds Taipei City Hall before Keelung's.
export function suggestStops(index, query, limit = 8, near = null, farM = 12000) {
  const q = normName(query);
  if (!q) return [];
  const scored = [];
  for (const s of index) {
    let score = -1;
    if (s.norm === q) score = 0;
    else if (s.bases?.has(q)) score = 0.5;
    else if (s.norm.startsWith(q)) score = 1;
    else if (s.norm.includes(q)) score = 2;
    if (score < 0) continue;
    const d = near ? distM(near[0], near[1], s.lon, s.lat) : 0;
    if (d > farM) score += 1.5;
    scored.push([score, d, s]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].name.length - b[2].name.length);
  return scored.slice(0, limit).map((x) => ({ ...x[2], dist: near ? x[1] : null }));
}

// ------------------------------------------------------------------ stats

// speed_by_hour from stats.json: {columns, rows} or a list of objects. Returns km/h for the
// hour (sample-weighted over cities) or null when there is too little data.
export function speedForHour(stats, hour, minSamples = 30) {
  let sum = 0;
  let n = 0;
  for (const city of Object.values(stats?.cities ?? {})) {
    const sbh = city?.speed_by_hour;
    let rows = [];
    if (Array.isArray(sbh)) rows = sbh;
    else if (sbh && Array.isArray(sbh.columns) && Array.isArray(sbh.rows)) {
      rows = sbh.rows.map((r) => Object.fromEntries(sbh.columns.map((c, i) => [c, r[i]])));
    }
    for (const r of rows) {
      if (Number(r.hour) === hour && Number(r.median_kmh) > 0 && Number(r.n) > 0) {
        sum += Number(r.median_kmh) * Number(r.n);
        n += Number(r.n);
      }
    }
  }
  if (n < minSamples) return null;
  return Math.min(30, Math.max(10, sum / n));
}

/**
 * Gamma: the speed for `hour`, or for the nearest sampled hour when that hour has too few
 * samples (the stats only cover the sampling windows), so the estimate does not jump to the
 * default at the edge of a window. Ties take the average of both neighbours. Returns
 * { kmh, hour } (hour = the sampled hour used) or null when no hour has enough samples.
 */
export function speedNearHour(stats, hour, minSamples = 30) {
  const exact = speedForHour(stats, hour, minSamples);
  if (exact !== null) return { kmh: exact, hour };
  for (let d = 1; d <= 12; d++) {
    const found = [(hour + 24 - d) % 24, (hour + d) % 24]
      .map((h) => ({ h, v: speedForHour(stats, h, minSamples) }))
      .filter((x) => x.v !== null);
    if (found.length) {
      return { kmh: found.reduce((a, x) => a + x.v, 0) / found.length, hour: found[0].h };
    }
  }
  return null;
}
