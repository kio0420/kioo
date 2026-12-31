"""data/projects.json 必須和來源資料同步，而且擋得住錯誤的清單。"""
import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "etl"))
import build_projects as bp  # noqa: E402

ITEMS = json.loads((ROOT / "data" / "project-list.json").read_text(encoding="utf-8"))
DATA = [bp.load(f) for f in ("events", "dossiers", "sources")]


def errors_after(change):
    items = copy.deepcopy(ITEMS)
    change({i["id"]: i for i in items})
    return "\n".join(bp.build(items, *DATA)[1])


def test_published_file_is_current():
    text, errors = bp.render()
    assert errors == []
    assert text == bp.OUT.read_text(encoding="utf-8"), "請重跑 etl/build_projects.py"


def test_every_source_is_included():
    out = json.loads(bp.OUT.read_text(encoding="utf-8"))
    assert set(bp._source_ids(out["projects"])) == {s["id"] for s in out["sources"]}


def test_amounts():
    assert bp.amounts("核定1,055萬2,600圓；另需1,100多萬") == {10552600, 11000000}
    assert bp.amounts("4,417億6,872萬6,991元，占49.87%") == {441768726991}
    assert bp.amounts("官銀1,295,960兩，2015年") == {1295960}
    assert 1.5e8 not in bp.amounts("1951年5億元")


def test_pick_keeps_unknown_day():
    day, year = {"date": "2002-04-20", "precision": "day"}, {"date": "2002", "precision": "year"}
    assert bp.pick([day, year], last=True) is year
    assert bp.pick([day, {"date": "2001-01-01", "precision": "day"}], last=True) is day


def test_bad_items_are_rejected():
    assert "不在句子裡" in errors_after(lambda p: p["PJ-0043"]["budget"][0].update(amount=1))
    assert "檔案裡沒有這一句" in errors_after(lambda p: p["PJ-0043"]["budget"][0].update(text="總經費58.43億元"))
    assert "屬於 0 個興建工程" in errors_after(lambda p: p["PJ-0043"].update(segment_ids=[]))
    assert "晚於通車" in errors_after(lambda p: p["PJ-0055"]["stages"][0].update(date="2026", text="臺南段第一階段地下鐵路2026年10月17日通車；林森站與南臺南站預定2029年及2030年啟用，仍在施工。"))


def test_undated_segment_has_no_last_open():
    out = {p["id"]: p for p in json.loads(bp.OUT.read_text(encoding="utf-8"))["projects"]}
    assert out["PJ-0091"]["stages"] == []
    assert [s["stage"] for s in out["PJ-0052"]["stages"]] == ["approved", "first_open"]
