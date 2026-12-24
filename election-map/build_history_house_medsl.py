"""Add House results for 1982–1996 to history/<year>.json from the MIT Election Data + Science Lab file.

Usage: python3 -I build_history_house_medsl.py <1976-2022-house.csv>
The CSV is "U.S. House 1976–2022" by the MIT Election Data + Science Lab (Harvard Dataverse,
doi:10.7910/DVN/IG0UN2). FiveThirtyEight's election-results data, used for the other years, has no
House results for 1982–1996, so this script fills only those years: it replaces the house-* races and
comp.house of each file and leaves the President, Senate and Governor races as they are.
Records have the same shape as build_history_538.py. Run it again after build_history_538.py.
"""
import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
YEARS = [str(y) for y in range(1982, 1997, 2)]
SOURCE = "MIT Election Data + Science Lab（1982–1996 眾議院，doi:10.7910/DVN/IG0UN2）"
# House flips compare the same district number, which is meaningless right after a census redraw.
NO_FLIPS = {"1982", "1992"}
# Seats by the 1980 census (1982–1990) and the 1990 census (1992–2000).
SEATS_1980 = dict(AL=7, AK=1, AZ=5, AR=4, CA=45, CO=6, CT=6, DE=1, FL=19, GA=10, HI=2, ID=2, IL=22, IN=10, IA=6, KS=5, KY=7, LA=8, ME=2, MD=8, MA=11, MI=18, MN=8, MS=5, MO=9, MT=2, NE=3, NV=2, NH=2, NJ=14, NM=3, NY=34, NC=11, ND=1, OH=21, OK=6, OR=5, PA=23, RI=2, SC=6, SD=1, TN=9, TX=27, UT=3, VT=1, VA=10, WA=8, WV=4, WI=9, WY=1)
SEATS_1990 = dict(SEATS_1980, AZ=6, CA=52, FL=23, GA=11, IL=20, IA=5, KS=4, KY=6, LA=7, MA=10, MI=16, MT=1, NJ=13, NY=31, NC=12, OH=19, PA=21, TX=30, VA=11, WA=9, WV=3)
# Seats won at each election (Clerk of the House statistics, as summarised by Wikipedia). Members elected on a
# Republican fusion line (Conservative Bill Carney, NY-1, 1982–84) count as Republicans; independents as I.
KNOWN = {"1982": (269, 166, 0), "1984": (253, 182, 0), "1986": (258, 177, 0), "1988": (260, 175, 0),
         "1990": (267, 167, 1), "1992": (258, 176, 1), "1994": (204, 230, 1), "1996": (207, 226, 2)}
# Winner names: the file has typos and all-capital names, so data/history/house-names-1982-1996.json holds the
# spelling used by Wikipedia's results tables (or by the neighbouring years' data) for each "year-ST-N".
NAMES_FILE = ROOT / "data" / "history" / "house-names-1982-1996.json"
D_PARTIES = {"DEMOCRAT", "DEMOCRATIC-FARMER-LABOR", "DEMOCRATIC-NONPARTISAN LEAGUE", "DEMOCRATIC-NPL"}
R_PARTIES = {"REPUBLICAN", "INDEPENDENT-REPUBLICAN"}
NOT_CANDIDATES = {"WRITEIN", "OTHER", "BLANK VOTE/SCATTERING", "SCATTERING", "BLANK VOTE", "OVER VOTE", "UNDER VOTE"}
# Rows that are not votes for anyone (New York's blank ballots, which the file labels as write-ins in some
# years; Massachusetts lists its blanks as OTHER), left out of the shares so they match the official percentages.
BLANKS = {"BLANK VOTE/SCATTERING", "BLANK VOTE", "OVER VOTE", "UNDER VOTE"}
# Party labels of minor parties shown in notes.
PARTY_ZH = {"CONSERVATIVE": "保守黨", "LIBERTARIAN": "自由意志黨", "INDEPENDENT": "無黨籍", "LIBERAL": "自由黨", "RIGHT TO LIFE": "生命權黨"}
# Winners whose seat the House settled differently from the count in the file (checked by hand).
NOTES = {
    ("1984", "IN", 8): "選後重新計票爭議：眾議院於 1985 年 5 月以 4 票之差認定民主黨 Frank McCloskey 當選",
    ("1982", "NY", 1): "以保守黨身分當選（共和黨聯合提名），屬共和黨黨團",
    ("1984", "NY", 1): "以保守黨身分當選（共和黨聯合提名），屬共和黨黨團",
    ("1996", "MO", 8): "因州法以無黨籍身分當選，屬共和黨黨團，1997 年 1 月改登記為共和黨",
    ("1990", "VT", 1): "無黨籍當選，在眾議院與民主黨同一黨團",
    ("1992", "VT", 1): "無黨籍當選，在眾議院與民主黨同一黨團",
    ("1994", "VT", 1): "無黨籍當選，在眾議院與民主黨同一黨團",
    ("1996", "VT", 1): "無黨籍當選，在眾議院與民主黨同一黨團",
}


def side(parties):
    return "D" if parties & D_PARTIES else "R" if parties & R_PARTIES else "I"


def nice_name(name):
    """'W J "BILLY" TAUZIN' -> 'W. J. "Billy" Tauzin'."""
    def word(w):
        core = w.strip('"(),')
        if core in ("II", "III", "IV"):
            return w
        if core == "JR":
            return w.replace("JR", "Jr.")
        if core == "SR":
            return w.replace("SR", "Sr.")
        if len(core) == 1 and core.isalpha():
            return w.replace(core, core + ".")
        out = "-".join(p.capitalize() for p in w.lower().split("-"))
        out = re.sub(r"(^|[\"(])([a-z])", lambda m: m[1] + m[2].upper(), out)
        out = re.sub(r"\bMc([a-z])", lambda m: "Mc" + m[1].upper(), out)
        out = re.sub(r"\bO'([a-z])", lambda m: "O'" + m[1].upper(), out)
        return out
    return " ".join(word(w) for w in name.split())


def margin_rating(winner_side, margin, uncontested):
    s = "R" if winner_side == "R" else "D"
    m = 100 if uncontested else margin
    return ("Safe" if m >= 15 else "Likely" if m >= 5 else "Lean") + " " + s


def seats_of(rows, year):
    """Pick one contest per district: a runoff, else the regular general election, else a special one.

    Texas 1996: a court redrew 13 districts, which then held open (all-party) elections in November with
    December runoffs; the file labels those as special general elections, or as primaries when a runoff followed.
    """
    groups = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if r["year"] != year or r["office"] != "US HOUSE":
            continue
        kind = ("runoff" if r["runoff"] == "TRUE" else "special" if r["special"] == "TRUE" else "regular") if r["stage"] == "GEN" else "open"
        groups[(r["state_po"], int(r["district"]) or 1)][kind].append(r)
    out = {}
    for key, kinds in groups.items():
        for kind in ("runoff", "regular", "special", "open"):
            if kinds.get(kind):
                out[key] = (kind, kinds[kind], kinds.get("open") or kinds.get("special"))
                break
    return out


def candidates(rs):
    cands = defaultdict(lambda: {"votes": 0, "parties": set()})
    total = 0
    for r in rs:
        v = int(r["candidatevotes"] or 0)
        if (r["candidate"].upper() in BLANKS or (r["state_po"] == "MA" and r["candidate"].upper() == "OTHER")
                or (r["state_po"] == "NY" and r["candidate"].upper() == "WRITEIN")):
            continue
        total += v
        if r["candidate"].upper() in NOT_CANDIDATES or r["writein"] == "TRUE" and not r["party"]:
            continue
        c = cands[r["candidate"]]
        c["votes"] += v
        if r["party"]:
            c["parties"].add(r["party"].upper())
    lst = [{"name": n, "votes": c["votes"], "parties": c["parties"], "side": side(c["parties"])} for n, c in cands.items()]
    lst.sort(key=lambda c: -c["votes"])
    return lst, total


def district_record(year, st, n, kind, rs, first_round, prev_side, names=None):
    cands, total = candidates(rs)
    w = cands[0]
    # Unopposed winners are listed with a placeholder of 1 vote (Florida and Louisiana list no count).
    placeholder = total <= 1
    pct = lambda c: None if placeholder or not total else round(100 * c["votes"] / total, 1)
    runner = cands[1] if len(cands) > 1 else None
    uncontested = runner is None or placeholder
    margin = (pct(w) or 0) - ((pct(runner) or 0) if runner else 0)
    best = lambda s: next((c for c in cands if c["side"] == s), None)
    dem, rep = best("D"), best("R")
    notes = []
    if kind == "runoff":
        notes.append("以決選結果為準")
    if (kind in ("special", "runoff") and year == "1996" and st == "TX") or kind == "open":
        notes.append("法院重劃選區後改以全黨派選舉決定")
    if st == "LA" and kind == "regular" and placeholder:
        notes.append("路易斯安那州全黨派初選直接勝出")
    if runner and runner["side"] == w["side"]:
        notes.append(f"同黨對決，對手 {nice_name(runner['name'])} {pct(runner)}%")
    elif runner and runner["side"] == "I" and w["side"] != "I":
        party = next(iter(runner["parties"]), "")
        notes.append(f"主要對手為{PARTY_ZH.get(party, party.title() or '其他')} {nice_name(runner['name'])} {pct(runner)}%")
    if (year, st, n) in NOTES:
        notes.append(NOTES[(year, st, n)])
    name = (names or {}).get(f"{year}-{st}-{n}") or nice_name(w["name"])
    return {
        "id": f"{st}-{n}", "district": n, "rating": "Other" if w["side"] == "I" else margin_rating(w["side"], margin, uncontested),
        "incumbent": name, "incumbentParty": w["side"],
        "dPct": pct(dem) if dem else None, "rPct": pct(rep) if rep else None,
        "uncontested": uncontested, "flip": prev_side is not None and prev_side != w["side"],
        "note": "；".join(notes) or None,
        **({"iPct": pct(w)} if w["side"] == "I" and pct(w) is not None else {}),
    }


def main():
    rows = list(csv.DictReader(open(sys.argv[1], encoding="utf-8")))
    names = json.loads(NAMES_FILE.read_text(encoding="utf-8")) if NAMES_FILE.exists() else {}
    cats = {"Safe D": "safeD", "Likely D": "likelyD", "Lean D": "leanD", "Lean R": "leanR", "Likely R": "likelyR", "Safe R": "safeR"}
    prev = {}
    for year in YEARS:
        seats = seats_of(rows, year)
        expect = SEATS_1990 if int(year) >= 1992 else SEATS_1980
        by_state = defaultdict(list)
        for (st, n), (kind, rs, first) in sorted(seats.items()):
            by_state[st].append(district_record(year, st, n, kind, rs, first, None if year in NO_FLIPS else prev.get((st, n)), names))
        got = {st: len(ds) for st, ds in by_state.items()}
        assert got == expect, (year, {st: (got.get(st), expect.get(st)) for st in expect if got.get(st) != expect.get(st)})
        prev = {(st, d["district"]): d["incumbentParty"] for st, ds in by_state.items() for d in ds}
        path = ROOT / "history" / f"{year}.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        races = {k: v for k, v in data["races"].items() if not k.startswith("house-")}
        count = {"D": 0, "R": 0, "I": 0}
        for st in sorted(by_state):
            ds = by_state[st]
            rec = {"seats": len(ds), "tossup": 0, **{v: 0 for v in cats.values()}, "other": 0, "districts": ds}
            for d in ds:
                rec[cats.get(d["rating"], "other")] += 1  # an independent winner is rated "Other"
                count[d["incumbentParty"]] += 1
            races["house-" + st] = rec
        known = KNOWN[year]
        assert (count["D"], count["R"], count["I"]) == known, (year, count, known)
        data["races"] = races
        data["comp"]["house"] = {"D": count["D"], "R": count["R"], **({"I": count["I"]} if count["I"] else {})}
        if SOURCE not in data["sources"]:
            data["sources"].append(SOURCE)
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        flips = sum(d["flip"] for ds in by_state.values() for d in ds)
        print(f"{year}: house {count['D']}D/{count['R']}R/{count['I']}I, {sum(got.values())} seats, {flips} flips")


if __name__ == "__main__":
    main()
