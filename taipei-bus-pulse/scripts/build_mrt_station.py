"""Build web-gamma/mrt-stations.json, the data behind the gamma map's 捷運站資訊卡.

    python3 -I taipei-bus-pulse/scripts/build_mrt_station.py          # write the file
    python3 -I taipei-bus-pulse/scripts/build_mrt_station.py --check  # fail if it is out of date

Inputs (all in scripts/mrt-source/, open data without a key):
- exits.csv: every exit of every Taipei Metro station, with its number and whether it is the
  accessible (elevator) exit (data.gov.tw dataset 128428).
- ridership.json: average riders entering and leaving each station per hour, weekday and
  weekend, from the newest monthly file (scripts/fetch_mrt_ridership.py, dataset 128506).

The lines, first and last trains and headways come from web-gamma/mrt-trtc.json, which the
page already loads for the trip planner. Standard library only.
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_mrt import station_key  # noqa: E402 - the same station keys as mrt-trtc.json

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(__file__).resolve().parent / "mrt-source"
NET = ROOT / "web-gamma" / "mrt-trtc.json"
OUT = ROOT / "web-gamma" / "mrt-stations.json"


def build() -> dict:
    stations = set(json.loads(NET.read_text("utf-8"))["stations"])
    exits: dict[str, list[list[object]]] = {}
    with (SRC / "exits.csv").open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            k = station_key(r["出入口名稱"])
            if k not in stations:
                raise ValueError(f"exits.csv: unknown station {r['出入口名稱']!r}")
            exits.setdefault(k, []).append(
                [
                    r["出入口編號"],
                    round(float(r["經度"]), 6),
                    round(float(r["緯度"]), 6),
                    1 if r["是否為無障礙用"].strip() == "是" else 0,
                ]  # fmt: skip
            )
    ride = json.loads((SRC / "ridership.json").read_text("utf-8"))
    out: dict[str, dict[str, object]] = {}
    for k in sorted(stations):
        if k not in exits:
            raise ValueError(f"exits.csv: no exits for {k!r}")
        s: dict[str, object] = {"exits": sorted(exits[k], key=lambda e: str(e[0]))}
        if k in ride["stations"]:
            s["ride"] = ride["stations"][k]
        out[k] = s
    missing = sorted(k for k in stations if k not in ride["stations"])
    if missing:
        print(f"no ridership for: {', '.join(missing)}", file=sys.stderr)
    return {
        "source": [
            "臺北大眾捷運股份有限公司 車站出入口座標（政府資料開放授權條款第 1 版）",
            ride["source"],
        ],
        "ridership_month": ride["month"],
        "ridership_days": ride["days"],
        "stations": out,
    }


def main() -> None:
    text = json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n"
    if "--check" in sys.argv[1:]:
        if not OUT.is_file() or OUT.read_text("utf-8") != text:
            sys.exit(f"{OUT.name} is out of date: run scripts/build_mrt_station.py")
        print(f"{OUT.name} is up to date")
        return
    OUT.write_text(text, "utf-8")
    print(f"wrote {OUT} ({len(text):,} bytes)")


if __name__ == "__main__":
    main()
