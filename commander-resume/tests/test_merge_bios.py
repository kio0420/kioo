import json
import pytest
import os

def test_bundle_exists():
    out_path = "/home/antigravity/commander-resume/data/site/commanders_bundle.json"
    assert os.path.exists(out_path), "commanders_bundle.json does not exist"

def test_bundle_structure():
    out_path = "/home/antigravity/commander-resume/data/site/commanders_bundle.json"
    with open(out_path, "r", encoding="utf-8") as f:
        bundle = json.load(f)
        
    assert "meta" in bundle
    assert "commanders" in bundle
    
    commanders = bundle["commanders"]
    # 1. 正好 30 位將領
    assert len(commanders) == 30, f"Expected 30 commanders, got {len(commanders)}"
    
    for cmd in commanders:
        # 2. 無 rank 欄位 (check keys recursively or top-level)
        for key in cmd.keys():
            assert "rank" not in key.lower(), f"Forbidden rank field '{key}' found in commander {cmd.get('commander_id')}"
            
        # 3. 每位將領皆有至少 1 場 model_eligible 戰役
        battles = cmd.get("battles", [])
        eligible_battles = [b for b in battles if b.get("model_eligible") is True]
        assert len(eligible_battles) >= 1, f"Commander {cmd.get('commander_id')} has 0 model_eligible battles"
        
        # 4. 每位將領皆有非空 war_crimes_and_controversies.summary
        wcc = cmd.get("war_crimes_and_controversies")
        assert wcc is not None, f"Commander {cmd.get('commander_id')} missing war_crimes_and_controversies"
        summary = wcc.get("summary")
        assert isinstance(summary, str) and len(summary.strip()) > 0, f"Commander {cmd.get('commander_id')} has empty war_crimes_and_controversies.summary"
        
        # 5. 所有 source_id 有效 (存在於 sources 陣列中)
        sources = cmd.get("sources", [])
        source_ids = {s.get("source_id") for s in sources}
        
        for field in ["birth_death_source_id", "allegiance_source_id"]:
            sid = cmd.get(field)
            if sid:
                assert sid in source_ids, f"Commander {cmd.get('commander_id')} field {field}={sid} not in sources"
                
        me = cmd.get("military_education")
        if me and me.get("source_id"):
            assert me["source_id"] in source_ids
            
        for pos in cmd.get("positions", []):
            if pos.get("source_id"):
                assert pos["source_id"] in source_ids
                
        pwf = cmd.get("post_war_fate")
        if pwf and pwf.get("source_id"):
            assert pwf["source_id"] in source_ids
            
        if wcc.get("source_id"):
            assert wcc["source_id"] in source_ids
            
        for item in wcc.get("items", []):
            if item.get("source_id"):
                assert item["source_id"] in source_ids
