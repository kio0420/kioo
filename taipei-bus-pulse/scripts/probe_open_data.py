"""TEMP round 2: distributions and the newest MRT OD file. Not for merging."""

from __future__ import annotations

import collections
import csv
import gzip
import io
import json
import urllib.request

UA = {"User-Agent": "taipei-bus-pulse-transit-fetch/1.0"}


def get(url: str, limit: int = 400_000_000) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300) as r:
        data = r.read(limit)
    return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data


def bus(city: str, name: str) -> list[dict]:
    return json.loads(get(f"https://tcgbusfs.blob.core.windows.net/{city}/{name}.gz").decode("utf-8-sig"))["BusInfo"]


for city in ("blobbus", "ntpcbus"):
    print(f"\n##### {city}")
    cars = bus(city, "GetCarInfo")
    print("CarType", collections.Counter(c.get("CarType") for c in cars).most_common())
    unu = bus(city, "GetCarUnusual")
    print("StatusCode", collections.Counter(c.get("StatusCode") for c in unu).most_common())
    bd = bus(city, "GetBusData")
    ids = {b.get("BusID") for b in bd}
    print("BusData rows", len(bd), "keys", list(bd[0])[:30])
    print("BusData first", json.dumps(bd[0], ensure_ascii=False)[:500])
    carids = {str(c.get("BusId")) for c in cars}
    carnums = {c.get("CarNum") for c in cars}
    print("BusData BusID in CarInfo.CarNum:", sum(1 for i in ids if i in carnums), "/", len(ids), "| in BusId:", sum(1 for i in ids if str(i) in carids))
    tt = bus(city, "GetTimeTable")
    print("TimeTable DateType", collections.Counter(t["DateType"] for t in tt).most_common(), "paths", len({t["PathAttributeId"] for t in tt}))
    print("TimeTable DateValue", collections.Counter(t["DateValue"] for t in tt).most_common(10))
    st = bus(city, "GetSemiTimeTable")
    print("Semi paths", len({t["PathAttributeId"] for t in st}))
    routes = bus(city, "GetRoute")
    print("Route rows", len(routes), "pathAttributeIds", len({r.get("pathAttributeId") for r in routes}), "keys", list(routes[0])[:40])

idx = get("https://data.taipei/api/dataset/63f31c7e-7fc3-418b-bd82-b95158755b4d/resource/eb481f58-1238-4cff-8caa-fa7bb20cb4f4/download").decode("utf-8-sig")
rows = list(csv.DictReader(io.StringIO(idx)))
print("\n##### OD index rows", len(rows), "last", rows[-3:])
url = rows[-1]["URL"].replace("http://", "https://")
for u in (url, rows[-1]["URL"]):
    try:
        raw = get(u)
        break
    except Exception as e:  # noqa: BLE001
        print("fail", u[:80], repr(e)[:200])
print("OD bytes", len(raw))
text = raw.decode("utf-8-sig", errors="replace")
lines = text.splitlines()
print("OD lines", len(lines))
print("\n".join(lines[:6]))
