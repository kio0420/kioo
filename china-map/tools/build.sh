#!/usr/bin/env bash
# Rebuild public/china-map/data/ from the source packages (needs Node 22, npm, pip, network
# access to the npm and PyPI registries). Downloads go to a scratch directory, never the repo.
#   bash china-map/tools/build.sh            # scratch dir from mktemp
#   WORK=/some/dir bash china-map/tools/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../public/china-map/data"
WORK="${WORK:-$(mktemp -d)}"
echo "work dir: $WORK"
mkdir -p "$WORK/tools" "$WORK/src" "$WORK/build"

# build tools, pinned
if [ ! -d "$WORK/tools/node_modules/mapshaper" ]; then
  (cd "$WORK/tools" && npm init -y >/dev/null && npm install --ignore-scripts --no-audit --no-fund \
    mapshaper@0.6.102 d3-geo@3.1.1 opencc-js@1.0.5)
fi
M="$WORK/tools/node_modules/.bin/mapshaper"

# source data, pinned; each archive unpacked into its own directory
cd "$WORK/src"
[ -f china-division-2.7.0.tgz ] || npm pack china-division@2.7.0 --silent
[ -f cn-atlas-0.1.2.tgz ] || npm pack cn-atlas@0.1.2 --silent
[ -f echarts-china-counties-pypkg-0.0.2.tar.gz ] || pip download --no-deps --no-binary :all: -d . echarts-china-counties-pypkg==0.0.2
for a in china-division-2.7.0.tgz cn-atlas-0.1.2.tgz echarts-china-counties-pypkg-0.0.2.tar.gz; do
  d="x_${a%.tgz}"; d="${d%.tar.gz}"; [ -d "$d" ] || { mkdir "$d" && tar xzf "$a" -C "$d"; }
done
DIV="$WORK/src/x_china-division-2.7.0/package/dist"
ATLAS="$WORK/src/x_cn-atlas-0.1.2/package"
ECH="$WORK/src/x_echarts-china-counties-pypkg-0.0.2/echarts-china-counties-pypkg-0.0.2/echarts_china_counties_pypkg/resources/echarts-china-counties-js"

cd "$WORK/build"
node "$HERE/decode.mjs" "$ECH" counties_raw.json
# snap neighbouring edges together (each county was digitised on its own); -clean is not used:
# its overlap resolution deletes whole counties (鲁山县, 叶县, 额敏县) in this data
"$M" -i counties_raw.json -snap interval=0.0012 -simplify 12% keep-shapes -o counties_s.json precision=0.0001
"$M" -i "$ATLAS/prefectures.json" -simplify 20% keep-shapes -o prefs_s.json
# areas no county polygon covers (the source lost counties whose pinyin collides, e.g. 临夏县/临夏市)
"$M" -i prefs_s.json -filter 'id!="710000"' -erase counties_s.json -explode -filter 'this.area > 1.5e8' -filter-fields id -o gaps.json
"$M" -i "$ATLAS/provinces.json" -filter 'id=="710000"' -simplify 10% -filter-fields id -o tw.json
node "$HERE/assign.mjs" "$WORK/tools/node_modules" counties_s.json gaps.json prefs_s.json "$ATLAS/provinces.json" "$DIV/pcas-code.json" . 2> assign.log
grep -E "^(rename|stale)" assign.log | sort | uniq -c | sort -rn | head -3 || true
"$M" -i counties_assigned.json name=counties -i tw.json name=tw \
  -proj '+proj=aea +lat_1=25 +lat_2=47 +lon_0=105 +lat_0=36 +datum=WGS84' target=* \
  -dissolve2 p copy-fields=v gap-fill-area=40km2 + name=prefs target=counties \
  -dissolve2 v gap-fill-area=40km2 + name=provs target=counties \
  -dissolve2 gap-fill-area=40km2 + name=nation target=counties \
  -points inner + name=cpt target=counties \
  -points inner + name=ppt target=prefs \
  -points inner + name=vpt target=provs \
  -o format=topojson quantization=200000 geo.topo.json target=counties,prefs,provs,nation,tw,cpt,ppt,vpt
node "$HERE/finalize.mjs" "$WORK/tools/node_modules" geo.topo.json counties_assigned.json names.json "$DIV/pcas-code.json" "$DIV/HK-MO-TW.json" "$OUT"
echo "wrote $OUT"
