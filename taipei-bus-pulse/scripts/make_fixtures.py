"""Regenerate the New Taipei (NTPC) test fixtures from the live open-data feeds.

Usage:  uv run python scripts/make_fixtures.py [--out tests/fixtures/ntpc]

Keeps the first N records of each feed in the official layout
(gzip + JSON ``{"EssentialInfo": ..., "BusInfo": [...]}``) and, like the NTPC source,
writes plain UTF-8 **without** a BOM. The Taipei fixtures in tests/fixtures/tpe are the
original 2026-12-01 excerpts and are not touched by this script.
"""

from __future__ import annotations

import argparse
import gzip
import json
import logging
from pathlib import Path

import httpx

NTPC_BASE = "https://tcgbusfs.blob.core.windows.net/ntpcbus/"
SAMPLE_SIZES = {
    "GetBusData": 30,
    "GetBusEvent": 30,
    "GetEstimateTime": 50,
    "GetRoute": 8,
    "GetStop": 30,
    "GetPathDetail": 30,
}

log = logging.getLogger("make_fixtures")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("tests/fixtures/ntpc"))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": "taipei-bus-pulse fixture script"}
    with httpx.Client(timeout=60, headers=headers, follow_redirects=True) as client:
        for name, n in SAMPLE_SIZES.items():
            resp = client.get(f"{NTPC_BASE}{name}.gz")
            resp.raise_for_status()
            raw = gzip.decompress(resp.content)
            had_bom = raw.startswith(b"\xef\xbb\xbf")
            obj = json.loads(raw.decode("utf-8-sig"))
            sample = {"EssentialInfo": obj["EssentialInfo"], "BusInfo": obj["BusInfo"][:n]}
            body = json.dumps(sample, ensure_ascii=False).encode("utf-8")  # no BOM
            path = args.out / f"{name}.sample.gz"
            path.write_bytes(gzip.compress(body, mtime=0))
            log.info(
                "%s: %d of %d records, source BOM=%s, UpdateTime=%s -> %s",
                name,
                len(sample["BusInfo"]),
                len(obj["BusInfo"]),
                had_bom,
                obj["EssentialInfo"].get("UpdateTime"),
                path,
            )


if __name__ == "__main__":
    main()
