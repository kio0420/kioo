"""TEMP: print what keyless open-data sources return (fields, size, CORS). Not for merging."""

from __future__ import annotations

import gzip
import json
import urllib.request

ORIGIN = "https://kio0420.github.io"
BUS = ["GetTimeTable", "GetSemiTimeTable", "GetCarInfo", "GetCarUnusual", "GetProvider",
       "GetStopLocation", "GetOrgPathAttribute", "GetIStop"]
URLS = [f"https://tcgbusfs.blob.core.windows.net/{c}/{n}.gz" for c in ("blobbus", "ntpcbus") for n in BUS]
URLS += [
    "https://tcgbusfs.blob.core.windows.net/blobtisv/GetVDDATA.xml.gz",
    "https://tcgbusfs.blob.core.windows.net/blobtisv/GetVD.xml.gz",
    "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json",
    "https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json?page=0&size=3",
    "https://data.taipei/api/dataset/63f31c7e-7fc3-418b-bd82-b95158755b4d/resource/eb481f58-1238-4cff-8caa-fa7bb20cb4f4/download",
    "https://data.taipei/api/dataset/f0a32701-d708-4dd7-beb1-9450b4e5eb8e/resource/0307345f-bef3-4bc0-be06-38c3f15c84fb/download",
    "https://api.open-meteo.com/v1/forecast?latitude=25.0478&longitude=121.517&hourly=precipitation,rain&past_days=3&forecast_days=1&timezone=Asia%2FTaipei",
    "https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=25.0478&longitude=121.517&start_date=2026-12-10&end_date=2026-12-20&hourly=precipitation&timezone=Asia%2FTaipei",
]


def show(url: str) -> None:
    print(f"\n===== {url}")
    req = urllib.request.Request(url, headers={"Origin": ORIGIN, "User-Agent": "tbp-probe"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read(60_000_000)
            h = r.headers
            print("status", r.status, "| type", h.get("Content-Type"), "| ACAO", h.get("Access-Control-Allow-Origin"), "| bytes", len(data))
    except Exception as e:  # noqa: BLE001
        print("ERROR", repr(e)[:300])
        return
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
        print("gunzipped bytes", len(data))
    text = data.decode("utf-8-sig", errors="replace")
    try:
        obj = json.loads(text)
    except ValueError:
        lines = text.splitlines()
        print("lines", len(lines))
        print("\n".join(l[:400] for l in lines[:6]))
        return
    if isinstance(obj, dict):
        print("keys", list(obj)[:20])
        for k, v in obj.items():
            if isinstance(v, list):
                print(f"list {k}: {len(v)} items; first:", json.dumps(v[:2], ensure_ascii=False)[:900])
            elif isinstance(v, dict):
                print(f"dict {k}:", json.dumps(v, ensure_ascii=False)[:600])
    elif isinstance(obj, list):
        print("list", len(obj), "first:", json.dumps(obj[:2], ensure_ascii=False)[:900])


for u in URLS:
    show(u)
