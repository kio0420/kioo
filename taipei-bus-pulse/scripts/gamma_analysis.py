"""Run the gamma analyses on GitHub Actions (.github/workflows/tbp-analysis.yml).

    uv run python scripts/gamma_analysis.py --out web-gamma/analysis [--only-if-new]
    python3 -I scripts/gamma_analysis.py --fetch --out DIR

Downloads the newest rolling history made on main by tbp-sample.yml (the derived tables of
the last 10 weekdays and 4 weekend days, see actions_stats.py), then runs
`tbp analyze-gamma`. Raw data stays in the runner; only the small result files are kept.

With --only-if-new it does nothing when the newest result artifact made on main is already
newer than that history (tbp-analysis.yml runs after every sampling run; only the evening
publish makes a new history). With --fetch it only downloads the newest result artifact made
on main into DIR, for deploy.yml (standard library only, like actions_stats.py).
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import actions_stats as a  # noqa: E402 - the sampling helpers, reused read-only

RESULTS = "tbp-gamma-analysis"  # the artifact tbp-analysis.yml uploads
RESULT_NAME_RE = re.compile(r"^[a-z][a-z-]*\.json$")


def is_new(history: dict[str, object], results: dict[str, object] | None) -> bool:
    """True when `history` was made after the newest results (or there are none)."""
    return results is None or str(history.get("created_at", "")) > str(
        results.get("created_at", "")
    )


def fetch(repo: str, out: Path) -> None:
    res = a.newest(a.usable(a.list_artifacts(repo, RESULTS)), RESULTS)
    if res is None:
        print("no analysis results on main yet; the committed ones stay")
        return
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    a.download(repo, res, out, flat_re=RESULT_NAME_RE)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--lake", default="data/lake")
    p.add_argument("--out", required=True)
    p.add_argument("--only-if-new", action="store_true")
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    repo = os.environ["GITHUB_REPOSITORY"]
    if args.fetch:
        fetch(repo, Path(args.out))
        return
    hist = a.newest(a.usable(a.list_artifacts(repo, a.HISTORY)), a.HISTORY)
    if hist is None:
        sys.exit("error: no tbp-history artifact on main")
    if args.only_if_new:
        res = a.newest(a.usable(a.list_artifacts(repo, RESULTS)), RESULTS)
        if not is_new(hist, res):
            print(f"{hist['name']} ({hist['created_at']}) already analysed; nothing to do")
            a.set_outputs(ran="false")
            return
    lake = Path(args.lake)
    a.download(repo, hist, lake)
    note = (
        f"GitHub Actions 自動取樣的歷史資料（{hist['name']}，{hist['created_at'][:10]} 產生）；"
        "時段為臺北時間 07:00–09:30、12:00–13:00、17:00–19:30。"
    )
    subprocess.run(["tbp", "analyze-gamma", "--out", args.out, "--note", note], check=True)
    a.set_outputs(ran="true")


if __name__ == "__main__":
    main()
