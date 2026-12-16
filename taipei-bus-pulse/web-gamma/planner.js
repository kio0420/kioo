// Bus trip planner core: pure functions on plain data (no DOM, no fetch), so it can be
// unit tested with node. Bus only, at most one transfer, straight-line walking.
//
// A "route direction" (rd) is one ordered stop list of one route in one direction:
//   {city, route_id, go_back, name, stops: [{stop_id, name, lon, lat}, ...], sched?}
// sched (gamma, optional) is routeSchedule(): first/last bus and headways from GetRoute.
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
    rds.push({ ...r, stops, cum, id: rds.length, rkey: `${r.city}:${r.route_id}` });
  }
  const grid = new Map();
  for (const rd of rds) {
    rd.stops.forEach((s, i) => {
      const k = cellKey(Math.floor(s.lon / CELL_LON), Math.floor(s.lat / CELL_LAT));
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(rd.id, i);
    });
  }
  return { rds, grid };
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
  const rideSec = (rd, b, a) => (rd.cum[a] - rd.cum[b]) / speed + o.dwellSec * (a - b - 1);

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
  });
  const walkLeg = (kind, from, to, m) => ({
    type: "walk",
    kind,
    from: [from.lon, from.lat],
    to: [to.lon, to.lat],
    dist: m,
    sec: walkSecFor(m, o),
  });

  // ---- direct trips
  for (const [rdId, boards] of ob.byRd) {
    const alights = de.byRd.get(rdId);
    if (!alights) continue;
    const rd = net.rds[rdId];
    let pick = null;
    for (const b of boards) {
      const w = walkSecFor(b.d, o);
      let wait;
      for (const a of alights) {
        if (a.idx <= b.idx) continue; // never ride backwards
        wait ??= waitAt(rd, b.idx, 0, w);
        if (!wait) break; // no bus at this stop now
        const total = w + wait.sec + rideSec(rd, b.idx, a.idx) + walkSecFor(a.d, o);
        if (!pick || total < pick.total) pick = { b, a, w, wait, total };
      }
    }
    if (!pick) continue;
    const walkIn = walkLeg("start", origin, rd.stops[pick.b.idx], pick.b.d);
    const walkOut = walkLeg("end", rd.stops[pick.a.idx], dest, pick.a.d);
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
  const nearCache = new Map();
  const nearDest = (s) => {
    const key = `${s.lon},${s.lat}`;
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
          if (d <= o.transferR) out.push({ rd: arr[j], idx: arr[j + 1], d });
        }
      }
    }
    nearCache.set(key, out);
    return out;
  };
  const bestPair = new Map();
  for (const [rd1Id, boards] of ob.byRd) {
    const rd1 = net.rds[rd1Id];
    for (const b of boards) {
      const w1 = walkSecFor(b.d, o);
      const last = Math.min(rd1.stops.length - 1, b.idx + o.maxDownstream);
      if (last <= b.idx) continue;
      const wait1 = waitAt(rd1, b.idx, 0, w1);
      if (!wait1) continue;
      for (let x = b.idx + 1; x <= last; x++) {
        const sx = rd1.stops[x];
        const t1 = w1 + wait1.sec + rideSec(rd1, b.idx, x);
        for (const e of nearDest(sx)) {
          const rd2 = net.rds[e.rd];
          if (rd2.rkey === rd1.rkey) continue;
          const y = e.idx;
          const tw = walkSecFor(e.d, o);
          let wait2;
          for (const a of de.byRd.get(e.rd)) {
            if (a.idx <= y) continue;
            wait2 ??= waitAt(rd2, y, 1, t1 + tw);
            if (!wait2) break;
            const total = t1 + tw + wait2.sec + rideSec(rd2, y, a.idx) + walkSecFor(a.d, o);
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
    const walkIn = walkLeg("start", origin, rd1.stops[p.b.idx], p.b.d);
    const mid = walkLeg("transfer", rd1.stops[p.x], rd2.stops[p.y], p.tm);
    const walkOut = walkLeg("end", rd2.stops[p.a.idx], dest, p.a.d);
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
  const directBy = new Map();
  for (const opt of sorted) {
    if (opt.walkOnly || opt.transfers) continue;
    for (const k of opt.routes ?? []) if (!directBy.has(k) || directBy.get(k) > opt.total) directBy.set(k, opt.total);
  }
  for (const opt of sorted) {
    if (opt.transfers) {
      const second = opt.legs.filter((l) => l.type === "ride")[1];
      const keys = (second.alts ?? [second]).map((r) => `${r.city}:${r.route_id}`);
      if (keys.some((k) => directBy.has(k) && directBy.get(k) <= opt.total + 60)) continue;
      const rides = opt.legs.filter((l) => l.type === "ride");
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
        alts.push({ city: r.city, route_id: r.route_id, name: r.name, headsign: r.headsign, go_back: r.go_back, waitSec: r.waitSec, live: r.live, headwaySec: r.headwaySec, rd: r.rd });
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
