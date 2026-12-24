"""M1：抓第 N 屆委員名冊與議案，整理成前端用的靜態 JSON。

用法：python3 -I legislative/pipeline/build.py [--term 11] [--out public/legislative/data]

LYAPI 的欄位名稱還沒全部實測確認，所以每個欄位都列出幾個候選名稱（pick()）；
抓到的原始欄位清單寫進 meta.json 的 sourceFields，方便對照 NOTES.md 修正。
"""

import argparse
import datetime as dt
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cnnum import cn_to_int  # noqa: E402
from lyapi import ApiError, Client  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
DEFAULT_OUT = os.path.join(ROOT, "public", "legislative", "data")
OVERRIDES = os.path.join(ROOT, "legislative", "overrides")


def pick(d, *keys, default=None):
    for k in keys:
        if isinstance(d, dict) and d.get(k) not in (None, "", []):
            return d[k]
    return default


def as_list(v):
    if v is None:
        return []
    if isinstance(v, list):
        return v
    if isinstance(v, str):
        return [x for x in re.split(r"[;；,，、\s]+", v) if x]
    return [v]


def date_only(v):
    if not v:
        return None
    s = str(v)
    m = re.match(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", s)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.match(r"(\d{2,3})[-/.](\d{1,2})[-/.](\d{1,2})", s)  # 民國年
    if m:
        return f"{int(m.group(1)) + 1911}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return s


# ---- 委員 ----

DISTRICT = re.compile(r"^(?P<county>\S+?[市縣])第?(?P<no>[0-9０-９一二三四五六七八九十]+)?選(?:舉)?區$")


def seat_and_district(district):
    """選區名稱 → (席次類型, 縣市, 選區號碼, districtCode)。代碼對應九合一地圖的縣市名稱鍵。"""
    d = (district or "").strip()
    if not d:
        return None, None, None, None
    if "不分區" in d or "僑居" in d:
        return "不分區", None, None, None
    if "平地原住民" in d:
        return "平地原住民", None, None, None
    if "山地原住民" in d:
        return "山地原住民", None, None, None
    d = d.replace("台", "臺")
    m = DISTRICT.match(d)
    if not m:
        return "區域", None, None, None
    county = m.group("county")
    no = m.group("no")
    no = cn_to_int(no) if no else 1  # 只有一席的縣市（例：臺東縣選舉區）
    return "區域", county, no, f"{county}-{no:02d}"


def committees_of(raw):
    """委員會欄位常見格式：「第11屆第1會期：內政委員會」。回傳 [{session, name}]。"""
    out = []
    for item in as_list(pick(raw, "委員會", "committees")):
        s = item if isinstance(item, str) else json.dumps(item, ensure_ascii=False)
        m = re.search(r"第\s*(\d+)\s*屆第\s*(\d+)\s*會期[：:]\s*(.+)", s)
        if m:
            out.append({"session": int(m.group(2)), "name": m.group(3).strip()})
        else:
            out.append({"session": None, "name": s})
    return out


def normalize_legislator(raw, term):
    name = pick(raw, "委員姓名", "姓名", "name")
    pid = pick(raw, "歷屆立法委員編號", "personId")
    district = pick(raw, "選區名稱", "選區", "district")
    seat, county, no, code = seat_and_district(district)
    try:
        pid_int = int(pid) if pid is not None else None
    except (TypeError, ValueError):
        pid_int = None
    lid = f"L{term}-{pid_int:04d}" if pid_int is not None else f"L{term}-{name}"
    leave = pick(raw, "離職日期", "離職日")
    return {
        "id": lid,
        "personId": pid_int,
        "term": term,
        "name": name,
        "englishName": pick(raw, "委員英文姓名", "英文姓名"),
        "aliases": [],
        "gender": pick(raw, "性別"),
        "party": pick(raw, "黨籍", "party"),
        "caucus": pick(raw, "黨團", "caucus"),
        "seatType": seat,
        "district": district,
        "county": county,
        "districtNo": no,
        "districtCode": code,
        "startDate": date_only(pick(raw, "到職日", "到職日期")),
        "endDate": date_only(leave),
        "leaveReason": pick(raw, "離職原因"),
        "committees": committees_of(raw),
        "photo": pick(raw, "照片位址", "照片", "picUrl"),
    }


def load_aliases():
    """overrides/aliases.json：{"姓名": ["別名", ...]}，給表決解析對名字用。"""
    path = os.path.join(OVERRIDES, "aliases.json")
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        return {k: v for k, v in json.load(f).items() if not k.startswith("_")}


# ---- 議案 ----

def normalize_bill(raw):
    flow = []
    for st in as_list(pick(raw, "議案流程", "流程", "progress")):
        if not isinstance(st, dict):
            flow.append({"status": str(st)})
            continue
        dates = pick(st, "日期", "date")
        if isinstance(dates, list):
            dates = dates[0] if dates else None
        flow.append({
            "date": date_only(dates),
            "status": pick(st, "狀態", "status"),
            "session": pick(st, "會期"),
            "where": pick(st, "院會/委員會", "會議", "meet"),
            "meetId": pick(st, "會議代碼"),
        })
    proposer = pick(raw, "提案人", "提案委員", "提案單位/提案委員", "提案單位")
    return {
        "id": str(pick(raw, "議案編號", "billNo", default="")),
        "name": pick(raw, "議案名稱", "名稱", "title"),
        "term": pick(raw, "屆"),
        "session": pick(raw, "會期"),
        "type": pick(raw, "議案類別", "類別"),
        "source": pick(raw, "提案來源", "來源"),
        "proposer": proposer if isinstance(proposer, list) else as_list(proposer),
        "cosigners": as_list(pick(raw, "連署人", "連署委員")),
        "status": pick(raw, "議案狀態", "狀態", "status"),
        "lastDate": date_only(pick(raw, "最新進度日期", "最新進度", "日期")),
        "proposedDate": date_only(pick(raw, "提案日期", "first_time")),
        "lawIds": as_list(pick(raw, "法律編號", "lawIds")),
        "flow": flow,
    }


BUCKETS = 64


def bucket_of(bill_id):
    """議案編號的簡單字串雜湊，前端 assets/common.js 的 billBucket() 必須一樣。"""
    h = 0
    for ch in str(bill_id):
        h = (h * 31 + ord(ch)) % 1000003
    return h % BUCKETS


def short_name(name):
    """列表用的議案名稱：去掉外層引號和「，請審議案。」這類固定結尾。"""
    s = (name or "").strip()
    s = re.sub(r"[，,]?\s*請(?:審議|查照|公決|同意)[^，。]*[。]?$", "", s)
    if s.startswith("「") and s.endswith("」"):
        s = s[1:-1]
    return s


def write_json(path, data, compact=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        if compact:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, path)


def field_names(items):
    keys = {}
    for it in items:
        if isinstance(it, dict):
            for k in it:
                keys[k] = keys.get(k, 0) + 1
    return keys


BILL_FIELDS = ["議案編號", "議案名稱", "提案單位/提案委員", "議案狀態", "屆", "議案類別", "提案來源", "會議代碼",
               "會期", "法律編號", "最新進度日期", "提案日期", "提案人", "連署人", "議案流程"]


def _list_bills(c, params, max_pages, meta):
    """列表預設不含議案流程與連署人（M0 實測），用 output_fields 指定；不接受就退回預設欄位。"""
    try:
        return c.list_all("/bills", {**params, "output_fields": BILL_FIELDS}, limit=100, max_pages=max_pages)
    except ApiError as e:
        if e.status == 413:
            raise
        meta["warnings"].append(f"bills with output_fields failed: {e}")
        print(f"::warning::bills with output_fields failed: {e} {e.body[:200]}")
        return c.list_all("/bills", params, limit=100, max_pages=max_pages)


def fetch_bills_full(c, term, max_pages, meta):
    """LYAPI 只能翻到第 10,000 筆（再後面回 413「請縮小查詢範圍」，M0 實測），所以依會期分開抓。"""
    raw, per_session, empty = [], {}, 0
    for s in range(1, 13):
        items, m = _list_bills(c, {"屆": term, "會期": s}, max_pages, meta)
        per_session[s] = m.get("total")
        raw += items
        empty = empty + 1 if not items else 0
        if empty >= 2:
            break
    return raw, {"mode": "full", "perSession": per_session}


def fetch_bills_recent(c, term, cutoff, meta, max_pages=90):
    """每日增量：列表依最新進度日期由新到舊，抓到比 cutoff 舊就停。"""
    raw = []
    for page in range(1, max_pages + 1):
        data = c.get_json("/bills", {"屆": term, "output_fields": BILL_FIELDS, "page": page, "limit": 100})
        batch = data.get("bills") or []
        raw += batch
        dates = [date_only(r.get("最新進度日期")) for r in batch if r.get("最新進度日期")]
        if not batch or (dates and min(dates) < cutoff):
            break
    return raw, {"mode": "recent", "cutoff": cutoff, "fetched": len(raw)}


def load_bill_shards(out, term):
    bills = {}
    d = os.path.join(out, "bills")
    if os.path.isdir(d):
        for name in os.listdir(d):
            if name.startswith(f"{term}-") and name.endswith(".json"):
                with open(os.path.join(d, name), encoding="utf-8") as f:
                    for bill in json.load(f).get("bills", []):
                        bills[bill["id"]] = bill
    return bills



def write_districts(term, out, legs, meta):
    """overrides/districts-{term}.json（選區由哪些鄉鎮市區組成）複製到輸出，順便檢查和名冊對得上。"""
    path = os.path.join(OVERRIDES, f"districts-{term}.json")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        table = json.load(f)
    codes = set(table["districts"])
    seen = {lg["districtCode"] for lg in legs if lg.get("districtCode")}
    for code in sorted(seen - codes):
        meta["warnings"].append(f"district {code} not in districts-{term}.json")
    for code in sorted(codes - seen):
        meta["warnings"].append(f"district {code} has no legislator in the roster")
    write_json(os.path.join(out, f"districts-{term}.json"), table)

def build(term, out, max_bill_pages, full=False, offline=False):
    c = Client()
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    meta = {"generatedAt": now, "term": term, "source": "LYAPI v2 (ly.govapi.tw)", "warnings": [],
            "sourceFields": {}}

    if offline:  # 只用現有資料重新產生輸出檔（開發用，連不上 API 時）
        with open(os.path.join(out, "meta.json"), encoding="utf-8") as f:
            meta = json.load(f)
        meta["generatedAt"] = now
        raw_leg, leg_meta = [], meta["legislators"]["api"]
    else:
        raw_leg, leg_meta = c.list_all("/legislators", {"屆": term}, limit=100)
    if raw_leg:
        meta["sourceFields"]["legislators"] = field_names(raw_leg)
    legs = [normalize_legislator(r, term) for r in raw_leg]
    if offline:
        with open(os.path.join(out, f"legislators-{term}.json"), encoding="utf-8") as f:
            legs = json.load(f)["legislators"]
    aliases = load_aliases()
    for lg in legs:
        lg["aliases"] = aliases.get(lg["name"], [])
    legs.sort(key=lambda x: (x["seatType"] or "", x["county"] or "", x["districtNo"] or 0, x["name"] or ""))
    ids = [lg["id"] for lg in legs]
    if len(set(ids)) != len(ids):
        meta["warnings"].append("duplicate legislator ids")
    if not legs:
        raise SystemExit("no legislators returned; see probe report")
    write_json(os.path.join(out, f"legislators-{term}.json"),
               {"term": term, "legislators": legs}, compact=False)
    meta["legislators"] = {"count": len(legs), "api": leg_meta}
    write_districts(term, out, legs, meta)

    existing = {} if full else load_bill_shards(out, term)
    if offline:
        raw_bills, bill_meta = [], meta["bills"]["fetch"]
    elif existing:
        last = max((x.get("lastDate") or "") for x in existing.values())
        cutoff = (dt.date.fromisoformat(last[:10]) - dt.timedelta(days=7)).isoformat() if last else "0000"
        raw_bills, bill_meta = fetch_bills_recent(c, term, cutoff, meta)
    else:
        raw_bills, bill_meta = fetch_bills_full(c, term, max_bill_pages, meta)
    if raw_bills:
        meta["sourceFields"]["bills"] = field_names(raw_bills)
        flows = [st for r in raw_bills for st in (r.get("議案流程") or [])[:1] if isinstance(st, dict)]
        meta["sourceFields"]["billFlow"] = field_names(flows)
    merged = dict(existing)
    for r in raw_bills:
        nb = normalize_bill(r)
        if nb["id"]:
            merged[nb["id"]] = nb
    bills = list(merged.values())
    bills.sort(key=lambda b: (b["lastDate"] or "", b["id"]), reverse=True)
    # 列表頁用的精簡索引依會期拆檔；完整資料（歷程、連署人）依議案編號雜湊分成 BUCKETS 份，
    # 點開議案時只載入那一份（前端 bills.js 用同一個雜湊）
    by_session = {}
    for b in bills:
        by_session.setdefault(str(b["session"] or "x"), []).append(b)
    idx_dir = os.path.join(out, "bills-index")
    for s, lst in by_session.items():
        write_json(os.path.join(idx_dir, f"{term}-{s}.json"),
                   {"term": term, "session": s, "bills": [
                       {"i": x["id"], "n": short_name(x["name"]), "st": x["status"], "d": x["lastDate"],
                        "src": x["source"], "p": (x["proposer"] or [None])[0]} for x in lst]})
    # 首頁用：最近有進度的 20 件（bills 已依日期由新到舊排好）
    write_json(os.path.join(out, f"bills-recent-{term}.json"), {"term": term, "bills": [
        {"i": x["id"], "n": short_name(x["name"]), "st": x["status"], "d": x["lastDate"]} for x in bills[:20]]})
    buckets = {}
    for b in bills:
        buckets.setdefault(bucket_of(b["id"]), []).append({k: v for k, v in b.items() if k != "term"})
    detail_dir = os.path.join(out, "bills")
    for name in os.listdir(detail_dir) if os.path.isdir(detail_dir) else []:
        os.remove(os.path.join(detail_dir, name))  # 舊的分檔方式
    for k, lst in buckets.items():
        lst.sort(key=lambda x: x["id"])
        write_json(os.path.join(detail_dir, f"{term}-{k:02d}.json"), {"term": term, "bills": lst})
    # 委員頁用：每位委員擔任第一提案人與連署的議案數、最近 15 件提案
    proposals = {}
    for b in bills:
        for k, who in enumerate(b["proposer"] or []):
            p = proposals.setdefault(who, {"first": 0, "co": 0, "recent": []})
            if k == 0:
                p["first"] += 1
                p["recent"].append([b["id"], short_name(b["name"]), b["lastDate"]])
        for who in b["cosigners"] or []:
            proposals.setdefault(who, {"first": 0, "co": 0, "recent": []})["co"] += 1
    for p in proposals.values():
        p["recent"] = sorted(p["recent"], key=lambda r: r[2] or "", reverse=True)[:15]
    write_json(os.path.join(out, f"bills-by-person-{term}.json"), proposals)
    old_index = os.path.join(out, f"bills-{term}-index.json")
    if os.path.exists(old_index):
        os.remove(old_index)
    meta["bills"] = {"count": len(bills), "sessions": sorted(by_session), "fetch": bill_meta}
    write_json(os.path.join(out, "meta.json"), meta, compact=False)
    print(f"::notice::legislators {len(legs)}, bills {len(bills)} ({bill_meta}), requests {c.requests}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", type=int, default=11)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--max-bill-pages", type=int, default=100)
    ap.add_argument("--full", action="store_true", help="議案全部重抓（預設只抓最近有進度的）")
    ap.add_argument("--offline", action="store_true", help="不連網，只用現有資料重新產生輸出檔")
    a = ap.parse_args()
    try:
        build(a.term, a.out, a.max_bill_pages, a.full, a.offline)
    except Exception as e:  # noqa: BLE001 - 讓錯誤出現在 Actions 的註記裡
        print(f"::error::build failed: {e!r}")
        raise


if __name__ == "__main__":
    main()
