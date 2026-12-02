#!/usr/bin/env bash
# Rebuild public/china-map/data/transport/ (roads, railways, stations for all of mainland
# China, Hong Kong and Macau) from OpenStreetMap extracts. Needs Node 22, Python 3 with pip, and network access to
# download.openstreetmap.fr and the npm / PyPI registries. Downloads stay in the scratch dir.
#   bash china-map/tools/osm.sh
#   WORK=/some/dir bash china-map/tools/osm.sh     # reuse earlier downloads
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../public/china-map/data/transport"
WORK="${WORK:-$(mktemp -d)}"
echo "work dir: $WORK"
mkdir -p "$WORK/pbf" "$WORK/osm" "$WORK/tools"
# 华北, 东北, 华东, 华中, 华南, 西南, 西北
REGIONS="beijing tianjin hebei shanxi inner_mongolia liaoning jilin heilongjiang
  shanghai jiangsu zhejiang anhui fujian jiangxi shandong
  henan hubei hunan guangdong guangxi hainan hong_kong macau
  chongqing sichuan guizhou yunnan tibet
  shaanxi gansu ningxia qinghai xinjiang"
BASE=https://download.openstreetmap.fr/extracts/asia/china

if [ ! -d "$WORK/tools/node_modules/mapshaper" ]; then
  (cd "$WORK/tools" && npm init -y >/dev/null && npm install --ignore-scripts --no-audit --no-fund mapshaper@0.6.102)
fi
[ -x "$WORK/venv/bin/python" ] || { python3 -m venv "$WORK/venv" && "$WORK/venv/bin/pip" install -q osmium==4.0.2 shapely==2.0.6; }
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
DATA="$HERE/../../public/china-map/data"
"$WORK/venv/bin/python" -I "$HERE/osm_extract.py" . "$DATA/geo.json" "$DATA/admin.json" $(for r in $REGIONS; do echo "$WORK/pbf/$r.osm.pbf"; done)
# overview (zoom < 9): motorways and national trunk roads (G…), heavily simplified
"$M" -i roads_raw.geojson -filter 'k=="m" || (k=="t" && /^G\d/.test(this.properties.r || ""))' -dissolve k,r,i -simplify interval=800 -o roads_overview.json precision=0.001
# detail (zoom >= 9): all three classes, lightly simplified, in 1° tiles
"$M" -i roads_raw.geojson -simplify interval=10 -o roads_detail.json precision=0.00001
"$M" -i rail_raw.geojson -dissolve k,i -simplify interval=30 -o rail.json precision=0.00001
# metro: light simplification (urban detail matters)
"$M" -i metro_raw.geojson -dissolve k,i,c,n -simplify interval=5 -o metro.json precision=0.00001
# rail overview (zoom < 8): named lines only, simplified to 600 m
"$M" -i rail_raw.geojson -filter '!!this.properties.i' -dissolve k,i -simplify interval=600 -o rail_overview.json precision=0.001

rm -rf "$OUT"; mkdir -p "$OUT"
"$M" -i stations_raw.geojson -o stations.json precision=0.00001
# every layer is tiled; the page loads the tiles in view (see app.js loadVisibleTiles)
OVERVIEW=$(node "$HERE/osm_tiles.mjs" roads_overview.json "$OUT" overview 4 k,r,i)
RAILOV=$(node "$HERE/osm_tiles.mjs" rail_overview.json "$OUT" railov 8 k,i)
RAIL=$(node "$HERE/osm_tiles.mjs" rail.json "$OUT" rail 4 k,i)
STATIONS=$(node "$HERE/osm_tiles.mjs" stations.json "$OUT" stations 4 '')
ROADS=$(node "$HERE/osm_tiles.mjs" roads_detail.json "$OUT" roads 1 k,r,i)
METRO=$(node "$HERE/osm_tiles.mjs" metro.json "$OUT" metro 4 k,i,c,n)
"$M" -i mstations_raw.geojson -o mstations.json precision=0.00001
MST=$(node "$HERE/osm_tiles.mjs" mstations.json "$OUT" mstations 4 '')
"$M" -i airports_raw.geojson -o airports.json precision=0.00001
AIR=$(node "$HERE/osm_tiles.mjs" airports.json "$OUT" airports 16 '')
INFO=$(node "$HERE/osm_info.mjs" . "$OUT")
node -e '
const [date, overview, railov, rail, stations, roads, metro, mst, air, info] = process.argv.slice(1);
process.stdout.write(JSON.stringify({ source: "OpenStreetMap (ODbL), download.openstreetmap.fr extracts", date,
  regions: ["北京", "天津", "河北", "山西", "内蒙古", "辽宁", "吉林", "黑龙江", "上海", "江苏", "浙江", "安徽", "福建", "江西", "山东", "河南", "湖北", "湖南", "广东", "广西", "海南", "香港", "澳门", "重庆", "四川", "贵州", "云南", "西藏", "陕西", "甘肃", "宁夏", "青海", "新疆"],
  layers: { overview: JSON.parse(overview), railov: JSON.parse(railov), rail: JSON.parse(rail), stations: JSON.parse(stations), roads: JSON.parse(roads),
    metro: JSON.parse(metro), mstations: JSON.parse(mst), airports: JSON.parse(air) },
  info: JSON.parse(info) }));
' "$DATE" "$OVERVIEW" "$RAILOV" "$RAIL" "$STATIONS" "$ROADS" "$METRO" "$MST" "$AIR" "$INFO" > "$OUT/index.json"
du -sh "$OUT"; ls "$OUT/roads" | wc -l
