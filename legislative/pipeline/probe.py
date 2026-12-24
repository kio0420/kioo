"""M0 資料探勘：實測 LYAPI v2 與官方開放資料平台的端點、欄位與分頁方式。

在 GitHub Actions 上跑（開發用的雲端環境連不上這兩個網站）。結果寫到
legislative/pipeline/probe/report.json，再由人整理成 pipeline/NOTES.md。

用法：python3 -I legislative/pipeline/probe.py [--out DIR]
"""

import argparse
import datetime as dt
import json
import os
import re
import sys
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lyapi import BASE, Client, guess_list_key  # noqa: E402

SAMPLE_STR = 160


def shorten(v, depth=0):
    """縮短樣本：字串截斷、list 只留前 2 筆，避免報告太大。"""
    if isinstance(v, str):
        return v if len(v) <= SAMPLE_STR else v[:SAMPLE_STR] + f"…(+{len(v) - SAMPLE_STR})"
    if isinstance(v, list):
        out = [shorten(x, depth + 1) for x in v[:2]]
        if len(v) > 2:
            out.append(f"…(+{len(v) - 2} items)")
        return out
    if isinstance(v, dict):
        if depth > 4:
            return "{…}"
        return {k: shorten(x, depth + 1) for k, x in v.items()}
    return v


def field_types(items):
    """所有樣本項目出現過的欄位與型別。"""
    seen = {}
    for it in items:
        if not isinstance(it, dict):
            continue
        for k, v in it.items():
            seen.setdefault(k, set()).add(type(v).__name__)
    return {k: sorted(v) for k, v in seen.items()}


class Probe:
    def __init__(self, client):
        self.c = client
        self.results = []
        self.saved = {}

    def hit(self, label, path, params=None, accept="application/json", keep_text=0, save_as=None):
        url = path if path.startswith("http") else self.c.url(path, params)
        rec = {"label": label, "url": url}
        try:
            status, headers, body = self.c.get_raw(url, accept=accept)
        except Exception as e:  # noqa: BLE001 - 探勘要把所有錯誤記下來
            rec.update(error=repr(e))
            self.results.append(rec)
            print(f"::warning::probe {label}: {e!r}")
            return None
        rec.update(status=status, contentType=headers.get("Content-Type") or headers.get("content-type"),
                   bytes=len(body))
        data = None
        text = body.decode("utf-8", "replace")
        if save_as and status == 200:
            self.saved[save_as] = text
        try:
            data = json.loads(text)
        except ValueError:
            rec["textStart"] = text[: keep_text or 400]
        if isinstance(data, dict):
            rec["topKeys"] = list(data.keys())
            meta = {k: data[k] for k in ("total", "total_page", "page", "limit", "filter", "sort", "field",
                                         "id_fields", "supported_filter_fields", "output_fields") if k in data}
            rec["meta"] = meta
            lk = guess_list_key(data)
            if lk:
                items = data[lk]
                rec["listKey"] = lk
                rec["count"] = len(items)
                rec["fields"] = field_types(items)
                rec["sample"] = shorten(items[:2])
            else:
                rec["sample"] = shorten(data)
        elif isinstance(data, list):
            rec["count"] = len(data)
            rec["fields"] = field_types(data)
            rec["sample"] = shorten(data[:2])
        self.results.append(rec)
        print(f"probe {label}: {status} {rec.get('listKey', '')} {rec.get('count', '')}")
        return data if data is not None else text


def first(items, *keys):
    for it in items or []:
        for k in keys:
            if isinstance(it, dict) and it.get(k):
                return it[k]
    return None


def find_urls(obj):
    out = []
    if isinstance(obj, str):
        if obj.startswith("http"):
            out.append(obj)
    elif isinstance(obj, list):
        for x in obj:
            out += find_urls(x)
    elif isinstance(obj, dict):
        for x in obj.values():
            out += find_urls(x)
    return out


def run(out_dir):
    c = Client()
    p = Probe(c)

    # --- 文件與根目錄 ---
    for label, path in [("root", BASE + "/"), 
                        ("swagger.json", BASE + "/swagger.json"), ("api-docs", BASE + "/api-docs"),
                        ("html-docs", "https://ly.govapi.tw/")]:
        p.hit(label, path, accept="*/*")
    p.hit("swagger.yaml", BASE + "/swagger.yaml", accept="*/*", save_as="swagger.yaml")

    # --- 委員 ---
    leg = p.hit("legislators term 11", "/legislators", {"屆": 11, "limit": 5})
    p.hit("legislators term 11 page 2", "/legislators", {"屆": 11, "limit": 5, "page": 2})
    p.hit("legislators limit 200", "/legislators", {"屆": 11, "limit": 200})
    items = leg.get(guess_list_key(leg), []) if isinstance(leg, dict) else []
    name = first(items, "委員姓名", "姓名", "name")
    pid = first(items, "歷屆立法委員編號")
    if name:
        for tmpl in ("/legislator/11/{n}", "/legislators/11/{n}"):
            p.hit(f"one legislator {tmpl}", tmpl.format(n=name))
        for sub in ("propose_bills", "cosign_bills", "meets", "interpellations"):
            for tmpl in ("/legislator/11/{n}/" + sub, "/legislators/11/{n}/" + sub):
                p.hit(f"legislator {sub} {tmpl}", tmpl.format(n=name), {"limit": 3})
    if pid:
        p.hit("legislators by personId", "/legislators", {"歷屆立法委員編號": pid})

    # --- 議案 ---
    bills = p.hit("bills term 11", "/bills", {"屆": 11, "limit": 5})
    p.hit("bills term 11 session 1", "/bills", {"屆": 11, "會期": 1, "limit": 3})
    bitems = bills.get(guess_list_key(bills), []) if isinstance(bills, dict) else []
    bid = first(bitems, "議案編號", "billNo")
    if bid:
        for tmpl in ("/bill/{i}", "/bills/{i}"):
            p.hit(f"one bill {tmpl}", tmpl.format(i=bid))
        p.hit("bill related_bills", f"/bills/{bid}/related_bills")
        p.hit("bill meets", f"/bills/{bid}/meets")

    # --- 會議 ---
    meets = p.hit("meets term 11", "/meets", {"屆": 11, "limit": 5})
    p.hit("meets 院會", "/meets", {"屆": 11, "會議種類": "院會", "limit": 3})
    mitems = meets.get(guess_list_key(meets), []) if isinstance(meets, dict) else []
    mid = first(mitems, "會議代碼", "meet_id")
    if mid:
        for tmpl in ("/meet/{i}", "/meets/{i}"):
            p.hit(f"one meet {tmpl}", tmpl.format(i=mid))

    # --- 公報與章節：找一份院會紀錄，確認處理後文字有沒有「表決結果名單」 ---
    gaz = p.hit("gazettes", "/gazettes", {"limit": 5})
    gitems = gaz.get(guess_list_key(gaz), []) if isinstance(gaz, dict) else []
    gid = first(gitems, "公報編號")
    if gid:
        for tmpl in ("/gazette/{i}", "/gazettes/{i}"):
            p.hit(f"one gazette {tmpl}", tmpl.format(i=gid))
        for tmpl in ("/gazette/{i}/agendas", "/gazettes/{i}/agendas"):
            p.hit(f"gazette agendas {tmpl}", tmpl.format(i=gid))
    ag = p.hit("gazette_agendas term 11", "/gazette_agendas", {"屆": 11, "limit": 30})
    if not (isinstance(ag, dict) and ag.get(guess_list_key(ag))):
        ag = p.hit("gazette_agendas any", "/gazette_agendas", {"limit": 20})
    aitems = ag.get(guess_list_key(ag), []) if isinstance(ag, dict) else []
    aid = first(aitems, "公報議程編號", "章節編號", "gazette_agenda_id")
    if aid:
        for tmpl in ("/gazette_agenda/{i}", "/gazette_agendas/{i}"):
            p.hit(f"one gazette_agenda {tmpl}", tmpl.format(i=aid))
    found_vote = None
    tried = 0
    for it in aitems:
        if tried >= 12 or found_vote:
            break
        title = json.dumps(it, ensure_ascii=False)
        if "院會" not in title and "紀錄" not in title:
            continue
        for u in find_urls(it):
            if not re.search(r"\.(txt|html?)($|\?)", u) and "txt" not in u:
                continue
            tried += 1
            text = p.hit(f"agenda text {it.get('公報議程編號', '')}", u, accept="*/*", keep_text=300)
            if isinstance(text, str) and "表決結果名單" in text:
                i = text.index("表決結果名單")
                found_vote = {"url": u, "excerpt": text[max(0, i - 600): i + 1200]}
                break
    p.results.append({"label": "vote text search", "tried": tried, "found": found_vote})

    # --- 其他 ---
    for label, path, params in [("laws", "/laws", {"limit": 3}), ("interpellations", "/interpellations", {"屆": 11, "limit": 3}),
                                ("ivods", "/ivods", {"limit": 3}), ("committees", "/committees", {"limit": 3})]:
        p.hit(label, path, params)

    # --- 官方開放資料平台（猜幾個常見網址，記下狀態） ---
    for label, url in [
        ("data.ly.gov.tw home", "https://data.ly.gov.tw/"),
        ("data.ly.gov.tw dataset 9 page", "https://data.ly.gov.tw/getds.action?id=9"),
        ("data.ly.gov.tw dataset 9 json", "https://data.ly.gov.tw/odw/openDatasetJson.action?id=9&selectTerm=11&page=1"),
        ("data.ly.gov.tw dataset 16 json", "https://data.ly.gov.tw/odw/openDatasetJson.action?id=16&selectTerm=11&page=1"),
        ("data.ly.gov.tw dataset 9 csv", "https://data.ly.gov.tw/odw/usageFile.action?id=9&type=CSV&fname=9_11CSV-1.csv"),
    ]:
        p.hit(label, url, accept="*/*")

    report = {"generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
              "base": BASE, "requests": c.requests, "results": p.results}
    os.makedirs(out_dir, exist_ok=True)
    for name, text in p.saved.items():
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
            f.write(text)
    path = os.path.join(out_dir, "report.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    ok = sum(1 for r in p.results if r.get("status") == 200)
    print(f"::notice::probe: {ok}/{len(p.results)} requests returned 200; vote text found: {bool(found_vote)}")
    return report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "probe"))
    args = ap.parse_args()
    run(args.out)


if __name__ == "__main__":
    main()
