"""OpenStreetMap（Overpass JSON）轉 GeoJSON，存到 data/osm/（ODbL，不可與其他資料混放）。只用標準函式庫。

用法：python3 -I etl/convert_osm.py <輸出.geojson> <Overpass 回傳的 JSON>
查詢語法與日期見 data/osm/README.md。
"""
import json
import sys
from pathlib import Path

KEEP = ("name", "railway", "abandoned:railway", "disused:railway", "razed:railway", "historic:railway", "usage", "service", "gauge", "highway", "ref", "old_ref")


def convert(data):
    return [{"type": "Feature",
             "properties": {"osm_id": w["id"], **{k: w["tags"][k] for k in KEEP if k in w["tags"]}},
             "geometry": {"type": "LineString", "coordinates": [[round(p["lon"], 6), round(p["lat"], 6)] for p in w["geometry"]]}}
            for w in sorted(data["elements"], key=lambda w: w["id"]) if w["type"] == "way" and len(w.get("geometry", [])) >= 2]


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    features = convert(json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))
    lines = ",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in features)
    Path(sys.argv[1]).write_text('{"type":"FeatureCollection","features":[\n' + lines + "\n]}\n", encoding="utf-8")
    print(f"{len(features)} 筆")
