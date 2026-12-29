"""Clean CDB90 relational tables and perform commander disambiguation.

Reads strictly from data/raw/cdb13/data/relational/ (read-only) and writes:
- data/processed/battles_clean.csv
- data/processed/commanders_map.csv
- data/processed/commander_battles.csv
- data/processed/cleaning_log.json

Strictly uses commander_links.csv for disambiguation and NEVER reads or depends
on commanders.uri (which contains 48 known mislinks per data_notes.csv).
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RAW_DIR = REPO_ROOT / "data" / "raw" / "cdb13" / "data" / "relational"
DEFAULT_OUT_DIR = REPO_ROOT / "data" / "processed"

FORTIFICATION_TRUE_CODES = frozenset({"FD", "PD"})
FORTIFICATION_FALSE_CODES = frozenset({"HD", "DL", "WD"})

WINA_SCORE_MAP: dict[str, float] = {
    "1": 1.0,
    "0": 0.5,
    "-1": 0.0,
}

WESTERN_THEATER_REGIONS = frozenset({"Europe", "North America"})

EUROPE_LOCNS = frozenset(
    {
        "ANHALT",
        "AUSTRIA",
        "AUSTRIA AND ITALY",
        "AUSTRIAN GALICIA",
        "AUSTRIAN NETHERLANDS",
        "BAVARIA",
        "BELGIUM",
        "BOHEMIA",
        "BRANDENBURG",
        "BRUNSWICK",
        "ENGLAND",
        "EUROPEAN TURKEY",
        "FINLAND",
        "FRANCE",
        "FRANCONIA",
        "GERMANY",
        "GERMANY AND FRANCE",
        "GERMANY AND RUSSIAN POLAND",
        "HESSE",
        "HONAOVER",
        "HUNGARY",
        "IRELAND",
        "ITALY",
        "KINGDOM OF HUNGARY",
        "LOMBARDY",
        "LUXEMBOURG",
        "MORAVIA",
        "NETHERLANDS",
        "NORTH ITALY",
        "NORTHWEST EUROPE",
        "PALATINATE",
        "PIEDMONT",
        "POLAND",
        "PORTUGAL",
        "PRUSSIA",
        "RHINELAND",
        "RUSSIA",
        "RUSSIAN POLAND",
        "SAXONY",
        "SCOTLAND",
        "SERBIA",
        "SILESIA",
        "SOVIET UNION",
        "SPAIN",
        "SPANISH FLANDERS",
        "SPANISH NETHERLANDS",
        "SWABIA",
        "SWITZERLAND",
        "THE CRIMEA",
        "USSR",
        "VENETIA",
        "WESTPHALIA",
        "WUERTTEMBERG",
    }
)

MIDDLE_EAST_NORTH_AFRICA_LOCNS = frozenset(
    {
        "EGYPT",
        "GOLAN",
        "JORDAN",
        "LEBANON",
        "MESOPOTAMIA",
        "PALESTINE",
        "SINAI",
        "SYRIA",
        "TUNISIA",
        "TURKEY",
        "WEST BANK",
    }
)

NORTH_AMERICA_LOCNS = frozenset(
    {
        "ALABAMA",
        "CANADA",
        "GEORGIA",
        "KENTUCKY",
        "LOUISIANA",
        "MARYLAND",
        "MASSACHUSETTS",
        "MISSISSIPPI",
        "MISSOURI",
        "NEW JERSEY",
        "NEW YORK",
        "NORTH CAROLINA",
        "PENNSYLVANIA",
        "SOUTH CAROLINA",
        "TENNESSEE",
        "TEXAS",
        "VIRGINIA",
    }
)

ASIA_PACIFIC_LOCNS = frozenset(
    {
        "BENGAL",
        "JAPAN",
        "KOREA",
        "MALAYA",
        "MANCHURIA",
        "OKINAWA",
        "VIET NAM",
    }
)

LATIN_AMERICA_CARIBBEAN_LOCNS = frozenset(
    {
        "COLUMBIA",
        "CUBA",
        "MEXICO",
        "PERU",
        "QUITO",
        "VENEZUELA",
    }
)

SUB_SAHARAN_AFRICA_LOCNS = frozenset(
    {
        "ETHIOPIA",
        "SOUTH AFRICA",
        "THE SUDAN",
        "TRANSVAAL",
        "ZULULAND",
    }
)

LOCN_TO_THEATER_REGION: dict[str, str] = {
    **{loc: "Europe" for loc in EUROPE_LOCNS},
    **{loc: "Middle East & North Africa" for loc in MIDDLE_EAST_NORTH_AFRICA_LOCNS},
    **{loc: "North America" for loc in NORTH_AMERICA_LOCNS},
    **{loc: "Asia-Pacific" for loc in ASIA_PACIFIC_LOCNS},
    **{loc: "Latin America & Caribbean" for loc in LATIN_AMERICA_CARIBBEAN_LOCNS},
    **{loc: "Sub-Saharan Africa" for loc in SUB_SAHARAN_AFRICA_LOCNS},
}

RANK_PREFIX_RE = re.compile(
    r"^(?:GFM|FM|GEN|LG|MG|BG|LCOL|COL|MAJ|CPT|CAPT|MARSHAL|ADM)\s+",
    flags=re.IGNORECASE,
)


def clean_commander_name(raw_name: str) -> str:
    """Normalize raw commander string by collapsing whitespace, stripping rank, and title-casing."""
    collapsed = " ".join(raw_name.strip().split())
    stripped = RANK_PREFIX_RE.sub("", collapsed)
    return stripped.title()


def make_unlinked_commander_id(cleaned_name: str) -> str:
    """Create a deterministic ID from a cleaned unlinked commander name."""
    slug = re.sub(r"[^a-z0-9]+", "_", cleaned_name.lower()).strip("_")
    return f"unlinked_{slug}"


def encode_has_fortification(post1: str) -> Any:
    """Map primary defensive posture post1 to has_fortification boolean or pd.NA."""
    if post1 in FORTIFICATION_TRUE_CODES:
        return True
    if post1 in FORTIFICATION_FALSE_CODES:
        return False
    if post1 == "":
        return pd.NA
    raise ValueError(f"Unexpected post1 value: {post1!r}")


def map_theater_region(locn: str) -> str:
    """Map CDB90 locn value to one of six standardized theater regions."""
    if locn not in LOCN_TO_THEATER_REGION:
        raise ValueError(f"Unmapped locn value: {locn!r}")
    return LOCN_TO_THEATER_REGION[locn]


def build_battles_clean(raw_dir: Path) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Build the 660-row battles_clean DataFrame and battle-level audit stats."""
    battles = pd.read_csv(raw_dir / "battles.csv", dtype=str, keep_default_na=False)
    belligerents = pd.read_csv(
        raw_dir / "belligerents.csv", dtype=str, keep_default_na=False
    )
    durations = pd.read_csv(
        raw_dir / "battle_durations.csv", dtype=str, keep_default_na=False
    )
    terrain = pd.read_csv(raw_dir / "terrain.csv", dtype=str, keep_default_na=False)
    weather = pd.read_csv(raw_dir / "weather.csv", dtype=str, keep_default_na=False)

    # Extract attacker (attacker == "1") and defender (attacker == "0") strength.
    att_str_df = belligerents[belligerents["attacker"] == "1"][["isqno", "str"]].rename(
        columns={"str": "attacker_str_raw"}
    )
    def_str_df = belligerents[belligerents["attacker"] == "0"][["isqno", "str"]].rename(
        columns={"str": "defender_str_raw"}
    )

    terrain_primary = terrain[terrain["terrano"] == "1"][
        ["isqno", "terra1", "terra2"]
    ]
    weather_primary = weather[weather["wxno"] == "1"][["isqno", "wx1", "wx2"]]

    df = (
        battles[["isqno", "name", "war", "locn", "parent", "wina", "crit", "post1", "fortsa"]]
        .merge(durations[["isqno", "datetime"]], on="isqno", how="left", validate="one_to_one")
        .merge(att_str_df, on="isqno", how="left", validate="one_to_one")
        .merge(def_str_df, on="isqno", how="left", validate="one_to_one")
        .merge(terrain_primary, on="isqno", how="left", validate="one_to_one")
        .merge(weather_primary, on="isqno", how="left", validate="one_to_one")
    )

    # Convert identifiers and dates.
    df["isqno"] = df["isqno"].astype(int)
    df = df.sort_values("isqno", kind="mergesort").reset_index(drop=True)

    df["year"] = df["datetime"].str.slice(0, 4).astype(int)
    df["century"] = (df["year"] // 100) + 1

    df["is_top_level"] = df["parent"] == ""
    df["parent"] = pd.to_numeric(df["parent"], errors="coerce").astype("Int64")

    # Outcome encoding.
    df["wina_raw"] = pd.to_numeric(df["wina"], errors="coerce").astype("Int64")
    df["attacker_score"] = df["wina"].map(WINA_SCORE_MAP).astype("float64")
    df["crit"] = df["crit"].astype(int)

    # Force strength and ratios.
    df["attacker_str"] = pd.to_numeric(df["attacker_str_raw"], errors="coerce").astype(
        "float64"
    )
    df["defender_str"] = pd.to_numeric(df["defender_str_raw"], errors="coerce").astype(
        "float64"
    )

    valid_strength = (
        df["attacker_str"].notna()
        & df["defender_str"].notna()
        & (df["attacker_str"] > 0)
        & (df["defender_str"] > 0)
    )
    df["force_ratio"] = np.where(
        valid_strength, df["attacker_str"] / df["defender_str"], np.nan
    )
    df["log_force_ratio"] = np.where(
        valid_strength, np.log(df["force_ratio"]), np.nan
    )

    # Fortification, terrain, and weather.
    df["post1"] = df["post1"].replace("", pd.NA)
    df["fortsa"] = pd.to_numeric(df["fortsa"], errors="coerce").astype("Int64")
    df["has_fortification"] = (
        df["post1"]
        .fillna("")
        .map(encode_has_fortification)
        .astype("boolean")
    )

    for col in ("terra1", "terra2", "wx1", "wx2"):
        df[col] = df[col].replace("", pd.NA)

    # Geographic / theater bias flags.
    df["theater_region"] = df["locn"].map(map_theater_region)
    df["is_western_theater"] = df["theater_region"].isin(WESTERN_THEATER_REGIONS)

    # Eligibility flag for baseline modeling.
    df["model_eligible"] = (
        df["is_top_level"]
        & df["attacker_score"].notna()
        & (df["attacker_str"] > 0)
        & (df["defender_str"] > 0)
    )

    ordered_cols = [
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
        "locn",
        "theater_region",
        "is_western_theater",
        "model_eligible",
    ]
    battles_clean = df[ordered_cols].copy()

    sub_battles_isqno = battles_clean.loc[~battles_clean["is_top_level"], "isqno"].tolist()
    missing_wina_isqno = battles_clean.loc[
        battles_clean["wina_raw"].isna(), "isqno"
    ].tolist()
    missing_str_isqno = battles_clean.loc[
        battles_clean["attacker_str"].isna() | battles_clean["defender_str"].isna(),
        "isqno",
    ].tolist()

    audit = {
        "total_battles": int(len(battles_clean)),
        "top_level_battles": int(battles_clean["is_top_level"].sum()),
        "sub_battles_excluded_non_top_level": {
            "count": len(sub_battles_isqno),
            "isqnos": sub_battles_isqno,
        },
        "missing_wina_excluded": {
            "count": len(missing_wina_isqno),
            "isqnos": missing_wina_isqno,
        },
        "missing_strength_excluded": {
            "count": len(missing_str_isqno),
            "isqnos": missing_str_isqno,
        },
        "total_excluded_from_model": int((~battles_clean["model_eligible"]).sum()),
        "model_eligible_battles": int(battles_clean["model_eligible"].sum()),
        "wina_raw_distribution": {
            str(k): int(v)
            for k, v in battles_clean["wina_raw"]
            .astype(object)
            .fillna("null")
            .value_counts()
            .items()
        },
        "crit_distribution": {
            str(k): int(v)
            for k, v in battles_clean["crit"].value_counts().sort_index().items()
        },
        "has_fortification_distribution": {
            str(k): int(v)
            for k, v in battles_clean["has_fortification"]
            .astype(object)
            .fillna("null")
            .value_counts()
            .items()
        },
        "theater_region_distribution": {
            str(k): int(v)
            for k, v in battles_clean["theater_region"].value_counts().items()
        },
        "is_western_theater_distribution": {
            str(k): int(v)
            for k, v in battles_clean["is_western_theater"].value_counts().items()
        },
        "missing_values_per_column": {
            col: int(battles_clean[col].isna().sum()) for col in ordered_cols
        },
    }
    return battles_clean, audit


def build_commanders_tables(
    raw_dir: Path, battles_clean: pd.DataFrame
) -> tuple[pd.DataFrame, pd.DataFrame, dict[str, Any]]:
    """Build commanders_map and commander_battles using commander_links.csv only.

    Explicitly ignores commanders.uri via usecols so that the known-faulty uri
    column is never read from disk or referenced in memory.
    """
    cmd_raw = pd.read_csv(
        raw_dir / "commanders.csv",
        usecols=["isqno", "attacker", "actors", "commanders"],
        dtype=str,
        keep_default_na=False,
    )
    links = pd.read_csv(
        raw_dir / "commander_links.csv", dtype=str, keep_default_na=False
    )

    total_raw_rows = int(len(cmd_raw))
    empty_placeholder_rows = int((cmd_raw["commanders"] == "").sum())
    cmd_non_empty = cmd_raw[cmd_raw["commanders"] != ""].copy()

    merged = cmd_non_empty.merge(
        links,
        on=["isqno", "attacker", "commanders"],
        how="left",
        validate="one_to_one",
    )

    merged["isqno"] = merged["isqno"].astype(int)
    merged["role"] = np.where(merged["attacker"] == "1", "attacker", "defender")
    merged["is_linked"] = merged["wikidata_id"].notna() & (merged["wikidata_id"] != "")

    # Assign commander_id, commander_name, and link_uri.
    fallback_label_count = 0
    commander_ids: list[str] = []
    commander_names: list[str] = []
    link_uris: list[Any] = []

    for row in merged.itertuples(index=False):
        if row.is_linked:
            qid = row.wikidata_id
            commander_ids.append(qid)
            if row.wikidata_label:
                commander_names.append(row.wikidata_label)
            else:
                fallback_label_count += 1
                commander_names.append(clean_commander_name(row.commanders))
            link_uris.append(f"https://www.wikidata.org/wiki/{qid}")
        else:
            cleaned = clean_commander_name(row.commanders)
            commander_ids.append(make_unlinked_commander_id(cleaned))
            commander_names.append(cleaned)
            link_uris.append(pd.NA)

    merged["commander_id"] = commander_ids
    merged["commander_name"] = commander_names
    merged["link_uri"] = link_uris

    # Verify no unlinked ID collides with a linked ID or another distinct unlinked raw name.
    unlinked_sub = merged[~merged["is_linked"]]
    unlinked_collision_check = (
        unlinked_sub.groupby("commander_id")["commanders"].nunique().max()
    )
    if pd.notna(unlinked_collision_check) and unlinked_collision_check > 1:
        raise ValueError("Unlinked commander_id collision detected after cleaning.")

    # Co-commander weighting per (isqno, role).
    co_counts = (
        merged.groupby(["isqno", "role"])["commander_id"]
        .transform("count")
        .astype(int)
    )
    merged["co_commander_count"] = co_counts
    merged["battle_weight"] = 1.0 / merged["co_commander_count"]
    merged["is_joint_command"] = merged["co_commander_count"] > 1

    # Join battle-level context from battles_clean.
    battle_cols = battles_clean[
        [
            "isqno",
            "year",
            "attacker_score",
            "force_ratio",
            "log_force_ratio",
            "is_top_level",
            "model_eligible",
        ]
    ]
    cb = merged.merge(battle_cols, on="isqno", how="left", validate="many_to_one")

    cb["side_score"] = np.where(
        cb["role"] == "attacker",
        cb["attacker_score"],
        1.0 - cb["attacker_score"],
    )
    cb["side_force_ratio"] = np.where(
        cb["role"] == "attacker",
        cb["force_ratio"],
        np.where(
            cb["force_ratio"].notna() & (cb["force_ratio"] > 0),
            1.0 / cb["force_ratio"],
            np.nan,
        ),
    )
    cb["log_side_force_ratio"] = np.where(
        cb["side_force_ratio"].notna() & (cb["side_force_ratio"] > 0),
        np.log(cb["side_force_ratio"]),
        np.nan,
    )

    cb = cb.sort_values(
        ["isqno", "role", "commander_id"], kind="mergesort"
    ).reset_index(drop=True)

    commander_battles_cols = [
        "commander_id",
        "commander_name",
        "link_uri",
        "isqno",
        "year",
        "role",
        "side_score",
        "side_force_ratio",
        "log_side_force_ratio",
        "co_commander_count",
        "battle_weight",
        "is_joint_command",
        "is_top_level",
        "model_eligible",
    ]
    commander_battles = cb[commander_battles_cols].copy()

    # Build commanders_map.csv (one row per unique commander_id).
    def _join_unique(series: pd.Series) -> Any:
        vals = sorted({str(v) for v in series if pd.notna(v) and str(v) != ""})
        return "; ".join(vals) if vals else pd.NA

    def _first_non_empty(series: pd.Series) -> Any:
        for v in series:
            if pd.notna(v) and str(v) != "":
                return v
        return pd.NA

    map_rows = []
    for cid, grp in cb.groupby("commander_id", sort=True):
        map_rows.append(
            {
                "commander_id": cid,
                "commander_name": _first_non_empty(grp["commander_name"]),
                "link_uri": _first_non_empty(grp["link_uri"]),
                "wikidata_id": _first_non_empty(grp["wikidata_id"]),
                "wikipedia_url": _first_non_empty(grp["wikipedia_url"]),
                "is_linked": bool(grp["is_linked"].all()),
                "confidence": _join_unique(grp["confidence"]),
                "raw_names": _join_unique(grp["commanders"]),
                "battle_count": int(len(grp)),
                "top_level_battle_count": int(grp["is_top_level"].sum()),
                "model_eligible_battle_count": int(grp["model_eligible"].sum()),
                "effective_battle_weight": float(grp["battle_weight"].sum()),
                "model_eligible_effective_weight": float(
                    grp.loc[grp["model_eligible"], "battle_weight"].sum()
                ),
                "first_year": int(grp["year"].min()),
                "last_year": int(grp["year"].max()),
            }
        )
    commanders_map = pd.DataFrame(map_rows).sort_values(
        "commander_id", kind="mergesort"
    ).reset_index(drop=True)

    # Disambiguation & joint-command statistics.
    side_counts = cb.groupby(["isqno", "role"]).size()
    joint_side_dist = side_counts.value_counts().sort_index().to_dict()
    battles_with_joint = int(
        side_counts[side_counts > 1].index.get_level_values(0).nunique()
    )

    linked_rows = int(cb["is_linked"].sum())
    unlinked_rows = int((~cb["is_linked"]).sum())
    unique_linked = int(commanders_map["is_linked"].sum())
    unique_unlinked = int((~commanders_map["is_linked"]).sum())
    unique_total = int(len(commanders_map))

    cmd_audit = {
        "commander_disambiguation": {
            "raw_commanders_rows": total_raw_rows,
            "empty_placeholder_rows_excluded": empty_placeholder_rows,
            "non_empty_commander_battle_rows": int(len(commander_battles)),
            "linked_rows": linked_rows,
            "unlinked_rows": unlinked_rows,
            "row_coverage_rate": round(linked_rows / len(commander_battles), 6),
            "unique_commanders_total": unique_total,
            "unique_linked_commanders": unique_linked,
            "unique_unlinked_commanders": unique_unlinked,
            "unique_commander_coverage_rate": round(unique_linked / unique_total, 6),
            "wikidata_labels_missing_fallback_rows": fallback_label_count,
            "wikipedia_urls_missing_in_links_rows": int(
                (cb["is_linked"] & (cb["wikipedia_url"] == "")).sum()
            ),
            "confidence_distribution_rows": {
                str(k): int(v)
                for k, v in cb.loc[cb["is_linked"], "confidence"]
                .value_counts()
                .items()
            },
        },
        "joint_command_stats": {
            "total_battle_sides": int(len(battles_clean) * 2),
            "sides_with_zero_commanders": empty_placeholder_rows,
            "sides_with_at_least_one_commander": int(len(side_counts)),
            "co_commander_count_distribution_sides": {
                str(k): int(v) for k, v in joint_side_dist.items()
            },
            "joint_command_sides": int((side_counts > 1).sum()),
            "battles_with_any_joint_command": battles_with_joint,
            "sum_battle_weight_all": float(
                math.fsum(commander_battles["battle_weight"])
            ),
            "sum_battle_weight_model_eligible": float(
                math.fsum(
                    commander_battles.loc[
                        commander_battles["model_eligible"], "battle_weight"
                    ]
                )
            ),
        },
    }
    return commanders_map, commander_battles, cmd_audit


def run_cleaning(
    raw_dir: Path = DEFAULT_RAW_DIR, out_dir: Path = DEFAULT_OUT_DIR
) -> dict[str, Any]:
    """Execute full deterministic cleaning pipeline and write processed artifacts."""
    out_dir.mkdir(parents=True, exist_ok=True)

    version_text = (raw_dir / "version.csv").read_text(encoding="utf-8").strip().splitlines()
    cdb_version = version_text[-1].strip().strip('"') if version_text else "unknown"

    battles_clean, battle_audit = build_battles_clean(raw_dir)
    commanders_map, commander_battles, cmd_audit = build_commanders_tables(
        raw_dir, battles_clean
    )

    battles_clean.to_csv(out_dir / "battles_clean.csv", index=False)
    commanders_map.to_csv(out_dir / "commanders_map.csv", index=False)
    commander_battles.to_csv(out_dir / "commander_battles.csv", index=False)

    cleaning_log: dict[str, Any] = {
        "source_dataset": {
            "name": "CDB90 (CDB13)",
            "version": cdb_version,
            "raw_dir": str(raw_dir.relative_to(REPO_ROOT))
            if raw_dir.is_relative_to(REPO_ROOT)
            else str(raw_dir),
        },
        "transformation_rules": {
            "is_top_level": "True when battles.parent is empty/null, else False.",
            "year": "Parsed from battle_durations.datetime[:4] as integer.",
            "century": "(year // 100) + 1 (e.g., 1600-1699 -> 17, 1900-1982 -> 20).",
            "attacker_score": {
                "1": 1.0,
                "0": 0.5,
                "-1": 0.0,
                "missing": None,
            },
            "side_score": "attacker receives attacker_score; defender receives 1.0 - attacker_score (NaN when missing).",
            "force_ratio": "attacker_str / defender_str (NaN when either strength is missing or <= 0).",
            "log_force_ratio": "ln(force_ratio).",
            "has_fortification": {
                "rule": "Derived from battles.post1 primary defensive posture.",
                "true_codes": sorted(FORTIFICATION_TRUE_CODES),
                "false_codes": sorted(FORTIFICATION_FALSE_CODES),
                "missing_value": None,
                "rationale": "FD (Fortified defense) and PD (Prepared defense) denote fortified/prepared field defenses; HD (Hasty defense), DL (Delaying action), and WD (Withdrawal) denote hasty or non-fortified postures.",
            },
            "terrain_and_weather": "Primary records selected from terrain.csv (terrano == 1) for terra1/terra2 and weather.csv (wxno == 1) for wx1/wx2.",
            "theater_region": {
                "rule": "Deterministic mapping of all 99 CDB90 battles.locn values verified against battle_coordinates.csv and docs/DATA_AUDIT.md.",
                "regions": {
                    "Europe": sorted(EUROPE_LOCNS),
                    "Middle East & North Africa": sorted(MIDDLE_EAST_NORTH_AFRICA_LOCNS),
                    "North America": sorted(NORTH_AMERICA_LOCNS),
                    "Asia-Pacific": sorted(ASIA_PACIFIC_LOCNS),
                    "Latin America & Caribbean": sorted(LATIN_AMERICA_CARIBBEAN_LOCNS),
                    "Sub-Saharan Africa": sorted(SUB_SAHARAN_AFRICA_LOCNS),
                },
            },
            "is_western_theater": {
                "western_regions": sorted(WESTERN_THEATER_REGIONS),
                "rule": "True if theater_region in {'Europe', 'North America'}, else False.",
            },
            "model_eligible": "is_top_level == True AND attacker_score is not NaN AND attacker_str > 0 AND defender_str > 0.",
            "commander_disambiguation": {
                "source": "Strictly commander_links.csv joined on (isqno, attacker, commanders). commanders.uri is NEVER read or used.",
                "linked_id": "wikidata_id (e.g., Q152025); link_uri = https://www.wikidata.org/wiki/{wikidata_id}.",
                "linked_name": "wikidata_label when non-empty; fallback to rank-stripped title-cased name when wikidata_label is empty.",
                "unlinked_id": "unlinked_<slug> derived deterministically from rank-stripped title-cased name; link_uri = null.",
            },
            "joint_command_weighting": "For m non-empty commanders on the same (isqno, role), co_commander_count = m, battle_weight = 1.0 / m, is_joint_command = (m > 1).",
        },
        "battle_audit": battle_audit,
        **cmd_audit,
        "forbidden_columns_audit": {
            "commanders_uri_read": False,
            "commanders_uri_used": False,
        },
    }

    (out_dir / "cleaning_log.json").write_text(
        json.dumps(cleaning_log, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return cleaning_log


if __name__ == "__main__":
    run_cleaning()
