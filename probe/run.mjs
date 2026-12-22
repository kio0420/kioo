import zlib from "node:zlib";
import { indexTimeTable, indexSemiTable, routeTimetable, summaryLine, clock, carTypeName } from "./bus-schedule.js";
const H = "https://tcgbusfs.blob.core.windows.net/";
async function get(p) {
  const r = await fetch(H + p); const b = Buffer.from(await r.arrayBuffer());
  const t = (b[0] === 0x1f ? zlib.gunzipSync(b) : b).toString("utf8").replace(/^\uFEFF/, "");
  return JSON.parse(t).BusInfo;
}
for (const [city, base, names] of [["TPE", "blobbus/", ["307", "棕6", "紅3", "小1", "內科通勤專車1"]], ["NTPC", "ntpcbus/", ["藍38", "912", "F623", "綠1", "1501"]]]) {
  const route = await get(base + "GetRoute.gz");
  const tt = indexTimeTable(await get(base + "GetTimeTable.gz"));
  const semi = indexSemiTable(await get(base + "GetSemiTimeTable.gz"));
  const routes = new Map();
  for (const r of route) {
    const id = Number(r.Id);
    const x = routes.get(id) ?? { name_zh: String(r.nameZh).trim(), subs: [], times: {} };
    const sub = Number(r.pathAttributeId);
    if (!x.subs.some((s) => s.id === sub)) x.subs.push({ id: sub, name: String(r.pathAttributeName ?? "").trim() });
    for (const k of Object.keys(r)) if (/Bus(Time)?$|Headway$/.test(k) && !x.times[k] && String(r[k]).trim()) x.times[k] = String(r[k]).trim();
    routes.set(id, x);
  }
  let withTT = 0, withSemi = 0;
  const now = new Date();
  for (const r of routes.values()) {
    const t = routeTimetable(r, 0, now, tt, semi);
    if (t.fixed.length) withTT++;
    if (t.bands.length) withSemi++;
  }
  console.log(city, "routes", routes.size, "with fixed today", withTT, "with bands today", withSemi);
  for (const n of names) {
    const r = [...routes.values()].find((x) => x.name_zh === n);
    if (!r) { console.log(n, "missing"); continue; }
    for (const gb of [0, 1]) {
      const t = routeTimetable(r, gb, now, tt, semi);
      console.log(city, n, gb, summaryLine(t), JSON.stringify(t.fixed.map((f) => [f.name, f.count, f.next.map((d) => clock(d.min) + (d.last ? "末" : ""))])), JSON.stringify(t.bands.map((b) => [b.name, b.bands.length, b.now])));
    }
  }
  const buses = await get(base + "GetBusData.gz");
  const c = {};
  for (const b of buses) { const k = `${b.CarType}:${carTypeName(b.CarType)}`; c[k] = (c[k] ?? 0) + 1; }
  console.log(city, "car types", c);
}
