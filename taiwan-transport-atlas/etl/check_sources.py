"""檢查來源：網址是否連得上、locator 內『』的逐字引文是否真的在原文裡（T12）。

用法：python3 -I etl/check_sources.py 快取資料夾 [來源編號開頭 ...]
例：python3 -I etl/check_sources.py /tmp/cache S06 S07

比對前去掉空白與標點，並以「…」切成數段分別比對。PDF 需要系統有 pdftotext。
找不到引文不一定是錯的（動態網頁、掃描檔），要由人打開原文確認。
"""
import html
import json
import re
import subprocess
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOURCES = Path(__file__).resolve().parent.parent / "data/sources"


def norm(text):
    text = unicodedata.normalize("NFKC", text).lower().replace("台", "臺").replace("啓", "啟").replace("讃", "讚")
    return "".join(c for c in text if unicodedata.category(c)[0] in "LN")


def quotes(locator):
    return [part for q in re.findall(r"『([^』]+)』", locator) for part in re.split(r"…+|\.{3,}", q) if len(norm(part)) >= 2]


def text_of(path):
    data = path.read_bytes()
    if data[:5] == b"%PDF-":
        return subprocess.run(["pdftotext", "-raw", str(path), "-"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace")
    for enc in ("utf-8", "big5hkscs", "utf-8-replace"):
        try:
            raw = data.decode("utf-8", "replace") if enc == "utf-8-replace" else data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    raw = re.sub(r"(?is)<(script|style)\b.*?</\1>", lambda m: m[0] if "json" in m[0][:80] else " ", raw)
    raw = re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m[1], 16)), raw)
    return html.unescape(html.unescape(re.sub(r"<[^>]+>", "", raw)))


def check(source, cache):
    """回傳 (狀態碼, 找到的引文數, 找不到的引文)。"""
    path = cache / source["id"]
    status = "快取"
    if not path.exists():
        r = subprocess.run(["curl", "-sSL", "-m", "40", "--retry", "1", "-A", "Mozilla/5.0", "-o", str(path), "-w", "%{http_code}",
                            source["url"]], capture_output=True, text=True)
        status = r.stdout or "000"
        if status != "200":
            path.unlink(missing_ok=True)
            return status, 0, quotes(source["locator"])
    page = norm(text_of(path))
    found = [q for q in quotes(source["locator"]) if norm(q) in page]
    return status, len(found), [q for q in quotes(source["locator"]) if q not in found]


def main(cache, prefixes):
    cache.mkdir(parents=True, exist_ok=True)
    items = [s for p in sorted(SOURCES.glob("*.json")) for s in json.loads(p.read_text(encoding="utf-8"))
             if s["url"] and (not prefixes or s["id"].startswith(tuple(prefixes)))]
    with ThreadPoolExecutor(8) as pool:
        for s, (status, found, missing) in zip(items, pool.map(lambda s: check(s, cache), items)):
            print(f"{s['id']} {status} 相符 {found}、找不到 {len(missing)}" + "".join(f"\n    『{q}』" for q in missing))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), sys.argv[2:])
