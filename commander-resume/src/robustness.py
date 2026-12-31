"""T12 Robustness & Sensitivity Analysis.

Tests whether conclusions on the 30 curated commanders (above-zero CI, below-zero CI,
and pairwise non-overlapping separations among same-culture same-era pairs) flip across
five model/data specifications:
  1. baseline_full: Full 5-feature Fractional Logit on 621 top-level eligible battles, empirical k
  2. simple_force_ratio: Force-ratio-only Fractional Logit (T06 benchmark), empirical k
  3. exclude_crit_2: Exclude 136 battles with ambiguous outcome criteria (crit == 2)
  4. include_sub_battles: Include the 36 nested sub-battles (battles.parent non-null)
  5. conservative_k_8: Baseline full model with stronger shrinkage prior k = 8.0
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import statsmodels.api as sm

ROOT = Path(__file__).resolve().parent.parent
BATTLES_PATH = ROOT / "data" / "processed" / "battles_clean.csv"
CB_PATH = ROOT / "data" / "processed" / "commander_battles.csv"
BUNDLE_PATH = ROOT / "data" / "site" / "commanders_bundle.json"
OUT_PATH = ROOT / "data" / "model" / "robustness.json"

Z_95 = 1.959963984540054
WESTERN_GROUPS = {"Europe", "North America"}


def build_design_matrix(df: pd.DataFrame, simple: bool = False) -> pd.DataFrame:
    x = pd.DataFrame(index=df.index)
    x["const"] = 1.0
    x["log_force_ratio"] = df["log_force_ratio"].astype(float)
    if not simple:
        x["has_fortification"] = df["has_fortification"].fillna(False).astype(float)
        terra = df["terra1"].fillna("R")
        x["terrain_non_flat"] = (terra != "F").astype(float)
        yr = df["year"].astype(float)
        x["era_1800_1899"] = ((yr >= 1800) & (yr < 1900)).astype(float)
        x["era_1900_plus"] = (yr >= 1900).astype(float)
    return x


def estimate_eb_shrinkage(
    cb_sub: pd.DataFrame, fixed_k: float | None = None
) -> tuple[dict[str, dict[str, float]], dict[str, float]]:
    # Pooled within-commander variance & DerSimonian-Laird between-commander variance
    grouped = cb_sub.groupby("commander_id")
    stats = []
    ss_within = 0.0
    df_within = 0.0

    for cid, g in grouped:
        w = g["battle_weight"].to_numpy(dtype=float)
        r = g["residual"].to_numpy(dtype=float)
        n = float(w.sum())
        if n <= 0:
            continue
        mean_r = float(np.sum(w * r) / n)
        if len(g) > 1 and n > 1.0:
            ss_within += float(np.sum(w * (r - mean_r) ** 2))
            df_within += n - 1.0
        stats.append((str(cid), n, mean_r))

    sigma2_within = ss_within / df_within if df_within > 0 else float(cb_sub["residual"].var(ddof=1))

    # Weighted MoM / DerSimonian-Laird for tau^2
    ns = np.array([s[1] for s in stats], dtype=float)
    means = np.array([s[2] for s in stats], dtype=float)
    inv_v = ns / sigma2_within
    grand_mean = float(np.sum(inv_v * means) / np.sum(inv_v))
    q_stat = float(np.sum(inv_v * (means - grand_mean) ** 2))
    df_q = max(len(stats) - 1, 1)
    c_denom = float(np.sum(inv_v) - np.sum(inv_v**2) / np.sum(inv_v))
    tau2_raw = (q_stat - df_q) / c_denom if c_denom > 0 else 0.0
    tau2_between = max(tau2_raw, 1e-6)

    k_est = sigma2_within / tau2_between
    k_used = fixed_k if fixed_k is not None else k_est
    tau2_eff = sigma2_within / k_used

    out: dict[str, dict[str, float]] = {}
    for cid, n, raw_mean in stats:
        shrunk = (n / (n + k_used)) * raw_mean
        post_var = (sigma2_within * tau2_eff) / (n * tau2_eff + sigma2_within)
        se = math.sqrt(max(post_var, 0.0))
        out[cid] = {
            "n": round(n, 4),
            "raw_mean": round(raw_mean, 6),
            "shrunk_mean": round(shrunk, 6),
            "ci_low": round(shrunk - Z_95 * se, 6),
            "ci_high": round(shrunk + Z_95 * se, 6),
        }

    meta = {
        "sigma2_within": round(sigma2_within, 6),
        "tau2_between_estimated": round(tau2_between, 6),
        "k_estimated": round(k_est, 4),
        "k_used": round(k_used, 4),
    }
    return out, meta


def run_spec(
    battles: pd.DataFrame,
    cb: pd.DataFrame,
    *,
    simple: bool = False,
    exclude_crit_2: bool = False,
    include_sub_battles: bool = False,
    fixed_k: float | None = None,
) -> dict[str, Any]:
    mask = battles["attacker_score"].notna() & (battles["attacker_str"] > 0) & (battles["defender_str"] > 0)
    if not include_sub_battles:
        mask &= battles["is_top_level"] == True  # noqa: E712
    if exclude_crit_2:
        mask &= battles["crit"] != 2

    b_sub = battles[mask].copy()
    x = build_design_matrix(b_sub, simple=simple)
    y = b_sub["attacker_score"].astype(float)

    glm = sm.GLM(y, x, family=sm.families.Binomial(link=sm.families.links.Logit()))
    res = glm.fit(cov_type="HC3")
    b_sub["p_att"] = res.predict(x)

    p_map = dict(zip(b_sub["isqno"], b_sub["p_att"]))
    cb_sub = cb[cb["isqno"].isin(p_map) & cb["side_score"].notna()].copy()
    cb_sub["expected"] = cb_sub.apply(
        lambda row: p_map[row["isqno"]] if row["role"] == "attacker" else 1.0 - p_map[row["isqno"]],
        axis=1,
    )
    cb_sub["residual"] = cb_sub["side_score"].astype(float) - cb_sub["expected"]

    scores, shrink_meta = estimate_eb_shrinkage(cb_sub, fixed_k=fixed_k)
    return {
        "n_battles": int(len(b_sub)),
        "shrinkage": shrink_meta,
        "scores": scores,
    }


def classify_sign(ci_low: float, ci_high: float) -> str:
    if ci_low > 0:
        return "above_zero"
    if ci_high < 0:
        return "below_zero"
    return "crosses_zero"


def main() -> None:
    battles = pd.read_csv(BATTLES_PATH)
    cb = pd.read_csv(CB_PATH)
    bundle = json.loads(BUNDLE_PATH.read_text(encoding="utf-8"))
    curated = bundle["commanders"]
    curated_ids = [c["commander_id"] for c in curated]
    name_map = {c["commander_id"]: c["name_zh"] for c in curated}
    region_map = {c["commander_id"]: c["region_group"] for c in curated}

    # Midpoint year per curated commander
    mid_year: dict[str, float] = {}
    for c in curated:
        yrs = [b["year"] for b in c["battles"] if b.get("year")]
        mid_year[c["commander_id"]] = (min(yrs) + max(yrs)) / 2.0 if yrs else (c["birth_year"] + c["death_year"]) / 2.0

    spec_defs = [
        ("baseline_full", "主規格（完整模型，621 場頂層戰役，實測 k）", {}),
        ("simple_force_ratio", "只看兵力比（Simple Baseline）", {"simple": True}),
        ("exclude_crit_2", "排除判準不明確戰役（crit = 2）", {"exclude_crit_2": True}),
        ("include_sub_battles", "納入 36 場子戰役（含 parent 非空）", {"include_sub_battles": True}),
        ("conservative_k_8", "較保守樣本縮減（固定 k = 8.0）", {"fixed_k": 8.0}),
    ]

    spec_results: dict[str, Any] = {}
    for key, label, kwargs in spec_defs:
        r = run_spec(battles, cb, **kwargs)
        spec_results[key] = {
            "label": label,
            "n_battles": r["n_battles"],
            "shrinkage": r["shrinkage"],
            "curated_scores": {cid: r["scores"].get(cid) for cid in curated_ids},
        }

    # Detect single-commander sign flips (above_zero / crosses_zero / below_zero)
    base_scores = spec_results["baseline_full"]["curated_scores"]
    sign_flips = []
    for cid in curated_ids:
        b_s = base_scores[cid]
        base_cls = classify_sign(b_s["ci_low"], b_s["ci_high"])
        changed_in = []
        for key, label, _ in spec_defs[1:]:
            s = spec_results[key]["curated_scores"][cid]
            if s is None:
                changed_in.append({"spec": key, "label": label, "new_class": "missing"})
                continue
            cls = classify_sign(s["ci_low"], s["ci_high"])
            if cls != base_cls:
                changed_in.append(
                    {
                        "spec": key,
                        "label": label,
                        "new_class": cls,
                        "shrunk_mean": s["shrunk_mean"],
                        "ci_low": s["ci_low"],
                        "ci_high": s["ci_high"],
                    }
                )
        if changed_in:
            sign_flips.append(
                {
                    "commander_id": cid,
                    "name_zh": name_map[cid],
                    "baseline_class": base_cls,
                    "baseline_ci": [b_s["ci_low"], b_s["ci_high"]],
                    "changes": changed_in,
                }
            )

    # Detect pairwise separation flips among comparable pairs (same culture, <=100yr, both n >= 3)
    pair_flips = []
    comparable_pairs = []
    for i in range(len(curated_ids)):
        for j in range(i + 1, len(curated_ids)):
            a, b_id = curated_ids[i], curated_ids[j]
            west_a = region_map[a] in WESTERN_GROUPS
            west_b = region_map[b_id] in WESTERN_GROUPS
            if west_a != west_b:
                continue
            if abs(mid_year[a] - mid_year[b_id]) > 100:
                continue
            sa, sb = base_scores[a], base_scores[b_id]
            if sa["n"] < 3 or sb["n"] < 3:
                continue
            comparable_pairs.append((a, b_id))
            base_sep = (sa["ci_high"] < sb["ci_low"]) or (sb["ci_high"] < sa["ci_low"])
            diffs = []
            for key, label, _ in spec_defs[1:]:
                qa = spec_results[key]["curated_scores"][a]
                qb = spec_results[key]["curated_scores"][b_id]
                if not qa or not qb:
                    continue
                sep = (qa["ci_high"] < qb["ci_low"]) or (qb["ci_high"] < qa["ci_low"])
                if sep != base_sep:
                    diffs.append({"spec": key, "label": label, "separated": sep})
            if diffs:
                pair_flips.append(
                    {
                        "pair": [name_map[a], name_map[b_id]],
                        "ids": [a, b_id],
                        "baseline_separated": base_sep,
                        "changes": diffs,
                    }
                )

    output = {
        "specs": spec_results,
        "summary": {
            "curated_commanders_tested": len(curated_ids),
            "comparable_pairs_tested": len(comparable_pairs),
            "sign_flip_count": len(sign_flips),
            "pair_flip_count": len(pair_flips),
        },
        "sign_flips": sign_flips,
        "pair_flips": pair_flips,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {OUT_PATH}")
    print(
        f"Comparable pairs: {len(comparable_pairs)}, "
        f"sign flips: {len(sign_flips)}, pair flips: {len(pair_flips)}"
    )
    for sf in sign_flips:
        print(f"  SIGN FLIP: {sf['name_zh']} ({sf['baseline_class']}) -> {[c['spec'] + ':' + c['new_class'] for c in sf['changes']]}")
    for pf in pair_flips:
        print(f"  PAIR FLIP: {pf['pair'][0]} vs {pf['pair'][1]} (base_sep={pf['baseline_separated']}) -> {[c['spec'] + ':' + str(c['separated']) for c in pf['changes']]}")


if __name__ == "__main__":
    main()
