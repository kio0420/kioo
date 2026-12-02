#!/usr/bin/env bash
# Copy the beta China map (public/china-map-beta/) over the live one (public/china-map/),
# dropping the beta-only parts: the banner, the Beta tag, noindex, the shared-data meta tag
# and the "beta only" CSS block. Data files are shared and not touched.
#   bash china-map/tools/promote-beta.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BETA="$ROOT/public/china-map-beta" LIVE="$ROOT/public/china-map"
cp "$BETA/app.js" "$LIVE/app.js"
python3 -I - "$BETA" "$LIVE" <<'PY'
import re, sys
beta, live = sys.argv[1], sys.argv[2]
css = open(f'{beta}/app.css', encoding='utf-8').read()
css = css.split('\n/* beta only */')[0].rstrip('\n') + '\n'
open(f'{live}/app.css', 'w', encoding='utf-8').write(css)
html = open(f'{beta}/index.html', encoding='utf-8').read()
for pat in (r'<meta name="robots" content="noindex, nofollow">\n', r'<meta name="cnmap-data" content="[^"]*">\n',
            r'<div class="beta-bar"[^\n]*</div>\n', r' <span class="beta-tag">Beta</span>'):
    html, n = re.subn(pat, '', html)
    if n != 1:
        sys.exit(f'promote-beta: expected one match for {pat!r}, found {n}')
html = re.sub(r'  <p>Beta 第三方圖層[^\n]*</p>\n', '', html)  # beta-only overlay credits, if any
html = html.replace('<title>中國行政區劃地圖（Beta）</title>', '<title>中國行政區劃地圖</title>')
open(f'{live}/index.html', 'w', encoding='utf-8').write(html)
PY
echo "beta copied to public/china-map/; review with: git diff -- public/china-map"
