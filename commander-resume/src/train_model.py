"""Train Fractional Logit expected-score models and compute Empirical Bayes commander scores (T05).

Reads from data/processed/:
- battles_clean.csv
- commander_battles.csv
- commanders_map.csv

Writes:
- data/model/baseline_model.json
- data/model/commander_scores.json
- docs/figures/calibration.png

Strictly uses pre-battle objective features only (never reads or uses post-hoc
rating columns such as fortsa). All commander outputs omit any single-number rank.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy.stats import norm
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, train_test_split

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PROCESSED_DIR = REPO_ROOT / "data" / "processed"
DEFAULT_MODEL_DIR = REPO_ROOT / "data" / "model"
DEFAULT_FIGURES_DIR = REPO_ROOT / "docs" / "figures"

RANDOM_SEED = 42
TEMPORAL_SPLIT_YEAR = 1940

SIMPLE_FEATURES = ["log_force_ratio"]
FULL_FEATURES = [
    "log_force_ratio",
    "has_fortification",
    "terrain_non_flat",
    "era_1800_1899",
    "era_1900_plus",
]

FORBIDDEN_POSTHOC_COLUMNS = ("fortsa",)


def prepare_modeling_dataframe(battles_path: Path) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Load model-eligible top-level battles and construct pre-battle features."""
    raw_df = pd.read_csv(battles_path)
    df = raw_df[raw_df["model_eligible"] == True].copy().reset_index(drop=True)  # noqa: E712

    if len(df) != 621:
        raise ValueError(f"Expected 621 model_eligible battles, found {len(df)}")
    if not df["is_top_level"].all():
        raise ValueError("All model_eligible rows must be top-level battles.")
    if not df["attacker_score"].isin([0.0, 0.5, 1.0]).all():
        raise ValueError("attacker_score must lie in {0.0, 0.5, 1.0}.")
    if df["log_force_ratio"].isna().any() or not np.isfinite(df["log_force_ratio"]).all():
        raise ValueError("log_force_ratio contains missing or non-finite values.")

    # Missing has_fortification (1 battle: isqno=658) imputed to False (mode: 312 False vs 308 True).
    fort_missing_isqnos = df.loc[df["has_fortification"].isna(), "isqno"].astype(int).tolist()
    df["has_fortification"] = df["has_fortification"].fillna(False).astype(float)

    # Parsimonious terrain indicator from terra1:
    # R (Rolling, 365) or G (Rugged, 130) -> 1.0; F (Flat, 110) -> 0.0.
    # Missing terra1 (16 battles) imputed to mode 'R' -> 1.0 (Rolling is 60.3% of non-missing).
    terra_missing_isqnos = df.loc[df["terra1"].isna(), "isqno"].astype(int).tolist()
    terra_imputed = df["terra1"].fillna("R")
    df["terrain_non_flat"] = terra_imputed.isin(["R", "G"]).astype(float)

    # Parsimonious era indicators (reference category: 1600-1799).
    df["era_1800_1899"] = ((df["year"] >= 1800) & (df["year"] < 1900)).astype(float)
    df["era_1900_plus"] = (df["year"] >= 1900).astype(float)

    df = df.sort_values("isqno", kind="mergesort").reset_index(drop=True)

    feature_definitions = {
        "model_perspective": "attacker (1 row per top-level battle; defender expected score = 1 - p_attacker)",
        "target": {
            "name": "attacker_score",
            "values": [1.0, 0.5, 0.0],
            "counts": {
                "1.0": int((df["attacker_score"] == 1.0).sum()),
                "0.5": int((df["attacker_score"] == 0.5).sum()),
                "0.0": int((df["attacker_score"] == 0.0).sum()),
            },
        },
        "simple_features": SIMPLE_FEATURES,
        "full_features": FULL_FEATURES,
        "excluded_posthoc_columns": list(FORBIDDEN_POSTHOC_COLUMNS),
        "features": {
            "log_force_ratio": {
                "source": "battles_clean.log_force_ratio",
                "definition": "ln(attacker_str / defender_str); for defender view negate to -log_force_ratio.",
                "missing_count": 0,
            },
            "has_fortification": {
                "source": "battles_clean.has_fortification (from post1 in {'FD', 'PD'})",
                "definition": "1.0 if defender has fortified/prepared defenses (FD or PD), 0.0 otherwise (HD, DL, WD).",
                "missing_count": len(fort_missing_isqnos),
                "missing_isqnos": fort_missing_isqnos,
                "missing_handling": "Imputed to 0.0 (False, modal category: 312 False vs 308 True; conservative no-known-fortification baseline).",
                "count_1": int((df["has_fortification"] == 1.0).sum()),
                "count_0": int((df["has_fortification"] == 0.0).sum()),
            },
            "terrain_non_flat": {
                "source": "battles_clean.terra1",
                "definition": "1.0 if terra1 in {'R' (Rolling), 'G' (Rugged)}, 0.0 if terra1 == 'F' (Flat).",
                "raw_distribution": {
                    "R": int((df["terra1"] == "R").sum()),
                    "G": int((df["terra1"] == "G").sum()),
                    "F": int((df["terra1"] == "F").sum()),
                    "missing": len(terra_missing_isqnos),
                },
                "missing_count": len(terra_missing_isqnos),
                "missing_isqnos": terra_missing_isqnos,
                "missing_handling": "Imputed to modal category 'R' (Rolling, 365/605 = 60.3% of observed) -> terrain_non_flat = 1.0.",
                "count_1": int((df["terrain_non_flat"] == 1.0).sum()),
                "count_0": int((df["terrain_non_flat"] == 0.0).sum()),
            },
            "era_1800_1899": {
                "source": "battles_clean.year",
                "definition": "1.0 if 1800 <= year <= 1899 else 0.0 (reference era: 1600-1799).",
                "missing_count": 0,
                "count_1": int((df["era_1800_1899"] == 1.0).sum()),
                "reference_era_1600_1799_count": int((df["year"] < 1800).sum()),
            },
            "era_1900_plus": {
                "source": "battles_clean.year",
                "definition": "1.0 if year >= 1900 else 0.0 (reference era: 1600-1799).",
                "missing_count": 0,
                "count_1": int((df["era_1900_plus"] == 1.0).sum()),
            },
        },
    }
    return df, feature_definitions


def fit_fractional_logit(
    df: pd.DataFrame, feature_cols: list[str]
) -> tuple[Any, list[str]]:
    """Fit Fractional Logit (Binomial GLM with logit link) and HC3 robust SEs."""
    for forbidden in FORBIDDEN_POSTHOC_COLUMNS:
        if forbidden in feature_cols:
            raise ValueError(f"Forbidden post-hoc column used as feature: {forbidden}")
    X = sm.add_constant(df[feature_cols].astype(float), has_constant="add")
    y = df["attacker_score"].astype(float)
    family = sm.families.Binomial(link=sm.families.links.Logit())
    result = sm.GLM(y, X, family=family).fit(cov_type="HC3")
    return result, list(X.columns)


def predict_fractional_logit(result: Any, df: pd.DataFrame, feature_cols: list[str]) -> np.ndarray:
    """Predict attacker expected score strictly in (0, 1)."""
    X = sm.add_constant(df[feature_cols].astype(float), has_constant="add")
    preds = np.asarray(result.predict(X), dtype=float)
    if not np.all((preds > 0.0) & (preds < 1.0)):
        raise ValueError("Predicted probabilities must lie strictly in (0, 1).")
    return preds


def extract_model_summary(
    result: Any, col_names: list[str], preds: np.ndarray
) -> dict[str, Any]:
    """Extract coefficients, HC3 robust SEs, p-values, CIs, and fit statistics."""
    conf_int = result.conf_int(alpha=0.05)
    coefficients: dict[str, dict[str, float]] = {}
    for idx, name in enumerate(col_names):
        coefficients[name] = {
            "coef": float(result.params.iloc[idx]),
            "std_err": float(result.bse.iloc[idx]),
            "z_value": float(result.tvalues.iloc[idx]),
            "p_value": float(result.pvalues.iloc[idx]),
            "ci_low_95": float(conf_int.iloc[idx, 0]),
            "ci_high_95": float(conf_int.iloc[idx, 1]),
        }

    defender_preds = 1.0 - preds
    sum_check_max_err = float(np.max(np.abs((preds + defender_preds) - 1.0)))
    return {
        "feature_names": col_names,
        "coefficients": coefficients,
        "fit_stats": {
            "n_obs": int(result.nobs),
            "df_model": int(result.df_model),
            "df_resid": int(result.df_resid),
            "log_likelihood": float(result.llf),
            "deviance": float(result.deviance),
            "pearson_chi2": float(result.pearson_chi2),
            "aic": float(result.aic),
            "pseudo_r2_cs": float(result.pseudo_rsquared(kind="cs")),
            "cov_type": "HC3",
        },
        "prediction_summary": {
            "min": float(np.min(preds)),
            "max": float(np.max(preds)),
            "mean": float(np.mean(preds)),
            "strictly_in_open_unit_interval": bool(np.all((preds > 0.0) & (preds < 1.0))),
            "attacker_plus_defender_max_abs_error": sum_check_max_err,
        },
    }


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, Any]:
    """Compute Brier score, fractional Log-Loss, binary ROC-AUC, and calibration slope/intercept."""
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    if not np.all((y_pred > 0.0) & (y_pred < 1.0)):
        raise ValueError("All predicted probabilities must lie strictly in (0, 1).")

    brier = float(np.mean((y_true - y_pred) ** 2))
    # Fractional binary cross-entropy supporting y=0.5 directly.
    logloss = float(-np.mean(y_true * np.log(y_pred) + (1.0 - y_true) * np.log(1.0 - y_pred)))

    binary_mask = y_true != 0.5
    y_bin = (y_true[binary_mask] > 0.5).astype(int)
    p_bin = y_pred[binary_mask]
    roc_auc = float(roc_auc_score(y_bin, p_bin))

    # Logistic recalibration: y ~ 1 + logit(p_hat)
    logit_p = np.log(y_pred / (1.0 - y_pred))
    cal_X = sm.add_constant(logit_p, has_constant="add")
    cal_model = sm.GLM(
        y_true, cal_X, family=sm.families.Binomial(link=sm.families.links.Logit())
    ).fit()
    cal_intercept = float(cal_model.params[0])
    cal_slope = float(cal_model.params[1])

    return {
        "n_eval": int(len(y_true)),
        "n_binary": int(binary_mask.sum()),
        "n_draws": int((~binary_mask).sum()),
        "mean_actual": float(np.mean(y_true)),
        "mean_pred": float(np.mean(y_pred)),
        "brier_score": brier,
        "log_loss": logloss,
        "roc_auc_binary": roc_auc,
        "calibration_intercept": cal_intercept,
        "calibration_slope": cal_slope,
    }


def run_validations(
    df: pd.DataFrame,
    simple_cols: list[str],
    full_cols: list[str],
    seed: int = RANDOM_SEED,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Run 5-fold stratified CV, 20% holdout, and pre-1940/1940+ temporal validation."""
    strat_labels = df["attacker_score"].astype(str)
    y_all = df["attacker_score"].to_numpy(dtype=float)

    # (a) 5-fold stratified CV (OOF predictions)
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=seed)
    oof_simple = np.zeros(len(df), dtype=float)
    oof_full = np.zeros(len(df), dtype=float)
    for train_idx, val_idx in skf.split(df, strat_labels):
        df_tr = df.iloc[train_idx]
        df_va = df.iloc[val_idx]
        m_s, _ = fit_fractional_logit(df_tr, simple_cols)
        m_f, _ = fit_fractional_logit(df_tr, full_cols)
        oof_simple[val_idx] = predict_fractional_logit(m_s, df_va, simple_cols)
        oof_full[val_idx] = predict_fractional_logit(m_f, df_va, full_cols)

    # (b) 20% stratified holdout
    indices = np.arange(len(df))
    tr_idx, te_idx = train_test_split(
        indices, test_size=0.2, random_state=seed, stratify=strat_labels
    )
    df_tr_ho = df.iloc[tr_idx]
    df_te_ho = df.iloc[te_idx]
    m_ho_s, _ = fit_fractional_logit(df_tr_ho, simple_cols)
    m_ho_f, _ = fit_fractional_logit(df_tr_ho, full_cols)
    pred_ho_simple = predict_fractional_logit(m_ho_s, df_te_ho, simple_cols)
    pred_ho_full = predict_fractional_logit(m_ho_f, df_te_ho, full_cols)
    y_ho = y_all[te_idx]

    # (c) Temporal split: train < 1940, validate >= 1940
    tr_mask = df["year"] < TEMPORAL_SPLIT_YEAR
    va_mask = df["year"] >= TEMPORAL_SPLIT_YEAR
    df_tr_tm = df.loc[tr_mask]
    df_va_tm = df.loc[va_mask]
    m_tm_s, _ = fit_fractional_logit(df_tr_tm, simple_cols)
    m_tm_f, _ = fit_fractional_logit(df_tr_tm, full_cols)
    pred_tm_simple = predict_fractional_logit(m_tm_s, df_va_tm, simple_cols)
    pred_tm_full = predict_fractional_logit(m_tm_f, df_va_tm, full_cols)
    y_tm = df_va_tm["attacker_score"].to_numpy(dtype=float)

    # In-sample reference
    m_in_s, _ = fit_fractional_logit(df, simple_cols)
    m_in_f, _ = fit_fractional_logit(df, full_cols)
    pred_in_simple = predict_fractional_logit(m_in_s, df, simple_cols)
    pred_in_full = predict_fractional_logit(m_in_f, df, full_cols)

    validation_results = {
        "cv_5fold_oof": {
            "description": "5-fold StratifiedKFold (shuffle=True, random_state=42) out-of-fold evaluation on all 621 battles.",
            "n_train_per_fold": "~497",
            "n_eval": int(len(df)),
            "simple": compute_metrics(y_all, oof_simple),
            "full": compute_metrics(y_all, oof_full),
        },
        "holdout_20pct": {
            "description": "20% stratified holdout split (random_state=42); 496 train / 125 test battles.",
            "n_train": int(len(tr_idx)),
            "n_eval": int(len(te_idx)),
            "simple": compute_metrics(y_ho, pred_ho_simple),
            "full": compute_metrics(y_ho, pred_ho_full),
        },
        "temporal_1940": {
            "description": "Temporal split: train on year < 1940, validate on year >= 1940.",
            "split_year": TEMPORAL_SPLIT_YEAR,
            "n_train": int(tr_mask.sum()),
            "n_eval": int(va_mask.sum()),
            "simple": compute_metrics(y_tm, pred_tm_simple),
            "full": compute_metrics(y_tm, pred_tm_full),
        },
        "in_sample": {
            "description": "Full-sample in-sample fit metrics (621 battles, reference only).",
            "n_train": int(len(df)),
            "n_eval": int(len(df)),
            "simple": compute_metrics(y_all, pred_in_simple),
            "full": compute_metrics(y_all, pred_in_full),
        },
    }

    plot_data = {
        "oof": {
            "y_true": y_all,
            "simple": oof_simple,
            "full": oof_full,
        },
        "holdout": {
            "y_true": y_ho,
            "simple": pred_ho_simple,
            "full": pred_ho_full,
        },
    }
    return validation_results, plot_data


def _binned_calibration(
    y_true: np.ndarray, y_pred: np.ndarray, n_bins: int = 8
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute equal-count (quantile) calibration bins with SE of actual mean."""
    order = np.argsort(y_pred)
    y_sorted = y_true[order]
    p_sorted = y_pred[order]
    chunks_y = np.array_split(y_sorted, n_bins)
    chunks_p = np.array_split(p_sorted, n_bins)

    mean_p = np.array([np.mean(c) for c in chunks_p if len(c) > 0])
    mean_y = np.array([np.mean(c) for c in chunks_y if len(c) > 0])
    se_y = np.array(
        [np.std(c, ddof=1) / np.sqrt(len(c)) if len(c) > 1 else 0.0 for c in chunks_y if len(c) > 0]
    )
    counts = np.array([len(c) for c in chunks_y if len(c) > 0])
    return mean_p, mean_y, se_y, counts


def plot_calibration(
    plot_data: dict[str, Any], validation_results: dict[str, Any], out_path: Path
) -> None:
    """Plot 5-fold OOF and 20% Holdout calibration curves and prediction distributions."""
    out_path.parent.mkdir(parents=True, exist_ok=True)

    fig, axes = plt.subplots(2, 2, figsize=(12.5, 9.5), dpi=180)
    fig.patch.set_facecolor("white")

    panels = [
        ("oof", "cv_5fold_oof", "5-Fold Stratified OOF (N = 621)", 8),
        ("holdout", "holdout_20pct", "20% Stratified Holdout (N = 125)", 6),
    ]
    colors = {"simple": "#2b6cb0", "full": "#c05621"}
    labels = {"simple": "Simple (log_force_ratio)", "full": "Full (5 features)"}

    for col_idx, (data_key, val_key, title, n_bins) in enumerate(panels):
        ax_cal = axes[0, col_idx]
        ax_hist = axes[1, col_idx]

        y_true = plot_data[data_key]["y_true"]
        p_simple = plot_data[data_key]["simple"]
        p_full = plot_data[data_key]["full"]

        # Top row: Calibration curves
        ax_cal.plot([0.2, 0.9], [0.2, 0.9], linestyle="--", color="#4a5568", linewidth=1.2, label="Perfect calibration (y = x)")

        for model_key, preds, marker, offset in [
            ("simple", p_simple, "o", -0.004),
            ("full", p_full, "s", 0.004),
        ]:
            mp, my, sy, _ = _binned_calibration(y_true, preds, n_bins=n_bins)
            m_info = validation_results[val_key][model_key]
            legend_str = (
                f"{labels[model_key]}\n"
                f"  Brier={m_info['brier_score']:.4f}, LogLoss={m_info['log_loss']:.4f}, "
                f"Slope={m_info['calibration_slope']:.2f}"
            )
            ax_cal.errorbar(
                mp + offset,
                my,
                yerr=1.96 * sy,
                fmt=f"{marker}-",
                color=colors[model_key],
                linewidth=1.8,
                markersize=6,
                capsize=3,
                alpha=0.9,
                label=legend_str,
            )

        ax_cal.set_title(title, fontsize=12, fontweight="bold", pad=10)
        ax_cal.set_xlabel("Predicted Expected Attacker Score", fontsize=10.5)
        ax_cal.set_ylabel("Observed Mean Attacker Score (±1.96 SE)", fontsize=10.5)
        ax_cal.set_xlim(0.25, 0.90)
        ax_cal.set_ylim(0.18, 1.06)
        ax_cal.grid(True, linestyle=":", alpha=0.5)
        ax_cal.legend(loc="upper left", fontsize=8.3, frameon=True, framealpha=0.92)

        # Bottom row: Prediction distribution histograms
        bins = np.linspace(0.20, 0.95, 22)
        ax_hist.hist(
            p_simple,
            bins=bins,
            alpha=0.50,
            color=colors["simple"],
            edgecolor="#1a365d",
            linewidth=0.7,
            label=f"Simple (mean={np.mean(p_simple):.3f}, sd={np.std(p_simple):.3f})",
        )
        ax_hist.hist(
            p_full,
            bins=bins,
            alpha=0.50,
            color=colors["full"],
            edgecolor="#7b341e",
            linewidth=0.7,
            label=f"Full (mean={np.mean(p_full):.3f}, sd={np.std(p_full):.3f})",
        )
        ax_hist.axvline(
            float(np.mean(y_true)),
            color="#2d3748",
            linestyle="--",
            linewidth=1.4,
            label=f"Observed mean = {np.mean(y_true):.3f}",
        )
        ax_hist.set_title(f"{title} — Prediction Distribution", fontsize=11, fontweight="bold", pad=8)
        ax_hist.set_xlabel("Predicted Expected Attacker Score", fontsize=10.5)
        ax_hist.set_ylabel("Battle Count", fontsize=10.5)
        ax_hist.set_xlim(0.20, 0.95)
        ax_hist.grid(True, linestyle=":", alpha=0.5)
        ax_hist.legend(loc="upper left", fontsize=8.5, frameon=True, framealpha=0.92)

    fig.suptitle(
        "Fractional Logit Expected Attacker Score: Calibration & Prediction Distributions",
        fontsize=14,
        fontweight="bold",
        y=0.98,
    )
    fig.tight_layout(rect=[0, 0, 1, 0.955])
    fig.savefig(out_path, dpi=180)
    plt.close(fig)


def compute_commander_shrinkage(
    df_battles: pd.DataFrame,
    p_hat_attacker: np.ndarray,
    commander_battles_path: Path,
    commanders_map_path: Path,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Compute Empirical Bayes shrinkage scores and 95% intervals for commanders."""
    battle_preds = df_battles[["isqno", "attacker_score"]].copy()
    battle_preds["p_hat_attacker"] = p_hat_attacker

    cb = pd.read_csv(commander_battles_path)
    cb_me = cb[cb["model_eligible"] == True].copy()  # noqa: E712
    cb_me = cb_me.merge(battle_preds, on="isqno", how="left", validate="many_to_one")
    if cb_me["p_hat_attacker"].isna().any():
        raise ValueError("Some model_eligible commander_battles failed to join battle predictions.")

    cb_me["p_hat_side"] = np.where(
        cb_me["role"] == "attacker",
        cb_me["p_hat_attacker"],
        1.0 - cb_me["p_hat_attacker"],
    )
    if not np.all((cb_me["p_hat_side"] > 0.0) & (cb_me["p_hat_side"] < 1.0)):
        raise ValueError("Side predicted probabilities must lie strictly in (0, 1).")

    cb_me["residual"] = cb_me["side_score"].astype(float) - cb_me["p_hat_side"]

    records: list[dict[str, Any]] = []
    for commander_id, grp in cb_me.groupby("commander_id", sort=True):
        weights = grp["battle_weight"].to_numpy(dtype=float)
        residuals = grp["residual"].to_numpy(dtype=float)
        n_i = float(np.sum(weights))
        if n_i <= 0.0:
            raise ValueError(f"Non-positive effective battle weight for {commander_id}")
        raw_mean_i = float(np.sum(weights * residuals) / n_i)
        sum_w_sq = float(np.sum(weights**2))
        ss_within_i = float(np.sum(weights * (residuals - raw_mean_i) ** 2))
        df_within_i = float(n_i - (sum_w_sq / n_i))
        records.append(
            {
                "commander_id": str(commander_id),
                "commander_name": str(grp["commander_name"].iloc[0]),
                "n_i": n_i,
                "raw_battle_count": int(len(grp)),
                "joint_battle_count": int(grp["is_joint_command"].sum()),
                "raw_mean": raw_mean_i,
                "sum_w_sq": sum_w_sq,
                "ss_within_i": ss_within_i,
                "df_within_i": df_within_i,
            }
        )

    cmd_df = pd.DataFrame(records).sort_values("commander_id", kind="mergesort").reset_index(drop=True)
    n_commanders = len(cmd_df)

    # Pooled within-commander variance (weighted Method of Moments)
    total_ss_within = float(cmd_df["ss_within_i"].sum())
    total_df_within = float(cmd_df["df_within_i"].sum())
    if total_df_within <= 0.0:
        raise ValueError("Within-commander degrees of freedom must be positive.")
    sigma2_within = total_ss_within / total_df_within

    # Battle-level residual variance (621 battles, ddof = 6 Full Model parameters) for reference
    r_battle = df_battles["attacker_score"].to_numpy(dtype=float) - p_hat_attacker
    battle_residual_var = float(np.var(r_battle, ddof=len(FULL_FEATURES) + 1))

    # DerSimonian-Laird / Weighted Method of Moments for between-commander heterogeneity tau^2
    # Sampling variance v_i = sigma2_within / n_i => DL weights w_dl = n_i / sigma2_within
    n_arr = cmd_df["n_i"].to_numpy(dtype=float)
    r_bar_arr = cmd_df["raw_mean"].to_numpy(dtype=float)
    w_dl = n_arr / sigma2_within
    sum_w_dl = float(np.sum(w_dl))
    mu_hat_dl = float(np.sum(w_dl * r_bar_arr) / sum_w_dl)
    q_stat = float(np.sum(w_dl * (r_bar_arr - mu_hat_dl) ** 2))
    df_q = int(n_commanders - 1)
    c_factor = float(sum_w_dl - np.sum(w_dl**2) / sum_w_dl)
    tau2_between_raw = float((q_stat - df_q) / c_factor)
    tau2_between = max(0.0, tau2_between_raw)
    i2_heterogeneity = float(max(0.0, (q_stat - df_q) / q_stat)) if q_stat > 0.0 else 0.0

    # Prior mean mu_0 = 0.0 per docs/RULES.md
    mu_0 = 0.0
    z_95 = float(norm.ppf(0.975))

    if tau2_between_raw <= 1e-12:
        # Honest reporting when tau^2_between <= 0 or negligible: do not fabricate k.
        k_value: float | None = None
        shrinkage_weights = np.zeros(n_commanders, dtype=float)
        shrunk_means = np.zeros(n_commanders, dtype=float)
        posterior_ses = np.full(n_commanders, math.sqrt(tau2_between), dtype=float)
        diagnostics_note = (
            f"Estimated tau2_between_raw={tau2_between_raw:.6f} <= 1e-12; "
            "between-commander variance is non-positive/negligible, so k is undefined (infinite shrinkage to mu_0=0)."
        )
    else:
        k_value = float(sigma2_within / tau2_between)
        shrinkage_weights = n_arr / (n_arr + k_value)
        shrunk_means = shrinkage_weights * r_bar_arr + (1.0 - shrinkage_weights) * mu_0
        posterior_ses = np.sqrt(sigma2_within / (n_arr + k_value))
        diagnostics_note = (
            f"Positive between-commander heterogeneity detected: Q={q_stat:.2f} (df={df_q}), "
            f"I^2={i2_heterogeneity * 100:.1f}%, sigma2_within={sigma2_within:.5f}, "
            f"tau2_between={tau2_between:.5f}, k={k_value:.4f}."
        )

    ci_lows = shrunk_means - z_95 * posterior_ses
    ci_highs = shrunk_means + z_95 * posterior_ses

    cmd_df["shrinkage_weight"] = shrinkage_weights
    cmd_df["shrunk_mean"] = shrunk_means
    cmd_df["posterior_se"] = posterior_ses
    cmd_df["ci_low"] = ci_lows
    cmd_df["ci_high"] = ci_highs

    # Join static bio metadata from commanders_map.csv
    cm = pd.read_csv(commanders_map_path)
    cm_meta = cm[
        ["commander_id", "link_uri", "wikipedia_url", "is_linked", "confidence", "first_year", "last_year"]
    ].copy()
    cmd_df = cmd_df.merge(cm_meta, on="commander_id", how="left", validate="one_to_one")
    cmd_df = cmd_df.sort_values("commander_id", kind="mergesort").reset_index(drop=True)

    commander_entries: list[dict[str, Any]] = []
    for row in cmd_df.itertuples(index=False):
        entry = {
            "commander_id": str(row.commander_id),
            "commander_name": str(row.commander_name),
            "effective_battles": float(row.n_i),
            "raw_battle_count": int(row.raw_battle_count),
            "joint_battle_count": int(row.joint_battle_count),
            "raw_mean": float(row.raw_mean),
            "shrunk_mean": float(row.shrunk_mean),
            "posterior_se": float(row.posterior_se),
            "ci_low": float(row.ci_low),
            "ci_high": float(row.ci_high),
            "shrinkage_weight": float(row.shrinkage_weight),
            "low_sample_warning": bool(row.n_i < 5.0),
            "first_year": int(row.first_year) if pd.notna(row.first_year) else None,
            "last_year": int(row.last_year) if pd.notna(row.last_year) else None,
            "is_linked": bool(row.is_linked) if pd.notna(row.is_linked) else False,
            "link_uri": str(row.link_uri) if pd.notna(row.link_uri) and str(row.link_uri) != "" else None,
            "wikipedia_url": str(row.wikipedia_url) if pd.notna(row.wikipedia_url) and str(row.wikipedia_url) != "" else None,
        }
        commander_entries.append(entry)

    shrinkage_info = {
        "method": "Empirical Bayes Normal-Normal with Weighted Method of Moments / DerSimonian-Laird heterogeneity estimation",
        "prior_mean_mu_0": mu_0,
        "dl_weighted_mean_mu_hat": mu_hat_dl,
        "sigma2_within": sigma2_within,
        "sigma2_within_numerator_ss": total_ss_within,
        "sigma2_within_denominator_df": total_df_within,
        "battle_residual_variance": battle_residual_var,
        "tau2_between_raw": tau2_between_raw,
        "tau2_between": tau2_between,
        "k": k_value,
        "Q_statistic": q_stat,
        "df_Q": df_q,
        "C_factor": c_factor,
        "I2_heterogeneity": i2_heterogeneity,
        "z_critical_95": z_95,
        "n_commanders_scored": int(n_commanders),
        "n_commanders_multi_battle": int((cmd_df["raw_battle_count"] >= 2).sum()),
        "excluded_zero_eligible_commanders": int(len(cm) - n_commanders),
        "total_effective_battles_sum": float(cmd_df["n_i"].sum()),
        "diagnostics_note": diagnostics_note,
    }
    return shrinkage_info, commander_entries


def run_training(
    processed_dir: Path = DEFAULT_PROCESSED_DIR,
    model_dir: Path = DEFAULT_MODEL_DIR,
    figures_dir: Path = DEFAULT_FIGURES_DIR,
) -> dict[str, Path]:
    """Run full T05 training, validation, calibration plotting, and EB shrinkage export."""
    battles_path = processed_dir / "battles_clean.csv"
    commander_battles_path = processed_dir / "commander_battles.csv"
    commanders_map_path = processed_dir / "commanders_map.csv"

    df, feature_definitions = prepare_modeling_dataframe(battles_path)

    # Full-data fits
    res_simple, cols_simple = fit_fractional_logit(df, SIMPLE_FEATURES)
    res_full, cols_full = fit_fractional_logit(df, FULL_FEATURES)
    pred_simple = predict_fractional_logit(res_simple, df, SIMPLE_FEATURES)
    pred_full = predict_fractional_logit(res_full, df, FULL_FEATURES)

    # Validations (CV, Holdout, Temporal, In-sample)
    validation_results, plot_data = run_validations(df, SIMPLE_FEATURES, FULL_FEATURES, seed=RANDOM_SEED)

    # Calibration figure
    model_dir.mkdir(parents=True, exist_ok=True)
    calibration_path = figures_dir / "calibration.png"
    plot_calibration(plot_data, validation_results, calibration_path)

    # Empirical Bayes Shrinkage using Full Model residuals
    shrinkage_info, commander_entries = compute_commander_shrinkage(
        df, pred_full, commander_battles_path, commanders_map_path
    )

    battle_predictions = [
        {
            "isqno": int(row.isqno),
            "year": int(row.year),
            "attacker_score": float(row.attacker_score),
            "log_force_ratio": float(row.log_force_ratio),
            "has_fortification": float(row.has_fortification),
            "terrain_non_flat": float(row.terrain_non_flat),
            "era_1800_1899": float(row.era_1800_1899),
            "era_1900_plus": float(row.era_1900_plus),
            "p_hat_simple": float(p_s),
            "p_hat_full": float(p_f),
        }
        for row, p_s, p_f in zip(df.itertuples(index=False), pred_simple, pred_full)
    ]

    baseline_model_payload = {
        "metadata": {
            "task": "T05",
            "model_type": "Fractional Logit (statsmodels GLM, Binomial family, Logit link, HC3 robust SE)",
            "random_seed": RANDOM_SEED,
            "temporal_split_year": TEMPORAL_SPLIT_YEAR,
            "n_battles": int(len(df)),
            "source_files": [
                "data/processed/battles_clean.csv",
                "data/processed/commander_battles.csv",
                "data/processed/commanders_map.csv",
            ],
        },
        "feature_definitions": feature_definitions,
        "models": {
            "simple": extract_model_summary(res_simple, cols_simple, pred_simple),
            "full": extract_model_summary(res_full, cols_full, pred_full),
        },
        "validation": validation_results,
        "shrinkage": shrinkage_info,
        "battle_predictions": battle_predictions,
    }

    commander_scores_payload = {
        "metadata": {
            "task": "T05",
            "reference_model": "full",
            "sorting": "commander_id ascending (NO single-number ranking provided per SPEC.md & RULES.md)",
            "uncertainty_rule": "Overlapping 95% intervals indicate insufficient evidence to distinguish commanders.",
            "shrinkage": {
                "prior_mean_mu_0": shrinkage_info["prior_mean_mu_0"],
                "sigma2_within": shrinkage_info["sigma2_within"],
                "tau2_between_raw": shrinkage_info["tau2_between_raw"],
                "tau2_between": shrinkage_info["tau2_between"],
                "k": shrinkage_info["k"],
                "z_critical_95": shrinkage_info["z_critical_95"],
            },
            "n_commanders": len(commander_entries),
        },
        "commanders": commander_entries,
    }

    baseline_model_path = model_dir / "baseline_model.json"
    commander_scores_path = model_dir / "commander_scores.json"

    baseline_model_path.write_text(
        json.dumps(baseline_model_payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    commander_scores_path.write_text(
        json.dumps(commander_scores_payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    return {
        "baseline_model": baseline_model_path,
        "commander_scores": commander_scores_path,
        "calibration_figure": calibration_path,
    }


def main() -> None:
    """CLI entrypoint for training models and exporting artifacts."""
    outputs = run_training()
    baseline = json.loads(outputs["baseline_model"].read_text(encoding="utf-8"))
    print(f"Wrote {outputs['baseline_model']}")
    print(f"Wrote {outputs['commander_scores']}")
    print(f"Wrote {outputs['calibration_figure']}")
    print(f"Shrinkage k = {baseline['shrinkage']['k']:.4f}")


if __name__ == "__main__":
    main()
