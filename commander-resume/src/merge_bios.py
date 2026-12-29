import os
import json
import glob
import pandas as pd

def merge_and_validate():
    bios_dir = "/home/antigravity/commander-resume/data/bios"
    bio_files = glob.glob(os.path.join(bios_dir, "Q*.json"))
    
    assert len(bio_files) == 30, f"Expected 30 bio files, found {len(bio_files)}"
    
    bios_data = []
    for fpath in bio_files:
        with open(fpath, "r", encoding="utf-8") as f:
            data = json.load(f)
        
        # 1. 必填欄位齊全
        assert "commander_id" in data
        assert "name_en" in data
        assert "name_zh" in data
        assert "birth_year" in data
        assert "death_year" in data
        assert isinstance(data["death_year"], int), f"death_year must be int for {data.get('commander_id')}"
        
        # war_crimes_and_controversies 非空
        wcc = data.get("war_crimes_and_controversies")
        assert wcc is not None, f"war_crimes_and_controversies missing for {data['commander_id']}"
        assert "summary" in wcc and isinstance(wcc["summary"], str) and len(wcc["summary"].strip()) > 0, \
            f"war_crimes_and_controversies.summary empty for {data['commander_id']}"
            
        # 所有 source_id 皆存在於各自的 sources 陣列
        source_ids = {s["source_id"] for s in data.get("sources", [])}
        
        # Check specific fields referencing source_id
        if data.get("birth_death_source_id"):
            assert data["birth_death_source_id"] in source_ids, f"birth_death_source_id not in sources for {data['commander_id']}"
        if data.get("allegiance_source_id"):
            assert data["allegiance_source_id"] in source_ids, f"allegiance_source_id not in sources for {data['commander_id']}"
        if data.get("military_education", {}).get("source_id"):
            assert data["military_education"]["source_id"] in source_ids, f"military_education.source_id not in sources for {data['commander_id']}"
        for pos in data.get("positions", []):
            if pos.get("source_id"):
                assert pos["source_id"] in source_ids, f"position source_id not in sources for {data['commander_id']}"
        if data.get("post_war_fate", {}).get("source_id"):
            assert data["post_war_fate"]["source_id"] in source_ids, f"post_war_fate.source_id not in sources for {data['commander_id']}"
        if wcc.get("source_id"):
            assert wcc["source_id"] in source_ids, f"wcc source_id not in sources for {data['commander_id']}"
        for item in wcc.get("items", []):
            if item.get("source_id"):
                assert item["source_id"] in source_ids, f"wcc item source_id not in sources for {data['commander_id']}"
                
        bios_data.append(data)
        
    # Load model scores
    scores_path = "/home/antigravity/commander-resume/data/model/commander_scores.json"
    with open(scores_path, "r", encoding="utf-8") as f:
        scores_data = json.load(f)
    scores_map = {item["commander_id"]: item for item in scores_data["commanders"]}
    
    # Load baseline model
    baseline_path = "/home/antigravity/commander-resume/data/model/baseline_model.json"
    with open(baseline_path, "r", encoding="utf-8") as f:
        baseline_data = json.load(f)
        
    # Load CSVs
    cb_df = pd.read_csv("/home/antigravity/commander-resume/data/processed/commander_battles.csv")
    bc_df = pd.read_csv("/home/antigravity/commander-resume/data/processed/battles_clean.csv")
    
    # Merge cb and bc on isqno
    merged_battles = pd.merge(cb_df, bc_df, on="isqno", suffixes=("_cb", "_bc"))
    
    commanders_output = []
    for bio in bios_data:
        cid = bio["commander_id"]
        score_info = scores_map.get(cid, {})
        
        # Get battles for this commander
        cmd_b = merged_battles[merged_battles["commander_id"] == cid]
        
        battles_list = []
        model_eligible_count = 0
        for _, row in cmd_b.iterrows():
            # Fields required: isqno, name, year, war, role, side_score, wina_raw, crit, side_force_ratio, log_side_force_ratio, has_fortification, terra1, theater_region, is_western_theater, co_commander_count, battle_weight, is_joint_command, is_top_level, model_eligible, expected_score
            # Note: bc_df has 'year' as well or cb_df has 'year'
            year_val = row.get("year_bc") if "year_bc" in row and not pd.isna(row["year_bc"]) else row.get("year_cb", row.get("year"))
            
            # expected_score might be in baseline_model battle_predictions or computed. Let's check baseline_model['battle_predictions']
            isqno_val = str(row["isqno"])
            # Find expected_score from baseline_model battle_predictions if available
            exp_score = None
            for bp in baseline_data.get("battle_predictions", []):
                if str(bp.get("isqno")) == isqno_val:
                    exp_score = bp.get("expected_score") or bp.get("predicted_score")
                    break
            
            is_eligible = bool(row.get("model_eligible_bc", row.get("model_eligible_cb", row.get("model_eligible", False))))
            if is_eligible:
                model_eligible_count += 1
                
            battle_dict = {
                "isqno": row["isqno"],
                "name": row.get("name", ""),
                "year": int(year_val) if not pd.isna(year_val) else None,
                "war": row.get("war", ""),
                "role": row.get("role", ""),
                "side_score": row.get("side_score"),
                "wina_raw": row.get("wina_raw"),
                "crit": row.get("crit"),
                "side_force_ratio": row.get("side_force_ratio"),
                "log_side_force_ratio": row.get("log_side_force_ratio"),
                "has_fortification": row.get("has_fortification"),
                "terra1": row.get("terra1"),
                "theater_region": row.get("theater_region"),
                "is_western_theater": row.get("is_western_theater"),
                "co_commander_count": row.get("co_commander_count"),
                "battle_weight": row.get("battle_weight"),
                "is_joint_command": row.get("is_joint_command"),
                "is_top_level": row.get("is_top_level"),
                "model_eligible": is_eligible,
                "expected_score": exp_score
            }
            battles_list.append(battle_dict)
            
        assert model_eligible_count > 0, f"Commander {cid} has 0 model_eligible battles!"
        
        commander_entry = {
            "commander_id": cid,
            "name_en": bio["name_en"],
            "name_zh": bio["name_zh"],
            "birth_year": bio["birth_year"],
            "death_year": bio["death_year"],
            "allegiance": bio["allegiance"],
            "region_group": bio["region_group"],
            "command_level_note": bio.get("command_level_note"),
            "military_education": bio.get("military_education"),
            "positions": bio.get("positions", []),
            "post_war_fate": bio.get("post_war_fate"),
            "war_crimes_and_controversies": bio.get("war_crimes_and_controversies"),
            "contradictions": bio.get("contradictions", []),
            "sources": bio.get("sources", []),
            # Scores metrics
            "effective_battles": score_info.get("effective_battles"),
            "raw_mean": score_info.get("raw_mean"),
            "shrunk_mean": score_info.get("shrunk_mean"),
            "ci_low": score_info.get("ci_low"),
            "ci_high": score_info.get("ci_high"),
            "low_sample_warning": score_info.get("low_sample_warning"),
            "battles": battles_list
        }
        
        # Verify no rank field
        for k in commander_entry.keys():
            assert "rank" not in k.lower(), f"Forbidden rank field found: {k}"
            
        commanders_output.append(commander_entry)
        
    assert len(commanders_output) == 30
    
    meta_block = {
        "total_commanders": len(commanders_output),
        "models": baseline_data.get("models"),
        "shrinkage": baseline_data.get("shrinkage"),
        "dataset_summary": {
            "total_battles": 660,
            "western_theater_pct": 73.33,
            "ww1_ww2_pct": 47.88
        }
    }
    
    bundle = {
        "meta": meta_block,
        "commanders": commanders_output
    }
    
    os.makedirs("/home/antigravity/commander-resume/data/site", exist_ok=True)
    out_path = "/home/antigravity/commander-resume/data/site/commanders_bundle.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(bundle, f, ensure_ascii=False, indent=2)
        
    print(f"Successfully generated {out_path} with {len(commanders_output)} commanders.")

if __name__ == "__main__":
    merge_and_validate()
