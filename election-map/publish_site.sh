#!/usr/bin/env bash
# Copy the built map into the GitHub Pages site (public/ is copied verbatim by Vite).
# Usage: bash election-map/publish_site.sh   (run python3 build.py first after data changes)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dest="$here/../public/us-election-map"
rm -rf "$dest"
mkdir -p "$dest/history"
# The Claude artifact host wraps the page in a document skeleton; GitHub Pages does not, so add one here.
{
  printf '%s' '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">'
  printf '%s' '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
  printf '%s\n' '<style>body{margin:0}</style></head><body>'
  cat "$here/index.html"
  printf '\n%s\n' '</body></html>'
} > "$dest/index.html"
cp "$here"/history/*.json "$dest/history/"
echo "copied index.html and $(ls "$dest/history" | wc -l) history files to public/us-election-map/"
