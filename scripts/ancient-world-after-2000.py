# Post-process the 2001-2025 periods after ancient-world-merge-after.py --after 2000 (see docs/ancient-world.md, 2001～2025 年):
# split the periods that borrow a later Cliopatria row, take Iraq out of the USA 2006-2013 row, draw the
# Russian-occupied territories of Ukraine by hand, and carry the last Cliopatria rows (2024) to 2025.
#   python3 scripts/ancient-world-after-2000.py --in merged.json --base base.json --out post.json
# (base.json is the input given to the converter: it holds the russian_occupied_ukraine entry, which has no Cliopatria rows)
import argparse, json
from shapely.geometry import shape, mapping, Polygon
from shapely.ops import unary_union
ap = argparse.ArgumentParser(); ap.add_argument('--in', dest='inp', required=True); ap.add_argument('--base', required=True); ap.add_argument('--out', required=True)
a = ap.parse_args()
full = json.load(open(a.inp))
by = {p['id']: p for p in full}

def rnd(g):
    g = g.buffer(0)
    polys = [x for x in getattr(g, 'geoms', [g]) if x.area > 0.0005]
    def r(ring): return [[round(x, 2), round(y, 2)] for x, y in ring.coords]
    return {'type': 'MultiPolygon', 'coordinates': [[r(p.exterior)] + [r(i) for i in p.interiors] for p in polys]}

def split_at(pid, year, note_from=None):
    p = by[pid]; out = []
    for q in p['periods']:
        if q['start'] < year <= q['end']:
            a = {**q, 'end': year - 1}
            b = {**q, 'start': year, 'certainty': 'medium', 'note': q['note'].replace('，借用於資料沒有涵蓋的年份', '')}
            out += [a, b]
        else:
            out.append(q)
    p['periods'] = out

split_at('south_sudan', 2014); split_at('east_timor', 2006); split_at('gaza_hamas', 2014)
split_at('afghanistan', 2006); split_at('iraq', 2014)
for pid, lo in [('afghanistan', 2002), ('iraq', 2006)]:
    for q in by[pid]['periods']:
        if q['start'] == lo: q['note'] = q['note'].replace('借用於資料沒有涵蓋的年份', f'借用於 {lo}～{q["end"]} 年')

def subtract(pid, geom, lo, hi):
    p = by[pid]; out = []
    for q in p['periods']:
        if q['end'] < lo or q['start'] > hi or not q.get('geometry'):
            out.append(q); continue
        parts = []
        if q['start'] < lo: parts.append({**q, 'end': lo - 1})
        g = shape(q['geometry']).buffer(0).difference(geom)
        parts.append({**q, 'start': max(q['start'], lo), 'end': min(q['end'], hi), 'geometry': rnd(g)})
        if q['end'] > hi: parts.append({**q, 'start': hi + 1})
        out += parts
    p['periods'] = out

# Iraq: Cliopatria draws it inside the USA row 2006-2013
iraq_g = shape(next(q for q in by['iraq']['periods'] if q['start'] == 2006)['geometry']).buffer(0)
subtract('usa', iraq_g.buffer(0.02), 2006, 2013)

# Russian-occupied Ukraine, hand-drawn lines clipped to Ukraine's 1992-2013 row (which still has Crimea)
ua = shape(next(q for q in by['ukraine']['periods'] if q['start'] == 2001)['geometry']).buffer(0)
crimea = max([x for x in ua.geoms if x.centroid.y < 46.2 and 32 < x.centroid.x < 37], key=lambda x: x.area)
line14 = [(37.72,47.0),(37.80,47.12),(37.82,47.30),(37.70,47.55),(37.62,47.72),(37.50,47.88),(37.55,47.98),(37.72,48.08),
          (37.80,48.18),(37.95,48.25),(37.92,48.36),(38.20,48.38),(38.33,48.50),(38.50,48.68),(38.95,48.68),(39.30,48.64),
          (39.60,48.60),(39.90,48.75),(40.8,49.3),(41.5,49.3),(41.5,46.6),(37.72,46.6)]
line22 = [(31.4,46.3),(31.55,46.56),(32.0,46.56),(32.4,46.56),(32.65,46.60),(33.0,46.66),(33.4,46.78),(33.8,47.05),(34.2,47.35),
          (34.5,47.55),(34.9,47.65),(35.25,47.62),(35.55,47.55),(35.85,47.50),(36.2,47.58),(36.55,47.72),(36.95,47.80),(37.25,47.85),
          (37.45,48.00),(37.40,48.18),(37.55,48.32),(37.75,48.45),(37.90,48.62),(38.05,48.78),(38.15,48.95),(38.05,49.10),
          (37.95,49.35),(37.95,49.65),(38.05,49.95),(38.3,50.4),(41.5,50.4),(41.5,44.0),(31.4,44.0)]
occ14 = unary_union([crimea, ua.intersection(Polygon(line14))]).buffer(0)
occ22 = unary_union([crimea, ua.intersection(Polygon(line22))]).buffer(0)
print('occupied share of Ukraine: 2014', round(occ14.area / ua.area, 3), '2022', round(occ22.area / ua.area, 3))
occ = by.get('russian_occupied_ukraine')
if occ is None:
    base = {p['id']: p for p in json.load(open(a.base))}['russian_occupied_ukraine']
    occ = {**base}; full.append(occ); by[occ['id']] = occ
occ['periods'] = [
    {'start': 2014, 'end': 2021, 'certainty': 'low', 'note': '依英文維基百科的地圖大略手繪：克里米亞（取自 Cliopatria 烏克蘭 1992～2013 年列的克里米亞部分）加上 2015 年明斯克協議後頓巴斯的停火線以東', 'geometry': rnd(occ14)},
    {'start': 2022, 'end': 2025, 'certainty': 'low', 'note': '依英文維基百科的地圖大略手繪：大約 2023～2025 年的戰線以東、以南（2022 年初曾占領基輔、哈爾科夫一帶與赫爾松市，本圖沒有畫）', 'geometry': rnd(occ22)},
]
subtract('ukraine', occ14.buffer(0.01), 2014, 2021); subtract('ukraine', occ22.buffer(0.01), 2022, 2025)
subtract('russian_federation', crimea.buffer(0.05), 2014, 2025)

# carry the last Cliopatria rows (2024) to 2025
n = 0
for p in full:
    if p['end'] < 2025 or not p['periods']: continue
    q = p['periods'][-1]
    if q['end'] == 2024:
        q['end'] = 2025
        q['note'] = q['note'][:-1] + '；2025 年沿用 2024 年的範圍）' if q['note'].endswith('）') else q['note'] + '（2025 年沿用 2024 年的範圍）'
        n += 1
print('carried to 2025:', n)
for p in full:
    p['periods'].sort(key=lambda q: q['start'])
json.dump(full, open(a.out, 'w'), ensure_ascii=False, separators=(',', ':'))
