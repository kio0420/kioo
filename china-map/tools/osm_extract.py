"""Pull intercity roads, railways and stations out of OpenStreetMap .osm.pbf extracts.

Usage: python3 -I osm_extract.py <out dir> <extract.osm.pbf> [...]

Writes three GeoJSON files to <out dir>:
  roads_raw.geojson     highway=motorway/trunk/primary         k = m | t | p, r = ref, n = name
  rail_raw.geojson      railway=rail main lines (no sidings)   k = hsr | rail, n = name
  stations_raw.geojson  railway=station for trains             k = sh (on a high-speed line) | sr, n = name
Ways that appear in several extracts (they overlap at province borders) are kept once.
"""
import json
import math
import sys

import osmium

ROAD = {'motorway': 'm', 'trunk': 't', 'primary': 'p'}
# usage=industrial/military/tourism and service=* (yard, siding, spur, crossover) are not mainline
RAIL_SKIP_USAGE = {'industrial', 'military', 'tourism', 'test'}
NOT_TRAIN_STATION = {'subway', 'light_rail', 'monorail', 'tram', 'funicular'}


def speed(tags):
    v = tags.get('maxspeed', '')
    try:
        return float(v.split()[0])
    except (ValueError, IndexError):
        return 0.0


class Handler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.seen = set()
        self.roads, self.rails, self.stations = [], [], []
        self.seen_nodes = set()

    def way(self, w):
        t = w.tags
        hw, rw = t.get('highway'), t.get('railway')
        if hw not in ROAD and rw != 'rail':
            return
        if w.id in self.seen:
            return
        try:
            coords = [(round(n.lon, 5), round(n.lat, 5)) for n in w.nodes]
        except osmium.InvalidLocationError:
            coords = [(round(n.lon, 5), round(n.lat, 5)) for n in w.nodes if n.location.valid()]
        if len(coords) < 2:
            return
        self.seen.add(w.id)
        if hw in ROAD:
            props = {'k': ROAD[hw]}
            if t.get('ref'):
                props['r'] = t['ref'].replace(';', ' / ')
            if t.get('name'):
                props['n'] = t['name']
            self.roads.append((props, coords))
            return
        if 'service' in t or t.get('usage') in RAIL_SKIP_USAGE:
            return
        hsr = t.get('highspeed') == 'yes' or speed(t) >= 250
        props = {'k': 'hsr' if hsr else 'rail'}
        if t.get('name'):
            props['n'] = t['name']
        self.rails.append((props, coords))

    def node(self, n):
        t = n.tags
        if t.get('railway') != 'station' or t.get('station') in NOT_TRAIN_STATION:
            return
        if t.get('subway') == 'yes' or t.get('light_rail') == 'yes':
            return
        if n.id in self.seen_nodes or not n.location.valid():
            return
        self.seen_nodes.add(n.id)
        name = t.get('name:zh') or t.get('name') or ''
        if not name:
            return
        self.stations.append({'n': name, 'xy': (round(n.location.lon, 5), round(n.location.lat, 5))})


def mark_hsr_stations(stations, rails, metres=120):
    """A station is high-speed when it lies within `metres` of a high-speed line."""
    cell = 0.01
    grid = {}
    for props, coords in rails:
        if props['k'] != 'hsr':
            continue
        for a, b in zip(coords, coords[1:]):
            for gx in range(int(math.floor(min(a[0], b[0]) / cell)), int(math.floor(max(a[0], b[0]) / cell)) + 1):
                for gy in range(int(math.floor(min(a[1], b[1]) / cell)), int(math.floor(max(a[1], b[1]) / cell)) + 1):
                    grid.setdefault((gx, gy), []).append((a, b))

    def dist(p, a, b):
        kx = 111320 * math.cos(math.radians(p[1]))
        ax, ay, bx, by, px, py = a[0] * kx, a[1] * 110540, b[0] * kx, b[1] * 110540, p[0] * kx, p[1] * 110540
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        u = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
        return math.hypot(ax + u * dx - px, ay + u * dy - py)

    for s in stations:
        x, y = s['xy']
        gx, gy = int(math.floor(x / cell)), int(math.floor(y / cell))
        near = any(dist(s['xy'], a, b) <= metres
                   for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in grid.get((gx + i, gy + j), ()))
        s['k'] = 'sh' if near else 'sr'


def write(path, feats):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'type': 'FeatureCollection', 'features': feats}, f, ensure_ascii=False, separators=(',', ':'))


def main():
    out, files = sys.argv[1], sys.argv[2:]
    h = Handler()
    for f in files:
        h.apply_file(f, locations=True)
        print(f, len(h.roads), 'roads', len(h.rails), 'rails', len(h.stations), 'stations', file=sys.stderr)
    mark_hsr_stations(h.stations, h.rails)
    line = lambda props, coords: {'type': 'Feature', 'properties': props, 'geometry': {'type': 'LineString', 'coordinates': coords}}
    write(f'{out}/roads_raw.geojson', [line(p, c) for p, c in h.roads])
    write(f'{out}/rail_raw.geojson', [line(p, c) for p, c in h.rails])
    write(f'{out}/stations_raw.geojson', [{'type': 'Feature', 'properties': {'k': s['k'], 'n': s['n']},
                                           'geometry': {'type': 'Point', 'coordinates': s['xy']}} for s in h.stations])


if __name__ == '__main__':
    main()
