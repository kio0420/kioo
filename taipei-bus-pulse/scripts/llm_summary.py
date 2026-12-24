"""Write the gamma analysis page's daily plain-language summary with a local language model.

    python3 scripts/llm_summary.py                      # LM Studio on this computer
    python3 scripts/llm_summary.py --base http://localhost:11434/v1 --model qwen3:14b  # Ollama

Runs on your own computer, next to a local model that serves an OpenAI-compatible API
(LM Studio: Developer > Start Server, http://localhost:1234/v1 by default). It

1. reads the newest analysis results (the published gamma site by default, or --analysis DIR),
2. picks a few key numbers with plain code (the model never computes anything),
3. asks the model to write them as 3-5 sentences in Traditional Chinese,
4. checks the answer: every number in it must be one of the given numbers, and it must not
   use simplified characters; one retry with the problems pointed out, else nothing is written,
5. writes web-gamma/analysis/summary.json, which the gamma analysis page shows at the top.

Commit and push that file to publish it (see README). GitHub Actions cannot run this: it has
no GPU and cannot reach your computer. Standard library only, and it runs on Python 3.8+
(many people's Anaconda is older than the project's 3.12), so it avoids newer syntax at
runtime.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any

SITE = "https://kio0420.github.io/kioo/taipei-bus-pulse-gamma/analysis/"
FILES = ("headway.json", "own-eta.json", "bunching.json", "trip-range.json")
OUT = Path(__file__).resolve().parents[1] / "web-gamma" / "analysis" / "summary.json"
SCHEMA_VERSION = 1
PERIOD = {"am": "早上", "noon": "中午", "pm": "傍晚"}
CITY = {"TPE": "臺北市", "NTPC": "新北市"}
MAX_BYTES = 20_000_000
# Characters that only appear in simplified Chinese (their traditional forms differ).
SIMPLIFIED = set("这们时车际预实现为后么过还说对间长应线会从页数据显发")
NUM_RE = re.compile(r"\d+(?:\.\d+)?")
THINK_RE = re.compile(r"<think>.*?</think>", re.S)

SYSTEM = (
    "你是臺北公車資料的說明員。只用使用者給的數字，寫給一般通勤族看的白話摘要。"
    "規則：用繁體中文（臺灣用語）；寫 3 到 5 句，不要條列、不要標題；"
    "數字照抄，不要自己計算、換算或四捨五入，也不要加任何沒給的數字；"
    "不要猜原因，不要給建議。"
)


def rows(d: dict[str, Any], key: str, cols_key: str | None = None) -> list[dict[str, Any]]:
    cols = d["columns"][cols_key or key] if isinstance(d.get("columns"), dict) else None
    if cols is None:
        raise ValueError(f"no columns for {key}")
    return [dict(zip(cols, r)) for r in d.get(key, [])]  # noqa: B905 - Python 3.8


def facts(data: dict[str, dict[str, Any]]) -> tuple[list[str], dict[str, Any]]:
    """The few numbers the summary may use, as plain sentences, and the data range."""
    hw = data["headway.json"]
    days = hw.get("days") or []
    if not days:
        raise ValueError("headway.json has no days")
    out = [
        f"資料期間：{days[0]} 到 {days[-1]}，共 {len(days)} 天，"
        "取樣時段是早上 07:00–09:30、中午 12:00–13:00、傍晚 17:00–19:30。"
    ]
    total = {r["period"]: r for r in rows(hw, "total")}
    a = total.get("all")
    if a:
        out.append(
            f"有公告班距的路線：實際平均 {a['actual_mean_min']} 分一班，公告平均 "
            f"{a['posted_min']} 分，實際是公告的 {a['ratio']} 倍；"
            f"只有 {a['close_pct']}% 的班距接近公告。"
        )
        out.append(
            f"什麼時候到站牌都算，平均要等 {a['wait_min']} 分；"
            f"如果公車照公告班距來，只要等 {a['posted_wait_min']} 分。"
        )
    periods = [r for p, r in total.items() if p in PERIOD]
    if periods:
        w = max(periods, key=lambda r: r["ratio"])
        out.append(f"班距最不準的時段是{PERIOD[w['period']]}，實際是公告的 {w['ratio']} 倍。")
    own = data.get("own-eta.json")
    if own:
        h5 = next((r for r in rows(own, "total") if r["h"] == 5), None)
        if h5:
            out.append(
                f"到站前 5 分鐘的預估：官方平均差 {round(h5['off_mae_s'])} 秒，"
                f"用歷史車速自己推算平均差 {round(h5['own_mae_s'])} 秒。"
            )
    bun = data.get("bunching.json")
    if bun and bun.get("by_tenth"):
        tenth = bun["by_tenth"]
        out.append(
            f"兩台公車一起來（串車）的比例：路線最前段 {tenth[0][2]}%，"
            f"到最後段增加到 {tenth[-1][2]}%。"
        )
    tr = data.get("trip-range.json")
    if tr:
        city = {r["city"]: r for r in rows(tr, "ride_city") if r["period"] == "all"}
        parts = [f"{CITY[c]} {city[c]['slow']} 倍" for c in ("TPE", "NTPC") if c in city]
        if parts:
            out.append(f"坐車時間最慢的一成班次，約是平常的：{'、'.join(parts)}。")
    return out, {"days": days, "generated_from": hw.get("generated_at")}


def allowed_numbers(lines: list[str]) -> set[str]:
    return set(NUM_RE.findall("\n".join(lines)))


def check(text: str, allowed: set[str]) -> list[str]:
    """Problems in the model's answer (empty when it can be used)."""
    problems = []
    bad = sorted({n for n in NUM_RE.findall(text) if n not in allowed})
    if bad:
        problems.append(f"這些數字不在資料裡：{'、'.join(bad)}")
    simp = sorted({c for c in text if c in SIMPLIFIED})
    if simp:
        problems.append(f"用了簡體字：{'、'.join(simp)}")
    n = len([s for s in re.split(r"[。！？]", text) if s.strip()])
    if not 2 <= n <= 6:
        problems.append(f"寫了 {n} 句，要 3 到 5 句")
    return problems


def clean(text: str) -> str:
    """Drop a reasoning model's <think> block and surrounding blank space."""
    return THINK_RE.sub("", text).strip()


if TYPE_CHECKING:
    from collections.abc import Callable

    Chat = Callable[[list[dict[str, str]]], str]


def write_summary(chat: Chat, lines: list[str]) -> tuple[str, int]:
    """Ask, check, retry once. Returns (text, tries); raises ValueError when both fail."""
    allowed = allowed_numbers(lines)
    messages = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": "資料：\n" + "\n".join(f"- {s}" for s in lines)},
    ]
    problems: list[str] = []
    for tries in (1, 2):
        text = clean(chat(messages))
        problems = check(text, allowed)
        if not problems:
            return text, tries
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": "請重寫：" + "；".join(problems) + "。其他規則不變。"},
        ]
    raise ValueError("；".join(problems))


def http_json(url: str, body: dict[str, Any] | None = None, timeout: float = 300) -> Any:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"} if data else {}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - user's URLs
        raw = resp.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError(f"{url}: too large")
    return json.loads(raw.decode("utf-8"))


def openai_chat(base: str, model: str, temperature: float, max_tokens: int = 2000) -> Chat:
    def chat(messages: list[dict[str, str]]) -> str:
        body = {"model": model, "messages": messages, "temperature": temperature,
                "max_tokens": max_tokens}  # fmt: skip
        res = http_json(f"{base}/chat/completions", body)
        return str(res["choices"][0]["message"]["content"] or "")

    return chat


def first_model(base: str) -> str:
    models = http_json(f"{base}/models", timeout=30).get("data") or []
    if not models:
        raise ValueError(f"{base}/models lists no model; load one first")
    return str(models[0]["id"])


def load(source: str) -> dict[str, dict[str, Any]]:
    data: dict[str, dict[str, Any]] = {}
    for name in FILES:
        try:
            if source.startswith("https://"):
                data[name] = http_json(source.rstrip("/") + "/" + name, timeout=60)
            else:
                data[name] = json.loads((Path(source) / name).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            if name == "headway.json":
                raise
            print(f"skip {name}: {e}", file=sys.stderr)
    return data


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--base", default="http://localhost:1234/v1", help="OpenAI-compatible API")
    p.add_argument("--model", default="", help="model id (default: the first one loaded)")
    p.add_argument("--analysis", default=SITE, help="folder or https URL of the result files")
    p.add_argument("--out", type=Path, default=OUT)
    p.add_argument("--temperature", type=float, default=0.3)
    # A thinking model spends tokens on <think> first; raise this if the answer comes back empty.
    p.add_argument("--max-tokens", type=int, default=2000)
    p.add_argument("--dry-run", action="store_true", help="only print the numbers")
    args = p.parse_args(argv)
    base = args.base.rstrip("/")

    lines, meta = facts(load(args.analysis))
    print("給模型的數字：\n" + "\n".join(f"- {s}" for s in lines))
    if args.dry_run:
        return 0
    model = args.model or first_model(base)
    print(f"\n模型：{model}（{base}）")
    try:
        text, tries = write_summary(
            openai_chat(base, model, args.temperature, args.max_tokens), lines
        )
    except ValueError as e:
        print(f"\n兩次都沒通過檢查，沒有寫檔：{e}", file=sys.stderr)
        return 1
    summary = {
        "version": SCHEMA_VERSION,
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),  # noqa: UP017
        "days": meta["days"],
        "results_generated_at": meta["generated_from"],
        "model": model,
        "tries": tries,
        "facts": lines,
        "text": text,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"\n摘要（第 {tries} 次通過檢查）：\n{text}\n\n寫入 {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
