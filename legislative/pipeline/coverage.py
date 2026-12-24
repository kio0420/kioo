"""檢查表決的涵蓋率：哪些院會沒有解析到任何記名表決，原因是什麼。

用法：python3 -I legislative/pipeline/coverage.py [--term 11] [--max-fetch 150]
結果寫到 legislative/pipeline/probe/coverage-{term}.json。只讀，不改任何資料檔。

對每一場沒有表決的院會：列出同一天的公報章節（類別代碼、section、案由、處理後文件），
並抓還沒處理過的文件，數裡面「表決結果名單」出現幾次，判斷是「那天真的沒有記名表決」
還是「表決在我們沒挑到的章節裡」。
"""

import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build import DEFAULT_OUT, write_json  # noqa: E402
from lyapi import ApiError, Client  # noqa: E402
from votes_build import is_plenary, txt_url  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", type=int, default=11)
    ap.add_argument("--max-fetch", type=int, default=150)
    a = ap.parse_args()
    term = a.term
    c = Client()
    idx_path = os.path.join(DEFAULT_OUT, "votes", f"index-{term}.json")
    with open(idx_path, encoding="utf-8") as f:
        idx = json.load(f)
    with_votes = set()
    for s in idx.get("sessions", []):
        with open(os.path.join(DEFAULT_OUT, "votes", f"{term}-{s}.json"), encoding="utf-8") as f:
            with_votes |= {v["meetId"] for v in json.load(f)["votes"] if v.get("meetId")}
    processed = set(idx.get("agendas", {}))

    meets, _ = c.list_all("/meets", {"屆": term, "會議種類": "院會"}, limit=100)
    report = {"term": term, "plenaryMeetings": len(meets), "withVotes": 0, "missing": []}
    fetched = 0
    for m in sorted(meets, key=lambda x: (x.get("會期") or 0, x.get("會次") or 0)):
        mid = m.get("會議代碼")
        if mid in with_votes:
            report["withVotes"] += 1
            continue
        entry = {"meetId": mid, "title": m.get("會議標題"), "dates": m.get("日期"),
                 "gazetteInfo": m.get("公報會議資訊"), "agendas": []}
        for date in m.get("日期") or []:
            try:
                ags, _ = c.list_all("/gazette_agendas", {"會議日期": date}, limit=100, max_pages=5)
            except ApiError as e:
                entry["error"] = str(e)
                continue
            for ag in ags:
                url = txt_url(ag)
                doc = re.search(r"/gazette_agenda_doc/([^/]+)/txt$", url or "")
                rec = {"agenda": ag.get("公報議程編號"), "code": ag.get("類別代碼"), "term": ag.get("屆"),
                       "section": ag.get("section"), "title": (ag.get("案由") or "")[:80],
                       "plenary": is_plenary(ag), "doc": doc.group(1) if doc else None,
                       "processed": bool(doc and doc.group(1) in processed)}
                if url and not rec["processed"] and fetched < a.max_fetch:
                    try:
                        status, _, body = c.get_raw(url, accept="text/plain")
                        fetched += 1
                        if status == 200:
                            text = body.decode("utf-8", "replace")
                            rec["voteHeaders"] = text.count("表決結果名單")
                            rec["recordedVote"] = text.count("記名表決")
                    except ApiError as e:
                        rec["error"] = str(e)
                entry["agendas"].append(rec)
        report["missing"].append(entry)
    found = [(e["meetId"], r["agenda"], r["code"], r.get("voteHeaders"))
             for e in report["missing"] for r in e["agendas"] if r.get("voteHeaders")]
    report["votesOutsideSelection"] = found
    # 已處理的文件裡，「表決結果名單」出現的次數比解析出的表決多：可能有格式沒認出來
    report["underParsed"] = sorted(
        [[doc, x.get("headers"), x.get("votes"), x.get("kind")] for doc, x in idx.get("agendas", {}).items()
         if x.get("headers") is not None and x["headers"] > x.get("votes", 0)],
        key=lambda r: r[1] - r[2], reverse=True)
    # 解析不出名單的文件：抓幾份，留下「表決結果名單」前後的原文，看是什麼格式
    samples = []
    for doc, headers, nvotes, kind in report["underParsed"][:8]:
        url = f"https://v2.ly.govapi.tw/gazette_agenda_doc/{doc}/txt"
        try:
            status, _, body = c.get_raw(url, accept="text/plain")
        except ApiError as e:
            samples.append({"doc": doc, "error": str(e)})
            continue
        text = body.decode("utf-8", "replace") if status == 200 else ""
        cuts = [m.start() for m in re.finditer("表決結果名單", text)][:2]
        samples.append({"doc": doc, "kind": kind, "status": status,
                        "contexts": [text[max(0, p - 300): p + 900] for p in cuts]})
    report["underParsedSamples"] = samples
    write_json(os.path.join(HERE, "probe", f"coverage-{term}.json"), report, compact=False)
    print(f"::notice::coverage: {report['withVotes']}/{len(meets)} plenary meetings have votes; "
          f"{len(report['missing'])} without; {len(found)} unselected documents mention vote lists; "
          f"{len(report['underParsed'])} documents have more list headers than parsed votes; fetched {fetched}")


if __name__ == "__main__":
    main()
