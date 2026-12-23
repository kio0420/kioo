"""Build the gamma trip planner's YouBike and light rail / Airport MRT data files.

    python3 -I taipei-bus-pulse/scripts/build_transit_extra.py            # write the JSON
    python3 -I taipei-bus-pulse/scripts/build_transit_extra.py --check    # fail if out of date

Inputs are the files that scripts/fetch_transit_extra.py downloaded to scripts/transit-source/
(see the README there). Outputs, both in web-gamma/ (the beta publishes that copy of
rail-extra.json too, build_pages.GAMMA_DATA, since 2026-12-23):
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
        rows[str(r["sno"])] = [
            str(r["sno"]),
            _name(r["sna"]),
            round(lon, 6),
            round(lat, 6),
            "TPE",
            int(r.get("Quantity") or r.get("tot") or 0),
        ]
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
        rows[sno] = [
            sno,
            _name(r["sna"]),
            round(lon, 6),
            round(lat, 6),
            "NTPC",
            int(r.get("tot_quantity") or 0),
        ]
        m = str(r.get("mday", ""))
        if len(m) >= 8 and m[:8].isdigit():
            times.append(f"{m[:4]}-{m[4:6]}-{m[6:8]}")
    if len(rows) < 1000:
        raise ValueError(f"only {len(rows)} YouBike stations: the downloaded files look wrong")
    return {
        "source": (
            "臺北市政府交通局、新北市政府交通局 YouBike 2.0 開放資料（政府資料開放授權條款第 1 版）"
        ),
        "updated": max(t for t in times if t) if times else "",
        "fields": ["sno", "name", "lon", "lat", "city", "docks"],
        "stations": sorted(rows.values(), key=lambda x: x[0]),
    }


# ------------------------------------------------------------------ light rail, Airport MRT

# Line id -> (name, colour, label shown before the line name in the page).
RAIL_LINES = {
    "V": ("淡海輕軌綠山線", "#8cc540", "輕軌"),
    "VB": ("淡海輕軌藍海線", "#1aa0d8", "輕軌"),
    "K": ("安坑輕軌", "#c8a465", "輕軌"),
    "A": ("桃園機場捷運", "#8246af", "機捷"),
}
# OpenStreetMap network tag of each system (the station objects carry the official code in ref).
NETWORK = {"V": "新北捷運", "VB": "新北捷運", "K": "新北捷運", "A": "桃園"}

WEEKDAY_DANHAI = [  # all Danhai trains together, minutes; each of the two services runs half
    [360, 390, 10.5],
    [390, 510, 5],
    [510, 1020, 10.5],
    [1020, 1200, 7.5],
    [1200, 1380, 9],
    [1380, 1440, 13],
]
HOLIDAY_DANHAI = [[360, 540, 13], [540, 1440, 9.5]]


def _half(spans: list[list[float]]) -> list[list[float]]:
    return [[a, b, hw * 2] for a, b, hw in spans]


# Service patterns. Everything here is an estimate from the operators' published figures
# (see transit-source/README.md): stations in order by official code, the speed or the
# end-to-end time, the service hours at the first station and the headways.
SERVICES: list[dict[str, Any]] = [
    {
        "id": "V-1",
        "line": "V",
        "codes": [f"V{i:02d}" for i in range(1, 12)],
        "kmh": 20,
        "hours": [360, 1440],
        "headways": {"weekday": _half(WEEKDAY_DANHAI), "holiday": _half(HOLIDAY_DANHAI)},
    },
    {
        "id": "V-2",
        "line": "VB",
        "codes": [f"V{i:02d}" for i in range(1, 10)] + ["V28", "V27", "V26"],
        "kmh": 20,
        "hours": [360, 1440],
        "headways": {"weekday": _half(WEEKDAY_DANHAI), "holiday": _half(HOLIDAY_DANHAI)},
    },
    {
        "id": "K-1",
        "line": "K",
        "codes": [f"K{i:02d}" for i in range(1, 10)],
        "kmh": 20,
        "hours": [360, 1440],
        "headways": {"weekday": [[360, 1440, 15]], "holiday": [[360, 1440, 15]]},
    },
    {  # peak short turns 安康-十四張 (weekday peaks only)
        "id": "K-2",
        "line": "K",
        "codes": ["K06", "K07", "K08", "K09"],
        "kmh": 20,
        "hours": [420, 1170],
        "headways": {
            "weekday": [[420, 540, 15], [540, 1020, 0], [1020, 1170, 15]],
            "holiday": [[420, 1170, 0]],
        },
    },
    {  # 普通車, all stations; 82 minutes end to end
        "id": "A-1",
        "line": "A",
        "codes": [
            "A1",
            "A2",
            "A3",
            "A4",
            "A5",
            "A6",
            "A7",
            "A8",
            "A9",
            "A10",
            "A11",
            "A12",
            "A13",
            "A14a",
            "A15",
            "A16",
            "A17",
            "A18",
            "A19",
            "A20",
            "A21",
            "A22",
        ],
        "total_min": 82,
        "hours": [368, 1418],
        "headways": {"weekday": [[368, 1418, 15]], "holiday": [[368, 1418, 15]]},
    },
    {  # 直達車 to the airport; about 37 minutes 台北車站-機場第二航廈
        "id": "A-2",
        "line": "A",
        "codes": ["A1", "A3", "A8", "A12", "A13"],
        "total_min": 37,
        "hours": [330, 1380],
        "headways": {"weekday": [[330, 1380, 15]], "holiday": [[330, 1380, 15]]},
    },
]
TRACK_DETOUR = 1.15  # straight line between stations x this = track length
DWELL_SEC = 25  # light rail: included in the speed; Airport MRT: per intermediate stop


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    x = math.radians(b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    y = math.radians(b[1] - a[1])
    return 6371.0088 * math.hypot(x, y)


def osm_stations() -> dict[tuple[str, str], dict[str, Any]]:
    """(network key, official code) -> {name, lon, lat} from the OSM station objects."""
    data = json.loads((SRC / "osm-rail-extra.json").read_text(encoding="utf-8"))
    out: dict[tuple[str, str], dict[str, Any]] = {}
    for e in data.get("elements", []):
        if e.get("type") == "relation":
            continue
        t = e.get("tags", {})
        if t.get("railway") not in ("station", "halt") or not t.get("ref") or not t.get("name"):
            continue
        lat = e.get("lat", e.get("center", {}).get("lat"))
        lon = e.get("lon", e.get("center", {}).get("lon"))
        if lat is None or lon is None:
            continue
        net = "桃園" if "桃園" in t.get("network", "") else t.get("network", "")
        out[(net, t["ref"])] = {
            "name": t["name"],
            "lon": round(float(lon), 6),
            "lat": round(float(lat), 6),
        }
    return out


def build_rail() -> dict[str, Any]:
    osm = osm_stations()
    stations: dict[str, dict[str, Any]] = {}
    services = []
    for svc in SERVICES:
        line = svc["line"]
        prefix = "V" if line in ("V", "VB") else line
        keys = []
        for code in svc["codes"]:
            st = osm.get((NETWORK[line], code))
            if st is None:
                raise ValueError(f"osm-rail-extra.json: no station {code} ({RAIL_LINES[line][0]})")
            key = f"{prefix}:{st['name']}"
            label = RAIL_LINES[line][2]
            name = st["name"] if st["name"].endswith("站") else f"{st['name']}站"
            name = f"{'機場捷運' if label == '機捷' else '輕軌'}{name}"
            stations.setdefault(
                key, {"name": name, "code": code, "lon": st["lon"], "lat": st["lat"]}
            )
            keys.append(key)
        pts = [(stations[k]["lon"], stations[k]["lat"]) for k in keys]
        km = [_km(pts[i], pts[i + 1]) * TRACK_DETOUR for i in range(len(pts) - 1)]
        if any(d < 0.2 or d > 20 for d in km):
            raise ValueError(f"{svc['id']}: implausible distance between stations {km}")
        n = len(keys)
        if "kmh" in svc:  # light rail: the speed includes the stops
            run = [round(d / svc["kmh"] * 3600) for d in km]
            dwell = [0] * (n + 1)
        else:  # spread the end-to-end time over the distance, minus the stops
            moving = svc["total_min"] * 60 - DWELL_SEC * (n - 2)
            run = [round(moving * d / sum(km)) for d in km]
            dwell = [0] + [DWELL_SEC] * (n - 2) + [0, 0]
        services.append(
            {
                "id": svc["id"],
                "line": line,
                "stations": keys,
                "run": run,
                "dwell": dwell[: n + 1],
                "hours": svc["hours"],
                "headways": svc["headways"],
                "headways_estimated": True,
                "times_estimated": True,
            }
        )
    return {
        "source": (
            "車站位置：OpenStreetMap（ODbL）；"
            "行車時間、班距、營運時間：依新北捷運、桃園捷運公布的資訊估計"
        ),
        "lines": {k: {"name": n, "color": c, "label": lb} for k, (n, c, lb) in RAIL_LINES.items()},
        "stations": stations,
        "transfer_min": {},
        "links": [],
        "services": services,
    }


def render() -> dict[Path, str]:
    dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n"  # noqa: E731
    return {OUT_BIKE: dump(build_youbike()), OUT_RAIL: dump(build_rail())}


if __name__ == "__main__":
    try:
        texts = render()
    except (ValueError, KeyError, IndexError, OSError) as e:
        sys.exit(f"error: {e}")
    for out, text in texts.items():
        if "--check" in sys.argv[1:]:
            if not out.exists() or out.read_text(encoding="utf-8") != text:
                name = f"{out.parent.name}/{out.name}"
                sys.exit(f"{name} is out of date: run scripts/build_transit_extra.py")
        else:
            out.write_text(text, encoding="utf-8")
