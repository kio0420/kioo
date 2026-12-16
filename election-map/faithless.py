"""Electors who did not vote as pledged, in the historical presidential results.

The state results give each state's electoral votes to its winner; the official count differs
where electors broke ranks, abstained, or (1960 Alabama) were elected unpledged. This records
each such state's electoral votes as cast (``evSplit``: D / R / O, O being anyone else), a note
naming the electors, and ``comp.pres.O`` (votes for anyone outside the two parties) or
``comp.pres.abstain``. Every year is checked against the official count kept in comp.pres:
the votes as cast must add up to it, or the script stops.

Run after the history builders (repeat runs change nothing):
    python3 -I election-map/faithless.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# (year, state): (electoral votes as cast, note). Source: the Wikipedia articles on each election
# and "Faithless elector"; the totals they give match the official counts kept in comp.pres.
ELECTORS = {
    ("1948", "TN"): ({"D": 11, "O": 1}, "1 名選舉人（Preston Parks）未依承諾投給 Truman，改投 Thurmond。"),
    ("1956", "AL"): ({"D": 10, "O": 1}, "1 名選舉人（W. F. Turner）未依承諾投給 Stevenson，改投州法官 Walter B. Jones。"),
    ("1960", "AL"): ({"O": 6, "D": 5}, "阿拉巴馬州選民逐一選出選舉人：5 名承諾投給 Kennedy，6 名未承諾選舉人改投 Harry F. Byrd。得票率以兩派得票最高的選舉人計算。"),
    ("1960", "MS"): ({"O": 8}, "8 名未承諾選舉人勝選，投給 Harry F. Byrd。"),
    ("1960", "OK"): ({"R": 7, "O": 1}, "1 名選舉人（Henry D. Irwin）未依承諾投給 Nixon，改投 Harry F. Byrd。"),
    ("1968", "NC"): ({"R": 12, "O": 1}, "1 名選舉人（Lloyd W. Bailey）未依承諾投給 Nixon，改投 George Wallace。"),
    ("1972", "VA"): ({"R": 11, "O": 1}, "1 名選舉人（Roger MacBride）未依承諾投給 Nixon，改投自由黨的 John Hospers。"),
    ("1976", "WA"): ({"R": 8, "O": 1}, "1 名選舉人（Mike Padden）未依承諾投給 Ford，改投 Ronald Reagan。"),
    ("1988", "WV"): ({"D": 5, "O": 1}, "1 名選舉人（Margarette Leach）未依承諾投給 Dukakis，改投副總統候選人 Lloyd Bentsen。"),
    ("2000", "DC"): ({"D": 2}, "1 名選舉人（Barbara Lett-Simmons）棄權，抗議華府在國會沒有投票權。"),
    ("2004", "MN"): ({"D": 9, "O": 1}, "1 名選舉人投給 John Edwards（Kerry 的副手，選票上寫成 John Ewards），一般認為是誤投。"),
    ("2016", "HI"): ({"D": 3, "O": 1}, "1 名選舉人（David Mulinix）未依承諾投給 Clinton，改投 Bernie Sanders。"),
    ("2016", "TX"): ({"R": 36, "O": 2}, "2 名選舉人未依承諾投給 Trump：Christopher Suprun 改投 John Kasich，Bill Greene 改投 Ron Paul。"),
    ("2016", "WA"): ({"D": 8, "O": 4}, "4 名選舉人未依承諾投給 Clinton：3 票投給 Colin Powell，1 票投給 Faith Spotted Eagle。"),
}
# Electoral votes outside the two parties, by year (comp.pres.O); 2000 has an abstention instead.
OTHERS = {
    "1948": {"name": "Strom Thurmond", "ev": 39},
    "1956": {"name": "Walter B. Jones", "ev": 1},
    "1960": {"name": "Harry F. Byrd", "ev": 15},
    "1968": {"name": "George Wallace", "ev": 46},
    "1972": {"name": "John Hospers", "ev": 1},
    "1976": {"name": "Ronald Reagan", "ev": 1},
    "1988": {"name": "Lloyd Bentsen", "ev": 1},
    "2004": {"name": "John Edwards", "ev": 1},
    "2016": {"name": "Colin Powell 等 5 人", "ev": 7},
}
ABSTAIN = {"2000": 1}


def main() -> None:
    for path in sorted((ROOT / "history").glob("*.json")):
        year = path.stem
        doc = json.loads(path.read_text(encoding="utf-8"))
        pres = (doc.get("comp") or {}).get("pres")
        if not pres:
            continue
        for (y, st), (split, note) in ELECTORS.items():
            if y != year:
                continue
            rec = doc["races"]["pres-" + st]
            if sum(split.values()) + ABSTAIN.get(year, 0) * (st == "DC") != rec["ev"]:
                sys.exit(f"{year} {st}: {split} does not add up to {rec['ev']} electoral votes")
            if split == {rec["winner"]: rec["ev"]}:
                rec.pop("evSplit", None)
            else:
                rec["evSplit"] = split
            rec["note"] = note
        if year in OTHERS:
            pres["O"] = OTHERS[year]
        if year in ABSTAIN:
            pres["abstain"] = ABSTAIN[year]
        # The votes as cast must give the official count.
        cast = {"D": 0, "R": 0, "O": 0}
        for k, rec in doc["races"].items():
            if k.startswith("pres-"):
                for side, n in (rec.get("evSplit") or {rec["winner"]: rec["ev"]}).items():
                    cast[side] += n
        official = {"D": pres["D"]["ev"], "R": pres["R"]["ev"], "O": (pres.get("O") or {}).get("ev", 0)}
        if cast != official:
            sys.exit(f"{year}: electoral votes as cast {cast} != official {official}")
        path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
