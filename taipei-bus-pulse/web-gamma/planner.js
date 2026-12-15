// Bus trip planner core: pure functions on plain data (no DOM, no fetch), so it can be
// unit tested with node. Bus only, at most one transfer, straight-line walking.
//
// A "route direction" (rd) is one ordered stop list of one route in one direction:
//   {city, route_id, go_back, name, stops: [{stop_id, name, lon, lat}, ...]}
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

const normWait = (w, fallback) => {
  if (w && typeof w === "object") return { sec: Number.isFinite(w.sec) ? w.sec : fallback, live: !!w.live };
  return Number.isFinite(w) ? { sec: w, live: false } : { sec: fallback, live: false };
};

// plan(net, origin, dest, opts)
//   origin/dest: {lon, lat}
//   opts: overrides of DEFAULTS plus
//     waitFn(rd, stop, {legIndex, arriveSec}) -> seconds | {sec, live}   (default: defaultWaitSec)
// Returns {status, options, originMissing, destMissing, near, directWalkM, directWalkSec}
// status: "ok" | "no-stops" | "none"
export function plan(net, origin, dest, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const speed = o.speedKmh / 3.6;
  const waitFn = opts.waitFn ?? (() => o.defaultWaitSec);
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
  const ob = candidates(net, origin, o);
  const de = candidates(net, dest, o);
  result.originMissing = ob.count === 0;
  result.destMissing = de.count === 0;
  if (result.originMissing || result.destMissing) {
    result.status = "no-stops";
    return result;
  }

  const waitCache = new Map();
  const waitAt = (rd, idx, legIndex, arriveSec) => {
    const k = `${rd.id}:${idx}:${legIndex}:${Math.round(arriveSec / 30)}`;
    let w = waitCache.get(k);
    if (!w) waitCache.set(k, (w = normWait(waitFn(rd, rd.stops[idx], { legIndex, arriveSec }), o.defaultWaitSec)));
    return w;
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
      const wait = waitAt(rd, b.idx, 0, w);
      for (const a of alights) {
        if (a.idx <= b.idx) continue; // never ride backwards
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

  // ---- one transfer: join "downstream of boarding" with "upstream of alighting" via the grid
  const bestPair = new Map();
  for (const [rd1Id, boards] of ob.byRd) {
    const rd1 = net.rds[rd1Id];
    for (const b of boards) {
      const w1 = walkSecFor(b.d, o);
      const wait1 = waitAt(rd1, b.idx, 0, w1);
      const last = Math.min(rd1.stops.length - 1, b.idx + o.maxDownstream);
      for (let x = b.idx + 1; x <= last; x++) {
        const sx = rd1.stops[x];
        const t1 = w1 + wait1.sec + rideSec(rd1, b.idx, x);
        for (const e of nearby(net, sx.lon, sx.lat, o.transferR)) {
          const alights = de.byRd.get(e.rd);
          if (!alights) continue;
          const rd2 = net.rds[e.rd];
          if (rd2.rkey === rd1.rkey) continue;
          const y = e.idx;
          const tw = walkSecFor(e.d, o);
          for (const a of alights) {
            if (a.idx <= y) continue;
            const wait2 = waitAt(rd2, y, 1, t1 + tw);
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

  // Best first; skip a transfer that only swaps the second route of one already listed
  // (same first route, same transfer stop), so the list stays varied.
  const sorted = [...best.values()].sort((a, b) => a.rank - b.rank || a.transfers - b.transfers || a.walkSec - b.walkSec);
  const seenFirst = new Set();
  for (const opt of sorted) {
    if (opt.transfers) {
      const rides = opt.legs.filter((l) => l.type === "ride");
      const k = `${rides[0].city}:${rides[0].route_id}@${rides[0].alight.name}`;
      if (seenFirst.has(k)) continue;
      seenFirst.add(k);
    }
    result.options.push(opt);
    if (result.options.length >= o.maxOptions) break;
  }
  if (!result.options.length) result.status = "none";
  return result;
}

// ------------------------------------------------------------------ stop-name search

// Same rules as the map's route search: full-width -> half-width, no spaces, 台 == 臺.
export const normName = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").replaceAll("台", "臺").toLowerCase();

// One entry per (city, name, ~300 m cluster), so the same name in two places stays apart.
export function buildStopIndex(net) {
  const seen = new Set();
  const out = [];
  for (const rd of net.rds) {
    for (const s of rd.stops) {
      if (!s.name) continue;
      const k = `${rd.city}|${s.name}|${Math.round(s.lon / 0.003)}|${Math.round(s.lat / 0.003)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ name: s.name, norm: normName(s.name), city: rd.city, lon: s.lon, lat: s.lat });
    }
  }
  return out;
}

// exact name, then prefix, then contains; ties broken by distance to `near` ([lon, lat]).
export function suggestStops(index, query, limit = 8, near = null) {
  const q = normName(query);
  if (!q) return [];
  const scored = [];
  for (const s of index) {
    let score = -1;
    if (s.norm === q) score = 0;
    else if (s.norm.startsWith(q)) score = 1;
    else if (s.norm.includes(q)) score = 2;
    if (score < 0) continue;
    const d = near ? distM(near[0], near[1], s.lon, s.lat) : 0;
    scored.push([score, d, s]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].name.length - b[2].name.length);
  return scored.slice(0, limit).map((x) => x[2]);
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
