"""Tests for T05 Fractional Logit expected-score models and EB shrinkage."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.train_model import (
    DEFAULT_FIGURES_DIR,
    DEFAULT_MODEL_DIR,
    DEFAULT_PROCESSED_DIR,
    FORBIDDEN_POSTHOC_COLUMNS,
    FULL_FEATURES,
    SIMPLE_FEATURES,
    run_training,
)


@pytest.fixture(scope="module")
def model_outputs() -> dict[str, Path]:
    """Ensure model outputs exist by running training if needed."""
    return run_training(DEFAULT_PROCESSED_DIR, DEFAULT_MODEL_DIR, DEFAULT_FIGURES_DIR)


def test_output_artifacts_exist(model_outputs: dict[str, Path]) -> None:
    baseline_path = model_outputs["baseline_model"]
    scores_path = model_outputs["commander_scores"]
    fig_path = model_outputs["calibration_figure"]

    assert baseline_path.exists() and baseline_path.stat().st_size > 1000
    assert scores_path.exists() and scores_path.stat().st_size > 1000
    assert fig_path.exists() and fig_path.stat().st_size > 10_000
    # Verify PNG magic bytes.
    assert fig_path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_probabilities_in_open_unit_interval_and_sum_to_one(
    model_outputs: dict[str, Path],
) -> None:
    baseline = json.loads(model_outputs["baseline_model"].read_text(encoding="utf-8"))

    assert baseline["metadata"]["n_battles"] == 621
    preds = baseline["battle_predictions"]
    assert len(preds) == 621

    for row in preds:
        for key in ("p_hat_simple", "p_hat_full"):
            p_att = float(row[key])
            p_def = 1.0 - p_att
            assert 0.0 < p_att < 1.0
            assert 0.0 < p_def < 1.0
            assert p_att + p_def == pytest.approx(1.0, abs=1e-12)

    for model_name in ("simple", "full"):
        summary = baseline["models"][model_name]["prediction_summary"]
        assert summary["strictly_in_open_unit_interval"] is True
        assert 0.0 < summary["min"] <= summary["max"] < 1.0
        assert summary["attacker_plus_defender_max_abs_error"] < 1e-12


def test_no_posthoc_leakage_and_validations_present(
    model_outputs: dict[str, Path],
) -> None:
    baseline = json.loads(model_outputs["baseline_model"].read_text(encoding="utf-8"))

    simple_coefs = set(baseline["models"]["simple"]["coefficients"].keys())
    full_coefs = set(baseline["models"]["full"]["coefficients"].keys())
    assert simple_coefs == {"const", *SIMPLE_FEATURES}
    assert full_coefs == {"const", *FULL_FEATURES}

    for forbidden in FORBIDDEN_POSTHOC_COLUMNS:
        assert forbidden not in simple_coefs
        assert forbidden not in full_coefs

    for split_key in ("cv_5fold_oof", "holdout_20pct", "temporal_1940"):
        split = baseline["validation"][split_key]
        for model_key in ("simple", "full"):
            m = split[model_key]
            assert np.isfinite(m["brier_score"]) and 0.0 < m["brier_score"] < 0.5
            assert np.isfinite(m["log_loss"]) and m["log_loss"] > 0.0
            assert np.isfinite(m["roc_auc_binary"]) and 0.0 < m["roc_auc_binary"] < 1.0
            assert np.isfinite(m["calibration_slope"])
            assert np.isfinite(m["calibration_intercept"])


def test_commander_scores_no_rank_ci_bounds_and_shrinkage(
    model_outputs: dict[str, Path],
) -> None:
    baseline = json.loads(model_outputs["baseline_model"].read_text(encoding="utf-8"))
    scores = json.loads(model_outputs["commander_scores"].read_text(encoding="utf-8"))

    forbidden_rank_keys = {"rank", "overall_rank", "standing", "position"}
    assert not (forbidden_rank_keys & set(scores.keys()))
    assert not (forbidden_rank_keys & set(scores["metadata"].keys()))

    commanders = scores["commanders"]
    assert len(commanders) == 594
    assert scores["metadata"]["n_commanders"] == 594

    # Must be sorted by commander_id ascending.
    ids = [c["commander_id"] for c in commanders]
    assert ids == sorted(ids)

    shrinkage = baseline["shrinkage"]
    assert shrinkage["sigma2_within"] > 0.0
    assert shrinkage["tau2_between"] > 0.0
    assert shrinkage["k"] == pytest.approx(
        shrinkage["sigma2_within"] / shrinkage["tau2_between"], rel=1e-9
    )

    low_sample_checked = 0
    for c in commanders:
        assert not (forbidden_rank_keys & set(c.keys()))
        assert c["effective_battles"] > 0.0
        assert c["ci_low"] <= c["shrunk_mean"] <= c["ci_high"]
        assert abs(c["shrunk_mean"]) <= abs(c["raw_mean"]) + 1e-12
        if c["effective_battles"] < 5.0:
            assert c["low_sample_warning"] is True
            if abs(c["raw_mean"]) > 1e-9:
                assert abs(c["shrunk_mean"]) < abs(c["raw_mean"])
                low_sample_checked += 1

    assert low_sample_checked > 300

    # Check Napoleon (Q517) as a high-sample reference commander.
    by_id = {c["commander_id"]: c for c in commanders}
    assert by_id["Q517"]["effective_battles"] == pytest.approx(25.0)
    assert by_id["Q517"]["low_sample_warning"] is False
