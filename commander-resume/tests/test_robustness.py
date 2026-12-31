import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROBUSTNESS_PATH = ROOT / "data" / "model" / "robustness.json"


def test_robustness_output_complete():
    assert ROBUSTNESS_PATH.exists(), "robustness.json must exist"
    data = json.loads(ROBUSTNESS_PATH.read_text(encoding="utf-8"))
    expected_specs = {
        "baseline_full",
        "simple_force_ratio",
        "exclude_crit_2",
        "include_sub_battles",
        "conservative_k_8",
    }
    assert set(data["specs"].keys()) == expected_specs
    assert data["summary"]["curated_commanders_tested"] == 30
    assert data["summary"]["comparable_pairs_tested"] > 50
    # Must honestly report flips when they exist
    assert isinstance(data["sign_flips"], list)
    assert isinstance(data["pair_flips"], list)
    assert len(data["sign_flips"]) >= 1
    assert len(data["pair_flips"]) >= 1
