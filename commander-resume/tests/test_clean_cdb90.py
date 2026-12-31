"""Tests for CDB90 data cleaning and commander disambiguation (T04)."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.clean_cdb90 import DEFAULT_OUT_DIR, DEFAULT_RAW_DIR, run_cleaning


RAW_DATA_AVAILABLE = (DEFAULT_RAW_DIR / "version.csv").exists()


@pytest.fixture(scope="module")
def processed_outputs() -> dict[str, Path]:
    """Ensure processed artifacts exist (re-running ETL if raw data is downloaded)."""
    if RAW_DATA_AVAILABLE:
        run_cleaning(DEFAULT_RAW_DIR, DEFAULT_OUT_DIR)
    outputs = {
        "battles": DEFAULT_OUT_DIR / "battles_clean.csv",
        "commanders_map": DEFAULT_OUT_DIR / "commanders_map.csv",
        "commander_battles": DEFAULT_OUT_DIR / "commander_battles.csv",
        "cleaning_log": DEFAULT_OUT_DIR / "cleaning_log.json",
    }
    for path in outputs.values():
        assert path.exists(), (
            f"Missing {path}. Run ./scripts/download_data.sh && python src/clean_cdb90.py first."
        )
    return outputs


def test_battles_clean_counts_and_eligibility(processed_outputs: dict[str, Path]) -> None:
    df = pd.read_csv(processed_outputs["battles"])

    assert len(df) == 660
    assert int(df["is_top_level"].sum()) == 624
    assert int((~df["is_top_level"]).sum()) == 36

    expected_eligible = (
        df["is_top_level"]
        & df["attacker_score"].notna()
        & (df["attacker_str"] > 0)
        & (df["defender_str"] > 0)
    )
    assert df["model_eligible"].equals(expected_eligible)
    assert int(df["model_eligible"].sum()) == 621

    # Check required columns exist.
    required_cols = {
        "isqno",
        "name",
        "war",
        "year",
        "century",
        "is_top_level",
        "parent",
        "wina_raw",
        "attacker_score",
        "crit",
        "attacker_str",
        "defender_str",
        "force_ratio",
        "log_force_ratio",
        "post1",
        "fortsa",
        "has_fortification",
        "terra1",
        "terra2",
        "wx1",
        "wx2",
        "theater_region",
        "is_western_theater",
        "model_eligible",
    }
    assert required_cols.issubset(set(df.columns))

    # Western vs non-Western theater counts match DATA_AUDIT.md.
    assert int(df["is_western_theater"].sum()) == 484
    assert int((~df["is_western_theater"]).sum()) == 176


def test_representative_battles_match_rules(processed_outputs: dict[str, Path]) -> None:
    battles = pd.read_csv(processed_outputs["battles"]).set_index("isqno")
    cb = pd.read_csv(processed_outputs["commander_battles"])

    # 1. 387 EL ALAMEIN II: attacker win 1.0, force_ratio ~ 2.10, single CO weight 1.0
    b387 = battles.loc[387]
    assert b387["name"] == "EL ALAMEIN II"
    assert b387["attacker_score"] == pytest.approx(1.0)
    assert b387["force_ratio"] == pytest.approx(2.10, abs=0.01)
    assert b387["post1"] == "FD"
    assert bool(b387["has_fortification"]) is True
    assert bool(b387["model_eligible"]) is True

    cb387_att = cb[(cb["isqno"] == 387) & (cb["role"] == "attacker")]
    assert len(cb387_att) == 1
    assert cb387_att.iloc[0]["commander_id"] == "Q152025"
    assert cb387_att.iloc[0]["side_score"] == pytest.approx(1.0)
    assert cb387_att.iloc[0]["co_commander_count"] == 1
    assert cb387_att.iloc[0]["battle_weight"] == pytest.approx(1.0)
    assert bool(cb387_att.iloc[0]["is_joint_command"]) is False

    cb387_def = cb[(cb["isqno"] == 387) & (cb["role"] == "defender")]
    assert len(cb387_def) == 1
    assert cb387_def.iloc[0]["commander_id"] == "Q14060"
    assert cb387_def.iloc[0]["side_score"] == pytest.approx(0.0)
    assert cb387_def.iloc[0]["battle_weight"] == pytest.approx(1.0)

    # 2. 119 AUERSTADT: defender DAVOUT wins 1.0, defender force ratio ~ 0.425
    b119 = battles.loc[119]
    assert b119["name"] == "AUERSTADT"
    assert b119["wina_raw"] == -1
    assert b119["attacker_score"] == pytest.approx(0.0)
    assert bool(b119["has_fortification"]) is False

    cb119_def = cb[(cb["isqno"] == 119) & (cb["role"] == "defender")]
    assert len(cb119_def) == 1
    assert cb119_def.iloc[0]["commander_id"] == "Q158778"
    assert "Davout" in cb119_def.iloc[0]["commander_name"]
    assert cb119_def.iloc[0]["side_score"] == pytest.approx(1.0)
    assert cb119_def.iloc[0]["side_force_ratio"] == pytest.approx(0.425, abs=0.001)
    assert cb119_def.iloc[0]["battle_weight"] == pytest.approx(1.0)

    # 3. 120 EYLAU: wina_raw=0, both sides side_score=0.5, crit=2
    b120 = battles.loc[120]
    assert b120["name"] == "EYLAU"
    assert b120["wina_raw"] == 0
    assert b120["attacker_score"] == pytest.approx(0.5)
    assert b120["crit"] == 2

    cb120 = cb[cb["isqno"] == 120]
    assert len(cb120) == 2
    assert (cb120["side_score"] == 0.5).all()

    # 4. 50 BLENHEIM: attacker 2 COs (weight 0.5 each), defender 3 COs (weight 1/3 each)
    b50 = battles.loc[50]
    assert b50["name"] == "BLENHEIM"

    cb50_att = cb[(cb["isqno"] == 50) & (cb["role"] == "attacker")]
    assert len(cb50_att) == 2
    assert (cb50_att["co_commander_count"] == 2).all()
    assert (cb50_att["is_joint_command"]).all()
    assert cb50_att["battle_weight"].tolist() == pytest.approx([0.5, 0.5])
    assert set(cb50_att["commander_id"]) == {"Q153803", "Q152428"}

    cb50_def = cb[(cb["isqno"] == 50) & (cb["role"] == "defender")]
    assert len(cb50_def) == 3
    assert (cb50_def["co_commander_count"] == 3).all()
    assert (cb50_def["is_joint_command"]).all()
    assert cb50_def["battle_weight"].tolist() == pytest.approx([1.0 / 3.0] * 3)
    assert set(cb50_def["commander_id"]) == {"Q112932", "Q614104", "Q57628"}

    # 5. 657 ARDENNES: model_eligible=False
    b657 = battles.loc[657]
    assert b657["name"] == "ARDENNES"
    assert bool(b657["is_top_level"]) is True
    assert bool(b657["model_eligible"]) is False
    assert pd.isna(b657["attacker_str"])
    assert pd.isna(b657["defender_str"])
    assert len(cb[cb["isqno"] == 657]) == 0


def test_commanders_disambiguation_and_weights(processed_outputs: dict[str, Path]) -> None:
    cmap = pd.read_csv(processed_outputs["commanders_map"])
    cb = pd.read_csv(processed_outputs["commander_battles"])

    assert len(cb) == 1263
    assert len(cmap) == 634
    assert int(cmap["is_linked"].sum()) == 553
    assert int((~cmap["is_linked"]).sum()) == 81

    # Linked commanders have non-null Wikidata link_uri; unlinked have null link_uri.
    linked_rows = cmap[cmap["is_linked"]]
    unlinked_rows = cmap[~cmap["is_linked"]]
    assert linked_rows["link_uri"].str.startswith("https://www.wikidata.org/wiki/Q").all()
    assert unlinked_rows["link_uri"].isna().all()
    assert unlinked_rows["commander_id"].str.startswith("unlinked_").all()

    # Weights per side always sum to 1.0.
    side_weight_sums = cb.groupby(["isqno", "role"])["battle_weight"].sum()
    assert len(side_weight_sums) == 1225
    assert side_weight_sums.tolist() == pytest.approx([1.0] * len(side_weight_sums))

    # Known historical mislink cases in commanders.uri are properly resolved by commander_links.csv:
    # Battle 84 defender (attacker=0) is George Washington (Q23), NOT William Howe.
    cb84_def = cb[(cb["isqno"] == 84) & (cb["role"] == "defender")]
    assert cb84_def.iloc[0]["commander_id"] == "Q23"

    # Battle 10 attackers (attacker=1): Saxe-Weimar (Q61118) & Horn (Q550657) are distinct, non-swapped.
    cb10_att = cb[(cb["isqno"] == 10) & (cb["role"] == "attacker")]
    assert set(cb10_att["commander_id"]) == {"Q61118", "Q550657"}


def test_does_not_read_or_depend_on_commanders_uri(
    processed_outputs: dict[str, Path], tmp_path: Path
) -> None:
    """Verify outputs are completely invariant to removing or poisoning commanders.uri."""
    import ast

    src_text = (Path(__file__).resolve().parent.parent / "src" / "clean_cdb90.py").read_text(
        encoding="utf-8"
    )
    tree = ast.parse(src_text)
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute):
            assert node.attr != "uri"
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            assert node.value != "uri"

    if not RAW_DATA_AVAILABLE:
        return

    # Behavioral proof: copy raw relational directory, drop/poison commanders.uri, and compare outputs.
    raw_copy = tmp_path / "raw"
    shutil.copytree(DEFAULT_RAW_DIR, raw_copy)
    cmd_df = pd.read_csv(raw_copy / "commanders.csv", dtype=str, keep_default_na=False)
    cmd_df = cmd_df.drop(columns=["uri"])
    cmd_df.to_csv(raw_copy / "commanders.csv", index=False)

    out_copy = tmp_path / "processed"
    run_cleaning(raw_copy, out_copy)

    for fname in (
        "battles_clean.csv",
        "commanders_map.csv",
        "commander_battles.csv",
    ):
        assert (out_copy / fname).read_text(encoding="utf-8") == (
            DEFAULT_OUT_DIR / fname
        ).read_text(encoding="utf-8")

    log_copy = json.loads((out_copy / "cleaning_log.json").read_text(encoding="utf-8"))
    log_orig = json.loads((DEFAULT_OUT_DIR / "cleaning_log.json").read_text(encoding="utf-8"))
    log_copy["source_dataset"]["raw_dir"] = log_orig["source_dataset"]["raw_dir"]
    assert log_copy == log_orig


def test_deterministic_outputs_and_cleaning_log(
    processed_outputs: dict[str, Path], tmp_path: Path
) -> None:
    if RAW_DATA_AVAILABLE:
        out_rerun = tmp_path / "rerun"
        run_cleaning(DEFAULT_RAW_DIR, out_rerun)

        for fname in (
            "battles_clean.csv",
            "commanders_map.csv",
            "commander_battles.csv",
            "cleaning_log.json",
        ):
            assert (out_rerun / fname).read_text(encoding="utf-8") == (
                DEFAULT_OUT_DIR / fname
            ).read_text(encoding="utf-8")

    log = json.loads(processed_outputs["cleaning_log"].read_text(encoding="utf-8"))
    assert log["battle_audit"]["total_battles"] == 660
    assert log["battle_audit"]["top_level_battles"] == 624
    assert log["battle_audit"]["model_eligible_battles"] == 621
    assert log["commander_disambiguation"]["linked_rows"] == 1158
    assert log["commander_disambiguation"]["unlinked_rows"] == 105
    assert log["joint_command_stats"]["joint_command_sides"] == 36
    assert log["joint_command_stats"]["battles_with_any_joint_command"] == 31
    assert log["forbidden_columns_audit"]["commanders_uri_used"] is False
