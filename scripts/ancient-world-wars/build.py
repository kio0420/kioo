#!/usr/bin/env python3
"""Build public/ancient-world/data/wars.json from the Wikidata download made by fetch.py.

Usage: python3 scripts/ancient-world-wars/build.py CACHE_DIR public/ancient-world/data/wars.json
Needs opencc-python-reimplemented (simplified -> Traditional Chinese labels).
Hand edits (dropped items, Chinese names, missing dates and places) live in overrides.py.
"""
import json, os, re, sys, collections, opencc
cc = opencc.OpenCC('s2twp')
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from overrides import EXCLUDE, KEEP_LONG, DATES, NAMES, PLACES, BOUNDS, SIDES
cache, outfile = sys.argv[1], sys.argv[2]
det = json.load(open(os.path.join(cache, 'detail.json')))
bat = json.load(open(os.path.join(cache, 'battles.json')))
rank = json.load(open(os.path.join(HERE, 'qids.json')))
def qid(u): return u.rsplit('/', 1)[-1]
def hist(v):
    m = re.match(r'([+-]?\d+)-(\d\d)-(\d\d)', v); y = int(m.group(1))
    return (y if y > 0 else y - 1), int(m.group(2)), int(m.group(3))
def fix(s):
    if not s: return s
    s = cc.convert(s)
    s = s.replace('裡', '里').replace('徵', '征').replace('佈', '布').replace('安全域性', '安全局').replace('-', '－').replace('—', '－')
    return s
W = collections.defaultdict(lambda: {'lab': {}, 'part': {}, 'coord': set(), 'loccoord': set()})
for b in det:
    w = W[qid(b['w']['value'])]; p = b['p']['value']
    if p in ('start', 'end', 'point'):
        y, mo, d = hist(b['v']['value']); pr = int(b['prec']['value'])
        w.setdefault(p, set()).add((pr, y, mo, d))
    elif p == 'label': w['lab'][b['lang']['value']] = b['lab']['value']
    elif p in ('coord', 'loccoord'): w[p].add(b['v']['value'])
    elif p == 'part': w['part'].setdefault(qid(b['v']['value']), {})[b['lang']['value']] = b['lab']['value']
    elif p in ('enwiki', 'zhwiki'): w[p] = b['lab']['value']
def pt(s):
    m = re.match(r'Point\(([-\d.eE]+) ([-\d.eE]+)\)', s)
    return (float(m.group(2)), float(m.group(1))) if m else None
B = collections.defaultdict(dict)
for b in bat:
    k = qid(b['b']['value']); w = qid(b['w']['value']); c = pt(b['c']['value'])
    if not c or (k in B[w] and 'date' in B[w][k]): continue
    e = {'q': k, 'lat': c[0], 'lon': c[1], 'sl': int(b['sl']['value'])}
    e['zh'] = fix(b['zhtw']['value']) if 'zhtw' in b else fix(b['zh']['value']) if 'zh' in b else None
    e['en'] = b['en']['value'] if 'en' in b else None
    if 't' in b:
        y, mo, d = hist(b['t']['value']); pr = int(b['prec']['value'])
        if pr >= 9: e['date'] = (y, mo if pr >= 10 else None)
    B[w][k] = e
def zhname(lab):
    for k in ('zh-tw', 'zh-hant', 'zh-hk', 'zh'):
        if k in lab: return fix(lab[k])
    return None
def pick(lst, last=False):
    if not lst: return None
    good = [t for t in lst if t[0] >= 9] or list(lst)
    best = max(t[0] for t in good)
    c = sorted(t for t in good if t[0] == best)
    t = c[-1] if last else c[0]
    return (t[1], t[2] if t[0] >= 10 else None)
def ym_le(a, b): return (a[0], a[1] or 0) <= (b[0], b[1] or 13)
out, drop = [], []
for q, w in W.items():
    if q in EXCLUDE: continue
    s = pick(w.get('start')) or pick(w.get('point')); e = pick(w.get('end'), True)
    if q in DATES:
        s = DATES[q].get('start', s); e = DATES[q].get('end', e)
    if s and not e and w.get('point') and not w.get('start'): e = s
    if not s or not e: drop.append((q, 'no dates', w['lab'].get('en'))); continue
    if s[0] > e[0]: drop.append((q, 'start>end', w['lab'].get('en'))); continue
    if e[0] - s[0] > 100 and q not in KEEP_LONG: drop.append((q, 'too long', w['lab'].get('en'))); continue
    if e[0] < -500 or s[0] > 2025: continue
    name = NAMES.get(q) or zhname(w['lab'])
    if not name: drop.append((q, 'no zh name', w['lab'].get('en'))); continue
    # battles inside the war's years (one year of slack), most-linked first
    bs = [b for b in B.get(q, {}).values() if 'date' not in b or (s[0] - 1 <= b['date'][0] <= e[0] + 1)]
    bs.sort(key=lambda b: (-b['sl'], b['q']))
    # the war's own coordinates (P625) first, else those of its location (P276); sorted so builds repeat
    own = sorted(c for c in map(pt, w['coord'] or w['loccoord']) if c)
    pts = [(b['lat'], b['lon']) for b in bs[:40]] + own
    if q in PLACES and not bs: pts = [PLACES[q]]
    if not pts: drop.append((q, 'no place', w['lab'].get('en'))); continue
    lats = sorted(p[0] for p in pts); lons = sorted(p[1] for p in pts)
    if len(pts) >= 20:   # drop stray far points
        k = max(1, len(pts) // 12); lats = lats[k:-k]; lons = lons[k:-k]
    S, N, Wl, E = lats[0], lats[-1], lons[0], lons[-1]
    pad = 0.6
    if N - S < 2: c = (N + S) / 2; S, N = c - 1, c + 1
    if E - Wl < 2: c = (E + Wl) / 2; Wl, E = c - 1, c + 1
    sides = []
    for pq, lab in w['part'].items():
        n = zhname(lab) or lab.get('en')
        if n and n not in sides: sides.append(n)
    rec = {'id': q, 'name_zh': name, 'name_en': w['lab'].get('en'), 'start': s[0], 'end': e[0]}
    if s[1]: rec['start_month'] = s[1]
    if e[1]: rec['end_month'] = e[1]
    rec['sides'] = sides[:8]
    if len(sides) > 8: rec['sides_more'] = len(sides) - 8
    rec['bounds'] = BOUNDS.get(q) or [[round(S - pad, 2), round(Wl - pad, 2)], [round(N + pad, 2), round(E + pad, 2)]]
    if q in SIDES: rec['sides'] = SIDES[q]; rec['sides_main'] = True; rec.pop('sides_more', None)
    battles = []
    for b in bs[:12]:
        x = {'name_zh': b['zh'] or b['en'], 'lat': round(b['lat'], 3), 'lon': round(b['lon'], 3)}
        if not x['name_zh']: continue
        if b.get('en') and b['zh']: x['name_en'] = b['en']
        if 'date' in b:
            x['year'] = b['date'][0]
            if b['date'][1]: x['month'] = b['date'][1]
        x['wikidata'] = b['q']
        battles.append(x)
    if not battles:
        c = pts[0]; battles = []
        rec['place'] = [round(c[0], 3), round(c[1], 3)]
        if q in PLACES and q not in ('Q4301654',): rec['place_approx'] = True
    rec['battles'] = battles
    rec['rank'] = rank.get(q, 0)
    rec['wikidata'] = q
    if w.get('enwiki'): rec['enwiki'] = w['enwiki']
    if w.get('zhwiki'): rec['zhwiki'] = w['zhwiki']
    out.append(rec)
out.sort(key=lambda r: (r['start'], r.get('start_month') or 0, -r['rank']))
with open(outfile, 'w', encoding='utf-8') as f:
    f.write('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in out) + '\n]\n')
print(len(out), 'wars written to', outfile, file=sys.stderr)
for d in drop: print('  dropped', *d, file=sys.stderr)
