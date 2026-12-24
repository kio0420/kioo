# Second step after ancient-world-basemaps.mjs: cut member areas out of a larger block.
#
#   python3 scripts/ancient-world-carve.py public/ancient-world/data/polities.json
#
# Some blocks cover lands that, in some years, belong to polities drawn on their own
# (e.g. the Eastern Han realm while Gongsun Shu held Sichuan, or the "Hindu kingdoms" block
# while the Kushans held Mathura). For every polity whose config entry has
#   "carve": ["chengjia", { "id": "kushan", "from": 127, "to": 299 }]
# this script subtracts, year by year, the areas of those polities from the block's periods,
# so the two never overlap. Periods are split where a member starts or stops.
# Needs shapely (python3 -m pip install shapely). Rewrites the file in place.
import json
import os
import sys

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'public', 'ancient-world', 'data', 'polities.json')
config_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'ancient-world-basemaps.config.json')
DIGITS = 3
MIN_AREA = 0.01  # square degrees; smaller slivers left over by the cut are dropped

polities = json.load(open(path, encoding='utf-8'))
config = json.load(open(config_path, encoding='utf-8'))['polities']
by_id = {p['id']: p for p in polities}
names = {p['id']: p['name_zh'] for p in polities}
cache = {}


def geom(pid, i):
    key = (pid, i)
    if key not in cache:
        q = by_id[pid]['periods'][i]
        cache[key] = shape(q['geometry']).buffer(0) if q.get('geometry') and q['geometry']['type'] != 'Point' else None
    return cache[key]


def num(v):
    v = round(v, DIGITS)
    return int(v) if v == int(v) else v


def rnd(c):
    return [num(c[0]), num(c[1])] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]


def to_multi(g):
    polys = [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area >= MIN_AREA]
    if not polys:
        return None
    coords = [mapping(p)['coordinates'] for p in polys]
    return {'type': 'MultiPolygon', 'coordinates': rnd(coords)}


report = []
for host_id, c in config.items():
    members = c.get('carve')
    if not members or host_id not in by_id:
        continue
    host = by_id[host_id]
    # member periods with geometry, as (start, end, pid, index)
    spans = []
    for m in members:
        m = {'id': m} if isinstance(m, str) else m
        if m['id'] not in by_id:
            report.append(f'{host_id}: 找不到 {m["id"]}')
            continue
        for i, q in enumerate(by_id[m['id']]['periods']):
            a, b = max(q['start'], m.get('from', -10**9)), min(q['end'], m.get('to', 10**9))
            if a <= b and q.get('geometry') and q['geometry']['type'] != 'Point':
                spans.append((a, b, m['id'], i))
    out = []
    for hi, q in enumerate(host['periods']):
        if not q.get('geometry'):
            out.append(q)
            continue
        cuts = sorted({q['start'], q['end'] + 1} | {y for s in spans for y in (s[0], s[1] + 1) if q['start'] < y <= q['end']})
        for a, b1 in zip(cuts, cuts[1:]):
            b = b1 - 1
            act = sorted({(s[2], s[3]) for s in spans if s[0] <= a and b <= s[1]})
            if not act:
                piece = dict(q, start=a, end=b)
            else:
                cut = unary_union([geom(pid, i) for pid, i in act])
                g = to_multi(geom(host_id, hi).difference(cut))
                if g is None:
                    continue
                who = '、'.join(dict.fromkeys(names[pid] for pid, _ in act))
                piece = dict(q, start=a, end=b, geometry=g, note=(q.get('note', '') + f'；已扣除{who}的範圍').lstrip('；'))
            prev = out[-1] if out else None
            if prev and prev['end'] + 1 == a and prev.get('_key') == (hi, tuple(act)):
                prev['end'] = b
                continue
            piece['_key'] = (hi, tuple(act))
            out.append(piece)
    for q in out:
        q.pop('_key', None)
    host['periods'] = out
    report.append(f'{host_id}: 扣除 {len(members)} 個政權後剩 {len(out)} 段')

polities = [p for p in polities if p['periods']]
with open(path, 'w', encoding='utf-8') as f:
    f.write(json.dumps(polities, ensure_ascii=False, separators=(',', ':')) + '\n')
print('\n'.join(report))
