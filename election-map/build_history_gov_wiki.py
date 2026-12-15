"""Add governor results for 1946–1995 to history/<year>.json from Wikipedia.

Usage: python3 -I build_history_gov_wiki.py <summary dir> <state dir>
<summary dir> holds the wikitext of each "<year> United States gubernatorial elections" article for 1942–1995 as
<year>.wiki (https://en.wikipedia.org/w/index.php?title=<year>_United_States_gubernatorial_elections&action=raw).
Their race summary tables list every state's candidates, parties and vote shares (mostly from Our Campaigns).
<state dir> holds each state's own article ("<year> <State> gubernatorial election") as <year>-<ST>.wiki, where
<year> is the year of the summary page that lists the race. Its infobox (candidates, votes, shares) is the second
source: every race is checked against it, and the few disagreements are settled in the tables below.
FiveThirtyEight's data starts in 1996, so before that these are the only governor results in the project.

Each even-year file gets that year's races plus the next odd year's (Kentucky, Louisiana, Mississippi, New Jersey,
Virginia, Hawaii 1959), like build_history_538.py. Louisiana's winter and spring elections go to the file of the
year they were held in. Only gov-* races and comp.gov change; comp.gov counts each state's last elected governor
after the elections of the file (mid-term successions are not counted, as in the later years). The 1942–1945 pages
give the party each state started from.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
YEARS = list(range(1946, 1995, 2))
SOURCE = "Wikipedia 各屆州長選舉結果表與各州選舉條目（1946–1995 州長，互相核對）"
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
MONTHS = {m: i for i, m in enumerate("January February March April May June July August September October November December".split(), 1)}
PARTY_ZH = {"D": "民主黨", "R": "共和黨"}

# Races keyed "<summary page year>-<state>".
# The summary table could not be parsed (no candidate list in the usual form): use the state article's infobox.
USE_INFOBOX = {"1957-NJ", "1965-NJ", "1969-VA", "1973-VA"}
# Shares that differ by more than 0.6 points between the two sources. Where the state article's infobox gives the
# votes and its shares follow from them, it is used; otherwise the summary table is kept.
PREFER_INFOBOX = {"1974-FL", "1974-VT", "1982-ID", "1982-OR", "1988-NC", "1992-ND"}
# 1952 Texas: Allan Shivers ran on both ballot lines; the state article gives the Democratic line only.
KEEP_TABLE = {"1952-TX", "1959-LA", "1968-WV", "1986-OK"}
# The state article's first infobox is a Democratic primary, not the general election.
PRIMARY_INFOBOX = {"1946-GA", "1947-MS", "1948-GA", "1950-GA", "1950-SC", "1951-LA", "1954-GA",
                   "1954-SC", "1958-GA", "1958-SC", "1958-TX", "1962-GA", "1962-SC"}
# Not a popular election: the Maryland legislature chose Marvin Mandel after Spiro Agnew became Vice President.
SKIP = {"1969-MD"}
# The year the general election was held, where neither source says so in the summary table.
HELD_YEAR = {"1967-LA": 1968}
NOTES = {
    "1946-GA": "當選人 Eugene Talmadge 在就職前過世，州議會改選其子 Herman Talmadge，引發「三位州長」爭議；州最高法院最後判由副州長 M. E. Thompson 代理，1948 年再辦補選",
    "1966-GA": "無人過半（Callaway 普選票略多），依州憲法由州議會在前兩名中選出 Maddox（182 比 66）",
    "1952-TX": "Shivers 同時獲民主、共和兩黨提名（民主黨票線 73.1%、共和黨票線 24.9%），得票率為兩條票線合計",
    "1967-LA": "民主黨初選 McKeithen 得票 80.6%，1968 年 2 月大選無對手",
    "1955-LA": "民主黨初選於 1956 年 1 月 17 日過半勝出，大選無對手",
    "1975-LA": "改行全黨派初選後的第一次選舉，1975 年 11 月 1 日初選直接過半當選",
    "1979-LA": "全黨派初選（1979 年 10 月 27 日）無人過半，以 12 月 8 日決選結果為準",
    "1983-LA": "1983 年 10 月 22 日全黨派初選直接過半當選",
    "1987-LA": "1987 年 10 月 24 日全黨派初選 Roemer 第一、現任 Edwards 第二，Edwards 退出決選，Roemer 直接當選",
    "1991-LA": "全黨派初選（1991 年 10 月 19 日）無人過半，以 11 月 16 日決選結果為準",
    "1995-LA": "全黨派初選（1995 年 10 月 21 日）無人過半，以 11 月 18 日決選結果為準",
}
PARTY_NAME_ZH = {"Independent": "無黨籍", "Independent politician": "無黨籍", "Write-in": "寫入候選人",
                 "write-in": "寫入候選人", "Prohibition": "禁酒黨", "Socialist": "社會黨", "Socialist Labor": "社會主義勞工黨",
                 "Socialist Workers": "社會主義工人黨", "Communist": "共產黨", "Conservative": "保守黨", "Liberal": "自由黨",
                 "American": "美國黨", "American Independent": "美國獨立黨", "Progressive": "進步黨",
                 "Independent Democrat": "獨立民主派", "Independent Republican": "獨立共和派", "NDPA": "阿拉巴馬全國民主黨",
                 "AK Independence": "阿拉斯加獨立黨", "A Connecticut Party": "康乃狄克黨", "Solidarity": "團結黨",
                 "Best": "Best 黨", "Green": "綠黨", "Libertarian": "自由意志黨", "Constitution": "憲法黨"}
# Where the count from election results differs from Wikipedia's seats after the November elections: Arizona's
# Evan Mecham (R) was removed from office in April 1988 and Rose Mofford (D) succeeded him.
MIDTERM = {1988: {"D": (27, 28), "R": (23, 22)}}
# The legislature, not the voters, picked the winner (no candidate had a majority).
LEGISLATURE = {"1966-GA": "Lester Maddox"}


def strip(s):
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", s, flags=re.S)
    return re.sub(r"\{\{efn.*?\}\}", "", s, flags=re.S)


def code(p):
    """D, R or I from a party name ('Minnesota Democratic-Farmer-Labor Party', 'Democratic-NPL', ...)."""
    x = re.sub(r"[‐-―]", "-", (p or "").lower().strip())
    if not x:
        return None
    if x in ("d", "dfl") or "democratic-farmer" in x or "democratic-npl" in x:
        return "D"
    if x.startswith(("democrat", "florida democratic")):
        return "D"
    if x.startswith(("republican", "independent-republican", "california republican")) or x == "r":
        return "R"
    return "I"


# ---------- summary tables ----------
STATE_RE = re.compile(r"\[\[(?:([^\]|]*?gubernatorial (?:special )?election[^\]|]*)|#[^\]|]*)\|(" +
                      "|".join(sorted(NAMES, key=len, reverse=True)) + r")\]\]")
STRIPE = re.compile(r"\{\{\s*[Pp]arty stripe\|([^}|]*)")


def summary_table(t):
    m = re.search(r"==+\s*(Race summary|Results|Election results|Summary)[^=]*==+", t)
    i = t.index("{|", m.end())
    depth, j = 0, i
    while True:
        a, b = t.find("{|", j), t.find("\n|}", j)
        if a != -1 and a < b:
            depth, j = depth + 1, a + 2
        else:
            depth, j = depth - 1, b + 3
            if depth == 0:
                return t[i:j]


def items(cell):
    """Candidates of one table cell, each tagged with the section heading above it (primary, general...)."""
    out, section = [], ""
    for p in re.split(r"\n\s*\*|<br\s*/?>", cell):
        head = re.sub(r"<[^>]+>|'''|''", "", p).strip().lower()
        if re.match(r"^(primary|general election|election:|delegate count|runoff|primary runoff)", head):
            section = head.rstrip(":")
            continue
        stripe = STRIPE.search(p)
        win = bool(re.search(r"\{\{\s*[Aa]ye\s*\}\}", p)) or "'''" in p
        q = re.sub(r"\{\{\s*[Pp]arty stripe\|[^}]*\}\}|\{\{\s*(?:[Aa]ye|mby)\s*\}\}", "", p)
        q = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", q).replace("'''", "").replace("''", "")
        q = re.sub(r"\{\{[^{}]*\}\}", "", q)
        q = re.sub(r"<[^>]+>", " ", q)
        q = re.sub(r"\s+", " ", q).strip(" |}")
        m = re.match(r"^(.*?)\s*\((?:write-in\)\s*\()?([^()]*)\)\s*(?:\(write-in\)\s*)?([\d.]+)?\s*%?\s*(.*)$", q)
        if not m or not m.group(1) or len(m.group(1)) > 60 or m.group(1).lower().startswith("no candidate"):
            continue
        name, party, pct, rest = m.groups()
        run = re.search(r"([\d.]+)%\s*in Runoff", rest, re.I)
        party_code = code(stripe.group(1)) if stripe else code(party)
        out.append({"name": name.strip(), "partyName": party.strip(), "party": party_code,
                    "pct": float(pct) if pct else None, "win": win, "section": section,
                    "runoff": float(run.group(1)) if run else None, "unopposed": bool(re.search(r"unopposed", q, re.I))})
    return out


def parse_summary(path, year):
    t = strip(path.read_text(encoding="utf-8"))
    rows = re.split(r"\n\|-[^\n]*", summary_table(t))
    res = []
    for r in rows:
        m = STATE_RE.search(r)
        if not m:
            continue
        held = re.search(r"Held,?\s*([^<)]*)", r)
        cell = r[r.rfind("lainlist"):] if "lainlist" in r else (r.split("||")[-1] if "||" in r else r.split("\n|")[-1])
        cs = items(cell)
        sections = {c["section"] for c in cs}
        general = [c for c in cs if c["section"].startswith("general")]
        if general:
            cs = general
        elif "delegate count" in sections:
            cs = [c for c in cs if c["section"].startswith("election")]
        elif any(c["section"] for c in cs):
            cs = [c for c in cs if not c["section"]] or cs
        if any(c["runoff"] is not None for c in cs):
            cs = [dict(c, pct=c["runoff"], round1=c["pct"]) for c in cs if c["runoff"] is not None]
        res.append({"st": NAMES[m.group(2)], "key": f"{year}-{NAMES[m.group(2)]}", "held": held.group(1).strip() if held else None,
                    "cands": cs})
    return res


# ---------- state articles ----------
def infobox(path):
    if not path.exists():
        return None, []
    t = path.read_text(encoding="utf-8")
    m = re.search(r"\{\{\s*Infobox election", t, re.I)
    if not m:
        return None, []
    i, depth, j = m.start(), 0, m.start()
    while j < len(t):
        if t.startswith("{{", j):
            depth, j = depth + 1, j + 2
        elif t.startswith("}}", j):
            depth, j = depth - 1, j + 2
            if depth == 0:
                break
        else:
            j += 1
    b = t[i:j]

    def field(k):
        f = re.search(r"\|\s*" + re.escape(k) + r"\s*=\s*([^\n]*)", b)
        if not f:
            return None
        s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", f.group(1), flags=re.S)
        s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s).replace("'''", "").replace("''", "")
        s = re.sub(r"\{\{[^{}]*\}\}", "", s)
        s = re.sub(r"<[^>]+>", " ", s)
        return re.sub(r"\s+", " ", s).strip() or None

    def num(s):
        n = re.search(r"\d[\d,]*(?:\.\d+)?", s or "")
        return float(n.group(0).replace(",", "")) if n else None

    out = []
    for k in range(1, 9):
        name = field(f"nominee{k}") or field(f"candidate{k}")
        if name:
            name = re.sub(r"\s*\(.*\)$", "", name)
            out.append({"name": name, "partyName": field(f"party{k}"), "party": code(field(f"party{k}")),
                        "pct": num(field(f"percentage{k}")), "votes": num(field(f"popular_vote{k}")), "win": False})
    if out:
        max(out, key=lambda c: (c["votes"] or 0, c["pct"] or 0))["win"] = True
    return field("election_date"), out


def parse_date(s):
    m = re.search(r"(?:(\d{1,2}) )?(" + "|".join(MONTHS) + r")(?: (\d{1,2}))?,? (\d{4})", s or "")
    if not m:
        return None
    return int(m.group(4)), MONTHS[m.group(2)], int(m.group(1) or m.group(3) or 0)


def surname(n):
    return re.sub(r",? (Jr\.|Sr\.|III|II)$", "", n).split()[-1].lower()


def races():
    """Every governor election from 1942 to 1995, checked against the state articles."""
    src, sdir = Path(sys.argv[1]), Path(sys.argv[2])
    out = []
    for year in range(1942, 1996):
        for r in parse_summary(src / f"{year}.wiki", year):
            if r["key"] in SKIP:
                continue
            date_s, ib = infobox(sdir / f"{r['key']}.wiki") if year >= 1946 else (None, [])
            cs = r["cands"]
            if r["key"] in USE_INFOBOX or r["key"] in PREFER_INFOBOX:
                cs = ib
            wins = [c for c in cs if c["win"]]
            if r["key"] in LEGISLATURE:
                for c in cs:
                    c["win"] = c["name"] == LEGISLATURE[r["key"]]
            elif len(wins) != 1:
                # Nevada 1950/1954 mark both candidates; the larger share won.
                assert wins and all(c["pct"] is not None for c in wins), (r["key"], cs)
                best = max(wins, key=lambda c: c["pct"])
                for c in cs:
                    c["win"] = c is best
            w = next(c for c in cs if c["win"])
            if year >= 1946:
                assert ib, r["key"]
                if ib and r["key"] not in PRIMARY_INFOBOX:
                    iw = next(c for c in ib if c["win"])
                    assert surname(iw["name"]) in w["name"].lower() or r["key"] in LEGISLATURE, (r["key"], iw, w)
                    assert iw["party"] == w["party"] or r["key"] in LEGISLATURE, (r["key"], iw, w)
                    differs = iw["pct"] is not None and w["pct"] is not None and abs(iw["pct"] - w["pct"]) > 0.6
                    assert differs == (r["key"] in KEEP_TABLE), (r["key"], iw["pct"], w["pct"])
                elif ib:
                    assert len({c["party"] for c in ib}) == 1, r["key"]
            when = parse_date(date_s) if r["key"] not in PRIMARY_INFOBOX else None
            held = parse_date(r["held"]) if r["held"] else None
            y = HELD_YEAR.get(r["key"]) or (held or when or (year,))[0]
            assert y in (year, year + 1), (r["key"], y)
            r.update(cands=cs, year=y, date=held or when)
            out.append(r)
    return out


def margin_rating(side, margin, uncontested):
    m = 100 if uncontested else margin
    return ("Safe" if m >= 15 else "Likely" if m >= 5 else "Lean") + " " + side


def party_zh(c):
    if c["party"] in PARTY_ZH:
        return PARTY_ZH[c["party"]]
    return PARTY_NAME_ZH.get(c["partyName"], c["partyName"])


def record(r, prev):
    """The page's race record: the best Democrat in dem, the best Republican in rep, and in other the independent
    winner or a runner-up who was neither (a third party, or the loser of a same-party contest)."""
    cs = sorted(r["cands"], key=lambda c: (not c["win"], -(c["pct"] or 0)))
    w = cs[0]
    runner = cs[1] if len(cs) > 1 else None
    uncontested = runner is None or w.get("unopposed") or (w["pct"] or 0) >= 99.5
    margin = (w["pct"] or 0) - ((runner or {}).get("pct") or 0)
    dem = next((c for c in cs if c["party"] == "D"), None)
    rep = next((c for c in cs if c["party"] == "R"), None)
    if w["party"] == "I":
        rec = {"state": r["st"], "winner": "I", "rating": "Other",
               "other": {"name": w["name"], "pct": w["pct"], **({"party": party_zh(w)} if party_zh(w) != "無黨籍" else {})}}
    else:
        rating = "Lean " + w["party"] if r["key"] in LEGISLATURE else margin_rating(w["party"], margin, uncontested)
        rec = {"state": r["st"], "winner": w["party"], "rating": rating}
        if runner and runner is not dem and runner is not rep:
            rec["other"] = {"name": f"{runner['name']}（{party_zh(runner)}）", "pct": runner["pct"]}
    rec.update({"dem": dem and dem["name"], "rep": rep and rep["name"],
                "demPct": dem and dem["pct"], "repPct": rep and rep["pct"], "dPct": dem and dem["pct"], "rPct": rep and rep["pct"],
                "uncontested": bool(uncontested), "flip": prev is not None and prev != w["party"]})
    notes = []
    if r["date"] and r["date"][1] != 11 and r["key"] not in NOTES and (r["held"] or r["st"] == "ME"):
        y, mo, d = r["date"]
        notes.append(f"於 {y} 年 {mo} 月{f' {d} 日' if d else ''}舉行")
    if r["key"] in NOTES:
        notes.append(NOTES[r["key"]])
    if notes:
        rec["note"] = "；".join(notes)
    return rec


def main():
    all_races = sorted(races(), key=lambda r: (r["year"], (r["date"] or (0, 11, 0))[1:]))
    last, recs = {}, {}
    for r in all_races:
        w = next(c for c in r["cands"] if c["win"])
        if r["year"] >= 1946:
            recs[r["key"]] = record(r, last.get(r["st"]))
        last[r["st"]] = w["party"]
        r["after"] = dict(last)
    # Seats after the November elections, as given in each summary page's infobox (odd years have their own pages):
    # the count from election results must match, apart from governors who changed in mid-term.
    for year in YEARS:
        t = (Path(sys.argv[1]) / f"{year}.wiki").read_text(encoding="utf-8")
        box = t[:t.index("\n}}")]
        state = {}
        for r in all_races:
            if r["year"] <= year:
                state[r["st"]] = next(c for c in r["cands"] if c["win"])["party"]
        got = Counter(state.values())
        want = Counter()
        for k in (1, 2, 3, 4):
            p = re.search(rf"\|\s*party{k}\s*=\s*([^\n]*)", box)
            a = re.search(rf"\|\s*seats_after{k}\s*=\s*'*(\d+)", box)
            if p and a:
                want[code(re.sub(r"[\[\]]", "", p.group(1)))] += int(a.group(1))
        # Some infoboxes leave out the one independent (Maine's James Longley in 1976).
        want["I"] = len(state) - want["D"] - want["R"]
        diff = {p: (got[p], want[p]) for p in "DRI" if got[p] != want[p]}
        assert diff == MIDTERM.get(year, {}), (year, diff)
    for year in YEARS:
        path = ROOT / "history" / f"{year}.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        races_ = {k: v for k, v in data["races"].items() if not k.startswith("gov-")}
        mine = [r for r in all_races if r["year"] in (year, year + 1)]
        seen = Counter(r["st"] for r in mine)
        assert max(seen.values()) == 1, (year, [s for s, n in seen.items() if n > 1])
        for r in sorted(mine, key=lambda r: r["st"]):
            rec = recs[r["key"]]
            if r["year"] != year:
                rec["oddYear"] = str(r["year"])
            races_["gov-" + r["st"]] = rec
        after = [r for r in all_races if r["year"] <= year + 1][-1]["after"]
        n = len(after)
        assert n == (50 if year >= 1958 else 48), (year, n)
        data["races"] = races_
        data["comp"]["gov"] = {p: sum(1 for v in after.values() if v == p) for p in ("D", "R", "I")}
        data["comp"]["gov"]["note"] = "依選舉結果推算（含次年奇數年選舉），不含任期中的繼任"
        if SOURCE not in data["sources"]:
            data["sources"].append(SOURCE)
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        flips = Counter(v["winner"] for k, v in races_.items() if k.startswith("gov-") and v["flip"])
        print(f"{year}: {len(mine)} governor races, after {data['comp']['gov']}, flips {dict(flips)}")


if __name__ == "__main__":
    main()
