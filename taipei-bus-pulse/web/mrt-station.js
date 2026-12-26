// Gamma: 捷運站資訊卡 (metro station card). Pure functions, no DOM: the station index from
// mrt-trtc.json (Taipei Metro) and rail-extra.json (light rail, Airport MRT), first and last
// trains and the headway now at one station, the station's exits and hourly riders
// (mrt-stations.json) and the YouBike stations near it (Taipei's live feed). mrt-card.js draws
// the card; mrt-station.test.mjs tests this file. Times are minutes after midnight in Taipei.

export const YOUBIKE_FEED = "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json";
export const BIKE_RADIUS_M = 350;

const norm = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").replaceAll("台", "臺").toLowerCase();
// "捷運台北車站" / "輕軌紅樹林站" -> "台北車站" / "紅樹林站" for display; the search ignores 站.
export const displayName = (name) => String(name ?? "").replace(/^(機場捷運|捷運|輕軌|機捷)/, "");
const bare = (name) => norm(displayName(name)).replace(/站$/, "");

// One entry per station key of either network. A station keeps every service that stops there.
export function buildStationIndex(nets) {
  const index = new Map();
  for (const net of nets.filter(Boolean)) {
    for (const [key, s] of Object.entries(net.stations ?? {})) {
      index.set(key, { key, name: s.name, code: s.code ?? null, lon: s.lon, lat: s.lat, lines: [], services: [] });
    }
    for (const svc of net.services ?? []) {
      const line = net.lines?.[svc.line];
      for (const key of svc.stations) {
        const st = index.get(key);
        if (!st) continue;
        st.services.push(svc);
        if (line && !st.lines.some((l) => l.code === svc.line)) st.lines.push({ code: svc.line, name: line.name, color: line.color });
      }
    }
  }
  for (const [k, st] of index) if (!st.services.length) index.delete(k);
  return index;
}

// Stations whose name matches the query: exact name first, then prefix, then contains.
export function searchStations(index, q, limit = 5) {
  const nq = norm(q).replace(/^(機場捷運|捷運|輕軌|機捷)/, "").replace(/站$/, "");
  if (!nq) return [];
  const out = [];
  for (const st of index.values()) {
    const n = bare(st.name);
    const score = n === nq ? 0 : n.startsWith(nq) ? 1 : n.includes(nq) ? 2 : -1;
    if (score >= 0) out.push([score, n.length, st]);
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out.slice(0, limit).map((x) => x[2]);
}

// Seconds from the service's first station to station i (forward) and from its last station
// to station i (backward), from the run and dwell times.
function offsets(svc, i) {
  let fwd = 0;
  for (let j = 0; j < i; j++) fwd += (svc.dwell?.[j] ?? 0) + svc.run[j];
  let back = 0;
  for (let j = svc.stations.length - 1; j > i; j--) back += (svc.dwell?.[j] ?? 0) + svc.run[j - 1];
  return { fwd, back };
}

export function headwayAt(svc, kind, min) {
  const rows = svc.headways?.[kind] ?? svc.headways?.weekday ?? [];
  const r = rows.find(([a, b]) => min >= a && min < b);
  return r ? r[2] : null;
}

// One row per service and direction that leaves this station: which way, first and last
// departure here (minutes, may pass 1440), the headway now (null outside service hours).
export function stationTimes(st, { kind = "weekday", min = 0 } = {}, nameOf = (k) => k) {
  const rows = [];
  const seen = new Set();
  for (const svc of st.services) {
    const i = svc.stations.indexOf(st.key);
    if (i < 0) continue;
    const { fwd, back } = offsets(svc, i);
    const [open, close] = svc.hours ?? [360, 1440];
    for (const [toward, off] of [
      [svc.stations.at(-1), fwd],
      [svc.stations[0], back],
    ]) {
      if (toward === st.key) continue; // a terminal: no trains leave toward itself
      const id = `${svc.line}|${toward}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const first = Math.round(open + off / 60);
      const last = Math.round(close + off / 60);
      const running = min >= first && min <= last;
      rows.push({
        line: svc.line,
        toward,
        towardName: nameOf(toward),
        first,
        last,
        headway: running ? headwayAt(svc, kind, min) : null,
        estimated: Boolean(svc.headways_estimated || svc.times_estimated),
      });
    }
  }
  return rows.sort((a, b) => a.line.localeCompare(b.line) || a.first - b.first);
}

export const clock = (m) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};

// Hourly riders of one station: totals, the busiest hours, and how the given hour compares.
export function ridership(ride, kind = "weekday", hour = null) {
  const inn = ride?.[`in_${kind}`];
  const out = ride?.[`out_${kind}`];
  if (!inn || !out) return null;
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const peak = (a) => a.reduce((best, v, h) => (v > a[best] ? h : best), 0);
  const both = inn.map((v, h) => v + out[h]);
  const top = Math.max(1, ...both);
  return {
    totalIn: sum(inn),
    totalOut: sum(out),
    peakIn: { hour: peak(inn), n: inn[peak(inn)] },
    peakOut: { hour: peak(out), n: out[peak(out)] },
    hourly: both,
    // 0..1 of the station's busiest hour, for "how crowded is it now"
    now: hour == null ? null : both[hour] / top,
  };
}

export function crowdWord(share) {
  if (share == null) return "";
  if (share >= 0.75) return "很擠（接近這站最擠的時段）";
  if (share >= 0.45) return "人偏多";
  if (share >= 0.15) return "普通";
  return "人很少";
}

const R = 6371000;
export function distanceM(lon1, lat1, lon2, lat2) {
  const rad = Math.PI / 180;
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  const y = (lat2 - lat1) * rad;
  return Math.sqrt(x * x + y * y) * R;
}

// Live YouBike stations within r metres of the station or any of its exits, nearest first.
export function nearbyBikes(feed, points, r = BIKE_RADIUS_M, limit = 5) {
  const out = [];
  for (const b of Array.isArray(feed) ? feed : []) {
    if (String(b.act) !== "1") continue;
    const lon = Number(b.longitude);
    const lat = Number(b.latitude);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const d = Math.min(...points.map(([x, y]) => distanceM(x, y, lon, lat)));
    if (d <= r) {
      out.push({
        name: String(b.sna ?? "").replace(/^YouBike2\.0_/, ""),
        rent: Number(b.available_rent_bikes ?? 0),
        ret: Number(b.available_return_bikes ?? 0),
        d: Math.round(d),
        updated: String(b.mday ?? b.updateTime ?? ""),
      });
    }
  }
  return out.sort((a, b) => a.d - b.d).slice(0, limit);
}

// Taipei time now: minutes after midnight, the hour, and whether it is a weekend day.
export function taipeiNow(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour) % 24;
  const weekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  return { min: hour * 60 + Number(parts.minute), hour, weekend };
}
