"""data/ 內的正式資料必須全部通過驗證；範例用的虛構來源（S9xxx）不可混入。"""
import json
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
    assert validate(segments, sources, dossiers, load("stories")) == []
    assert not [s["id"] for s in sources if s["id"].startswith("S9")]


def test_story_rejects_foreign_source_and_unknown_number():
    segments, sources, dossiers, story = load("events"), load("sources"), load("dossiers"), load("stories")[0]
    story["steps"][0]["paragraphs"] = [{"text": "死亡987654人。", "source_ids": ["S0002"]}, {"text": "無數字。", "source_ids": ["S1001"]}]
    errors = validate(segments, sources, dossiers, [story])
    assert len(errors) == 2 and "987654" in errors[0] and "S1001" in errors[1]


def test_every_source_is_used():
    text = json.dumps([load("events"), load("dossiers")])
    assert [s["id"] for s in load("sources") if s["id"] not in text] == []


def test_same_document_has_one_source_id():
    urls = [s["url"] for s in load("sources") if s["url"]]
    assert sorted(urls) == sorted(set(urls))


def test_every_segment_has_a_dossier_and_every_dossier_is_used():
    used = {s["dossier_id"] for s in load("events")}
    assert None not in used
    assert used == {d["id"] for d in load("dossiers")}


def test_quote_matching_ignores_spacing_and_splits_on_ellipsis():
    from check_sources import norm, quotes

    assert quotes("第 1 頁：『台北－竹南…1935』、說明") == ["台北－竹南", "1935"]
    assert norm("台 北－竹南") == norm("臺北竹南")


def test_first_load_stays_small():
    """SPEC T19：首次載入 3 MB 以內。地圖程式庫約 1.4 MB，留給資料（未壓縮）的上限是 2 MB。"""
    data = Path(__file__).resolve().parent.parent / "data"
    files = [p for d in ("events", "sources", "dossiers", "stories") for p in (data / d).glob("*.json")]
    files += [p for d in ("traced", "ogdl", "osm") for p in (data / d).glob("*-*-*.geojson")]
    assert sum(p.stat().st_size for p in files) < 2_000_000
