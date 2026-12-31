import copy
import json
import sys
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "etl"))
from validate import load_schema, validate  # noqa: E402

DATA = json.loads((ROOT / "tests/fixtures/status_cases.json").read_text(encoding="utf-8"))
CASES = {c["name"]: c for c in DATA["cases"]}


def check(name, change=lambda segs: None):
    segs = copy.deepcopy(CASES[name]["segments"])
    change(segs)
    return validate(segs, DATA["sources"])


@pytest.mark.parametrize("kind", ["segment", "source", "dossier"])
def test_schema_is_valid(kind):
    Draft202012Validator.check_schema(load_schema(kind))


@pytest.mark.parametrize("name", CASES)
def test_example_passes(name):
    assert check(name) == []
    ids = {s["id"] for s in CASES[name]["segments"]}
    assert {x["segment"] for x in CASES[name]["expected"]} == ids


BAD = {
    "有日期卻沒有來源": ("改線", lambda s: s[0]["events"][0].update(source_ids=[])),
    "精度與日期格式不符": ("改線", lambda s: s[0]["events"][0].update(precision="day")),
    "沒列出的事件類型": ("改線", lambda s: s[0]["events"][0].update(type="resumed")),
    "來源不存在": ("改線", lambda s: s[0]["events"][0].update(source_ids=["S0404"])),
    "改線只寫一邊": ("改線", lambda s: s[1]["events"].pop(2)),
    "replaced 沒寫 by": ("改線", lambda s: s[0]["events"][2].pop("by")),
    "A 級幾何不是官方圖資": ("改線", lambda s: s[0].update(
        geometry_ref="traced/x.geojson", geometry_grade="A", geometry_basis="x")),
    "通車後又施工": ("停駛後復駛", lambda s: s[0]["events"][2].update(type="construction_start")),
    "沒停駛就再通車": ("停駛後復駛", lambda s: s[0]["events"].pop(1)),
    "廢止後再通車": ("停駛後復駛", lambda s: s[0]["events"][1].update(type="closed")),
    "不存在的日期": ("停駛後復駛", lambda s: s[0]["events"][1].update(date="1920-02-30")),
    "同年停駛復駛沒有 seq": ("同年多事件", lambda s: [e.pop("seq", 0) for e in s[0]["events"]]),
    "同年 seq 沒填齊": ("同年多事件", lambda s: s[0]["events"][5].pop("seq")),
    "採用日期不在說法裡": ("來源日期矛盾", lambda s: s[0]["events"][1].update(date="1895")),
    "採用較早說法卻沒寫理由": ("來源日期矛盾", lambda s: s[0]["events"][1].update(
        date="1893", source_ids=["S9001"])),
    "公路電氣化": ("停駛後復駛", lambda s: s[0].update(mode="road", gauge_mm=None)),
}


@pytest.mark.parametrize("name", BAD)
def test_bad_data_is_rejected(name):
    case, change = BAD[name]
    assert check(case, change)


def test_earlier_claim_is_allowed_with_reason():
    assert check("來源日期矛盾", lambda s: s[0]["events"][1].update(
        date="1893", source_ids=["S9001"], date_basis="當年原始檔案")) == []


def test_dossier_motives_need_attribution():
    line = {"text": "（虛構）", "source_ids": ["S9001"]}
    d = dict(id="D901", title="（虛構）", decision=[line], official_reasons=[line],
             other_motives=[{**line, "attributed_to": "某研究者"}], opposition=[], costs=[], aftermath=[])
    assert validate([], DATA["sources"], [d]) == []
    assert validate([], DATA["sources"], [{**d, "other_motives": [line]}])
