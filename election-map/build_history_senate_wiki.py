"""Add Senate results for 1946–1974 to history/<year>.json from Wikipedia's race summary tables.

Usage: python3 -I build_history_senate_wiki.py <dir>
<dir> holds the wikitext of each "<year> United States Senate elections" article as <year>.wiki
(https://en.wikipedia.org/w/index.php?title=<year>_United_States_Senate_elections&action=raw).
The "Race summaries" tables list every regular and special election of the year with the incumbent, the result
(re-elected, hold, gain) and each candidate's party and vote share. FiveThirtyEight's data starts in 1976.

The script replaces the senate-* races and comp.senate of the 15 files (build_history_house_wiki.py has already
created them) and leaves the President and House results as they are. Records have the same shape as
build_history_538.py: a state's second race of the year is senate-<ST>-2 (the regular race comes first).
Special elections held in the odd year before (e.g. Texas and Wisconsin 1957) are left out, as in the
FiveThirtyEight years.

Checks (the script stops when one fails):
- every year's composition (comp.senate) is the official one, and its total is the size of the Senate;
- the Democratic and Republican gains marked in the tables add up to the change between Wikipedia's seat counts
  before and after the election (so no race was dropped or misread);
- every race has exactly one winner, and the number of regular races is the size of that year's class
  (32 seats each before Alaska and Hawaii; Alaska added classes 2 and 3, Hawaii classes 1 and 3).
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
YEARS = [str(y) for y in range(1946, 1975, 2)]
SOURCE = "Wikipedia 各屆參議院選舉條目的選情總表（1946–1974 參議院；席次與國會名錄政黨分布核對）"
# Composition when the new Senate met, from the election results (Congressional Directory, "Political divisions
# of the Senate and House"; senate.gov Party Division). I = independents who voted with the Democrats to
# organize the Senate, IR = senators of other parties who sat with the Republicans, I0 = no caucus.
# 1952: Wayne Morse (OR) had left the Republicans and sat as an independent; the Republicans organized the
#       Senate with Vice President Nixon's vote.
# 1954: Morse voted with the Democrats to organize the Senate (he became a Democrat in 1955).
# 1958: Alaska's two senators included; Hawaii's were elected in July 1959.
# 1962: the election result. Dennis Chavez (D, NM) died after the election and Edwin Mechem (R) was appointed,
#       so the Senate met at 67–33 (the Congressional Directory's count).
# 1968: the election result. Alaska's Democratic seat had gone to Ted Stevens (R, appointed after Bob Bartlett's
#       death) before the Congress met, so the Senate met at 57–43.
# 1970–74: Harry F. Byrd Jr. (VA, independent, with the Democrats) and James L. Buckley (NY, Conservative,
#          with the Republicans).
# 1974: counts John Durkin (D, NH), who won the September 1975 rerun of the disputed race.
COMP = {
    "1946": {"D": 45, "R": 51}, "1948": {"D": 54, "R": 42}, "1950": {"D": 49, "R": 47},
    "1952": {"D": 47, "R": 48, "I0": 1}, "1954": {"D": 48, "R": 47, "I": 1}, "1956": {"D": 49, "R": 47},
    "1958": {"D": 64, "R": 34}, "1960": {"D": 64, "R": 36}, "1962": {"D": 68, "R": 32},
    "1964": {"D": 68, "R": 32}, "1966": {"D": 64, "R": 36}, "1968": {"D": 58, "R": 42},
    "1970": {"D": 54, "R": 44, "I": 1, "IR": 1}, "1972": {"D": 56, "R": 42, "I": 1, "IR": 1},
    "1974": {"D": 61, "R": 37, "I": 1, "IR": 1},
}
SEATS = {y: 96 if int(y) < 1958 else 98 if y == "1958" else 100 for y in YEARS}
COMP_NOTES = {
    "1952": "Wayne Morse 退出共和黨後以無黨籍身分不加入任何黨團；共和黨靠副總統尼克森的一票掌控參議院",
    "1954": "無黨籍 Wayne Morse 與民主黨一起組織參議院（1955 年加入民主黨）",
    "1958": "含新州阿拉斯加 2 席；夏威夷的參議員於 1959 年 7 月選出",
    "1962": "依選舉結果；選後新墨西哥州民主黨參議員過世，由共和黨 Edwin Mechem 接任，開議時為 67 比 33",
    "1968": "依選舉結果；國會開議前阿拉斯加民主黨席次因參議員過世改由共和黨 Ted Stevens 接任，開議時為 57 比 43",
    "1974": "含新罕布夏州爭議選舉：1975 年 9 月重選由民主黨 John Durkin 勝出",
}
# Wikipedia's seat counts before the election, for the gains check. Where the infobox counts differ from the
# Senate that actually sat at election time (appointments, party switches), the corrected count is used.
# 1972–74: Byrd counted with the Democrats and Buckley with the Republicans, as in COMP.
# 1954: Wayne Morse (not up) is counted with the Democrats on both sides, as COMP counts him after the election.
BEFORE = {
    "1946": {"D": 56, "R": 39}, "1948": {"D": 45, "R": 51}, "1950": {"D": 54, "R": 42}, "1952": {"D": 49, "R": 47},
    "1954": {"D": 47, "R": 49}, "1956": {"D": 49, "R": 47}, "1958": {"D": 49, "R": 47}, "1960": {"D": 66, "R": 34},
    "1962": {"D": 64, "R": 36}, "1964": {"D": 66, "R": 34}, "1966": {"D": 67, "R": 33}, "1968": {"D": 63, "R": 37},
    "1970": {"D": 57, "R": 43}, "1972": {"D": 55, "R": 45}, "1974": {"D": 58, "R": 42},
}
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
# Winners who are neither Democrats nor Republicans, and the party they sat with.
CAUCUS = {"Harry F. Byrd Jr.": "D", "James L. Buckley": "R"}
MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August",
                                       "September", "October", "November", "December"], 1)}
PARTY_ZH = {"Democratic": "民主黨", "Republican": "共和黨", "Ind. Progressive": "獨立進步黨", "Independent": "無黨籍", "Conservative": "保守黨", "Liberal": "自由黨", "American Labor": "美國勞工黨",
            "Progressive": "進步黨", "Prohibition": "禁酒黨", "Socialist": "社會黨", "Socialist Workers": "社會主義工人黨",
            "Socialist Labor": "社會主義勞工黨", "American Independent": "美國獨立黨", "Constitution": "憲法黨",
            "Peace and Freedom": "和平與自由黨", "Write-in": "寫入候選人", "Independent Democratic": "獨立民主派",
            "Ind. Democratic": "獨立民主派",
            "National Democratic": "阿拉巴馬全國民主黨", "Labor": "勞工黨", "American": "美國黨"}
# Results replaced by a later decision. New Hampshire 1974: the November count (Wyman by 2 votes after two
# recounts) was voided by the Senate; the September 16, 1975 rerun (Wikipedia "1974–75 United States Senate
# elections in New Hampshire", from the state's Manual for the General Court) decided the seat.
OVERRIDE = {
    ("1974", "NH"): [{"name": "John A. Durkin", "party": "Democratic", "side": "D", "pct": 53.6, "won": True},
                     {"name": "Louis C. Wyman", "party": "Republican", "side": "R", "pct": 43.0, "won": False},
                     {"name": "Carmen C. Chimento", "party": "American Independent", "side": "O", "pct": 3.4,
                      "won": False}],
}
# Notes for races the tables mark specially (by year, state, winner's surname).
NOTES = {
    ("1954", "SC", "Thurmond"): "以寫入票當選（民主黨提名人過世後黨內未辦初選，Thurmond 以寫入候選人身分參選）",
    ("1974", "NH", "Durkin"): "選後爭議：1974 年 11 月開票差距僅數票，參議院未讓任何一方就任，1975 年 9 月重選由 Durkin 勝出（得票率為重選結果）",
}


def clean(s):
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"\{\{[Ss]ortname\|([^{}|]*)\|([^{}|]*)(?:\|[^{}]*)?\}\}", r"\1 \2", s)
    s = re.sub(r"\{\{[Pp]arty (?:shortname|name with color)\|([^{}|]*)[^{}]*\}\}", r"\1", s)
    for _ in range(3):
        s = re.sub(r"\{\{(?:[Ss]mall|[Nn]owrap)\|([^{}]*)\}\}", r"\1", s)
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s).replace("'''", "").replace("''", "")
    for _ in range(3):
        s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"<[^>]+>", " ", s).replace("&nbsp;", " ")
    return re.sub(r"\s+", " ", s).strip()


def stripe_party(line):
    m = re.search(r"\{\{[Pp]arty stripe\|([^}|]*)", line)
    return m.group(1).strip() if m else ""


def side_of(party):
    p = party.replace("–", "-")
    if re.search(r"Democratic(?! Party of Alabama)|DFL|Democratic-Farmer|Democratic-NPL", p) and not re.search(
            r"Independent Democrat|Ind\.? Democrat|National Democratic|Social Democrat", p):
        return "D"
    if re.search(r"Republican", p):
        return "R"
    return "O"


CAND = re.compile(r"^(.*?)\s*(?:\(([^()]*)\))?\s*([\d.]+)\s*%?\s*$")


def parse_cand(line):
    """One '* ...' line of a candidates list -> dict, or None for notes like 'Unopposed'."""
    won = "{{aye}}" in line.lower()
    stripe = stripe_party(line)
    text = clean(line.lstrip("* "))
    if not text or re.fullmatch(r"(?i)unopposed|uncontested|none", text):
        return None
    m = CAND.match(text)
    if m:
        name, party, pct = m.group(1), m.group(2), float(m.group(3))
    else:
        m2 = re.match(r"^(.*?)\s*\(([^()]*)\)\s*$", text)
        name, party, pct = (m2.group(1), m2.group(2), None) if m2 else (text, None, None)
    party = (party or "").strip()
    if not party or party.lower() in ("write-in",) and stripe:
        party = party or stripe
    stripe_side = side_of(stripe) if stripe else None
    side = side_of(party) if party else (stripe_side or "O")
    if side == "O" and stripe_side in ("D", "R") and not party:
        side = stripe_side
    return {"name": name.strip().rstrip(","), "party": party or re.sub(r"\s*Party.*", "", stripe), "side": side,
            "pct": pct, "won": won}


def parse(path, year):
    """Races in the 'Race summaries' tables: state, special flag, result text, candidates."""
    t = path.read_text(encoding="utf-8")
    a = re.search(r"\n==\s*Race summar", t).start()
    t = t[a:a + re.search(r"\n==[^=]", t[a + 3:]).start() + 3]
    races = []
    for sec in re.split(r"\n===", t)[1:]:
        title = sec.split("\n", 1)[0].strip(" =").lower()
        special_sec = "special" in title
        for row in re.split(r"\n\|-", sec)[1:]:
            hm = re.search(r"^\s*!\s*(?:[^\n|]*\|\s*)?(\[\[[^\]]*\]\]|[A-Z][a-z]+(?: [A-Z][a-z]+)*)", row)
            if not hm or "Plainlist" not in row and "plainlist" not in row:
                continue
            st = NAMES.get(clean(hm.group(1)).split("(")[0].strip())
            if not st:
                continue
            body = row[row.lower().index("plainlist"):]
            cands = [c for c in (parse_cand(l.strip()) for l in body.split("\n") if l.strip().startswith("*")) if c]
            # the result cell: last '|' cell before the candidates
            pre = row[:row.lower().index("plainlist")]
            cells = [c for c in re.split(r"\n\|", pre)]
            res = clean(cells[-2] if len(cells) >= 2 else "").lstrip("| ")
            new_state = res.lower().startswith("new state")
            date = re.findall(r"((?:January|February|March|April|May|June|July|August|September|October|November|"
                              r"December) \d{1,2}, (\d{4}))", clean(pre))
            inc = re.search(r"\n\|\s*\{\{[Pp]arty shading/[^}/]*\}\}\s*\|\s*([^\n|]+)", pre)
            races.append({"st": st, "inc_party": side_of(clean(inc.group(1))) if inc else None, "special": special_sec and not new_state, "new_state": new_state,
                          "result": res, "date": date[0][0] if date else None,
                          "date_year": date[0][1] if date and special_sec and not new_state else year, "cands": cands,
                          "class": (re.search(r"\(\s*[Cc]lass (\d)\s*\)", row) or [None, None])[1]})
    return races


def rating(side, margin, uncontested):
    m = 100 if uncontested else margin
    return ("Safe" if m >= 15 else "Likely" if m >= 5 else "Lean") + " " + side


def record(year, r):
    c = r["cands"]
    winners = [x for x in c if x["won"]]
    if len(winners) != 1:
        raise SystemExit(f"{year} {r['st']}: {len(winners)} winners in {c}")
    w = winners[0]
    others = sorted((x for x in c if x is not w), key=lambda x: -(x["pct"] or 0))
    runner = others[0] if others else None
    uncontested = runner is None or (w["pct"] or 100) >= 99.5
    margin = (w["pct"] or 100) - ((runner or {}).get("pct") or 0)
    gain_text = bool(re.search(r"\bgain\b", r["result"]))
    best = lambda side: next((x for x in others if x["side"] == side), None)
    notes = []
    if w["side"] == "O":
        dem, rep = best("D"), best("R")
        rec = {"state": r["st"], "winner": "I", "rating": "Other", "other": {"name": w["name"], "pct": w["pct"]},
               "dem": dem["name"] if dem else None, "rep": rep["name"] if rep else None,
               "demPct": dem["pct"] if dem else None, "repPct": rep["pct"] if rep else None}
        caucus = CAUCUS.get(w["name"])
        if not caucus:
            raise SystemExit(f"{year} {r['st']}: no caucus for {w['name']} ({w['party']})")
        rec["caucus"] = caucus
        if w["party"] != "Independent":  # the page labels the winner 無黨籍 unless told otherwise
            rec["other"]["party"] = PARTY_ZH.get(w["party"], w["party"])
    else:
        opp = best("R" if w["side"] == "D" else "D") or runner
        dem, rep = (w, opp) if w["side"] == "D" else (opp, w)
        label = lambda x, want: None if x is None else x["name"] + ("" if x["side"] == want else f" ({PARTY_ZH.get(x['party'], x['party'] or '其他')})")
        rec = {"state": r["st"], "winner": w["side"], "rating": rating(w["side"], margin, uncontested),
               "dem": label(dem, "D"), "rep": label(rep, "R"),
               "demPct": dem["pct"] if dem else None, "repPct": rep["pct"] if rep else None}
        if opp is not None and opp["side"] not in ("D", "R"):
            notes.append("主要對手非兩大黨，括號內為政黨")
        elif opp is not None and opp["side"] == w["side"]:
            notes.append("主要對手為同黨，括號內為政黨")
    # a flip: the seat changes side (an independent counts for the party he sat with); new states have no flip
    seat_side = rec.get("caucus") or rec["winner"]
    flip = not r["new_state"] and r["inc_party"] is not None and seat_side != r["inc_party"]
    # Known differences: Buckley and Byrd (1970) count for the party they sat with; New Hampshire 1974 is the rerun.
    known = (year, r["st"]) in {("1970", "NY"), ("1970", "VA"), ("1974", "NH")}
    if flip != (gain_text and not r["new_state"]) and not (r["inc_party"] == "O" and flip) and not known:
        print(f"  warning {year} {r['st']}: flip {flip} but result text says '{r['result'][:60]}'")
    rec["dPct"], rec["rPct"] = rec["demPct"], rec["repPct"]
    rec["uncontested"] = uncontested
    rec["flip"] = flip
    rec["special"] = r["special"]
    if r["new_state"]:
        notes.append("新州首次選出參議員")
    if r["special"] and r["date"] and not r["date"].startswith("November"):
        mon, day = r["date"].split(",")[0].split()
        notes.append(f"補選於 {r['date_year']} 年 {MONTHS[mon]} 月 {day} 日舉行")
    surname = w["name"].split()[-1].rstrip(".") if w["name"] else ""
    for (y, st, sn), n in NOTES.items():
        if y == year and st == r["st"] and sn in w["name"]:
            notes.append(n)
    if notes:
        rec["note"] = "；".join(notes)
    return rec, w, flip


def main():
    src = Path(sys.argv[1])
    for year in YEARS:
        races = [r for r in parse(src / f"{year}.wiki", year) if r["date_year"] == year]
        for r in races:
            if (year, r["st"]) in OVERRIDE and not r["special"]:
                r["cands"] = OVERRIDE[(year, r["st"])]
        out, gains = {}, Counter()
        # regular races first, so the second race of a state is the special one
        for r in sorted(races, key=lambda r: (r["special"], r["st"])):
            rec, w, flip = record(year, r)
            rid = "senate-" + r["st"]
            n = 2
            while rid in out:
                rid = f"senate-{r['st']}-{n}"
                n += 1
            out[rid] = rec
            # a special election for the seat that is also up for a full term is superseded by the regular race
            same_seat = r["special"] and r["class"] == str((int(year) - 1946) // 2 % 3 + 1)
            # specials held before November are already in Wikipedia's count before the election
            early = r["special"] and r["date"] and not r["date"].startswith(("November", "December"))
            if flip and not same_seat and not early:
                gains[rec.get("caucus") or rec["winner"]] += 1
                if r["inc_party"] not in ("D", "R", "O"):
                    raise SystemExit(f"{year} {r['st']}: gain without an incumbent party")
                gains["lost-" + r["inc_party"]] += 1
            if r["new_state"]:
                gains[rec["winner"]] += 1
        regular = sum(1 for r in races if not r["special"] and not r["new_state"])
        comp = COMP[year]
        total = sum(comp.values())
        if total != SEATS[year]:
            raise SystemExit(f"{year}: composition {comp} adds up to {total}, not {SEATS[year]}")
        # gains check: D and R change across the election equals the gains marked in the tables
        after_d = comp["D"] + comp.get("I", 0)
        after_r = comp["R"] + comp.get("IR", 0) + comp.get("I0", 0)
        net_d = gains["D"] - gains["lost-D"]
        net_r = gains["R"] - gains["lost-R"]
        if gains["O"] or gains["lost-O"]:
            print(f"  third-party seats gained {gains['O']}, lost {gains['lost-O']}")
        exp_d, exp_r = after_d - BEFORE[year]["D"], after_r - BEFORE[year]["R"]
        print(f"{year}: {len(out)} races ({regular} regular), comp {comp}, net D {net_d:+d}/{exp_d:+d} R {net_r:+d}/{exp_r:+d}")
        if (net_d, net_r) != (exp_d, exp_r):
            raise SystemExit(f"{year}: gains in the tables (D {net_d:+d}, R {net_r:+d}) do not match the seat change "
                             f"(D {exp_d:+d}, R {exp_r:+d})")
        # class sizes: 32 each before statehood; Alaska added classes 2 and 3 (from 1960/1962), Hawaii 1 and 3
        cls = (int(year) - 1946) // 2 % 3 + 1
        size = 32 + (cls == 1 and int(year) >= 1964) + (cls == 2 and int(year) >= 1960) + 2 * (cls == 3 and int(year) >= 1962)
        if regular != size:
            raise SystemExit(f"{year}: {regular} regular races, class {cls} has {size} seats")
        path = ROOT / "history" / f"{year}.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["races"] = {k: v for k, v in data["races"].items() if not k.startswith("senate-")}
        data["races"].update(out)
        sen = dict(comp)
        sen["seats"] = SEATS[year]
        if year in COMP_NOTES:
            sen["note"] = COMP_NOTES[year]
        data.setdefault("comp", {})["senate"] = sen
        if SOURCE not in data.get("sources", []):
            data.setdefault("sources", []).append(SOURCE)
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
