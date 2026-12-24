"""M7：歷屆（第 8–10 屆）委員與記名表決，以及跨屆比較用的彙整檔。

用法：
  python3 -I legislative/pipeline/history.py --terms 8 9 10            # 抓名冊、解析表決、算統計，再寫彙整檔
  python3 -I legislative/pipeline/history.py --terms 8 9 10 --if-missing  # 已有資料的屆次就跳過（每日排程用）
  python3 -I legislative/pipeline/history.py --summary-only               # 只用現有輸出重寫彙整檔

歷屆資料不會再變，所以每日排程只在檔案不存在時才抓；表決解析本身也會跳過已處理過的公報章節。
彙整檔 data/history.json：每一屆的摘要，以及每位委員（以立法院的「歷屆立法委員編號」為準）
在各屆的黨籍、選區、投票參與率、黨團一致率、跟黨團不同調的次數與投票座標。
"""

import argparse
import glob
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build import DEFAULT_OUT, load_aliases, normalize_legislator, write_json  # noqa: E402
from lyapi import Client  # noqa: E402
import compute  # noqa: E402

CURRENT = 11
EXTRA_PATH = os.path.join(HERE, "..", "overrides", "legislators-extra.json")


def load(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def fetch_legislators(term, out):
    raw, _ = Client().list_all("/legislators", {"屆": term}, limit=100)
    if not raw:
        raise SystemExit(f"no legislators for term {term}")
    aliases = load_aliases()
    legs = [normalize_legislator(r, term) for r in raw]
    have = {lg["name"] for lg in legs}
    extra = (load(EXTRA_PATH) or {}).get(str(term), [])
    for x in extra:
        if x["name"] in have:
            continue
        lg = normalize_legislator({"委員姓名": x["name"], "黨籍": x.get("party"), "黨團": x.get("caucus"),
                                   "選區名稱": x.get("district")}, term)
        lg["note"] = x.get("source")
        legs.append(lg)
    for lg in legs:
        lg["aliases"] = aliases.get(lg["name"], [])
        lg["photo"] = None  # 舊屆的照片網址常已失效，不顯示
        # 舊屆名冊的「無黨團」寫成「0無」之類，統一成沒有黨團
        if lg.get("caucus") and re.fullmatch(r"\d*\s*無(黨團)?", lg["caucus"]):
            lg["caucus"] = None
    legs.sort(key=lambda x: (x["seatType"] or "", x["county"] or "", x["districtNo"] or 0, x["name"] or ""))
    write_json(os.path.join(out, f"legislators-{term}.json"), {"term": term, "legislators": legs}, compact=False)
    print(f"::notice::term {term}: {len(legs)} legislators")


def has_term(term, out):
    return (os.path.exists(os.path.join(out, f"legislators-{term}.json"))
            and os.path.exists(os.path.join(out, "votes", f"index-{term}.json"))
            and os.path.exists(os.path.join(out, "stats", f"legislators-{term}.json")))


def run_term(term, out):
    fetch_legislators(term, out)
    subprocess.run([sys.executable, "-I", os.path.join(HERE, "votes_build.py"), "--term", str(term), "--out", out],
                   check=True)
    compute.compute(term, out)


def term_summary(term, out):
    legs = (load(os.path.join(out, f"legislators-{term}.json")) or {}).get("legislators", [])
    stats = load(os.path.join(out, "stats", f"legislators-{term}.json")) or {}
    comm = load(os.path.join(out, "stats", f"communities-{term}.json")) or {}
    idx = load(os.path.join(out, "votes", f"index-{term}.json")) or {}
    dates = []
    for s in idx.get("sessions", []):
        data = load(os.path.join(out, "votes", f"{term}-{s}.json")) or {}
        dates += [v["date"] for v in data.get("votes", []) if v.get("date")]
    caucus = {}
    for lg in legs:
        if not lg.get("endDate"):
            key = lg.get("caucus") or lg.get("party") or "無"
            caucus[key] = caucus.get(key, 0) + 1
    return {
        "term": term,
        "legislators": len(legs),
        "votes": stats.get("votes", 0),
        "contested": stats.get("contested", 0),
        "sessions": idx.get("sessions", []),
        "firstVote": min(dates) if dates else None,
        "lastVote": max(dates) if dates else None,
        "ari": comm.get("ari"),
        "caucusSeats": dict(sorted(caucus.items(), key=lambda kv: -kv[1])),
    }


def write_summary(out):
    terms = sorted(int(m.group(1)) for p in glob.glob(os.path.join(out, "legislators-*.json"))
                   if (m := re.search(r"legislators-(\d+)\.json$", p)))
    people = {}
    for term in terms:
        legs = (load(os.path.join(out, f"legislators-{term}.json")) or {}).get("legislators", [])
        stats = {s["id"]: s for s in (load(os.path.join(out, "stats", f"legislators-{term}.json")) or {}).get("legislators", [])}
        points = (load(os.path.join(out, "stats", f"ideal-points-{term}.json")) or {}).get("points", {})
        for lg in legs:
            key = str(lg["personId"]) if lg.get("personId") is not None else f"name:{lg['name']}"
            st = stats.get(lg["id"], {})
            p = people.setdefault(key, {"name": lg["name"], "terms": []})
            p["name"] = lg["name"]  # 以最新一屆的寫法為準
            p["terms"].append({
                "term": term, "id": lg["id"], "party": lg.get("party"), "caucus": lg.get("caucus"),
                "seatType": lg.get("seatType"), "district": lg.get("district"),
                "participation": st.get("participation"), "lineAgreement": st.get("lineAgreement"),
                "breaks": len(st.get("breaks", [])), "voted": st.get("voted"),
                "point": points.get(lg["id"]),
            })
    # 遞補或資料缺編號的委員只有姓名鍵：同名且只有一位有編號時合併
    by_name = {}
    for key, p in people.items():
        if not key.startswith("name:"):
            by_name.setdefault(p["name"], []).append(key)
    for key in [k for k in people if k.startswith("name:")]:
        match = by_name.get(people[key]["name"], [])
        if len(match) == 1:
            people[match[0]]["terms"] += people.pop(key)["terms"]
            people[match[0]]["terms"].sort(key=lambda x: x["term"])
    write_json(os.path.join(out, "history.json"), {
        "terms": [term_summary(t, out) for t in terms],
        "people": people,
    })
    multi = sum(1 for p in people.values() if len(p["terms"]) > 1)
    print(f"::notice::history: terms {terms}, {len(people)} people, {multi} in more than one term")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--terms", type=int, nargs="*", default=[8, 9, 10])
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--if-missing", action="store_true", help="已有輸出的屆次跳過")
    ap.add_argument("--summary-only", action="store_true")
    a = ap.parse_args()
    if not a.summary_only:
        for term in a.terms:
            if term == CURRENT:
                continue
            if a.if_missing and has_term(term, a.out):
                print(f"term {term}: already built, skipping")
                continue
            try:
                run_term(term, a.out)
            except Exception as e:  # noqa: BLE001 - 一屆失敗不影響其他屆與彙整檔
                print(f"::error::term {term} failed: {e!r}")
    write_summary(a.out)


if __name__ == "__main__":
    main()
