"""Add House results for 1946–1974 to history/<year>.json from Wikipedia's results tables.

Usage: python3 -I build_history_house_wiki.py <dir>
<dir> holds the wikitext of each "<year> United States House of Representatives elections" article as
<year>.wiki (https://en.wikipedia.org/w/index.php?title=<year>_United_States_House_of_Representatives_elections&action=raw).
Those tables list every district's candidates, parties and vote shares, transcribed from the Clerk of the House's
election statistics. Neither FiveThirtyEight nor the MIT Election Data + Science Lab has House results before 1976.
The script replaces the house-* races and comp.house of each file (creating the files of years that have none)
and leaves the President races as they are. Records have the same shape as build_history_house_medsl.py.

Checks: every year's seat count per party matches KNOWN, and every state has the same number of seats in each
year of a decade (the apportionment of that census), with 1972–74 checked against the 1976 file.
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
YEARS = [str(y) for y in range(1946, 1975, 2)]
SOURCE = "Wikipedia 各屆眾議院選舉結果表（1946–1974 眾議院，轉錄自眾議院書記官處選舉統計）"
# Flips follow Wikipedia's "gain" marks, except right after a census redraw, when district numbers change meaning.
NO_FLIPS = {"1952", "1962", "1972"}
# Seats won (Clerk of the House statistics, as summarised by Wikipedia). Members elected on a farmer-labor or
# Nonpartisan League line count with their party (DFL, Democratic-NPL as D; Republican-NPL as R).
# 1960 counts J. Edward Roush (IN-5), whom the House seated in June 1961 after a recount; 175 R at the start of
# the Congress counted his opponent, whom Indiana had certified.
KNOWN = {"1946": (188, 246, 1), "1948": (263, 171, 1), "1950": (235, 199, 1), "1952": (213, 221, 1),
         "1954": (232, 203, 0), "1956": (234, 201, 0), "1958": (283, 153, 0), "1960": (263, 174, 0),
         "1962": (259, 176, 0), "1964": (295, 140, 0), "1966": (248, 187, 0), "1968": (243, 192, 0),
         "1970": (255, 180, 0), "1972": (242, 192, 1), "1974": (291, 144, 0)}
NAMES = {"Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO",
         "Connecticut": "CT", "Delaware": "DE", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID",
         "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA",
         "Maine": "ME", "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN",
         "Mississippi": "MS", "Missouri": "MO", "Montana": "MT", "Nebraska": "NE", "Nevada": "NV",
         "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY", "North Carolina": "NC",
         "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR", "Pennsylvania": "PA",
         "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX",
         "Utah": "UT", "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV",
         "Wisconsin": "WI", "Wyoming": "WY"}
# Winners who are neither Democrats nor Republicans in the Clerk's count.
THIRD = {("1972", "MA", "Independent Democratic")}
PARTY_ZH = {"Independent": "無黨籍", "American Labor": "美國勞工黨", "Liberal": "自由黨", "Conservative": "保守黨",
            "Progressive": "進步黨", "Ind. Progressive": "獨立進步黨", "Constitution": "憲法黨", "Prohibition": "禁酒黨",
            "American Independent": "美國獨立黨", "Socialist": "社會黨", "Socialist Workers": "社會主義工人黨",
            "Socialist Labor": "社會主義勞工黨", "Peace and Freedom": "和平與自由黨", "Write-in": "寫入候選人",
            "National Democratic": "阿拉巴馬全國民主黨", "Nat Dem": "阿拉巴馬全國民主黨",
            "National Democratic Party of Alabama": "阿拉巴馬全國民主黨", "Labor": "勞工黨", "American": "美國黨"}
NOTES = {
    ("1946", "NY", 18): "以美國勞工黨身分當選",
    ("1948", "NY", 18): "以美國勞工黨身分當選",
    ("1950", "OH", 9): "以無黨籍身分當選",
    ("1952", "OH", 9): "以無黨籍身分當選",
    ("1960", "IN", 5): "選後重新計票爭議：印第安納州原認證共和黨 George O. Chambers 當選，眾議院於 1961 年 6 月重新計票後以 99 票之差認定 Roush 當選",
    ("1972", "MA", 9): "以獨立民主黨身分當選，在眾議院與民主黨同一黨團",
}


def clean(s):
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"\{\{[Pp]arty (?:shortname|name with color)\|([^{}|]*)[^{}]*\}\}", r"\1", s)
    for _ in range(3):
        s = re.sub(r"\{\{(?:[Ss]mall|[Nn]owrap)\|([^{}]*)\}\}", r"\1", s)
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s).replace("'''", "").replace("''", "")
    for _ in range(3):
        s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", s).strip()


CAND = re.compile(r"^(.*?)\s*\(([^()]*)\)\s*(?:([\d.]+)\s*%?)?")
HEADER = re.compile(r"\n!\s*(?:(?:rowspan|scope|style)[^\n|]*\|\s*)?(?:[^\n{|]*\|\s*)?\{\{[uU]shr\|([^|}]+)\|([^|}]+)(?:\|[^}]*)?\}\}")


def parse(path):
    """Each contest in the state sections: state, district ("AL" for at-large), candidates, and per row the
    incumbent's name and the result text (re-elected, gain, hold...)."""
    t = path.read_text(encoding="utf-8")
    a = re.search(r"\n==\s*(?:\[\[[^\]|]*\|)?Alabama", t).start()
    t = t[a:a + re.search(r"\n==\s*(?:\[\[[^\]|]*\|)?(?:Non-voting|See also)", t[a:]).start()]
    ms = list(HEADER.finditer(t))
    out = []
    for i, m in enumerate(ms):
        st = NAMES.get(m.group(1).strip())
        if not st:
            continue
        body = re.split(r"\n\|\}", t[m.end(): ms[i + 1].start() if i + 1 < len(ms) else len(t)])[0]
        cands = []
        for line in body.split("\n"):
            s = line.strip()
            if s.startswith("*"):
                segs = [s.lstrip("* ")]
            elif s.startswith("|") and ("party stripe" in s.lower() or "{{aye}}" in s.lower()) and "plainlist" not in s.lower():
                segs = re.split(r"<br\s*/?>", re.sub(r"^\|\s*(?:[a-z]+\s*=?[^|\[{]*\|\s*)?", "", s, flags=re.I))
            else:
                continue
            for seg in segs:
                c = CAND.match(clean(seg))
                if c and c.group(2):
                    cands.append({"name": c.group(1).strip(), "party": c.group(2).strip(),
                                  "pct": float(c.group(3)) if c.group(3) else None, "won": "{{aye}}" in seg.lower()})
        rows = []
        for r in re.split(r"\n\|-", body):
            inc = re.search(r"^\|\s*\[\[(?:[^\]|]*\|)?([^\]]+)\]\]", r, re.M)
            res = next((clean(c) for c in re.split(r"\n\|", r)
                        if re.search(r"re-elected|elected|gain|hold|retired|lost|died|resigned|new seat", c, re.I)
                        and not c.lstrip().startswith("*") and len(c) < 400), "")
            rows.append({"incumbent": inc.group(1) if inc else None, "result": res})
        if cands:
            out.append({"st": st, "d": m.group(2).strip(), "cands": cands, "rows": rows})
    return out


def side(year, st, party):
    if (year, st, party) in THIRD:
        return "I"
    if re.match(r"(Democrat|DFL|Minnesota Democratic|Dem\.|Ind Dem\b)", party):
        return "D"
    if re.match(r"Republican", party):
        return "R"
    return "I"


def margin_rating(winner_side, margin, uncontested):
    s = "R" if winner_side == "R" else "D"
    m = 100 if uncontested else margin
    return ("Safe" if m >= 15 else "Likely" if m >= 5 else "Lean") + " " + s


def contest_records(year, st, g, numbers, flips_allowed):
    """Records for one contest. A multi-member at-large contest (each voter picks several) gets one record per
    seat: the party shares are the sum of each party's leading candidates, and each winner's margin is its lead
    over the strongest loser, scaled by the number of seats so it reads like a one-seat race."""
    cands = [dict(c, side=side(year, st, c["party"])) for c in g["cands"]]
    winners = sorted([c for c in cands if c["won"]], key=lambda c: -(c["pct"] or 0))
    losers = sorted([c for c in cands if not c["won"]], key=lambda c: -(c["pct"] or 0))
    k = len(winners)
    results = " ".join(r["result"] for r in g["rows"])
    incumbents = {r["incumbent"] for r in g["rows"] if r["incumbent"]}
    gains = Counter()
    for m in re.finditer(r"(Democratic|DFL|Republican|Independent Democratic|Independent|American Labor)\S* gain", results):
        gains[side(year, st, m.group(1))] += 1
    if re.search(r"new (seat|district)", results, re.I):
        gains.clear()
    out = []
    for w, n in zip(winners, numbers):
        top = lambda s: [c["pct"] for c in cands if c["side"] == s and c["pct"] is not None][:k] if k > 1 else \
            [next((c["pct"] for c in cands if c["side"] == s), None)]
        dp, rp = top("D"), top("R")
        dPct = round(sum(dp), 1) if dp and None not in dp else None
        rPct = round(sum(rp), 1) if rp and None not in rp else None
        runner = losers[0] if losers else None
        uncontested = runner is None or (runner["pct"] is not None and runner["pct"] == 0) or w["pct"] == 100
        margin = k * ((w["pct"] or 0) - ((runner["pct"] or 0) if runner else 0))
        notes = []
        if k > 1:
            notes.append(f"全州 {k} 席合併選出，民主、共和得票率為各黨前 {k} 名候選人合計")
        elif n != 1 and g["d"].upper() in ("AL", "AT-LARGE"):
            notes.append("全州選區（不分區）")
        if st == "ME" and int(year) <= 1958:
            notes.append("緬因州於 9 月投票")
        if k == 1 and runner and runner["side"] == w["side"] and runner["pct"]:
            notes.append(f"同黨對決，對手 {runner['name']} {runner['pct']}%")
        elif k == 1 and runner and runner["side"] == "I" and w["side"] != "I" and runner["pct"] and runner["pct"] >= 5:
            notes.append(f"主要對手為{PARTY_ZH.get(runner['party'], runner['party'])} {runner['name']} {runner['pct']}%")
        if (year, st, n) in NOTES:
            notes.append(NOTES[(year, st, n)])
        flip = False
        if flips_allowed and gains[w["side"]] and (k == 1 or w["name"] not in incumbents):
            flip = True
            gains[w["side"]] -= 1
        out.append({
            "id": f"{st}-{n}", "district": n,
            "rating": "Other" if w["side"] == "I" else margin_rating(w["side"], margin, uncontested),
            "incumbent": w["name"], "incumbentParty": w["side"], "dPct": dPct, "rPct": rPct,
            "uncontested": uncontested, "flip": flip, "note": "；".join(notes) or None,
            **({"iPct": w["pct"]} if w["side"] == "I" and w["pct"] is not None else {}),
        })
    return out


def main():
    src = Path(sys.argv[1])
    cats = {"Safe D": "safeD", "Likely D": "likelyD", "Lean D": "leanD", "Lean R": "leanR", "Likely R": "likelyR", "Safe R": "safeR"}
    sizes = {}
    for year in YEARS:
        groups = [g for g in parse(src / f"{year}.wiki") if any(c["won"] for c in g["cands"])]
        by_state = defaultdict(list)
        numbered = defaultdict(set)
        for g in groups:
            if g["d"].isdigit():
                numbered[g["st"]].add(int(g["d"]))
        nxt = {st: max(ns) + 1 for st, ns in numbered.items()}
        for g in groups:
            st = g["st"]
            k = sum(c["won"] for c in g["cands"])
            if g["d"].isdigit():
                nums = [int(g["d"])]
            else:
                start = nxt.get(st, 1)
                nums = list(range(start, start + k))
                nxt[st] = start + k
            by_state[st] += contest_records(year, st, g, nums, year not in NO_FLIPS)
        decade = (int(year) - 2) // 10
        got = {st: len(ds) for st, ds in by_state.items()}
        assert all(sorted(d["district"] for d in ds) == list(range(1, len(ds) + 1)) for ds in by_state.values()), year
        if decade in sizes:
            changed = {st: (sizes[decade].get(st), n) for st, n in got.items() if sizes[decade].get(st) != n}
            # Alaska (1958) and Hawaii (1960) joined mid-decade.
            assert set(changed) <= {"AK", "HI"}, (year, changed)
        sizes[decade] = got
        if year in ("1972", "1974"):
            later = json.loads((ROOT / "history" / "1976.json").read_text(encoding="utf-8"))["races"]
            assert got == {k[6:]: v["seats"] for k, v in later.items() if k.startswith("house-")}, year
        path = ROOT / "history" / f"{year}.json"
        data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"year": int(year), "races": {}, "comp": {}, "dgeo": {}, "sources": []}
        races = {k: v for k, v in data["races"].items() if not k.startswith("house-")}
        count = {"D": 0, "R": 0, "I": 0}
        for st in sorted(by_state):
            ds = sorted(by_state[st], key=lambda d: d["district"])
            rec = {"seats": len(ds), "tossup": 0, **{v: 0 for v in cats.values()}, "other": 0, "districts": ds}
            for d in ds:
                rec[cats.get(d["rating"], "other")] += 1
                count[d["incumbentParty"]] += 1
            races["house-" + st] = rec
        assert (count["D"], count["R"], count["I"]) == KNOWN[year], (year, count, KNOWN[year])
        data["races"] = races
        data["comp"]["house"] = {"D": count["D"], "R": count["R"], **({"I": count["I"]} if count["I"] else {})}
        if SOURCE not in data["sources"]:
            data["sources"].append(SOURCE)
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        fl = Counter(d["incumbentParty"] for ds in by_state.values() for d in ds if d["flip"])
        print(f"{year}: house {count['D']}D/{count['R']}R/{count['I']}I, {sum(got.values())} seats, flips {dict(fl)}")


if __name__ == "__main__":
    main()
