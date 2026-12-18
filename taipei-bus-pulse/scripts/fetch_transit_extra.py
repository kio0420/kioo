"""Download the open data behind the gamma trip planner's light rail, Airport MRT and YouBike.

    python3 -I taipei-bus-pulse/scripts/fetch_transit_extra.py

Run by .github/workflows/tbp-transit-data.yml (the development container cannot reach these
hosts). Writes the responses unchanged to scripts/transit-source/, plus fetch-log.json with
the status of every request, so a failed source is visible instead of silently missing.
scripts/build_transit_extra.py then builds the small files the page loads, offline.

Sources (all 政府資料開放授權條款第 1 版):
- OpenStreetMap (ODbL) via the Overpass API: the stations and their order on 淡海輕軌,
  安坑輕軌 and 桃園機場捷運 (route relations and their stop members). No key.
- TDX 運輸資料流通服務 Rail/Metro API (official timetables of NTDLRT, NTALRT, TYMC): only
  when TDX_CLIENT_ID / TDX_CLIENT_SECRET are set, since TDX answers 401 without a member key.
- YouBike 2.0 stations: Taipei from the city's feed on tcgbusfs (no key), New Taipei from
  data.ntpc.gov.tw (no key), with TDX Bike/Station as the fallback for New Taipei.
Standard library only.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent / "transit-source"
TDX = "https://tdx.transportdata.tw/api/basic"
TOKEN_URL = "https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token"
OPERATORS = ("NTDLRT", "NTALRT", "TYMC")
RAIL_ENDPOINTS = (
    "Station",
    "StationOfLine",
    "Line",
    "S2STravelTime",
    "Frequency",
    "FirstLastTimetable",
    "LineTransfer",
    "StationOfRoute",
    "Route",
)
# The main instance first, then public mirrors (the main one is not always reachable).
OVERPASS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
)
# Route relations of the three systems inside Taiwan, with their member nodes (stops).
OVERPASS_QUERY = """[out:json][timeout:90][bbox:24.85,121.15,25.25,121.65];
(
  rel[type=route][route~"^(light_rail|tram|subway|train|railway)$"][name~"淡海|安坑|機場"];
  rel[type=route][route~"^(light_rail|tram|subway|train|railway)$"][network~"淡海|安坑|機場|桃園"];
)->.r;
.r out body;
node(r.r);
out body;
nwr[railway~"^(station|halt)$"][name][network~"淡海|安坑|機場|桃園|新北"];
out center tags;
"""
BIKE_TPE = "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json"
BIKE_NTPC = "https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/csv/file"
UA = "taipei-bus-pulse-transit-fetch/1.0"


def token() -> str | None:
    cid, secret = os.environ.get("TDX_CLIENT_ID"), os.environ.get("TDX_CLIENT_SECRET")
    if not cid or not secret:
        return None
    body = urllib.parse.urlencode(
        {"grant_type": "client_credentials", "client_id": cid, "client_secret": secret}
    ).encode()
    req = urllib.request.Request(TOKEN_URL, data=body, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as res:
        return str(json.load(res)["access_token"])


def get(url: str, bearer: str | None) -> tuple[int, bytes]:
    headers = {"User-Agent": UA, "Accept-Encoding": "identity"}
    if bearer and url.startswith(TDX):
        headers["Authorization"] = f"Bearer {bearer}"
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=180) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def main() -> int:
    OUT.mkdir(exist_ok=True)
    bearer = token()
    log: dict[str, object] = {
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "tdx_token": bool(bearer),
        "requests": [],
    }
    reqs: list[dict[str, object]] = []
    jobs: list[tuple[str, str]] = []
    if bearer:
        jobs += [
            (f"tdx-{op}-{ep}.json", f"{TDX}/v2/Rail/Metro/{ep}/{op}?%24format=JSON")
            for op in OPERATORS
            for ep in RAIL_ENDPOINTS
        ]
    else:
        log["tdx_note"] = "TDX_CLIENT_ID / TDX_CLIENT_SECRET not set: official timetables skipped"
    jobs += [("youbike-tpe.json", BIKE_TPE), ("youbike-ntpc.csv", BIKE_NTPC)]
    for name, url in jobs:
        try:
            status, data = get(url, bearer)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            reqs.append({"file": name, "url": url, "error": str(e)})
            continue
        entry: dict[str, object] = {"file": name, "url": url, "status": status, "bytes": len(data)}
        if status == 200:
            (OUT / name).write_bytes(data)
        else:
            entry["body"] = data[:300].decode("utf-8", "replace")
        reqs.append(entry)
        time.sleep(1.5)
    # The public instances are often busy: retry with growing pauses before giving up.
    tries = [
        (OVERPASS[0], 0),
        (OVERPASS[0], 30),
        (OVERPASS[1], 0),
        (OVERPASS[0], 90),
        (OVERPASS[2], 0),
        (OVERPASS[3], 0),
        (OVERPASS[0], 180),
    ]
    for base, pause in tries:
        time.sleep(pause)
        url = base + "?" + urllib.parse.urlencode({"data": OVERPASS_QUERY})
        try:
            status, data = get(url, None)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            reqs.append({"file": "osm-rail-extra.json", "url": base, "error": str(e)})
            continue
        entry2: dict[str, object] = {
            "file": "osm-rail-extra.json",
            "url": base,
            "status": status,
            "bytes": len(data),
        }
        if len(data) < 4000:
            entry2["body"] = data[:600].decode("utf-8", "replace")
        reqs.append(entry2)
        if status == 200 and b'"type": "relation"' in data.replace(b'"type":"', b'"type": "'):
            (OUT / "osm-rail-extra.json").write_bytes(data)
            break
    ok_ntpc = any(r.get("file") == "youbike-ntpc.csv" and r.get("status") == 200 for r in reqs)
    if not ok_ntpc and bearer:
        url = f"{TDX}/v2/Bike/Station/City/NewTaipei?%24format=JSON"
        try:
            status, data = get(url, bearer)
            if status == 200:
                (OUT / "tdx-bike-NewTaipei.json").write_bytes(data)
            reqs.append(
                {
                    "file": "tdx-bike-NewTaipei.json",
                    "url": url,
                    "status": status,
                    "bytes": len(data),
                }
            )
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            reqs.append({"file": "tdx-bike-NewTaipei.json", "url": url, "error": str(e)})
    log["requests"] = reqs
    (OUT / "fetch-log.json").write_text(
        json.dumps(log, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
