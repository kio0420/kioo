"""Build mrt-trtc.json (web/, web-beta/ and web-gamma/), the Taipei Metro data of the trip planner.

    python3 -I taipei-bus-pulse/scripts/build_mrt.py            # write the JSON
    python3 -I taipei-bus-pulse/scripts/build_mrt.py --check    # fail if it is out of date

Inputs are the Taipei Rapid Transit Corporation's open data, kept in scripts/mrt-source/
(see the README there): travel and dwell times between adjacent stations per service
pattern, station exit coordinates, headways per service pattern and the in-station transfer
walking times. The output is small and changes rarely, so it is committed and published
as-is (the page needs no new data source at run time). Standard library only.
"""

from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(__file__).resolve().parent / "mrt-source"
OUT = ROOT / "web-gamma" / "mrt-trtc.json"
# Every copy of the map that ships the metro planner gets the same file.
OUTS = (ROOT / "web" / "mrt-trtc.json", ROOT / "web-beta" / "mrt-trtc.json", OUT)

# Line id -> (name, colour). Colours are the lines' usual map colours.
LINES = {
    "BR": ("文湖線", "#c48c31"),
    "R": ("淡水信義線", "#e3002c"),
    "G": ("松山新店線", "#008659"),
    "O": ("中和新蘆線", "#f8b61c"),
    "BL": ("板南線", "#0070bd"),
    "Y": ("環狀線", "#fedb00"),
}
# Service pattern of the travel-time file ("stationbus") -> RouteID of the headway file.
# The headway file has no names: short turns and branches were matched by their extent
# (R-2, G-2 and BL-2 run only in the peaks or not after 23:00; G-3 is the Xiaobitan branch).
SERVICES = {
    "淡水-廣慈/奉天宮": "R-1",
    "北投-大安": "R-2",
    "北投-新北投": "R-3",
    "松山-新店": "G-1",
    "松山-台電大樓": "G-2",
    "七張-小碧潭": "G-3",
    "南勢角-蘆洲": "O-1",
    "南勢角-迴龍": "O-2",
    "南港展覽館-頂埔": "BL-1",
    "南港展覽館-亞東醫院": "BL-2",
    "動物園-南港展覽館": "BR-1",
    "新北產業園區-大坪林": "Y-1",
}
# The headway file has no Circular line rows: an estimate is used and marked as one.
ESTIMATED_HEADWAYS: dict[str, list[list[float]]] = {"Y-1": [[360, 1440, 10]]}
# Stations with different names joined by a transfer passage (minutes, from the transfer file).
LINKS = [("新埔", "新埔民生")]
HEADWAY_RE = re.compile(r"\{(\d),'(\d\d):(\d\d)','(\d\d):(\d\d)',(\d+),(\d+)\}")
OPER_RE = re.compile(r"'(\d\d):(\d\d)','(\d\d):(\d\d)'")


def station_key(name: str) -> str:
    """'捷運台北車站' / '台北車站M5' / '西門站出口3' -> '台北車' / '西門'."""
    n = name.strip().removeprefix("捷運")
    n = re.sub(r"(出口[0-9A-Za-z]*|M\d+)$", "", n)
    return n.removesuffix("站")


def read_csv(name: str) -> list[list[str]]:
    with (SRC / name).open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    return [r for r in rows[1:] if r]


def minutes(h: str, m: str) -> int:
    v = int(h) * 60 + int(m)
    return 1440 if v == 0 else v  # "00:00" as an end time is midnight


def headways() -> tuple[dict[str, dict[str, list[list[float]]]], dict[str, list[int]]]:
    out: dict[str, dict[str, list[list[float]]]] = {}
    hours: dict[str, list[int]] = {}
    for r in read_csv("headways.csv"):
        rid = r[1].strip("'")
        day = "holiday" if "假日" in r[3] else "weekday"
        spans = []
        for _peak, h1, m1, h2, m2, lo, hi in HEADWAY_RE.findall(r[6]):
            start = int(h1) * 60 + int(m1)
            end = minutes(h2, m2)
            mid = (int(lo) + int(hi)) / 2
            spans.append([start, end, mid])  # 0 = no train of this pattern in the span
        if not spans:
            raise ValueError(f"headways.csv: no headways for {rid} ({day})")
        out.setdefault(rid, {})[day] = spans
        op = OPER_RE.search(r[5])
        if op:
            hours[rid] = [int(op[1]) * 60 + int(op[2]), minutes(op[3], op[4])]
    return out, hours


def build() -> dict[str, Any]:
    exits: dict[str, list[tuple[float, float]]] = {}
    for r in read_csv("exits.csv"):
        exits.setdefault(station_key(r[1]), []).append((float(r[3]), float(r[4])))
    hw, hours = headways()
    patterns: dict[str, list[list[str]]] = {}
    for r in read_csv("s2s.csv"):
        patterns.setdefault(r[1], []).append(r)
    stations: dict[str, dict[str, Any]] = {}
    services = []
    for name, rows in patterns.items():
        rid = SERVICES.get(name)
        if not rid:
            raise ValueError(f"s2s.csv: unknown service pattern {name!r}")
        line = rid.split("-")[0]
        keys = [station_key(rows[0][2])] + [station_key(r[3]) for r in rows]
        for i, r in enumerate(rows):
            if int(r[5]) != i + 1 or (i and station_key(rows[i - 1][3]) != station_key(r[2])):
                raise ValueError(f"s2s.csv: {name} is not one ordered chain")
        run = [int(r[4]) for r in rows]
        # stoptime of row k is the dwell at its stationA; the first station has none.
        dwell = [0] + [int(r[6]) for r in rows[1:]] + [0]
        for r in rows:
            for col in (2, 3):
                k = station_key(r[col])
                if k not in exits:
                    raise ValueError(f"exits.csv: no exits for station {k!r}")
                if k not in stations:
                    pts = exits[k]
                    lon = sum(p[0] for p in pts) / len(pts)
                    lat = sum(p[1] for p in pts) / len(pts)
                    stations[k] = {
                        "name": r[col].strip(),
                        "lon": round(lon, 6),
                        "lat": round(lat, 6),
                    }
        days = hw.get(rid)
        if days is None:
            est = ESTIMATED_HEADWAYS.get(rid)
            if est is None:
                raise ValueError(f"headways.csv: no headways for {rid}")
            days = {"weekday": est, "holiday": est}
        services.append(
            {
                "id": rid,
                "line": line,
                "stations": keys,
                "run": run,
                "dwell": dwell,
                "hours": hours.get(rid, [360, 1440]),
                "headways": days,
                **({"headways_estimated": True} if rid not in hw else {}),
            }
        )
    for k in exits:
        if k not in stations:
            raise ValueError(f"exits.csv: station {k!r} is on no service pattern")
    transfer = {station_key(r[1]): int(r[2]) for r in read_csv("transfers.csv")}
    links = []
    for a, b in LINKS:
        if a not in stations or b not in stations:
            raise ValueError(f"transfer link {a}-{b}: unknown station")
        links.append([a, b, transfer.get(a) or transfer.get(b) or 5])
    updated = max(r[8] for rows in patterns.values() for r in rows)
    return {
        "source": "臺北大眾捷運股份有限公司開放資料（政府資料開放授權條款第 1 版）",
        "updated": f"{updated[:4]}-{updated[4:6]}-{updated[6:8]}",
        "lines": {k: {"name": n, "color": c} for k, (n, c) in LINES.items()},
        "stations": stations,
        "transfer_min": transfer,
        "links": links,
        "services": services,
    }


def render() -> str:
    return json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    try:
        text = render()
    except (ValueError, KeyError, IndexError) as e:
        sys.exit(f"error: {e}")
    for out in OUTS:
        if "--check" in sys.argv[1:]:
            if not out.exists() or out.read_text(encoding="utf-8") != text:
                sys.exit(f"{out.parent.name}/{out.name} is out of date: run scripts/build_mrt.py")
        else:
            out.write_text(text, encoding="utf-8")
