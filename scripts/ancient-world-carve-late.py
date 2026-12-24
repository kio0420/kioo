# Remove overlaps between polities after a given year (default 1501), without a hand-written member list.
#
#   python3 scripts/ancient-world-carve-late.py full.json [--from 1501] [--min-overlap 0.02]
#
# For every two periods of different polities that share years and whose shapes overlap by more than
# --min-overlap square degrees, the piece of land goes to the polity whose touching part is smaller
# (an enclave, a member state, a colony's small territory, a rebel area), and is cut out of the other one,
# year by year; periods are split where that starts or stops. Polities with type "culture" are left alone.
# Pairs listed in KEEP below go the other way. Needs shapely. Rewrites the file in place.
import argparse, json
from shapely.geometry import mapping, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

ap = argparse.ArgumentParser()
ap.add_argument('path')
ap.add_argument('--from', dest='lo', type=int, default=1501)
ap.add_argument('--min-overlap', type=float, default=0.02)
a = ap.parse_args()
DIGITS, MIN_AREA = 2, 0.01
# (winner, loser): the winner keeps the overlap whatever the sizes
KEEP = set()

full = json.load(open(a.path, encoding='utf-8'))
by_id = {p['id']: p for p in full}
items = []  # (pid, period index, start, end, geometry)
for p in full:
    if p.get('type') == 'culture':
        continue
    for i, q in enumerate(p['periods']):
        g = q.get('geometry')
        if q['end'] < a.lo or not g or g['type'] == 'Point':
            continue
        items.append((p['id'], i, max(q['start'], a.lo), q['end'], shape(g).buffer(0)))
tree = STRtree([it[4] for it in items])


def touching(g, inter):
    return sum(x.area for x in getattr(g, 'geoms', [g]) if x.intersects(inter))


cuts = {}  # (pid, index) -> [(start, end, geometry to remove, winner pid)]
for i, (pa, ia, sa, ea, ga) in enumerate(items):
    for j in tree.query(ga):
        if j <= i:
            continue
        pb, ib, sb, eb, gb = items[j]
        s, e = max(sa, sb), min(ea, eb)
        if pa == pb or s > e:
            continue
        inter = ga.intersection(gb)
        if inter.area <= a.min_overlap:
            continue
        a_wins = (pa, pb) in KEEP or ((pb, pa) not in KEEP and touching(ga, inter) <= touching(gb, inter))
        win, lose = ((pa, ga), (pb, (pb, ib))) if a_wins else ((pb, gb), (pa, (pa, ia)))
        cuts.setdefault(lose[1], []).append((s, e, win[1], win[0]))


def num(v):
    v = round(v, DIGITS)
    return int(v) if v == int(v) else v


def rnd(c):
    return [num(c[0]), num(c[1])] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]


def to_multi(g):
    polys = [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area >= MIN_AREA]
    if not polys:
        return None
    return {'type': 'MultiPolygon', 'coordinates': rnd([mapping(p)['coordinates'] for p in polys])}


changed = 0
for p in full:
    out = []
    for i, q in enumerate(p['periods']):
        cs = cuts.get((p['id'], i))
        if not cs:
            out.append(q)
            continue
        base = shape(q['geometry']).buffer(0)
        ys = sorted({q['start'], q['end'] + 1, a.lo if q['start'] < a.lo <= q['end'] else q['start']}
                    | {y for s, e, _, _ in cs for y in (s, e + 1) if q['start'] < y <= q['end']})
        for s, b1 in zip(ys, ys[1:]):
            e = b1 - 1
            act = [c for c in cs if c[0] <= s and e <= c[1]]
            if not act:
                piece = dict(q, start=s, end=e)
            else:
                g = to_multi(base.difference(unary_union([c[2] for c in act])))
                if g is None:
                    continue
                piece = dict(q, start=s, end=e, geometry=g)
            prev = out[-1] if out else None
            if prev and prev['end'] + 1 == s and prev.get('geometry') == piece.get('geometry') \
                    and {k: v for k, v in prev.items() if k not in ('start', 'end')} == {k: v for k, v in piece.items() if k not in ('start', 'end')}:
                prev['end'] = e
            else:
                out.append(piece)
        changed += 1
    p['periods'] = out
full = [p for p in full if p['periods']]
with open(a.path, 'w', encoding='utf-8') as f:
    f.write(json.dumps(full, ensure_ascii=False, separators=(',', ':')) + '\n')
print(f'{sum(len(v) for v in cuts.values())} overlaps cut from {changed} periods')
