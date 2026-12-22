"""TEMP probe: timetable feeds (not for merging)."""
import gzip, json, urllib.request, collections
H = "https://tcgbusfs.blob.core.windows.net/"
def get(path):
    with urllib.request.urlopen(urllib.request.Request(H + path, headers={"User-Agent": "probe"}), timeout=60) as r:
        raw = r.read()
    print(path, "bytes", len(raw), "acao", r.headers.get("Access-Control-Allow-Origin"))
    if raw[:2] == b"\x1f\x8b": raw = gzip.decompress(raw)
    return json.loads(raw.decode("utf-8-sig"))
for city, base in (("TPE", "blobbus/"), ("NTPC", "ntpcbus/")):
    route = get(base + "GetRoute.gz")["BusInfo"]
    print(city, "route keys", list(route[0].keys()))
    names = {}
    for r in route:
        names.setdefault(str(r.get("nameZh")).strip(), []).append(r)
    tt = get(base + "GetTimeTable.gz")
    print(city, "tt top keys", list(tt.keys()), "first", tt["BusInfo"][:2])
    rows = tt["BusInfo"]
    print("DateType", collections.Counter(r.get("DateType") for r in rows))
    print("DateValue", collections.Counter(r.get("DateValue") for r in rows).most_common(10))
    by = collections.defaultdict(list)
    for r in rows: by[str(r.get("PathAttributeId"))].append(r)
    for nm in (["307", "藍38", "棕6"] if city == "TPE" else ["藍38", "912", "綠1"]):
        for r in names.get(nm, []):
            pid = str(r.get("pathAttributeId"))
            rs = by.get(pid, [])
            print(city, nm, "Id", r.get("Id"), "pid", pid, "pname", r.get("pathAttributeName"), "go", r.get("goFirstBusTime"), r.get("goLastBusTime"), "back", r.get("backFirstBusTime"), r.get("backLastBusTime"), "hw", r.get("peakHeadway"), r.get("offPeakHeadway"), "n_tt", len(rs))
            vals = collections.Counter((x.get("DateType"), x.get("DateValue")) for x in rs)
            print("   kinds", dict(vals))
            wk = sorted(x.get("DepartureTime") for x in rs if str(x.get("DateValue")) == "3")
            print("   tue", wk[:8], "...", wk[-4:], "last", [x for x in rs if str(x.get("IsLastBus")) not in ("0", "", "None")][:2])
    semi = get(base + "GetSemiTimeTable.gz")
    print(city, "semi first", semi["BusInfo"][:3], "n", len(semi["BusInfo"]))
    # sub routes with names that suggest direction
    pn = collections.Counter(str(r.get("pathAttributeName")) for r in route)
    print("pname sample", list(pn)[:15])
    print("tt pids not in route", len(set(by) - {str(r.get("pathAttributeId")) for r in route}))
