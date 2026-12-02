#!/usr/bin/env bash
# Rebuild public/china-map/data/transport/ (roads, railways, stations for north, northeast,
# central and south China) from OpenStreetMap extracts. Needs Node 22, Python 3 with pip, and network access to
# download.openstreetmap.fr and the npm / PyPI registries. Downloads stay in the scratch dir.
#   bash china-map/tools/osm.sh
#   WORK=/some/dir bash china-map/tools/osm.sh     # reuse earlier downloads
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../public/china-map/data/transport"
WORK="${WORK:-$(mktemp -d)}"
echo "work dir: $WORK"
mkdir -p "$WORK/pbf" "$WORK/osm" "$WORK/tools"
# 华北 + 东北 + 华中 + 华南
REGIONS="beijing tianjin hebei shanxi inner_mongolia liaoning jilin heilongjiang henan hubei hunan guangdong guangxi hainan hong_kong macau"
BASE=https://download.openstreetmap.fr/extracts/asia/china

if [ ! -d "$WORK/tools/node_modules/mapshaper" ]; then
  (cd "$WORK/tools" && npm init -y >/dev/null && npm install --ignore-scripts --no-audit --no-fund mapshaper@0.6.102)
fi
[ -x "$WORK/venv/bin/python" ] || { python3 -m venv "$WORK/venv" && "$WORK/venv/bin/pip" install -q osmium==4.0.2; }
M="$WORK/tools/node_modules/.bin/mapshaper"

cd "$WORK/pbf"
for r in $REGIONS; do
  [ -f "$r.osm.pbf" ] && md5sum -c --status "$r.osm.pbf.md5" 2>/dev/null && continue
  curl -sSf -o "$r.osm.pbf" "$BASE/$r.osm.pbf"
  curl -sSf -o "$r.osm.pbf.md5" "$BASE/$r.osm.pbf.md5"
  md5sum -c "$r.osm.pbf.md5"
done
DATE=$(date -u -r guangdong.osm.pbf +%Y-%m-%d)

cd "$WORK/osm"
"$WORK/venv/bin/python" -I "$HERE/osm_extract.py" . $(for r in $REGIONS; do echo "$WORK/pbf/$r.osm.pbf"; done)
# overview (zoom < 9): motorways and national trunk roads (G…), heavily simplified
"$M" -i roads_raw.geojson -filter 'k=="m" || (k=="t" && /^G\d/.test(this.properties.r || ""))' -dissolve k,r -simplify interval=800 -o roads_overview.json precision=0.001
# detail (zoom >= 9): all three classes, lightly simplified, in 1° tiles
"$M" -i roads_raw.geojson -simplify interval=10 -o roads_detail.json precision=0.00001
"$M" -i rail_raw.geojson -dissolve k,n -simplify interval=30 -o rail.json precision=0.00001

rm -rf "$OUT"; mkdir -p "$OUT"
TILES=$(node "$HERE/osm_tiles.mjs" roads_detail.json "$OUT")
cp roads_overview.json "$OUT/roads_overview.json"
cp rail.json "$OUT/rail.json"
"$M" -i stations_raw.geojson -o "$OUT/stations.json" precision=0.00001
node -e '
const [date, tiles] = process.argv.slice(1);
process.stdout.write(JSON.stringify({ source: "OpenStreetMap (ODbL), download.openstreetmap.fr extracts", date,
  regions: ["北京", "天津", "河北", "山西", "内蒙古", "辽宁", "吉林", "黑龙江", "河南", "湖北", "湖南", "广东", "广西", "海南", "香港", "澳门"],
  files: ["roads_overview.json", "rail.json", "stations.json"], tiles: JSON.parse(tiles) }));
' "$DATE" "$TILES" > "$OUT/index.json"
du -sh "$OUT"; ls "$OUT/roads" | wc -l
