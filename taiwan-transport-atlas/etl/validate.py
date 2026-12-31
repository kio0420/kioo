"""資料驗證：JSON Schema 加上 schema 表達不了的規則（docs/DECISIONS.md）。

這裡不計算狀態；status() 是唯一的狀態來源，屬於 T06。
"""
import datetime
import json
import re
from collections import defaultdict
from pathlib import Path

from jsonschema import Draft202012Validator

SCHEMA_DIR = Path(__file__).resolve().parent.parent / "schema"
PRE_OPENING = {"planned", "approved", "construction_start", "cancelled"}
ENDINGS = {"suspended", "closed", "replaced"}
WORKS = {"electrified", "double_tracked", "underground", "rerouted"}
# D3：同年、日期不足以排序時的先後
RANK = ["planned", "approved", "construction_start", "opened", "rerouted", "electrified",
        "double_tracked", "underground", "suspended", "replaced", "closed", "cancelled"]
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")


def load_schema(kind):
    return json.loads((SCHEMA_DIR / f"{kind}.schema.json").read_text(encoding="utf-8"))


def schema_errors(kind, item):
    return [f"{item.get('id', '?')}: {'/'.join(map(str, e.path))}: {e.message}"
            for e in Draft202012Validator(load_schema(kind)).iter_errors(item)]


def ordered_events(events):
    """依 D3 排序有日期的事件；回傳 (events, errors)。"""
    years, errors, out = defaultdict(list), [], []
    for e in events:
        if e["date"]:
            years[int(e["date"][:4])].append(e)
    for year, group in sorted(years.items()):
        seqs = [e["seq"] for e in group if "seq" in e]
        all_day = all(e["precision"] == "day" for e in group)
        types = {e["type"] for e in group}
        if seqs:
            if len(seqs) != len(group) or len(set(seqs)) != len(seqs):
                errors.append(f"{year}: 同年事件的 seq 必須全部填寫且不重複")
            group = sorted(group, key=lambda e: e.get("seq", 0))
            days = [e["date"] for e in group if e["precision"] == "day"]
            if days != sorted(days):
                errors.append(f"{year}: seq 與日期順序矛盾")
        elif all_day and len({e["date"] for e in group}) == len(group):
            group = sorted(group, key=lambda e: e["date"])
        else:
            if "opened" in types and types & ENDINGS:
                errors.append(f"{year}: 同年有通車與停駛／廢止，日期不足以排序，必須填 seq")
            if len(types) != len(group):
                errors.append(f"{year}: 同年有重複的事件類型，必須填 seq")
            group = sorted(group, key=lambda e: RANK.index(e["type"]))
        out += group
    return out, errors


def _real_date(d):
    try:
        datetime.date.fromisoformat(d)
        return True
    except ValueError:
        return False


def segment_errors(seg):
    events, errors = ordered_events(seg["events"])
    opened_undated = any(e["type"] == "opened" and not e["date"] for e in seg["events"])
    state = None  # None → open → suspended / closed / replaced
    for e in events:
        t, y = e["type"], e["date"][:4]
        if t in PRE_OPENING and state:
            errors.append(f"{y} {t}: 通車後不可再有規劃或施工事件，請建新線段（D2）")
        elif t == "opened":
            if state in ("open", "closed", "replaced"):
                errors.append(f"{y} opened: 前一狀態是 {state}，不可再次通車")
            state = "open"
        elif t in WORKS | ENDINGS:
            if state is None and not opened_undated:
                errors.append(f"{y} {t}: 之前沒有 opened")
            elif state in ("closed", "replaced"):
                errors.append(f"{y} {t}: 線段已結束")
            if t in ENDINGS:
                state = t
    for e in seg["events"]:
        dated = [e, *e.get("claims", []), *e.get("related_dates", [])]
        errors += [f"{d['date']}: 不存在的日期" for d in dated
                   if d["precision"] == "day" and not _real_date(d["date"])]
        claims = e.get("claims")
        if not claims:
            continue
        if len({c["date"] for c in claims}) < 2:
            errors.append(f"{e['type']}: claims 的日期全部相同，不是矛盾")
        adopted = [c for c in claims if (c["date"], c["precision"]) == (e["date"], e["precision"])]
        if not adopted:
            errors.append(f"{e['type']}: 採用的日期不在 claims 裡")
        elif not set(e["source_ids"]) <= {s for c in adopted for s in c["source_ids"]}:
            errors.append(f"{e['type']}: source_ids 含有不支持採用日期的來源")
        if e["date"] and e["date"][:4] != max(c["date"][:4] for c in claims) and "date_basis" not in e:
            errors.append(f"{e['type']}: 未採用最晚的說法，必須寫 date_basis（D4）")
    if seg["mode"] == "road":
        errors += [f"{e['type']}: 公路不用這個類型（D21）" for e in seg["events"]
                   if e["type"] in ("electrified", "double_tracked", "underground")]
    return [f"{seg['id']}: {m}" for m in errors]


def _source_ids(node):
    if isinstance(node, dict):
        for k, v in node.items():
            yield from v if k == "source_ids" else _source_ids(v)
    elif isinstance(node, list):
        for v in node:
            yield from _source_ids(v)


def story_errors(story, segments, dossiers):
    """D23：故事只能用所列檔案與其路段已有的來源，數字也必須在引用同一來源的紀錄裡出現過。"""
    own = [d for d in dossiers if d["id"] in story["dossier_ids"]]
    records = [x for d in own for v in d.values() if isinstance(v, list) for x in v]
    for seg in segments:
        if seg["dossier_id"] in story["dossier_ids"]:
            records += [*seg["events"], *seg["names"]]
    errors = [f"檔案 {d} 不存在" for d in story["dossier_ids"] if d not in {x["id"] for x in own}]
    lines, seg_ids = {s["line_id"] for s in segments}, {s["id"] for s in segments}
    for step in story["steps"]:
        head = step["heading"]
        if ("line" in step and step["line"] not in lines) or ("seg" in step and step["seg"] not in seg_ids):
            errors.append(f"{head}: 路線或路段不存在")
        for p in step["paragraphs"]:
            allowed = ""
            for source in p["source_ids"]:
                found = [r for r in records if source in set(_source_ids(r))]
                if not found:
                    errors.append(f"{head}: 來源 {source} 不在故事的檔案裡")
                allowed += json.dumps(found, ensure_ascii=False)
            known = {n.replace(",", "").lstrip("0") for n in NUMBER.findall(allowed)}
            errors += [f"{head}: 數字 {n} 在引用的紀錄裡找不到" for n in NUMBER.findall(p["text"])
                       if n.replace(",", "").lstrip("0") not in known]
    return [f"{story['id']}: {m}" for m in errors]


def validate(segments, sources, dossiers=(), stories=()):
    """回傳錯誤訊息清單；空清單表示通過。"""
    errors = []
    for kind, items in (("segment", segments), ("source", sources), ("dossier", dossiers), ("story", stories)):
        for item in items:
            errors += schema_errors(kind, item)
        ids = [i.get("id") for i in items]
        errors += [f"{i}: id 重複" for i in {i for i in ids if ids.count(i) > 1}]
    if errors:
        return errors
    known = {s["id"] for s in sources}
    errors += [f"{i['id']}: 來源 {s} 不存在" for i in [*segments, *dossiers]
               for s in sorted(set(_source_ids(i)) - known)]
    dossier_ids = {d["id"] for d in dossiers}
    links = {"by": set(), "replaces": set()}
    seg_ids = {s["id"] for s in segments}
    for seg in segments:
        errors += segment_errors(seg)
        if seg["dossier_id"] and seg["dossier_id"] not in dossier_ids:
            errors.append(f"{seg['id']}: 檔案 {seg['dossier_id']} 不存在")
        for e in seg["events"]:
            for key in links:
                for other in e.get(key, []):
                    if other not in seg_ids:
                        errors.append(f"{seg['id']}: {key} 指向不存在的線段 {other}")
                    links[key].add((seg["id"], other) if key == "by" else (other, seg["id"]))
    errors += [f"{a} → {b}: 改線關係必須兩邊都寫（replaced.by 與 rerouted.replaces）"
               for a, b in sorted(links["by"] ^ links["replaces"])]
    errors += [e for story in stories for e in story_errors(story, segments, dossiers)]
    return errors
