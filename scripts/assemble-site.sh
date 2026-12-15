#!/usr/bin/env bash
# Assemble the full GitHub Pages site in dist/ after `npm run build` (which already holds the
# 12axes pages and everything in public/: tarot, election maps). Used by deploy.yml and CI.
# TBP_API_BASE (optional): https URL of a running `tbp serve` for the bus map.
set -euo pipefail
cd "$(dirname "$0")/.."

# 議員選區分析是九合一選舉地圖的一個分頁：程式與資料放在 election-map/council/，
# 舊網址 /council/ 只留轉址頁（council/index.html）。
mkdir -p dist/election-map/council dist/council
cp -r council/web council/data dist/election-map/council/
rm -rf dist/election-map/council/data/long
cp council/index.html dist/council/index.html

# Validates TBP_API_BASE (https only) and adds its origin to the bus map's CSP.
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse --stop-snapshots
cat dist/taipei-bus-pulse/config.js

# Test copy of the map with the historical statistics page (taipei-bus-pulse/web-beta/).
# TBP_STATS_DIR (optional): newer stats export to publish instead of the committed sample
# (deploy.yml fetches the latest one made by tbp-sample.yml).
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse-beta --beta \
  --stats-data="${TBP_STATS_DIR:-}"
cp dist/taipei-bus-pulse/stops-*.json dist/taipei-bus-pulse-beta/ 2>/dev/null || true

# Gamma copy: the beta plus the fixes from testing it (taipei-bus-pulse/web-gamma/); same stats.
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse-gamma --gamma \
  --stats-data="${TBP_STATS_DIR:-}"
cp dist/taipei-bus-pulse/stops-*.json dist/taipei-bus-pulse-gamma/ 2>/dev/null || true
