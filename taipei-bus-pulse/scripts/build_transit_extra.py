"""Build the gamma trip planner's YouBike and light rail / Airport MRT data files.

    python3 -I taipei-bus-pulse/scripts/build_transit_extra.py            # write the JSON
    python3 -I taipei-bus-pulse/scripts/build_transit_extra.py --check    # fail if out of date

Inputs are the files that scripts/fetch_transit_extra.py downloaded to scripts/transit-source/
(see the README there). Outputs, both in web-gamma/ only:
- youbike-stations.json: every YouBike 2.0 station in service in both cities (position,
  docks). The page reads Taipei's live bike counts at run time; New Taipei has no live
  source the page may read, so those stations show their docks only.
- rail-extra.json: 淡海輕軌, 安坑輕軌 and 桃園機場捷運 in the format of mrt-trtc.json.
  Stations and their order come from OpenStreetMap; run times, headways and service hours
  are estimates from the operators' published figures (SYSTEMS below), so every service is
  marked estimated. TDX has the official timetables but needs a member key.
Standard library only.
"""

from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(__file__).resolve().parent / "transit-source"
OUT_BIKE = ROOT / "web-gamma" / "youbike-stations.json"
OUT_RAIL = ROOT / "web-gamma" / "rail-extra.json"
# Both cities' station numbers start with 5002 (New Taipei) or 5001 (Taipei); a station is
# kept once, by its number.
PREFIX = "YouBike2.0_"


def _name(s: str) -> str:
    return s.strip().removeprefix(PREFIX).strip()


def _in_area(lon: float, lat: float) -> bool:
    return 121.2 < lon < 122.1 and 24.6 < lat < 25.4


def build_youbike() -> dict[str, Any]:
    tpe = json.loads((SRC / "youbike-tpe.json").read_text(encoding="utf-8-sig"))
    with (SRC / "youbike-ntpc.csv").open(encoding="utf-8-sig", newline="") as f:
        ntpc = list(csv.DictReader(f))
    rows: dict[str, list[Any]] = {}
    times: list[str] = []
    for r in tpe:
        if str(r.get("act")) != "1":
            continue
        lon, lat = float(r["longitude"]), float(r["latitude"])
        if not _in_area(lon, lat):
            continue
        rows[str(r["sno"])] = [str(r["sno"]), _name(r["sna"]), round(lon, 6), round(lat, 6),
                               "TPE", int(r.get("Quantity") or r.get("tot") or 0)]
        times.append(str(r.get("infoDate") or r.get("mday", ""))[:10])
    for r in ntpc:
        if str(r.get("act")) != "1":
            continue
        lon, lat = float(r["lng"]), float(r["lat"])
        if not _in_area(lon, lat):
            continue
        sno = str(r["sno"])
        if sno in rows:
            continue
        rows[sno] = [sno, _name(r["sna"]), round(lon, 6), round(lat, 6), "NTPC",
                     int(r.get("tot_quantity") or 0)]
        m = str(r.get("mday", ""))
        if len(m) >= 8 and m[:8].isdigit():
            times.append(f"{m[:4]}-{m[4:6]}-{m[6:8]}")
    if len(rows) < 1000:
        raise ValueError(f"only {len(rows)} YouBike stations: the downloaded files look wrong")
    return {
        "source": "臺北市政府交通局、新北市政府交通局 YouBike 2.0 開放資料（政府資料開放授權條款第 1 版）",
        "updated": max(t for t in times if t) if times else "",
        "fields": ["sno", "name", "lon", "lat", "city", "docks"],
        "stations": sorted(rows.values(), key=lambda x: x[0]),
    }
