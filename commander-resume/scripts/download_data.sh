#!/usr/bin/env bash
set -euo pipefail

COMMIT="dc787be336204f955930048d930b48aa2146b321"
URL="https://github.com/jrnold/CDB13/archive/${COMMIT}.tar.gz"

mkdir -p data/raw/cdb13_tmp data/raw/cdb13 data

echo "Downloading CDB13 from ${URL}..."
curl -sL "${URL}" | tar -xz -C data/raw/cdb13_tmp --strip-components=1

# Clear existing contents if any and move
rm -rf data/raw/cdb13/*
cp -R data/raw/cdb13_tmp/* data/raw/cdb13/
rm -rf data/raw/cdb13_tmp

echo "Download and extraction complete."

echo "Generating data/checksums.sha256..."
cd /home/antigravity/commander-resume/data/raw/cdb13
find . -type f | sed 's|^\./||' | sort | xargs sha256sum > /home/antigravity/commander-resume/data/checksums.sha256
cd /home/antigravity/commander-resume

echo "Checksum generation complete."
