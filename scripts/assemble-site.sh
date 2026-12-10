#!/usr/bin/env bash
# Assemble the full GitHub Pages site in dist/ after `npm run build` (which already holds the
# 12axes pages and everything in public/: tarot, election maps). Used by deploy.yml and CI.
# TBP_API_BASE (optional): https URL of a running `tbp serve` for the bus map.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p dist/council
cp -r council/index.html council/web council/data dist/council/
rm -rf dist/council/data/long

# Validates TBP_API_BASE (https only) and adds its origin to the bus map's CSP.
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse --stop-snapshots
cat dist/taipei-bus-pulse/config.js

# Test copy of the map with the historical statistics page (taipei-bus-pulse/web-beta/).
# TBP_STATS_DIR (optional): newer stats export to publish instead of the committed sample
# (deploy.yml fetches the latest one made by tbp-sample.yml).
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse-beta --beta \
  --stats-data="${TBP_STATS_DIR:-}"
cp dist/taipei-bus-pulse/stops-*.json dist/taipei-bus-pulse-beta/ 2>/dev/null || true
