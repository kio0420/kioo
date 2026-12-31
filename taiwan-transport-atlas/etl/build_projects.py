"""由人工維護的 data/project-list.json 產生 data/projects.json（docs/PROJECTS.md）。

日期與來源取自路段事件；經費、核定等文字必須是政策檔案的原句。
用法：python3 taiwan-transport-atlas/etl/build_projects.py
"""
import json
import re
from pathlib import Path

from validate import _source_ids, schema_errors

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "projects.json"
STAGES = ["planned", "approved", "construction_start", "first_open", "last_open"]
AMOUNT = re.compile(r"(?:([\d,.]+)[餘多幾]?億)?(?:([\d,.]+)[餘多幾]?萬)?(?:([\d,]+)[餘多幾]?(?=[圓元兩]))?")


def load(folder):
    return [x for p in sorted((ROOT / "data" / folder).glob("*.json")) for x in json.loads(p.read_text(encoding="utf-8"))]


def amounts(text):
    """句子裡所有的金額，換算成元（圓、兩）。"""
    out = set()
    for m in AMOUNT.finditer(text):
        if m[0]:
            out.add(round(sum(float(n.replace(",", "")) * k for n, k in zip(m.groups(), (1e8, 1e4, 1)) if n)))
    return out


def pick(events, last=False):
    """最早或最晚的一筆。同年有的只知道年份時採年份，不假裝知道是哪一天。"""
    year = (max if last else min)(e["date"][:4] for e in events)
    same = [e for e in events if e["date"][:4] == year]
    return next((e for e in same if e["precision"] != "day"), (max if last else min)(same, key=lambda e: e["date"]))


def stage(name, seg_id, event):
    return {"stage": name, "segment_id": seg_id, **{k: event[k] for k in ("date", "precision", "source_ids", "claims", "note") if k in event}}


def build_project(item, segments, sentences):
    """回傳 (工程, 錯誤)。"""
    errors, stages = [], []
    segs = [segments[i] for i in item["segment_ids"] if i in segments]
    errors += [f"路段 {i} 不存在" for i in item["segment_ids"] if i not in segments]
    owner = {}

    def collect(kind, first_only=False):
        found = []
        for s in segs:
            es = [e for e in s["events"] if e["type"] == kind]
            for e in es[:1] if first_only else es:
                owner[id(e)] = s["id"]
                found.append(e)
        return found

    if item["event"] == "opened":
        for kind in ("planned", "approved", "construction_start"):
            dated = [e for e in collect(kind) if e["date"]]
            if dated:
                e = pick(dated)
                stages.append(stage(kind, owner[id(e)], e))
    opened = collect(item["event"], first_only=True)
    if len(opened) != len(segs):
        errors.append(f"有路段沒有 {item['event']} 事件")
    dated = [e for e in opened if e["date"]]
    if dated:
        e = pick(dated)
        stages.append(stage("first_open", owner[id(e)], e))
        # 有路段查不到日期時，不能說哪一段最晚
        if len(dated) == len(opened):
            e = pick(dated, last=True)
            stages.append(stage("last_open", owner[id(e)], e))

    def quoted(entry):
        if entry["text"] not in sentences:
            errors.append(f"檔案裡沒有這一句：{entry['text']}")
        dossier, sources = sentences.get(entry["text"], (None, []))
        return {**entry, "dossier_id": dossier, "source_ids": sources}

    manual = [quoted(s) for s in item["stages"]]
    for s in manual:
        parts = [str(int(p)) for p in s["date"].split("-")]
        if any(p not in re.findall(r"\d+", s["text"]) for p in parts):
            errors.append(f"{s['date']} 不在句子裡：{s['text']}")
    budget = [quoted(b) for b in item["budget"]]
    errors += [f"金額 {b['amount']} 不在句子裡：{b['text']}" for b in budget if b["amount"] not in amounts(b["text"])]
    notes = [quoted(n) for n in item["notes"]]
    replaced = {s["stage"] for s in manual}
    stages = [s for s in stages if s["stage"] not in replaced] + manual
    stages.sort(key=lambda s: (STAGES.index(s["stage"]), s["date"]))
    opens = [s["date"][:4] for s in stages if s["stage"] == "first_open"]
    errors += [f"{s['stage']} {s['date']} 晚於通車" for s in stages if opens and STAGES.index(s["stage"]) < 3 and s["date"][:4] > opens[0]]
    dossiers = {s["dossier_id"] for s in segs} | {x["dossier_id"] for x in [*manual, *budget, *notes]}
    return {
        **{k: item[k] for k in ("id", "name", "mode", "part_of", "from", "to", "event")},
        "dossier_ids": sorted(d for d in dossiers if d),
        "segment_ids": item["segment_ids"],
        "stages": stages, "budget": budget, "notes": notes,
    }, [f"{item['id']}: {m}" for m in errors]


def build(items, segments, dossiers, sources):
    """回傳 (projects.json 的內容, 錯誤清單)。"""
    seg = {s["id"]: s for s in segments}
    sentences = {x["text"]: (d["id"], x["source_ids"]) for d in dossiers for v in d.values() if isinstance(v, list) for x in v}
    projects, errors = [], []
    ids = [i["id"] for i in items]
    errors += [f"{i}: id 重複" for i in sorted({i for i in ids if ids.count(i) > 1})]
    for item in items:
        if item["part_of"] and item["part_of"] not in ids:
            errors.append(f"{item['id']}: 上層工程 {item['part_of']} 不存在")
        project, bad = build_project(item, seg, sentences)
        projects.append(project)
        errors += bad
    # 每條路段只能屬於一個興建工程，才不會重複或漏掉
    built = [s for p in projects if p["event"] == "opened" for s in p["segment_ids"]]
    errors += [f"{s}: 屬於 {built.count(s)} 個興建工程" for s in sorted(seg) if built.count(s) != 1]
    used = set(_source_ids(projects))
    out = {"checked": "2026-12-31", "projects": projects, "sources": [s for s in sources if s["id"] in used]}
    return out, errors + schema_errors("projects", out)


def render():
    items = json.loads((ROOT / "data" / "project-list.json").read_text(encoding="utf-8"))
    out, errors = build(items, load("events"), load("dossiers"), sorted(load("sources"), key=lambda s: s["id"]))
    return json.dumps(out, ensure_ascii=False, indent=1) + "\n", errors


if __name__ == "__main__":
    text, problems = render()
    if problems:
        raise SystemExit("\n".join(problems))
    OUT.write_text(text, encoding="utf-8")
