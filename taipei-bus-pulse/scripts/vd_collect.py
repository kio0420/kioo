"""Keep every new file of Taipei's vehicle detectors while a sampling window is open.

    python3 -I scripts/vd_collect.py --out DIR [--minutes N]

The city publishes the counts of the last five minutes and overwrites them; there is no history.
Each file is saved unchanged as DIR/<time of the data>.xml.gz. The windows are those of
actions_stats.py. Writes `day`, `slot` and `files` as step outputs. Standard library only.

Source: 臺北市車輛偵測器(VD)資料, https://data.gov.tw/dataset/128709,
Taipei City Traffic Engineering Office, Open Government Data License version 1.0. No key is needed.
"""

from __future__ import annotations

import argparse
import gzip
import importlib.util
import re
import sys
import time
import urllib.error
import urllib.request
import zlib
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

URL = "https://tcgbusfs.blob.core.windows.net/blobtisv/GetVDDATA.xml.gz"
AGENT = "parallel-taipei-inventory/0.1"
# The file changes every five minutes, at no fixed second.
PAUSE_S = 60
MAX_BYTES = 5_000_000
STAMP = re.compile(rb"<ExchangeTime>(\d{4})/(\d\d)/(\d\d)T(\d\d):(\d\d):(\d\d)</ExchangeTime>")

_spec = importlib.util.spec_from_file_location(
    "actions_stats", Path(__file__).with_name("actions_stats.py")
)
assert _spec and _spec.loader
stats = importlib.util.module_from_spec(_spec)
sys.modules["actions_stats"] = stats
_spec.loader.exec_module(stats)


def fetch(etag: str | None) -> tuple[bytes, str | None] | None:
    """The file, or None when it is still the one with this etag."""
    headers = {"User-Agent": AGENT} | ({"If-None-Match": etag} if etag else {})
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers=headers), timeout=30) as r:
            return r.read(MAX_BYTES + 1), r.headers.get("ETag")
    except urllib.error.HTTPError as e:
        if e.code == 304:
            return None
        raise


def stamp(body: bytes) -> str:
    """Time of the data, as a file name; ValueError when this is no detector file."""
    if len(body) > MAX_BYTES:
        raise ValueError("far too large")
    unpack = zlib.decompressobj(wbits=31)
    try:
        found = STAMP.search(unpack.decompress(body, 4096))
    except zlib.error as e:
        raise ValueError(f"not a gzip file: {e}") from e
    if not found:
        raise ValueError("no ExchangeTime")
    y, m, d, *clock = (g.decode() for g in found.groups())
    return f"{y}-{m}-{d}T{''.join(clock)}"


def collect(
    out: Path,
    seconds: float,
    get: Callable[[str | None], tuple[bytes, str | None] | None] = fetch,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    """Looks once a minute until the time is over. A failed look is reported and tried again."""
    out.mkdir(parents=True, exist_ok=True)
    end = clock() + seconds
    etag = None
    saved = 0
    while True:
        try:
            got = get(etag)
            if got:
                path = out / f"{stamp(got[0])}.xml.gz"
                if not path.exists():
                    gzip.decompress(got[0])  # complete, not cut off
                    path.write_bytes(got[0])
                    saved += 1
                etag = got[1]
        except (OSError, EOFError, ValueError, zlib.error) as e:
            print(f"{datetime.now(UTC):%H:%M:%S} missed: {e}", file=sys.stderr)
        if clock() + PAUSE_S >= end:
            return saved
        sleep(PAUSE_S)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--minutes", default="", help="collect this long, whatever the time is")
    args = p.parse_args()
    slot = stats.current_slot(datetime.now(UTC), args.minutes)
    files = collect(args.out, slot.seconds) if slot.seconds else 0
    print(f"{slot.day} {slot.name}: {files} files")
    stats.set_outputs(day=slot.day.isoformat(), slot=slot.name, files=files)
    if slot.seconds and not files:
        sys.exit("the window was open, but nothing could be collected")


if __name__ == "__main__":
    main()
