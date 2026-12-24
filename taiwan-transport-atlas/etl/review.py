"""T05 目視檢查工具。只用標準函式庫。

build <leaflet dist 資料夾> <輸出.html>：產生單一檔案的檢視網頁
apply <修正.json>：把網頁匯出的座標寫回 data/traced/，並印出備註
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TEMPLATE = Path(__file__).resolve().parent / "review.html"


def segments():
    for path in sorted((DATA / "events").glob("*.json"), key=lambda p: ["trunk-north", "trunk-south", "coast"].index(p.stem)):
        for s in json.loads(path.read_text(encoding="utf-8")):
            line = json.loads((DATA / s["geometry_ref"]).read_text(encoding="utf-8"))["features"][0]
            yield {
                "id": s["id"], "grade": s["geometry_grade"], "basis": s["geometry_basis"],
                "coords": line["geometry"]["coordinates"],
                "layer": (line["properties"].get("maps") or [{"layer": "JM50K_1924_new"}])[0]["layer"],
            }


def build(leaflet, out):
    leaflet = Path(leaflet)
    page = TEMPLATE.read_text(encoding="utf-8")
    data = json.dumps(list(segments()), ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    for mark, text in (
        ("/*LEAFLET_CSS*/", (leaflet / "leaflet.css").read_text(encoding="utf-8")),
        ("/*LEAFLET_JS*/", (leaflet / "leaflet.js").read_text(encoding="utf-8")),
        ("/*DATA*/[]", data),
    ):
        assert page.count(mark) == 1, mark
        page = page.replace(mark, text)
    Path(out).write_text(page, encoding="utf-8")


def apply(path):
    fix = json.loads(Path(path).read_text(encoding="utf-8"))
    known = {s["id"]: s for s in segments()}
    for seg, coords in fix["segments"].items():
        if known[seg]["grade"] == "A":
            raise SystemExit(f"{seg}: 官方圖資不可手動修改")
        if len(coords) < 2 or not all(118 < x < 123 and 21 < y < 26.5 for x, y in coords):
            raise SystemExit(f"{seg}: 座標不合理")
        file = DATA / "traced" / f"{seg}.geojson"
        fc = json.loads(file.read_text(encoding="utf-8"))
        fc["features"][0]["geometry"]["coordinates"] = [[round(x, 5), round(y, 5)] for x, y in coords]
        file.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print("已更新", seg)
    for seg, note in fix.get("notes", {}).items():
        print(f"{known[seg]['id']}：{note.get('ok', '')} {note.get('text', '')}".strip())


if __name__ == "__main__":
    {"build": build, "apply": apply}[sys.argv[1]](*sys.argv[2:])
