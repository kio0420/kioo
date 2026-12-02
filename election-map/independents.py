"""Independent winners in the historical results (used by the history builders).

An independent who wins is neither a Democratic nor a Republican win: the page shows the
winner in ``other`` with the "Other" rating (third-party colour), keeps ``dem``/``rep`` for
the actual party candidates, and decides ``flip`` by the caucus the senator joined.

Run directly to repair already-built history files in place (idempotent):
    python3 -I election-map/independents.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# Caucus of independent senators (by surname as it appears in the results).
SENATE_CAUCUS = {"Byrd": "D", "Lieberman": "D", "Sanders": "D", "King": "D", "Murkowski": "R"}


def caucus_of(name: str | None, office: str) -> str | None:
    if office != "senate" or not name:
        return None
    for surname, party in SENATE_CAUCUS.items():
        if re.search(rf"\b{surname}\b", name):
            return party
    return None


def side_of(rec: dict) -> str:
    """The party a seat counts for when deciding flips: the caucus for independents."""
    if rec.get("winner") == "I":
        return rec.get("caucus") or "I"
    return rec.get("winner") or ""


def _strip_label(label: str | None) -> tuple[str | None, str | None]:
    """'Joseph I. Lieberman (I)' -> ('Joseph I. Lieberman', 'I')."""
    if not label:
        return None, None
    m = re.fullmatch(r"(.*?) \(([A-Z])\)", label)
    return (m[1], m[2]) if m else (label, None)


def fix_record(rec: dict, office: str, prev: dict | None = None) -> dict:
    """Restructure an independent-won record that was stored with the winner as 'dem'."""
    if rec.get("winner") != "I" or "other" in rec:
        return rec
    winner, _ = _strip_label(rec.get("dem"))
    runner, runner_party = _strip_label(rec.get("rep"))
    rec["other"] = {"name": winner, "pct": rec.get("demPct")}
    if runner_party == "D":  # the runner-up was the Democrat, stored in the 'rep' slot
        rec["dem"], rec["demPct"] = runner, rec.get("repPct")
        rec["rep"] = rec["repPct"] = None
    else:  # the Democrat was not recorded (or did not run)
        rec["dem"] = rec["demPct"] = None
        rec["rep"] = runner
    rec["dPct"], rec["rPct"] = rec.get("demPct"), rec.get("repPct")
    rec["rating"] = "Other"
    caucus = caucus_of(winner, office)
    if caucus:
        rec["caucus"] = caucus
    if prev is not None:
        rec["flip"] = side_of(prev) != side_of(rec)
    if rec.get("note") == "主要對手非兩大黨或同黨對決，括號內為政黨":
        del rec["note"]
    return rec


def _previous(races_by_year: dict[int, dict], year: int, key: str, rec: dict) -> dict | None:
    """The previous election of the same seat.

    Senate: the same class was last elected six years earlier (a state's two seats are on
    different classes, so the latest Senate race in the state is usually the other seat).
    Governor: the latest earlier race for the state's single seat.
    """
    if rec.get("special"):
        return None
    if key.startswith("senate-"):
        prev = races_by_year.get(year - 6, {}).get(key)
        return prev if isinstance(prev, dict) and not prev.get("special") else None
    for y in sorted((y for y in races_by_year if y < year), reverse=True):
        prev = races_by_year[y].get(key)
        if isinstance(prev, dict) and not prev.get("special"):
            return prev
    return None


def repair(history_dir: Path) -> int:
    """Fix every independent-won race in history/<year>.json; returns the number fixed."""
    files = {int(p.stem): p for p in history_dir.glob("*.json")}
    data = {y: json.loads(p.read_text(encoding="utf-8")) for y, p in files.items()}
    races_by_year = {y: d.get("races", {}) for y, d in data.items()}
    fixed = 0
    for year in sorted(data):
        changed = False
        for key, rec in races_by_year[year].items():
            if not isinstance(rec, dict) or key.startswith("house-"):
                continue
            if rec.get("winner") == "I" and "other" not in rec:
                office = key.split("-", 1)[0]
                fix_record(rec, office, _previous(races_by_year, year, key, rec))
                fixed += 1
                changed = True
        if changed:
            files[year].write_text(
                json.dumps(data[year], ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
            )
    return fixed

if __name__ == "__main__":
    n = repair(ROOT / "history")
    print(f"fixed {n} independent-won races in {ROOT / 'history'}", file=sys.stderr)
