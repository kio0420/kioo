"""M2：從第 N 屆公報的院會紀錄解析所有記名表決。

用法：python3 -I legislative/pipeline/votes_build.py [--term 11] [--full]

1. 列出該屆所有公報章節（/gazette_agendas），挑出院會紀錄
2. 只處理還沒處理過的章節（解析器版本變了或給 --full 就全部重做）
3. 抓章節的處理後文字（gazette_agenda_doc/.../txt），用委員名冊切名單
4. 套用 overrides/votes.json 的人工修正
5. 依會期寫 public/legislative/data/votes/{term}-{session}.json；
   需人工檢查的寫到 legislative/review/queue-{term}.json

投票以一個字串存（規格書 §4.4）：第 k 個字元是名冊第 k 位委員的票。
  Y 贊成　N 反對　A 棄權　- 在任但不在名單上（未投或不在場，不臆測）　. 當時不在任
"""

import argparse
import collections
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build import DEFAULT_OUT, OVERRIDES, ROOT, write_json  # noqa: E402
from lyapi import ApiError, Client  # noqa: E402
from names import Roster  # noqa: E402
from votes import meeting_id, parse_votes  # noqa: E402

PARSER_VERSION = 10  # 10：公報只寫族名拼音（Kolas Yotaka）時對回名冊； 9：名冊裡全形句點分隔的原住民族名（廖國棟Sufin．Siluko）也去拼音、略過上一屆的表決； 8：名單後的「討論事項」等段落標題不當名字； 7：議事錄的記名投票（覆議、同意權、彈劾）； 6：也解析議事錄、記錄每份文件的名單數； 5：西元年的表決時間； 2：以處理後文件為單位；3：沒寫人數的類別、漏了類別標題的名單；4：預算案類型
REVIEW_DIR = os.path.join(ROOT, "legislative", "review")
PROBE_DIR = os.path.join(HERE, "probe")


def is_plenary(agenda):
    """院會紀錄的章節。M0 實測（probe/agenda-sections-11.json）：類別代碼 1 是院會（1,103 個章節，
    section 多半是空的或「院會紀錄」），3 是委員會，8 是黨團協商，5 是議事錄。"""
    return agenda.get("類別代碼") == 1 or (agenda.get("section") or "") == "院會紀錄"


def is_minutes(agenda):
    """議事錄（類別代碼 5）。涵蓋率檢查（probe/coverage-11.json）發現約 18 場院會的院會紀錄沒有表決名單，
    名單只出現在議事錄裡，所以議事錄也要解析；同一次表決在兩邊都有時保留院會紀錄的版本。"""
    return agenda.get("類別代碼") == 5 or (agenda.get("section") or "") == "議事錄"


def doc_kind(agenda):
    return "院會紀錄" if is_plenary(agenda) else "議事錄"


def txt_url(agenda):
    for doc in agenda.get("處理後公報網址") or []:
        if isinstance(doc, dict) and doc.get("type") == "txt" and str(doc.get("url", "")).startswith("https://"):
            return doc["url"]
    return None


def in_office(leg, date):
    if not date:
        return True
    if leg.get("startDate") and date < leg["startDate"]:
        return False
    if leg.get("endDate") and date > leg["endDate"]:
        return False
    return True


def load_json(path, default):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", type=int, default=11)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--full", action="store_true", help="重新處理所有章節")
    ap.add_argument("--max-docs", type=int, default=2000)
    a = ap.parse_args()
    term = a.term
    c = Client()

    legs = load_json(os.path.join(a.out, f"legislators-{term}.json"), None)
    if not legs:
        raise SystemExit("legislators file missing; run build.py first")
    legs = legs["legislators"]
    order = [lg["id"] for lg in legs]
    pos = {lid: k for k, lid in enumerate(order)}
    roster = Roster((lg["id"], [lg["name"]] + (lg.get("aliases") or [])) for lg in legs)

    agendas, _ = c.list_all("/gazette_agendas", {"屆": term}, limit=100)
    # 院會日期 → 會議代碼：議事錄的記名投票沒有「會議名稱」行，用日期對回是哪一次院會
    meet_by_date = {}
    try:
        meets, _ = c.list_all("/meets", {"屆": term, "會議種類": "院會"}, limit=100)
        for mt in meets:
            for d in mt.get("日期") or []:
                meet_by_date.setdefault(d, mt.get("會議代碼"))
    except ApiError as e:
        print(f"::warning::meets list failed: {e}")
    sections = collections.Counter((ag.get("類別代碼"), ag.get("section")) for ag in agendas)
    write_json(os.path.join(PROBE_DIR, f"agenda-sections-{term}.json"),
               [{"類別代碼": k[0], "section": k[1], "count": v} for k, v in sections.most_common()], compact=False)
    plenary = [ag for ag in agendas if is_plenary(ag)] + [ag for ag in agendas if is_minutes(ag) and not is_plenary(ag)]
    print(f"agendas {len(agendas)}, plenary {len(plenary)}")

    vote_dir = os.path.join(a.out, "votes")
    index_path = os.path.join(vote_dir, f"index-{term}.json")
    index = load_json(index_path, {"parserVersion": PARSER_VERSION, "agendas": {}})
    full = a.full or index.get("parserVersion") != PARSER_VERSION
    if full:
        index = {"parserVersion": PARSER_VERSION, "agendas": {}}
        for name in os.listdir(vote_dir) if os.path.isdir(vote_dir) else []:
            if re.match(rf"^{term}-\w+\.json$", name):
                os.remove(os.path.join(vote_dir, name))

    # 現有的表決（依會期），重做的章節會被取代
    sessions = {}
    if not full:
        for name in os.listdir(vote_dir) if os.path.isdir(vote_dir) else []:
            m = re.match(rf"^{term}-(\w+)\.json$", name)
            if m:
                sessions[m.group(1)] = load_json(os.path.join(vote_dir, name), {}).get("votes", [])

    overrides = {k: v for k, v in load_json(os.path.join(OVERRIDES, "votes.json"), {}).items() if not k.startswith("_")}
    # 章節和處理後文件的編號不一定一一對應（M0 實測差一號，也有兩個章節指向同一份），
    # 所以以文件為單位處理，避免同一次表決算兩次。
    docs = {}
    for ag in plenary:
        url = txt_url(ag)
        m = re.search(r"/gazette_agenda_doc/([^/]+)/txt$", url or "")
        if m:
            docs.setdefault(m.group(1), (url, ag))
    todo = [(doc, url, ag) for doc, (url, ag) in sorted(docs.items(), reverse=True)
            if doc not in index["agendas"]][: a.max_docs]
    done_ids = set()
    new_votes = []
    other_term = 0
    for doc, url, ag in todo:
        aid = doc
        try:
            status, _, body = c.get_raw(url, accept="text/plain")
        except ApiError as e:
            print(f"::warning::{aid}: {e}")
            continue
        if status != 200:
            print(f"::warning::{aid}: HTTP {status}")
            continue
        text = body.decode("utf-8", "replace")
        date = (ag.get("會議日期") or [None])[0]
        parsed = parse_votes(text, roster)
        for v in parsed:
            vid = f"{aid}_{v['seq']:02d}"
            vdate = (v["time"] or "")[:10] or date
            codes = ["." if not in_office(lg, vdate) else "-" for lg in legs]
            for lid, code in v["ballots"].items():
                codes[pos[lid]] = code
            ov = overrides.get(vid, {})
            for lid, code in (ov.get("ballots") or {}).items():
                if lid in pos and code in "YNA-.":
                    codes[pos[lid]] = code
            mid = meeting_id(v["meeting"]) or meet_by_date.get(vdate)
            session = mid.split("-")[2] if mid else str(ag.get("會期") or "x")
            if session == "x" and not vdate:
                # 不屬於這一屆任何一次院會、也沒有日期：多半是上一屆最後的院會，刊在這一屆第一期公報
                other_term += 1
                continue
            new_votes.append((session, {
                "voteId": vid,
                "term": term,
                "session": int(session) if session.isdigit() else None,
                "meetId": mid,
                "date": vdate,
                "time": v["time"],
                "motion": v["motion"],
                "motionType": ov.get("motionType", v["motionType"]),
                "result": ov.get("result") or v["result"],
                "tally": v["tally"],
                "b": "".join(codes),
                "source": {"gazette": str(ag.get("公報編號")), "agenda": aid, "section": ag.get("公報議程編號"),
                           "kind": doc_kind(ag),
                           "line": v["line"],
                           "page": ag.get("公報網網址")},
                "parseQuality": "ok" if ov.get("ballots") else v["parseQuality"],
                "issues": v["issues"],
                "override": ov.get("note"),
                # 需人工檢查時留一小段原文，方便對照（只寫進 review 佇列，不發布）
                "snippet": None if v["parseQuality"] == "ok" else text[v["offset"]: v["offset"] + 300],
            }))
        index["agendas"][aid] = {"votes": len(parsed), "date": date, "kind": doc_kind(ag),
                                 "headers": text.count("表決結果名單")}
        done_ids.add(aid)
        print(f"{aid}: {len(parsed)} votes")

    for s in list(sessions):
        sessions[s] = [v for v in sessions[s] if v["source"]["agenda"] not in done_ids]
    for s, v in new_votes:
        sessions.setdefault(s, []).append(v)
    for s in [k for k, v in sessions.items() if not v]:  # 沒有表決的會期不留空檔案
        del sessions[s]
        stale = os.path.join(vote_dir, f"{term}-{s}.json")
        if os.path.exists(stale):
            os.remove(stale)
    if other_term:
        print(f"::notice::term {term}: skipped {other_term} votes with no session and no date (likely the previous term)")

    # 同一次表決可能同時出現在院會紀錄和議事錄：以（會議、表決時間到秒）或（日期、每位委員的票）判斷，
    # 保留院會紀錄的版本
    dropped = 0
    for s in sessions:
        keep, seen = [], set()
        ordered = sorted(sessions[s], key=lambda x: 0 if x["source"].get("kind", "院會紀錄") == "院會紀錄" else 1)
        for vote in ordered:
            record = vote["source"].get("kind", "院會紀錄") == "院會紀錄"
            # 院會紀錄的表決有時間，用時間去重；議事錄的只在「同一天、每位委員的票完全一樣」的院會紀錄表決
            # 已經存在時才算重複（同一天連續幾次同樣投法的表決很常見，院會紀錄之間不能用票來去重）
            tkey = ("t", vote.get("meetId"), vote.get("time")) if vote.get("meetId") and vote.get("time") else None
            bkey = ("b", vote.get("date"), vote["b"])
            mkey = ("m", vote.get("date"), vote["b"], vote.get("motion"))
            if (tkey and tkey in seen) or (not record and (bkey in seen or mkey in seen)):
                dropped += 1
                continue
            if tkey:
                seen.add(tkey)
            seen.add(bkey if record else mkey)
            keep.append(vote)
        sessions[s] = keep
    print(f"duplicates dropped (same meeting and second in both documents): {dropped}")

    review = []
    for s, votes in sessions.items():
        votes.sort(key=lambda v: (v["time"] or v["date"] or "", v["voteId"]))
        public = [{k: x for k, x in v.items() if k != "snippet"} for v in votes]
        write_json(os.path.join(vote_dir, f"{term}-{s}.json"),
                   {"term": term, "session": s, "roster": order, "votes": public})
        review += [{"voteId": v["voteId"], "parseQuality": v["parseQuality"], "issues": v["issues"],
                    "snippet": v.get("snippet"), "page": v["source"]["page"]}
                   for v in votes if v["parseQuality"] != "ok"]
    index["sessions"] = sorted(sessions, key=lambda x: (len(x), x))
    index["counts"] = {s: len(v) for s, v in sessions.items()}
    write_json(index_path, index, compact=False)
    write_json(os.path.join(REVIEW_DIR, f"queue-{term}.json"), review, compact=False)
    total = sum(len(v) for v in sessions.values())
    ok = total - len(review)
    print(f"::notice::votes {total} ({ok} ok, {len(review)} need review) from {len(index['agendas'])} plenary documents; "
          f"{len(todo)} fetched this run, {c.requests} requests")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print(f"::error::votes build failed: {e!r}")
        raise
