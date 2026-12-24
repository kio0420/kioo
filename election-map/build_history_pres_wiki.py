"""1948–1956 presidential results by state (the other sources start in 1960).

Reads the "Results by state" table of the English Wikipedia articles "1948/1952/1956 United
States presidential election" (wikitext via action=raw, saved as <year>.wiki in one folder;
the tables are transcribed from Dave Leip's Atlas, which follows the states' official returns).

Usage: python3 -I build_history_pres_wiki.py <folder with .wiki files> [presidential_margins.csv]

Only the pres-* races and comp.pres of history/<year>.json are replaced; the House, Senate and
governor results already in those files are kept. Checks, each stops the build when it fails:
  - every state's electoral votes and the 531 total;
  - each candidate's electoral votes against the official electoral college count;
  - every state's votes add up to the table's state total, within small reported gaps where the
    table's total is kept (1948 Georgia is 80 votes apart in the source; 1952 Arkansas has 458
    votes for a candidate without a column), and the two parties' national totals to the TOTALS row;
  - with the optional CSV (eigentaylor/margin-matters, the source of 1960–1972), each state's
    Democratic, Republican and total votes are compared too (that file puts the Dixiecrat slate in
    the Democratic column in 1948 Alabama, where Truman was not on the ballot).
The tables already give each state's electoral votes as cast, so the faithless electors of 1948\nTennessee and 1956 Alabama become evSplit here; faithless.py adds their notes and comp.pres.O.
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
YEARS = ("1948", "1952", "1956")
# Official electoral college count (Congress, January of the following year).
OFFICIAL_EV = {
    "1948": {"Truman": 303, "Dewey": 189, "Thurmond": 39},
    "1952": {"Eisenhower": 442, "Stevenson": 89},
    "1956": {"Eisenhower": 457, "Stevenson": 73, "Jones": 1},
}
# Electoral votes per state: 1940 census for 1948, 1950 census for 1952–56 (48 states, 531 votes).
EV_1940 = dict(AL=11, AZ=4, AR=9, CA=25, CO=6, CT=8, DE=3, FL=8, GA=12, ID=4, IL=28, IN=13, IA=10, KS=8, KY=11,
               LA=10, ME=5, MD=8, MA=16, MI=19, MN=11, MS=9, MO=15, MT=4, NE=6, NV=3, NH=4, NJ=16, NM=4, NY=47,
               NC=14, ND=4, OH=25, OK=10, OR=6, PA=35, RI=4, SC=8, SD=4, TN=12, TX=23, UT=4, VT=3, VA=11, WA=8,
               WV=8, WI=12, WY=3)
EV_1950 = dict(EV_1940, AZ=4, AR=8, CA=32, FL=10, IL=27, KY=10, MD=9, MI=20, MS=8, MO=13, NY=45, OK=8, PA=32,
               TN=11, TX=24, VA=12, WA=9)
EV_BY_YEAR = {"1948": EV_1940, "1952": EV_1950, "1956": EV_1950}
NOTES = {
    ("1948", "AL"): "Truman 未列入阿拉巴馬州選票：州民主黨把民主黨票線給了 Thurmond 的州權民主黨（Dixiecrat）選舉人。",
    ("1948", "LA"): "Thurmond 在路易斯安那州占用民主黨票線，Truman 以另一條票線參選。",
    ("1948", "MS"): "Thurmond 在密西西比州占用民主黨票線。",
    ("1948", "SC"): "Thurmond 在南卡羅來納州占用民主黨票線。",
}
UNLISTED_ELECTORS = {("1956", "AL"): ("Walter B. Jones", 1)}
OTHER_NAME = {"T. Coleman Andrews/Unpledged Electors": "T. Coleman Andrews / Unpledged Electors"}
SOURCE = "Wikipedia 1948–1956 各屆總統選舉條目的各州結果表（轉錄自 Dave Leip's Atlas；選舉人票與國會官方計票核對）"


def clean(c: str) -> str:
    c = c.strip()
    m = re.match(r'^(?:[a-z\-]+\s*=\s*"[^"]*"\s*)+\|(.*)$', c)
    if m:
        c = m.group(1).strip()
    c = re.sub(r"<ref[^>]*/>", "", c)
    c = re.sub(r"<ref[^>]*>.*?</ref>", "", c)
    c = re.sub(r"\{\{efn[^}]*\}\}", "", c)
    c = re.sub(r"\[\[[^|\]]*\|([^\]]*)\]\]", r"\1", c)
    c = re.sub(r"\[\[([^\]]*)\]\]", r"\1", c)
    c = re.sub(r"'''?", "", c)
    c = c.strip()
    return "-" if c == "|-" else c


def num(c: str):
    c = c.replace(",", "").replace("−", "-").replace("–", "-").strip()
    if c in ("", "-", "—"):
        return None
    return float(c) if "." in c else int(c)


def parse(path: Path):
    t = path.read_text(encoding="utf-8")
    i = t.index("Results by state")
    j = t.index("wikitable sortable", i)
    tab = t[j:t.index("\n|}", j)]
    head, _, body = tab.partition("\n|-{{Party shading")
    cands = []
    for line in head.split("\n"):
        if line.startswith("!") and re.search(r'colspan="?3', line):
            name = clean(line[1:].split("|", 1)[1])
            name, _, party = name.partition("<br />")
            cands.append((name.strip(), party.strip()))
    rows, total_row = [], None
    for chunk in ("|-{{Party shading" + body).split("\n|-"):
        cells, is_total = [], False
        for ln in chunk.split("\n")[1:]:
            if ln.startswith("!"):
                is_total = True
                cells += [clean(c) for c in ln[1:].split("||")]
            elif ln.startswith("|") and not ln.startswith("|}"):
                cells += [clean(c) for c in ln[1:].split("||")]
        if not cells:
            continue
        if is_total:
            total_row = cells
        else:
            rows.append(cells)
    return cands, rows, total_row


def rating(winner: str, margin: float) -> str:
    if winner == "O":
        return "Other"
    return ("Safe" if margin >= 15 else "Likely" if margin >= 5 else "Lean") + " " + winner


def side_of(party: str) -> str:
    return "D" if party.startswith("Democratic") else "R" if party.startswith("Republican") else "O"


def build_year(year: str, folder: Path, mm: dict | None):
    cands, rows, total_row = parse(folder / f"{year}.wiki")
    n = len(cands)
    states, ev_won, national = {}, {}, [0] * n
    for cells in rows:
        ab, ev = cells[-1], int(cells[1])
        if ev != EV_BY_YEAR[year].get(ab):
            sys.exit(f"{year} {ab}: {ev} electoral votes, expected {EV_BY_YEAR[year].get(ab)}")
        if len(cells) != 2 + 3 * n + 4:
            sys.exit(f"{year} {ab}: {len(cells)} cells, expected {2 + 3 * n + 4}")
        votes = [num(cells[2 + 3 * k]) or 0 for k in range(n)]
        evs = [num(cells[4 + 3 * k]) or 0 for k in range(n)]
        total = num(cells[-2])
        if sum(votes) != total:
            # The source's own state total is kept as the denominator. A total above the listed candidates
            # holds minor candidates without a column (1952 Arkansas: MacArthur); a total below them is
            # accepted only for tiny gaps.
            if sum(votes) - total > total * 0.001 or total - sum(votes) > total * 0.01:
                sys.exit(f"{year} {ab}: candidate votes {sum(votes)} != state total {total}")
            print(f"  note {year} {ab}: candidate votes add up to {sum(votes)}, state total {total}")
        # Electors who voted for someone without a column (1956 Alabama: Walter B. Jones).
        unlisted = ev - sum(evs)
        if unlisted < 0 or (unlisted and (year, ab) not in UNLISTED_ELECTORS):
            sys.exit(f"{year} {ab}: electoral votes cast {sum(evs)} != {ev}")
        if unlisted:
            name, n_el = UNLISTED_ELECTORS[(year, ab)]
            if n_el != unlisted:
                sys.exit(f"{year} {ab}: {unlisted} electors without a column, expected {n_el}")
            ev_won[name] = ev_won.get(name, 0) + unlisted
        for k in range(n):
            national[k] += votes[k]
            ev_won[cands[k][0]] = ev_won.get(cands[k][0], 0) + evs[k]
        states[ab] = (votes, evs, total, unlisted)
    if len(states) != 48 or sum(EV_BY_YEAR[year].values()) != 531:
        sys.exit(f"{year}: {len(states)} states, {sum(EV_BY_YEAR[year].values())} electoral votes")
    # National totals against the TOTALS row (votes are its 1st, 4th, ... cells after the EV total).
    # The two parties must match exactly; a minor column may differ (1956: the Andrews/unpledged
    # column adds up to 304,247 by state against 301,417 in the TOTALS row) and is only reported.
    tot = [num(total_row[2 + 3 * k]) for k in range(n)]
    for k in range(n):
        if tot[k] != national[k]:
            if side_of(cands[k][1]) != "O":
                sys.exit(f"{year}: {cands[k][0]} {national[k]} by state != TOTALS row {tot[k]}")
            print(f"  note {year}: {cands[k][0]} {national[k]} by state, TOTALS row {tot[k]}")
    # Pledged electoral votes per candidate; the official count differs only by faithless electors.
    cast = {name.split()[-1]: v for name, v in ev_won.items() if v}
    if cast != OFFICIAL_EV[year]:
        sys.exit(f"{year}: electoral votes {cast} != official {OFFICIAL_EV[year]}")

    sides = [side_of(p) for _, p in cands]
    di, ri = sides.index("D"), sides.index("R")
    grand = sum(t for _, _, t, _ in states.values())
    races = {}
    for ab in sorted(states):
        votes, evs, total, unlisted = states[ab]
        pct = [round(v / total * 100, 1) for v in votes]
        # The leading candidate outside the two parties; the table's residual "Other" column only as a last resort.
        named = [k for k in range(n) if sides[k] == "O" and votes[k] and cands[k][0] != "Other"]
        rest = named or [k for k in range(n) if sides[k] == "O" and votes[k]]
        oi = max(rest, key=lambda k: votes[k]) if rest else None
        wi = max(range(n), key=lambda k: votes[k])
        if evs[wi] == 0:
            sys.exit(f"{year} {ab}: popular-vote winner got no electors")
        winner = sides[wi]
        ranked = sorted(votes, reverse=True)
        margin = (ranked[0] - ranked[1]) / total * 100
        dem_on_ballot = votes[di] > 0
        rec = {
            "state": ab, "winner": winner, "rating": rating(winner, margin),
            "dem": cands[di][0] if dem_on_ballot else None, "rep": cands[ri][0],
            "demPct": pct[di] if dem_on_ballot else None, "repPct": pct[ri],
            "dPct": pct[di] if dem_on_ballot else None, "rPct": pct[ri], "ev": sum(evs) + unlisted,
            "other": {"name": OTHER_NAME.get(cands[oi][0], cands[oi][0]), "pct": pct[oi]} if oi is not None else None,
            "note": NOTES.get((year, ab)),
        }
        won = {}
        for k in range(n):
            if evs[k]:
                won[sides[k]] = won.get(sides[k], 0) + evs[k]
        if unlisted:
            won["O"] = won.get("O", 0) + unlisted
        if len(won) > 1:  # a faithless elector; faithless.py adds the note
            rec["evSplit"] = dict(sorted(won.items(), key=lambda kv: -kv[1]))
        if mm is not None:
            m = mm[(year, ab)]
            d_mm = 0 if (year, ab) == ("1948", "AL") else int(m["D_votes"])
            if (d_mm, int(m["R_votes"]), int(m["total_votes"])) != (votes[di], votes[ri], total):
                sys.exit(f"{year} {ab}: margin-matters D/R/total {d_mm}/{m['R_votes']}/{m['total_votes']} "
                         f"!= Wikipedia {votes[di]}/{votes[ri]}/{total}")
        races["pres-" + ab] = rec
    nat = {"D": {"name": cands[di][0], "ev": OFFICIAL_EV[year][cands[di][0].split()[-1]], "pct": round(national[di] / grand * 100, 1)},
           "R": {"name": cands[ri][0], "ev": OFFICIAL_EV[year][cands[ri][0].split()[-1]], "pct": round(national[ri] / grand * 100, 1)}}
    third = [(name, v) for name, v in ev_won.items() if v and name not in (cands[di][0], cands[ri][0])]
    if third:
        nat["O"] = {"name": " / ".join(name for name, _ in third), "ev": sum(v for _, v in third)}
    return races, nat


def main():
    folder = Path(sys.argv[1])
    mm = None
    if len(sys.argv) > 2:
        with open(sys.argv[2], encoding="utf-8") as f:
            mm = {(r["year"], r["abbr"].replace("-AL", "")): r for r in csv.DictReader(f) if r["year"] in YEARS}
    for year in YEARS:
        races, nat = build_year(year, folder, mm)
        path = ROOT / "history" / f"{year}.json"
        doc = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"year": year, "races": {}, "comp": {}, "dgeo": {}, "sources": []}
        doc["races"] = {**races, **{k: v for k, v in doc["races"].items() if not k.startswith("pres-")}}
        doc["comp"] = {"pres": nat, **{k: v for k, v in doc["comp"].items() if k != "pres"}}
        if SOURCE not in doc["sources"]:
            doc["sources"] = [SOURCE] + doc["sources"]
        path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(path.name, len(races), "states", nat)


if __name__ == "__main__":
    main()
