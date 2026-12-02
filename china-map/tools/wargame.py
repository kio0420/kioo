"""Build the war-game board for the China map beta (public/china-map-beta/wargame/board.json).

Regions are the prefecture-level units in public/china-map/data/geo.json. For each pair of
neighbouring prefectures it records whether a motorway / national trunk road, a conventional
railway or a high-speed railway crosses their shared border (from the transport overview
tiles), so the game can give road and rail movement bonuses.

    pip install shapely==2.0.6
    python3 -I china-map/tools/wargame.py

Output: {"r": {code: [lon, lat, terrain, value, km2]}, "e": [[a, b, flags], ...]}
flags: 1 road, 2 rail, 4 high-speed rail, 8 sea crossing (no land border).
terrain: 0 plain, 1 mountain/plateau, 2 desert. value: 0 none, 1 major city, 2 provincial capital.
"""
import json
import math
import os
import sys
from itertools import combinations

from shapely import STRtree
from shapely.geometry import LineString, MultiLineString, Point, shape
from shapely.prepared import prep

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
DATA = os.path.join(ROOT, 'public', 'china-map', 'data')
OUT = os.path.join(ROOT, 'public', 'china-map-beta', 'wargame', 'board.json')

# Provincial-level capitals (prefecture codes); municipalities are their own prefecture.
CAPITALS = {
    '110000', '120000', '130100', '140100', '150100', '210100', '220100', '230100', '310000',
    '320100', '330100', '340100', '350100', '360100', '370100', '410100', '420100', '430100',
    '440100', '450100', '460100', '500000', '510100', '520100', '530100', '540100', '610100',
    '620100', '630100', '640100', '650100',
}
MAJOR = {
    '810000', '820000',
    '440300', '320500', '330200', '370200', '210200', '350200', '320200', '440600', '441900',
    '330300', '370600', '130200', '410300', '420500', '420600', '430700', '510700', '610300',
    '150200', '220200', '230200', '340200', '360400', '450200', '460200', '620200', '650200',
}
MOUNTAIN_PROVS = {'52', '53', '54', '63'}
MOUNTAIN_PREFS = {
    '513200', '513300', '513400', '623000', '622900', '433100', '422800', '431200', '510800',
    '511900', '610700', '610900', '611000', '140700', '140900', '141000', '141100', '350700',
    '350800', '360700', '451200', '451000', '500000', '420300', '411300',
}
DESERT_PROVS = {'65'}
DESERT_PREFS = {'152900', '620900', '620200', '632800', '640500', '150800', '152500'}
SKIP = {'460300'}  # Sansha: scattered reefs, nothing to fight over on this scale


def decode_topology(topo):
    sx, sy = topo['transform']['scale']
    tx, ty = topo['transform']['translate']
    arcs = []
    for arc in topo['arcs']:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)

    def ring(idx):
        out = []
        for i in idx:
            pts = arcs[i] if i >= 0 else arcs[~i][::-1]
            out.extend(pts if not out else pts[1:])
        return out

    def geom(g):
        if g['type'] == 'Polygon':
            return {'type': 'Polygon', 'coordinates': [ring(r) for r in g['arcs']]}
        if g['type'] == 'MultiPolygon':
            return {'type': 'MultiPolygon', 'coordinates': [[ring(r) for r in p] for p in g['arcs']]}
        if g['type'] == 'Point':
            x, y = g['coordinates']
            return {'type': 'Point', 'coordinates': [x * sx + tx, y * sy + ty]}
        return None

    def arc_ids(g):
        rings = g['arcs'] if g['type'] == 'Polygon' else [r for p in g['arcs'] for r in p]
        return {i if i >= 0 else ~i for r in rings for i in r}

    return geom, arc_ids


def km2(geom):
    lat = geom.centroid.y
    return geom.area * 111.32 * 111.32 * math.cos(math.radians(lat))


def main():
    topo = json.load(open(os.path.join(DATA, 'geo.json'), encoding='utf-8'))
    geom, arc_ids = decode_topology(topo)
    prefs = [g for g in topo['objects']['prefs']['geometries'] if g['properties']['p'] not in SKIP]
    label = {g['properties']['p']: geom(g)['coordinates'] for g in topo['objects']['ppt']['geometries']}

    codes, polys, arcsets = [], [], []
    for g in prefs:
        codes.append(g['properties']['p'])
        polys.append(shape(geom(g)).buffer(0))
        arcsets.append(arc_ids(g))

    # Neighbours: prefectures that share at least one arc of the topology.
    owners = {}
    for i, s in enumerate(arcsets):
        for a in s:
            owners.setdefault(a, set()).add(i)
    edges = {}
    for s in owners.values():
        for a, b in combinations(sorted(s), 2):
            edges[(a, b)] = 0

    # Islands with no land neighbour: link to the nearest prefecture across the water.
    deg = [0] * len(codes)
    for a, b in edges:
        deg[a] += 1
        deg[b] += 1
    for i in range(len(codes)):
        if deg[i]:
            continue
        best = min((j for j in range(len(codes)) if j != i and deg[j]), key=lambda j: polys[i].distance(polys[j]))
        edges[tuple(sorted((i, best)))] = 8
        print('sea link', codes[i], '->', codes[best], file=sys.stderr)
    # Hainan is one connected island group; tie Haikou to Zhanjiang across the strait.
    hk, zj = codes.index('460100'), codes.index('440800')
    edges.setdefault(tuple(sorted((hk, zj))), 8)

    # Transport crossings: walk each line in ~1.5 km steps and note consecutive prefectures.
    tree = STRtree(polys)
    prepared = [prep(p) for p in polys]

    def locate(pt, hint):
        if hint is not None and prepared[hint].contains(pt):
            return hint
        for j in tree.query(pt):
            if prepared[j].contains(pt):
                return int(j)
        return None

    def walk(coords, flag):
        line = LineString(coords)
        n = max(2, int(line.length / 0.015))
        prev = None
        for k in range(n + 1):
            cur = locate(line.interpolate(k / n, normalized=True), prev)
            if cur is None:
                continue
            if prev is not None and cur != prev:
                key = (min(prev, cur), max(prev, cur))
                if key in edges:
                    edges[key] |= flag
            prev = cur

    index = json.load(open(os.path.join(DATA, 'transport', 'index.json'), encoding='utf-8'))
    for layer, pick in (('overview', lambda p: 1 if p.get('k') in ('m', 't') else 0),
                        ('railov', lambda p: 4 if p.get('k') == 'hsr' else 2 if p.get('k') == 'rail' else 0)):
        for tile in index['layers'][layer]:
            for f in json.load(open(os.path.join(DATA, 'transport', tile['f']), encoding='utf-8'))['features']:
                flag = pick(f['properties'])
                g = f['geometry']
                if not flag or not g:
                    continue
                parts = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
                for part in parts:
                    if len(part) >= 2:
                        walk(part, flag)

    regions = {}
    for i, c in enumerate(codes):
        prov = c[:2]
        terrain = 1 if (prov in MOUNTAIN_PROVS or c in MOUNTAIN_PREFS) else 2 if (prov in DESERT_PROVS or c in DESERT_PREFS) else 0
        value = 2 if c in CAPITALS else 1 if c in MAJOR else 0
        lon, lat = label.get(c) or (polys[i].representative_point().x, polys[i].representative_point().y)
        regions[c] = [round(lon, 3), round(lat, 3), terrain, value, round(km2(polys[i]))]

    out = {'r': regions, 'e': sorted([codes[a], codes[b], f] for (a, b), f in edges.items())}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    n = len(out['e'])
    cnt = lambda bit: sum(1 for e in out['e'] if e[2] & bit)
    print(f'{len(regions)} regions, {n} borders; road {cnt(1)}, rail {cnt(2)}, hsr {cnt(4)}, sea {cnt(8)}', file=sys.stderr)


if __name__ == '__main__':
    main()
