"""Pull intercity roads, railways and stations out of OpenStreetMap .osm.pbf extracts, and
build an information record for every road route, railway line and station.

Usage: python3 -I osm_extract.py <out dir> <geo.json> <admin.json> <extract.osm.pbf> [...]

<geo.json> / <admin.json> are the map's own admin data (public/china-map/data/), used to find
the county, prefecture and province each feature lies in.

Writes to <out dir>:
  roads_raw.geojson     highway=motorway/trunk/primary         k = m | t | p, r = ref, i = route id
  rail_raw.geojson      railway=rail main lines (no sidings)   k = hsr | rail, i = line id
  stations_raw.geojson  railway=station for trains             k = sh | sr, n = name, i = station id
  info_roads.json, info_rail.json, info_stations.json          id → record (see china-map/README.md)

Ids: roads "R<ref>" for numbered routes, "N<name>@<prefecture code>" for named roads without a
number, none for unnamed ones; railways "L<name>" (or "L#<ref>"); stations "S<OSM node id>".
Ways that appear in several extracts (they overlap at province borders) are kept once.
"""
import json
import math
import re
import sys
from collections import Counter, defaultdict

import osmium
import shapely

ROAD = {'motorway': 'm', 'trunk': 't', 'primary': 'p'}
RAIL_SKIP_USAGE = {'industrial', 'military', 'tourism', 'test'}
NOT_TRAIN_STATION = {'subway', 'light_rail', 'monorail', 'tram', 'funicular'}


def num(v):
    m = re.match(r'\s*(\d+(?:\.\d+)?)', v or '')
    return float(m.group(1)) if m else None


def length_km(coords):
    total = 0.0
    for (x1, y1), (x2, y2) in zip(coords, coords[1:]):
        p1, p2 = math.radians(y1), math.radians(y2)
        a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(x2 - x1) / 2) ** 2
        total += 2 * 6371.0088 * math.asin(math.sqrt(a))
    return total


def seg_dist_m(p, a, b):
    kx = 111320 * math.cos(math.radians(p[1]))
    ax, ay, bx, by, px, py = a[0] * kx, a[1] * 110540, b[0] * kx, b[1] * 110540, p[0] * kx, p[1] * 110540
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    u = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(ax + u * dx - px, ay + u * dy - py)


def along(coords, frac):
    """The point a fraction of the way along a polyline."""
    segs = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(coords, coords[1:])]
    goal, acc = sum(segs) * frac, 0.0
    for (a, b), d in zip(zip(coords, coords[1:]), segs):
        if acc + d >= goal and d > 0:
            u = (goal - acc) / d
            return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
        acc += d
    return coords[-1]


class RouteLength:
    """Route length that counts parallel ways (double track, dual carriageway) once: a way whose
    sample points mostly lie within 60 m of ways already counted for the same id is skipped."""
    CELL = 0.005

    def __init__(self):
        self.grid = defaultdict(lambda: defaultdict(list))

    def add(self, rid, coords, km):
        g = self.grid[rid]
        samples = [along(coords, f) for f in (0.2, 0.5, 0.8)]
        close = 0
        for p in samples:
            cx, cy = int(math.floor(p[0] / self.CELL)), int(math.floor(p[1] / self.CELL))
            if any(seg_dist_m(p, a, b) <= 60 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in g.get((cx + i, cy + j), ())):
                close += 1
        for a, b in zip(coords, coords[1:]):
            for gx in range(int(math.floor(min(a[0], b[0]) / self.CELL)), int(math.floor(max(a[0], b[0]) / self.CELL)) + 1):
                for gy in range(int(math.floor(min(a[1], b[1]) / self.CELL)), int(math.floor(max(a[1], b[1]) / self.CELL)) + 1):
                    g[(gx, gy)].append((a, b))
        return 0.0 if close >= 2 else km


# ---------- county lookup from the map's own TopoJSON ----------
class Admin:
    def __init__(self, geo_path, admin_path):
        topo = json.load(open(geo_path, encoding='utf-8'))
        admin = json.load(open(admin_path, encoding='utf-8'))
        (sx, sy), (tx, ty) = topo['transform']['scale'], topo['transform']['translate']
        arcs = []
        for arc in topo['arcs']:
            x = y = 0
            pts = []
            for dx, dy in arc:
                x += dx; y += dy
                pts.append((x * sx + tx, y * sy + ty))
            arcs.append(pts)

        def ring(ids):
            out = []
            for a in ids:
                pts = arcs[~a][::-1] if a < 0 else arcs[a]
                out.extend(pts if not out else pts[1:])
            return out

        geoms, codes = [], []
        for g in topo['objects']['counties']['geometries']:
            polys = [g['arcs']] if g['type'] == 'Polygon' else g['arcs']
            shp = shapely.MultiPolygon([shapely.Polygon(ring(p[0]), [ring(h) for h in p[1:]]) for p in polys])
            geoms.append(shapely.make_valid(shp))
            codes.append(g['properties']['c'])
        self.tree = shapely.STRtree(geoms)
        self.geoms, self.codes = geoms, codes
        self.cnty = admin['cnty']

    def county(self, x, y):
        p = shapely.Point(x, y)
        hits = self.tree.query(p, predicate='intersects')
        if len(hits):
            return self.codes[hits[0]]
        near = self.tree.query_nearest(p, max_distance=0.05)
        return self.codes[near[0]] if len(near) else None

    def pref_prov(self, code):
        row = self.cnty.get(code) if code else None
        if not row:
            return None, None
        return row[1], row[1][:2]


# ---------- OSM ----------
class Handler(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.seen, self.seen_nodes = set(), set()
        self.roads, self.rails, self.stations = [], [], []

    def way(self, w):
        t = w.tags
        hw, rw = t.get('highway'), t.get('railway')
        if hw not in ROAD and rw != 'rail':
            return
        if w.id in self.seen:
            return
        coords = [(round(n.lon, 5), round(n.lat, 5)) for n in w.nodes if n.location.valid()]
        if len(coords) < 2:
            return
        self.seen.add(w.id)
        tags = dict(t)
        if hw in ROAD:
            self.roads.append((w.id, ROAD[hw], tags, coords))
            return
        if 'service' in t or t.get('usage') in RAIL_SKIP_USAGE:
            return
        hsr = t.get('highspeed') == 'yes' or (num(t.get('maxspeed')) or 0) >= 250
        self.rails.append((w.id, 'hsr' if hsr else 'rail', tags, coords))

    def node(self, n):
        t = n.tags
        if t.get('railway') != 'station' or t.get('station') in NOT_TRAIN_STATION:
            return
        if t.get('subway') == 'yes' or t.get('light_rail') == 'yes':
            return
        if n.id in self.seen_nodes or not n.location.valid():
            return
        name = t.get('name:zh') or t.get('name') or ''
        if not name:
            return
        self.seen_nodes.add(n.id)
        self.stations.append({'id': n.id, 'n': name, 'tags': dict(t), 'xy': (round(n.location.lon, 5), round(n.location.lat, 5))})


def road_ref(tags):
    ref = tags.get('ref', '').strip()
    return ' / '.join(r.strip() for r in re.split(r'[;,]', ref) if r.strip()) if ref else ''


def grow(bb, coords):
    for x, y in coords:
        if x < bb[0]: bb[0] = x
        if y < bb[1]: bb[1] = y
        if x > bb[2]: bb[2] = x
        if y > bb[3]: bb[3] = y


def rng(values, low=None, high=None):
    v = [x for x in values if x is not None and (low is None or x >= low) and (high is None or x <= high)]
    return [min(v), max(v)] if v else None


def top(counter, k=6):
    return [x for x, _ in counter.most_common(k)]


def main():
    out, geo_path, admin_path, files = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
    h = Handler()
    for f in files:
        h.apply_file(f, locations=True)
        print(f, len(h.roads), 'roads', len(h.rails), 'rails', len(h.stations), 'stations', file=sys.stderr)
    adm = Admin(geo_path, admin_path)

    def where(coords):
        x, y = coords[len(coords) // 2]
        return adm.county(x, y)

    # ---- roads ----
    roads = defaultdict(lambda: {'bb': [180, 90, -180, -90], 'k': Counter(), 'names': Counter(), 'len': 0.0, 'trk': 0.0, 'prov': Counter(), 'pref': Counter(),
                                 'speed': [], 'lanes': [], 'toll': 0.0, 'bridge': 0.0, 'tunnel': 0.0, 'ways': 0,
                                 'oneway': 0.0, 'nameen': Counter(), 'surface': Counter()})
    road_feats = []
    rl = RouteLength()
    for wid, k, tags, coords in h.roads:
        ref = road_ref(tags)
        name = tags.get('name', '').strip()
        cnty = where(coords)
        pref, prov = adm.pref_prov(cnty)
        rid = 'R' + ref if ref else ('N' + name + '@' + (pref or '?') if name else '')
        props = {'k': k}
        if ref:
            props['r'] = ref
        if rid:
            props['i'] = rid
            L = length_km(coords)
            r = roads[rid]
            r['k'][k] += L; r['trk'] += L; r['len'] += rl.add(rid, coords, L); r['ways'] += 1
            grow(r['bb'], coords)
            if name: r['names'][name] += L
            if tags.get('name:en'): r['nameen'][tags['name:en']] += L
            if prov: r['prov'][prov] += L
            if pref: r['pref'][pref] += L
            r['speed'].append(num(tags.get('maxspeed')))
            r['lanes'].append(num(tags.get('lanes')))
            if tags.get('toll') == 'yes': r['toll'] += L
            if tags.get('bridge') and tags.get('bridge') != 'no': r['bridge'] += L
            if tags.get('tunnel') and tags.get('tunnel') != 'no': r['tunnel'] += L
            if tags.get('oneway') == 'yes': r['oneway'] += L
            if tags.get('surface'): r['surface'][tags['surface']] += L
        road_feats.append((props, coords))
    info_roads = {}
    for rid, r in roads.items():
        rec = {'k': top(r['k'], 3), 'len': round(r['len'], 1), 'trk': round(r['trk'], 1), 'ways': r['ways'], 'bb': [round(v, 3) for v in r['bb']],
               'prov': top(r['prov'], 40), 'pref': top(r['pref'], 200)}
        if rid.startswith('R'): rec['ref'] = rid[1:]
        if r['names']: rec['names'] = top(r['names'], 8)
        if r['nameen']: rec['en'] = top(r['nameen'], 2)
        for key, lo, hi in (('speed', 5, 150), ('lanes', 1, 12)):
            v = rng(r[key], lo, hi)
            if v: rec[key] = v
        for key in ('toll', 'bridge', 'tunnel', 'oneway'):
            if r[key] >= 0.05: rec[key] = round(r[key], 1)
        if r['surface']: rec['surface'] = top(r['surface'], 3)
        info_roads[rid] = rec

    # ---- railways ----
    lines = defaultdict(lambda: {'bb': [180, 90, -180, -90], 'k': Counter(), 'len': 0.0, 'trk': 0.0, 'prov': Counter(), 'pref': Counter(), 'speed': [], 'design': [],
                                 'el': Counter(), 'volt': Counter(), 'gauge': Counter(), 'usage': Counter(), 'ctcs': Counter(),
                                 'op': Counter(), 'start': [], 'pl': [], 'en': Counter(), 'refs': Counter(), 'wiki': Counter(),
                                 'bridge': 0.0, 'tunnel': 0.0, 'ways': 0, 'old': Counter()})
    rail_feats = []
    rl = RouteLength()
    for wid, k, tags, coords in h.rails:
        name = (tags.get('name:zh') or tags.get('name') or '').strip()
        ref = tags.get('ref', '').strip()
        lid = 'L' + name if name else ('L#' + ref if ref else '')
        props = {'k': k}
        if lid:
            props['i'] = lid
            L = length_km(coords)
            cnty = where(coords)
            pref, prov = adm.pref_prov(cnty)
            r = lines[lid]
            r['k'][k] += L; r['trk'] += L; r['len'] += rl.add(lid, coords, L); r['ways'] += 1
            grow(r['bb'], coords)
            if prov: r['prov'][prov] += L
            if pref: r['pref'][pref] += L
            r['speed'].append(num(tags.get('maxspeed')))
            r['design'].append(num(tags.get('maxspeed:designed')))
            for key, tag in (('el', 'electrified'), ('volt', 'voltage'), ('gauge', 'gauge'), ('usage', 'usage'),
                             ('ctcs', 'railway:ctcs'), ('op', 'operator'), ('en', 'name:en'), ('refs', 'ref'),
                             ('wiki', 'wikipedia'), ('old', 'old_name')):
                if tags.get(tag): r[key][tags[tag]] += L
            if tags.get('start_date'): r['start'].append(tags['start_date'])
            if num(tags.get('passenger_lines')) is not None: r['pl'].append(num(tags.get('passenger_lines')))
            if tags.get('bridge') and tags.get('bridge') != 'no': r['bridge'] += L
            if tags.get('tunnel') and tags.get('tunnel') != 'no': r['tunnel'] += L
        rail_feats.append((props, coords))

    # ---- stations: county, lines within 150 m, high-speed flag ----
    cell = 0.01
    grid = defaultdict(list)
    for props, coords in rail_feats:
        for a, b in zip(coords, coords[1:]):
            for gx in range(int(math.floor(min(a[0], b[0]) / cell)), int(math.floor(max(a[0], b[0]) / cell)) + 1):
                for gy in range(int(math.floor(min(a[1], b[1]) / cell)), int(math.floor(max(a[1], b[1]) / cell)) + 1):
                    grid[(gx, gy)].append((a, b, props))

    info_stations, station_feats = {}, []
    line_stations = defaultdict(list)
    for s in h.stations:
        x, y = s['xy']
        gx, gy = int(math.floor(x / cell)), int(math.floor(y / cell))
        near, hsr = {}, False
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, b, props in grid.get((gx + i, gy + j), ()):
                    d = seg_dist_m(s['xy'], a, b)
                    if d <= 150 and props.get('i'):
                        near[props['i']] = min(d, near.get(props['i'], 1e9))
                    if d <= 120 and props['k'] == 'hsr':
                        hsr = True
        sid = 'S%d' % s['id']
        t = s['tags']
        cnty = adm.county(x, y)
        rec = {'n': s['n'], 'k': 'sh' if hsr else 'sr', 'osm': s['id'], 'xy': list(s['xy'])}
        if cnty: rec['c'] = cnty
        for key, tag in (('en', 'name:en'), ('op', 'operator'), ('ref', 'railway:ref'), ('telecode', 'railway:ref:telecode'),
                         ('uic', 'uic_ref'), ('wd', 'wikidata'), ('wp', 'wikipedia'), ('start', 'start_date'),
                         ('alt', 'alt_name'), ('old', 'old_name'), ('pinyin', 'name:zh_pinyin'), ('ele', 'ele')):
            if t.get(tag): rec[key] = t[tag]
        if near:
            rec['lines'] = sorted(near, key=near.get)
            for lid in rec['lines']:
                line_stations[lid].append(sid)
        info_stations[sid] = rec
        station_feats.append({'type': 'Feature', 'properties': {'k': rec['k'], 'n': s['n'], 'i': sid},
                              'geometry': {'type': 'Point', 'coordinates': s['xy']}})

    info_rail = {}
    for lid, r in lines.items():
        rec = {'name': lid[1:] if not lid.startswith('L#') else '', 'k': top(r['k'], 2), 'len': round(r['len'], 1),
               'trk': round(r['trk'], 1), 'bb': [round(v, 3) for v in r['bb']], 'ways': r['ways'], 'prov': top(r['prov'], 40), 'pref': top(r['pref'], 200)}
        for key in ('speed', 'design'):
            v = rng(r[key], 5, 450)  # drop obvious tagging errors
            if v: rec[key] = v
        for key in ('el', 'volt', 'gauge', 'usage', 'ctcs', 'op', 'en', 'refs', 'wiki', 'old'):
            if r[key]: rec[key] = top(r[key], 3)
        if r['start']: rec['start'] = sorted(r['start'])[0]
        if r['pl']: rec['pl'] = max(r['pl'])
        for key in ('bridge', 'tunnel'):
            if r[key] >= 0.05: rec[key] = round(r[key], 1)
        if line_stations.get(lid):
            rec['st'] = line_stations[lid]
        info_rail[lid] = rec
    # station order: along the longer side of the line's station spread
    pos = {f['properties']['i']: f['geometry']['coordinates'] for f in station_feats}
    for lid, rec in info_rail.items():
        if 'st' in rec and len(rec['st']) > 1:
            xs = [pos[s][0] for s in rec['st']]; ys = [pos[s][1] for s in rec['st']]
            axis = 0 if (max(xs) - min(xs)) * math.cos(math.radians(sum(ys) / len(ys))) >= (max(ys) - min(ys)) else 1
            rec['st'].sort(key=lambda s: pos[s][axis])
    for rec in info_rail.values():
        if 'st' in rec:
            rec['st'] = [[sid, info_stations[sid]['n'], info_stations[sid]['k']] for sid in rec['st']]

    def write(path, obj):
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))

    line = lambda props, coords: {'type': 'Feature', 'properties': props, 'geometry': {'type': 'LineString', 'coordinates': coords}}
    write(f'{out}/roads_raw.geojson', {'type': 'FeatureCollection', 'features': [line(p, c) for p, c in road_feats]})
    write(f'{out}/rail_raw.geojson', {'type': 'FeatureCollection', 'features': [line(p, c) for p, c in rail_feats]})
    write(f'{out}/stations_raw.geojson', {'type': 'FeatureCollection', 'features': station_feats})
    write(f'{out}/info_roads.json', info_roads)
    write(f'{out}/info_rail.json', info_rail)
    write(f'{out}/info_stations.json', info_stations)
    print('info:', len(info_roads), 'roads', len(info_rail), 'lines', len(info_stations), 'stations', file=sys.stderr)


if __name__ == '__main__':
    main()
