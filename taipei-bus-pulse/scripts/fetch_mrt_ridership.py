"""Download Taipei Metro's newest hourly station-to-station ridership and keep a small summary.

    python3 -I taipei-bus-pulse/scripts/fetch_mrt_ridership.py

Run by .github/workflows/tbp-mrt-ridership.yml (the development container cannot reach
data.taipei). Source: 臺北大眾捷運股份有限公司「臺北捷運每日分時各站OD流量統計資料」
(data.gov.tw dataset 128506, 政府資料開放授權條款第 1 版, no key). The index lists one CSV
per month (about 300 MB: date, hour, entry station, exit station, riders). This keeps only the
average riders entering and leaving each station in each hour of a weekday and of a weekend
day, written to scripts/mrt-source/ridership.json; scripts/build_mrt_station.py turns that
into the gamma page's file. Standard library only.
"""

from __future__ import annotations

import csv
import io
import json
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_mrt import station_key  # noqa: E402 - same station names as mrt-trtc.json

INDEX = (
    "https://data.taipei/api/dataset/63f31c7e-7fc3-418b-bd82-b95158755b4d"
    "/resource/eb481f58-1238-4cff-8caa-fa7bb20cb4f4/download"
)
OUT = Path(__file__).resolve().parent / "mrt-source" / "ridership.json"
NET = Path(__file__).resolve().parents[1] / "web-gamma" / "mrt-trtc.json"
UA = {"User-Agent": "taipei-bus-pulse-mrt-fetch/1.0"}


def open_url(url: str) -> io.TextIOWrapper:
    resp = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600)  # noqa: S310
    return io.TextIOWrapper(resp, encoding="utf-8-sig", newline="")


def months() -> list[tuple[str, str]]:
    with open_url(INDEX) as f:
        rows = list(csv.DictReader(f))
    out = [(f"{int(r['西元年']):04d}-{int(r['月']):02d}", r["URL"]) for r in rows if r.get("URL")]
    return sorted(out)


def summarise(f: io.TextIOWrapper) -> tuple[dict, dict, list[str]]:
    reader = csv.reader(f)
    head = next(reader)
    if head[:5] != ["日期", "時段", "進站", "出站", "人次"]:
        raise ValueError(f"unexpected columns: {head}")
    tot: dict[str, dict[str, list[int]]] = {}
    days: dict[str, set[str]] = {"weekday": set(), "weekend": set()}
    unknown: set[str] = set()
    known = set(json.loads(NET.read_text("utf-8"))["stations"])
    for d, h, a, b, n in reader:
        riders = int(n or 0)
        kind = "weekend" if date.fromisoformat(d).weekday() >= 5 else "weekday"
        days[kind].add(d)
        if not riders:
            continue
        hour = int(h)
        for name, col in ((a, "in"), (b, "out")):
            k = station_key(name)
            if k not in known:
                # Transfer stations are sometimes split by line ("BL板橋", "Y板橋"): add them up.
                k = re.sub(r"^[A-Z]+", "", k)
            s = tot.setdefault(k, {})
            s.setdefault(f"{col}_{kind}", [0] * 24)[hour] += riders
            if k not in known:
                unknown.add(name)
    return tot, {k: len(v) for k, v in days.items()}, sorted(unknown)


def main() -> None:
    avail = months()
    print(f"{len(avail)} months listed; newest {avail[-1][0]}")
    for month, url in reversed(avail[-3:]):  # the newest one that downloads
        try:
            with open_url(url.replace("http://", "https://", 1)) as f:
                tot, ndays, unknown = summarise(f)
            break
        except Exception as e:  # noqa: BLE001 - try the month before
            print(f"{month}: {e!r}")
    else:
        sys.exit("no month could be read")
    stations = {}
    # Riders between two lines' halves of one station are counted twice; that is rare.
    for k, cols in sorted(tot.items()):
        stations[k] = {
            c: [round(v / ndays[c.split("_")[1]]) if ndays[c.split("_")[1]] else 0 for v in vals]
            for c, vals in sorted(cols.items())
        }
    out = {
        "source": "臺北大眾捷運股份有限公司「臺北捷運每日分時各站OD流量統計資料」"
        "（政府資料開放授權條款第 1 版）",
        "month": month,
        "days": ndays,
        "note": "每站每小時平均進站、出站人次（平日、假日分開平均）",
        "stations": stations,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    print(f"{month}: {len(stations)} stations, days {ndays}, unknown names {unknown}")


if __name__ == "__main__":
    main()
