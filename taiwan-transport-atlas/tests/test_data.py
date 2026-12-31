"""data/ 內的正式資料必須全部通過驗證；範例用的虛構來源（S9xxx）不可混入。"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "etl"))
from validate import validate  # noqa: E402


def load(folder):
    items = []
    for path in sorted((ROOT / "data" / folder).glob("*.json")):
        items += json.loads(path.read_text(encoding="utf-8"))
    return items


def test_data_is_valid():
    segments, sources, dossiers = load("events"), load("sources"), load("dossiers")
    assert validate(segments, sources, dossiers) == []
    assert not [s["id"] for s in sources if s["id"].startswith("S9")]


def test_every_source_is_used():
    text = json.dumps([load("events"), load("dossiers")])
    assert [s["id"] for s in load("sources") if s["id"] not in text] == []


def test_same_document_has_one_source_id():
    urls = [s["url"] for s in load("sources") if s["url"]]
    assert sorted(urls) == sorted(set(urls))


def test_every_segment_has_a_dossier_and_every_dossier_is_used():
    published = re.findall(r"'\.\./data/events/([a-z-]+)\.json'", (ROOT / "web/data.ts").read_text(encoding="utf-8"))
    assert published
    for name in published:  # 還沒上線的線（M1）可以暫時沒有政策檔案
        assert all(s["dossier_id"] for s in json.loads((ROOT / f"data/events/{name}.json").read_text(encoding="utf-8"))), name
    used = {s["dossier_id"] for s in load("events")} - {None}
    assert used == {d["id"] for d in load("dossiers")}
