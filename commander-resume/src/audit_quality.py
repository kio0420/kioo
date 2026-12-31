"""T14 Quality Audit: names, links, Traditional Chinese typos, no-rank & no-AI checks."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SIMPLIFIED_LEAKS = [
    "数据",
    "质量",
    "对比",
    "权重",
    "胜率",
    "战役",
    "将领",
    "履历",
    "不确定",
    "回忆录",
    "战争罪",
]
AI_SDK_PATTERNS = [
    r"\bopenai\b",
    r"\banthropic\b",
    r"\bgoogle\.generativeai\b",
    r"\b@google/genai\b",
]
URL_RE = re.compile(r"^https?://[^\s<>\"']+$")


def check_no_rank_keys(obj, path="root", issues=None):
    if issues is None:
        issues = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k.lower() in {"rank", "ranking", "overall_rank"}:
                issues.append(f"Forbidden rank key at {path}.{k}")
            check_no_rank_keys(v, f"{path}.{k}", issues)
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            check_no_rank_keys(item, f"{path}[{i}]", issues)
    return issues


def main() -> int:
    issues: list[str] = []

    # 1. Bio JSONs & URL/source_id sanity
    bio_files = sorted((ROOT / "data" / "bios").glob("Q*.json"))
    if len(bio_files) != 30:
        issues.append(f"Expected 30 bio files, found {len(bio_files)}")

    seen_zh_names: dict[str, str] = {}
    for fp in bio_files:
        d = json.loads(fp.read_text(encoding="utf-8"))
        cid = d["commander_id"]
        zh = d["name_zh"]
        if zh in seen_zh_names:
            issues.append(f"Duplicate Chinese name {zh}: {seen_zh_names[zh]} and {cid}")
        seen_zh_names[zh] = cid

        if not isinstance(d.get("death_year"), int) or d["death_year"] > 2026:
            issues.append(f"{cid}: invalid or non-deceased death_year={d.get('death_year')}")

        sids = set()
        for s in d.get("sources", []):
            sids.add(s["source_id"])
            url = s.get("url", "")
            if not URL_RE.match(url):
                issues.append(f"{cid}: invalid URL in {s['source_id']}: {url!r}")

        wc = d.get("war_crimes_and_controversies", {})
        if not wc.get("summary"):
            issues.append(f"{cid}: empty war_crimes_and_controversies.summary")
        if wc.get("source_id") not in sids:
            issues.append(f"{cid}: invalid war_crimes source_id={wc.get('source_id')}")
        for it in wc.get("items", []):
            if it.get("source_id") not in sids:
                issues.append(f"{cid}: invalid item source_id={it.get('source_id')}")

    # 2. No rank keys in model & site JSON
    for jp in [
        ROOT / "data" / "model" / "commander_scores.json",
        ROOT / "data" / "site" / "commanders_bundle.json",
    ]:
        data = json.loads(jp.read_text(encoding="utf-8"))
        issues.extend(check_no_rank_keys(data, jp.name))

    # 3. Simplified Chinese typo leaks & TODOs in web/src and docs
    text_targets = list((ROOT / "web" / "src").rglob("*.*")) + list((ROOT / "docs").glob("*.md"))
    for fp in text_targets:
        if not fp.is_file():
            continue
        text = fp.read_text(encoding="utf-8")
        for bad in SIMPLIFIED_LEAKS:
            if bad in text:
                issues.append(f"Simplified-Chinese typo '{bad}' in {fp.relative_to(ROOT)}")
        if "TODO" in text or "FIXME" in text:
            issues.append(f"Unresolved TODO/FIXME in {fp.relative_to(ROOT)}")

    # 4. Zero AI/LLM SDK imports in src/ and web/src/
    code_targets = list((ROOT / "src").glob("*.py")) + list((ROOT / "web" / "src").rglob("*.*"))
    for fp in code_targets:
        if not fp.is_file() or fp.name == "audit_quality.py":
            continue
        text = fp.read_text(encoding="utf-8")
        for pat in AI_SDK_PATTERNS:
            if re.search(pat, text, flags=re.IGNORECASE):
                issues.append(f"Forbidden AI SDK reference ({pat}) in {fp.relative_to(ROOT)}")

    if issues:
        print(f"AUDIT FAILED ({len(issues)} issues):")
        for item in issues:
            print(f"  - {item}")
        return 1

    print(
        f"T14 AUDIT PASSED: 30 bios, {len(text_targets)} UI/doc files, "
        f"{len(code_targets)} code files checked — 0 issues."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
