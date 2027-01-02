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
# Since 2026-12-17 the main copy also has the trip planner and the historical statistics page.
# TBP_STATS_DIR (optional): newer stats export to publish instead of the committed sample
# TBP_ANALYSIS_DIR (optional): newer 資料分析 results for every copy (tbp-analysis.yml)
# (deploy.yml fetches the latest one made by tbp-sample.yml).
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse --stop-snapshots \
  --stats-data="${TBP_STATS_DIR:-}" --analysis-data="${TBP_ANALYSIS_DIR:-}"
cat dist/taipei-bus-pulse/config.js
# Main copy (2026-12-24): the trip planner's 可及性地圖, built like the beta's and gamma's below.
node taipei-bus-pulse/scripts/build_access.mjs dist/taipei-bus-pulse ||
  echo "::warning::main accessibility map not built"

# Test copy (taipei-bus-pulse/web-beta/): since 2026-12-26 the same features as the main copy;
# the next features to try go here first.
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse-beta --beta \
  --stats-data="${TBP_STATS_DIR:-}" --analysis-data="${TBP_ANALYSIS_DIR:-}"
cp dist/taipei-bus-pulse/stops-*.json dist/taipei-bus-pulse-beta/ 2>/dev/null || true

# Gamma copy (taipei-bus-pulse/web-gamma/): new features are tried here first; same stats.
python3 -I taipei-bus-pulse/scripts/build_pages.py "${TBP_API_BASE:-}" dist/taipei-bus-pulse-gamma --gamma \
  --stats-data="${TBP_STATS_DIR:-}" --analysis-data="${TBP_ANALYSIS_DIR:-}"
cp dist/taipei-bus-pulse/stops-*.json dist/taipei-bus-pulse-gamma/ 2>/dev/null || true
# Gamma: 可及性地圖 (how far 30 minutes reach from each square kilometre), from the stops
# above. Optional: without it the map says that the data is missing.
node taipei-bus-pulse/scripts/build_access.mjs dist/taipei-bus-pulse-gamma ||
  echo "::warning::accessibility map not built"
# Beta (2026-12-23): its own map, from its own copy of the same files.
node taipei-bus-pulse/scripts/build_access.mjs dist/taipei-bus-pulse-beta ||
  echo "::warning::beta accessibility map not built"

# 將領履歷表（Commander Resume）：獨立 Vite + React 子站，打包至 dist/commander-resume/
npm --prefix commander-resume/web ci --ignore-scripts
npm --prefix commander-resume/web run build
rm -rf dist/commander-resume
cp -r commander-resume/web/dist dist/commander-resume

# 大千注音亂碼還原器（Zhuyin Rescue）：獨立 Vite + React 子站，打包至 dist/zhuyin-rescue/
npm --prefix zhuyin-rescue ci --ignore-scripts
npm --prefix zhuyin-rescue run build
rm -rf dist/zhuyin-rescue
cp -r zhuyin-rescue/dist dist/zhuyin-rescue

# LocalSplit PDF：獨立 Vite + React 子站，打包至 dist/local-split-pdf/（未列在網站首頁）
npm --prefix local-split-pdf ci --ignore-scripts
npm --prefix local-split-pdf run build
rm -rf dist/local-split-pdf
cp -r local-split-pdf/dist dist/local-split-pdf

# PromptForge：獨立 Vite + React 子站，打包至 dist/prompt-forge/（未列在網站首頁、noindex）
npm --prefix prompt-forge ci --ignore-scripts
npm --prefix prompt-forge run build
rm -rf dist/prompt-forge
cp -r prompt-forge/dist dist/prompt-forge

# 鐵路與帝國：純 TypeScript 網頁，用 Node 內建的型別剝除打包至 dist/rails-of-empire/（不用套件；noindex）
node rails-of-empire/tools/build-web.ts dist/rails-of-empire
