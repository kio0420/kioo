"""Run the gamma analyses on GitHub Actions (.github/workflows/tbp-analysis.yml).

    uv run python scripts/gamma_analysis.py --out web-gamma/analysis

Downloads the newest rolling history made on main by tbp-sample.yml (the derived tables of
the last 10 weekdays and 4 weekend days, see actions_stats.py), then runs
`tbp analyze-gamma`. Raw data stays in the runner; only the small result files are kept.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import actions_stats as a  # noqa: E402 - the sampling helpers, reused read-only


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--lake", default="data/lake")
    p.add_argument("--out", required=True)
    args = p.parse_args()
    repo = os.environ["GITHUB_REPOSITORY"]
    hist = a.newest(a.usable(a.list_artifacts(repo, a.HISTORY)), a.HISTORY)
    if hist is None:
        sys.exit("error: no tbp-history artifact on main")
    lake = Path(args.lake)
    a.download(repo, hist, lake)
    note = (
        f"GitHub Actions 自動取樣的歷史資料（{hist['name']}，{hist['created_at'][:10]} 產生）；"
        "時段為臺北時間 07:00–09:30、12:00–13:00、17:00–19:30。"
    )
    subprocess.run(["tbp", "analyze-gamma", "--out", args.out, "--note", note], check=True)


if __name__ == "__main__":
    main()
