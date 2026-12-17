"""歷屆地方選舉（2009/2010、2014、2018、2022）資料管線。

用法（在 repo 根目錄）：
  python3 -I council/scripts/build_history.py 來源 [--rounds 2009-2010,2014,2018,2022]

來源是中選會「選舉資料庫」voteData 的資料夾（或 votedata.zip），例如 kiang/db.cec.gov.tw 的 voteData/。
只讀地方選舉需要的檔案（縣市長、議員、鄉鎮市區長、村里長），不解壓整包。原始檔不放進 repo。

產出：
  council/data/history/{屆}/index.json、{縣市}/_county.json、{縣市}/{選區}.json   議員分頁（投開票所層級，格式同 DATA_SCHEMA.md）
  council/data/history/{屆}/geomap/{縣市}.json                                  該屆對 2021 年村里圖的 noData／unitOf
  council/data/history/{屆}/unmatched.csv                                        村里圖資對不到的村里
  public/election-map/history/{屆}.json                                          全國地圖（格式同 data.json，沒有公投）
  council/reports/history_{屆}.md                                                 加總驗證與名稱對應報告
"""
import sys, os, re, io, csv, json, glob, zipfile, collections

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
COUNCIL = os.path.dirname(HERE)
REPO = os.path.dirname(COUNCIL)
from lib_elec import norm_name, norm_party, station_cols, village_cols, split_village, build_units  # noqa

# 各屆要讀的資料夾。kind: mayor 縣市長／council 議員（附類型）／chief 鄉鎮市區長／village 村里長
ROUNDS = {
    '2009-2010': {
        'label': '2009／2010',
        'note': '縣市長、縣市議員、鄉鎮市長於 2009 年 12 月 5 日投票；五都（直轄市）市長、議員、里長於 2010 年 11 月 27 日投票；其餘村里長於 2010 年 6 月 12 日投票。',
        'parts': [
            ('20091205-縣市長縣市議員及鄉鎮長/縣市長', 'mayor', None),
            ('20091205-縣市長縣市議員及鄉鎮長/區域議員', 'council', '一般'),
            ('20091205-縣市長縣市議員及鄉鎮長/平地議員', 'council', '平地原住民'),
            ('20091205-縣市長縣市議員及鄉鎮長/山地議員', 'council', '山地原住民'),
            ('20091205-縣市長縣市議員及鄉鎮長/鄉鎮市長', 'chief', None),
            ('20101127-五都市長議員及里長/市長', 'mayor', None),
            ('20101127-五都市長議員及里長/區域議員', 'council', '一般'),
            ('20101127-五都市長議員及里長/平地議員', 'council', '平地原住民'),
            ('20101127-五都市長議員及里長/山地議員', 'council', '山地原住民'),
            ('20101127-五都市長議員及里長/里長', 'village', None),
            ('2010村里長', 'village', None),
        ]},
    '2014': {
        'label': '2014',
        'note': '2014 年 11 月 29 日投票（七合一）。',
        'parts': [(f'2014-103年地方公職人員選舉/{d}', k, t) for d, k, t in [
            ('直轄市市長', 'mayor', None), ('縣市市長', 'mayor', None),
            ('直轄市區域議員', 'council', '一般'), ('直轄市平原議員', 'council', '平地原住民'), ('直轄市山原議員', 'council', '山地原住民'),
            ('縣市區域議員', 'council', '一般'), ('縣市平原議員', 'council', '平地原住民'), ('縣市山原議員', 'council', '山地原住民'),
            ('縣市鄉鎮市長', 'chief', None), ('直轄市區長', 'chief', None), ('村里長', 'village', None)]]},
    '2018': {
        'label': '2018',
        'note': '2018 年 11 月 24 日投票（九合一）。',
        'parts': [(f'2018-107年地方公職人員選舉/{d}', k, t) for d, k, t in [
            ('直轄市市長', 'mayor', None), ('縣市市長', 'mayor', None),
            ('直轄市區域議員', 'council', '一般'), ('直轄市平原議員', 'council', '平地原住民'), ('直轄市山原議員', 'council', '山地原住民'),
            ('縣市區域議員', 'council', '一般'), ('縣市平原議員', 'council', '平地原住民'), ('縣市山原議員', 'council', '山地原住民'),
            ('縣市鄉鎮市長', 'chief', None), ('直轄市區長', 'chief', None),
            ('直轄市村里長', 'village', None), ('縣市村里長', 'village', None)]]},
    '2022': {
        'label': '2022',
        'note': '2022 年 11 月 26 日投票（九合一）；嘉義市長因候選人過世延至 12 月 18 日重行選舉。',
        'parts': [(f'2022-111年地方公職人員選舉/{d}', k, t) for d, k, t in [
            ('C1/prv', 'mayor', None), ('C1/city', 'mayor', None),
            ('T1/prv', 'council', '一般'), ('T1/city', 'council', '一般'),
            ('T2/prv', 'council', '平地原住民'), ('T2/city', 'council', '平地原住民'),
            ('T3/prv', 'council', '山地原住民'), ('T3/city', 'council', '山地原住民'),
            ('D1', 'chief', None), ('D2', 'chief', None), ('V1', 'village', None)]],
        'extra_mayor': ('2022年_嘉義市長重行選舉', '嘉義市'),
    },
}
COUNTY_RENAME = {'桃園縣': '桃園市'}  # 2014 年底升格；2009/2010 資料仍叫桃園縣
MUNI = {'臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市'}
PUA = re.compile('[\ue000-\uf8ff]')


# ---------------------------------------------------------------- 讀檔
class Source:
    """voteData 資料夾或 zip。zip 只讀需要的成員，不解壓到磁碟。"""

    def __init__(self, path):
        self.path = path
        self.zip = None
        if os.path.isfile(path):
            self.zip = zipfile.ZipFile(path)
            names = self.zip.namelist()
            # zip 內第一層可能是 voteData/ 或其他資料夾名；用 elbase.csv 的路徑找出共同前綴
            self.names = {}
            for n in names:
                fixed = n
                try:
                    fixed = n.encode('cp437').decode('utf-8')  # 沒有設 UTF-8 旗標的 zip
                except (UnicodeEncodeError, UnicodeDecodeError):
                    pass
                self.names[fixed] = n

    def _find(self, rel):
        if not self.zip:
            p = os.path.join(self.path, rel)
            return p if os.path.exists(p) else None
        for fixed, real in self.names.items():
            if fixed.replace('\\', '/').endswith('/' + rel) or fixed == rel:
                return real
        return None

    def exists(self, rel):
        return self._find(rel) is not None

    def rows(self, rel):
        p = self._find(rel)
        if p is None:
            raise FileNotFoundError(rel)
        if self.zip:
            raw = self.zip.read(p)
        else:
            raw = open(p, 'rb').read()
        text = raw.decode('utf-8-sig')
        for r in csv.reader(io.StringIO(text)):
            if not r:
                continue
            yield [x.strip().lstrip("'").strip() for x in r]


def zc(s):
    """代碼正規化：去前導零；全零 → '0'。村里代碼可能含字母（合併投開票所，例 0A01）。"""
    return s.lstrip('0') or '0'


def ival(s):
    s = s.strip()
    if not s:
        return 0
    return int(float(s))


def load_part(src, rel):
    """讀一組 elbase/elcand/elctks/elprof/elpaty。回傳原始結構。"""
    base = {}
    for r in src.rows(rel + '/elbase.csv'):
        base[tuple(zc(x) for x in r[:5])] = norm_name(r[5])
    party = {zc(r[0]): norm_party(r[1]) for r in src.rows(rel + '/elpaty.csv') if len(r) >= 2}
    cands = collections.defaultdict(list)
    for r in src.rows(rel + '/elcand.csv'):
        key = tuple(zc(x) for x in r[:5])
        cands[key].append({'no': int(r[5]), 'name': r[6].strip(), 'party': party.get(zc(r[7]), '無黨籍'),
                           'elected': r[14].strip() == '*'})
    for k in cands:
        cands[k].sort(key=lambda c: c['no'])
    tks = collections.defaultdict(dict)   # (p,c,d,t,v,st) -> {no: votes}
    for r in src.rows(rel + '/elctks.csv'):
        key = tuple(zc(x) for x in r[:6])
        tks[key][int(r[6])] = ival(r[7])
    prof = {}
    for r in src.rows(rel + '/elprof.csv'):
        key = tuple(zc(x) for x in r[:6])
        prof[key] = {'valid': ival(r[6]), 'invalid': ival(r[7]), 'cast': ival(r[8]), 'electors': ival(r[9])}
    return {'base': base, 'cands': cands, 'tks': tks, 'prof': prof, 'rel': rel}


def names_of(part):
    """代碼 → 名稱：縣市 (p,c)、行政區 (p,c,t)、村里 (p,c,t,v)。行政區、村里與選區代碼無關。"""
    cty, town, vil = {}, {}, {}
    for (p, c, d, t, v), n in part['base'].items():
        if t == '0' and v == '0':
            if d == '0':
                cty[(p, c)] = n
        elif v == '0':
            town.setdefault((p, c, t), n)
        else:
            vil.setdefault((p, c, t, v), n)
    return cty, town, vil


def area_of(part, key):
    """投開票所/合計列 → 選舉區域（候選人名單的鍵）。由細到粗試。"""
    p, c, d, t, v = key[:5]
    for k in ((p, c, d, t, v), (p, c, d, t, '0'), (p, c, d, '0', '0'), (p, c, '0', '0', '0')):
        if k in part['cands']:
            return k
    return None


def elections(part):
    """把一組檔案整理成選舉單位：每個 area（一場選舉）有候選人、投開票所列、行政區合計、總計。"""
    cty, town, vil = names_of(part)
    out = {}
    for key, votes in part['tks'].items():
        p, c, d, t, v, st = key
        a = area_of(part, key)
        if a is None:
            continue
        e = out.get(a)
        if e is None:
            e = out[a] = {'area': a, 'county': cty.get((a[0], a[1])), 'cands': part['cands'][a],
                          'stations': {}, 'towns': {}, 'villages': {}, 'total': None, 'dist': a[2]}
        nos = [x['no'] for x in e['cands']]
        vec = [votes.get(n, 0) for n in nos]
        pr = part['prof'].get(key, {'valid': 0, 'invalid': 0, 'cast': 0, 'electors': 0})
        row = dict(pr, votes=vec)
        if st != '0' and v != '0':
            e['stations'][(t, v, st)] = row
        elif v != '0':
            e['villages'][(t, v)] = row          # 2010 村里長只有村里層級
        elif t != '0':
            e['towns'][t] = row
        else:
            e['total'] = row
    return out, (cty, town, vil)


# ---------------------------------------------------------------- 名稱對應（舊名 → 現行地圖的名稱）
class Namer:
    def __init__(self):
        geo = json.load(open(os.path.join(REPO, 'public', 'election-map', 'geo.json'), encoding='utf-8'))
        self.towns = collections.defaultdict(set)
        for k in geo['towns']:
            c, t = k.split('|')
            self.towns[c].add(t)
        self.atlas = {}
        for f in glob.glob(os.path.join(COUNCIL, 'data', 'geo', '*.json')):
            g = json.load(open(f, encoding='utf-8'))
            self.atlas[g['county']] = {tuple(k.split('|')) for k in g['villages']}
        self.log = []

    def county(self, n):
        return COUNTY_RENAME.get(n, n)

    def town(self, county, n):
        ts = self.towns.get(county, set())
        if n in ts:
            return n
        base = n[:-1]
        hit = [x for x in ts if x[:-1] == base]
        if len(hit) == 1:
            self.log.append(('行政區', county, n, hit[0]))
            return hit[0]
        if PUA.search(n):
            pat = re.compile('^' + ''.join('.' if PUA.match(ch) else re.escape(ch) for ch in n) + '$')
            hit = [x for x in ts if pat.match(x)]
            if len(hit) == 1:
                self.log.append(('行政區', county, n, hit[0]))
                return hit[0]
        self.log.append(('行政區（對不到）', county, n, ''))
        return n

    def village(self, county, town, n):
        """單一村里名 → 圖資名。只做：村↔里（鄉鎮改制為區）與罕用字（私用區字元）兩種對應，且必須唯一。"""
        ak = self.atlas.get(county, set())
        if (town, n) in ak or not n:
            return n
        cands = []
        if n[-1] in '村里':
            alt = n[:-1] + ('里' if n[-1] == '村' else '村')
            if (town, alt) in ak:
                cands.append(alt)
        if not cands and PUA.search(n):
            pat = re.compile('^' + ''.join('.' if PUA.match(ch) else re.escape(ch) for ch in n) + '$')
            cands = [v for (t, v) in ak if t == town and pat.match(v)]
            if not cands and n[-1] in '村里':
                pat2 = re.compile(pat.pattern[:-2] + '[村里]$')
                cands = [v for (t, v) in ak if t == town and pat2.match(v)]
        if len(cands) == 1:
            self.log.append(('村里', county, town + n, cands[0]))
            return cands[0]
        return n

    def village_multi(self, county, town, n):
        return '、'.join(self.village(county, town, p) for p in split_village(n))


# ---------------------------------------------------------------- 一屆
def title_of(town):
    return {'鄉': '鄉長', '鎮': '鎮長', '市': '市長', '區': '區長'}.get(town[-1:], '鄉鎮市長')


def turnout(o):
    return round(o['cast'] / o['electors'] * 100, 2) if o['electors'] else 0


def sum_rows(rows, n):
    t = {'votes': [0] * n, 'valid': 0, 'invalid': 0, 'cast': 0, 'electors': 0}
    for r in rows:
        t['votes'] = [a + b for a, b in zip(t['votes'], r['votes'])]
        for f in ('valid', 'invalid', 'cast', 'electors'):
            t[f] += r[f]
    return t


def load_chiayi_2022(src, rel):
    """2022 嘉義市長重行選舉：格式不同（cand.csv、prof.csv，投開票所一列）。"""
    rows = list(src.rows(rel + '/cand.csv'))
    cands = [{'no': int(r[0]), 'name': r[1], 'party': norm_party(r[2]), 'elected': False} for r in rows[1:]]
    n = len(cands)
    stations = []
    for r in list(src.rows(rel + '/prof.csv'))[1:]:
        if not r[2].strip().isdigit():
            continue
        v = [ival(x) for x in r[3:3 + n]]
        A, B, C = ival(r[3 + n]), ival(r[4 + n]), ival(r[5 + n])
        G = ival(r[9 + n])
        stations.append({'town': norm_name(r[0]), 'village': norm_name(r[1]), 'st': str(int(r[2])),
                         'votes': v, 'valid': A, 'invalid': B, 'cast': C, 'electors': G})
    tot = sum_rows(stations, n)
    win = max(range(n), key=lambda i: tot['votes'][i])
    cands[win]['elected'] = True
    return cands, stations


def build_round(key, src, namer):
    R = ROUNDS[key]
    counties = collections.OrderedDict()   # 現行縣市名 -> 資料

    def C(name, code):
        if name not in counties:
            counties[name] = {'name': name, 'code': code, 'mayor': None, 'council': [], 'chief': {}, 'village': collections.Counter(),
                              'villageUnc': collections.Counter(), 'townNames': {}}
        return counties[name]

    problems = []
    for rel, kind, typ in R['parts']:
        if not src.exists(rel + '/elctks.csv'):
            raise SystemExit(f'找不到 {rel}/elctks.csv（來源：{src.path}）')
        part = load_part(src, rel)
        els, (cty, town, vil) = elections(part)
        for a, e in els.items():
            if not e['county']:
                problems.append(f'{rel} {a}: 找不到縣市名稱')
                continue
            cname = namer.county(e['county'])
            cc = C(cname, a[0].zfill(2) + a[1].zfill(3))
            if kind == 'mayor' and norm_name(e['county']) != cname:
                cc['was'] = norm_name(e['county'])  # 當年的縣市名（例：2009 年的桃園縣）
            p, c = a[0], a[1]

            def tn(t):
                raw = town.get((p, c, t), t)
                n = namer.town(cname, raw)
                cc['townNames'][n] = raw
                return n

            def st_rows():
                out = []
                for (t, v, st), r in e['stations'].items():
                    tname = tn(t)
                    vraw = vil.get((p, c, t, v), v)
                    out.append(dict(r, town=tname, village=namer.village_multi(cname, tname, vraw), st=st))
                out.sort(key=lambda r: (r['town'], int(r['st']) if r['st'].isdigit() else 10 ** 9, r['st']))
                return out

            n = len(e['cands'])
            towns = {tn(t): r for t, r in e['towns'].items()}
            total = e['total'] or sum_rows(list(towns.values()), n)
            if kind == 'mayor':
                if cc['mayor'] is not None:
                    problems.append(f'{cname}: 縣市長重複（{rel}）')
                cc['mayor'] = {'cands': e['cands'], 'stations': st_rows(), 'towns': towns, 'total': total}
            elif kind == 'council':
                did = f'第{int(a[2])}選舉區'
                cc['council'].append({'id': did, 'no': int(a[2]), 'type': typ, 'cands': e['cands'], 'stations': st_rows(),
                                      'towns': towns, 'total': total})
            elif kind == 'chief':
                tname = tn(a[3])
                if tname in cc['chief']:
                    problems.append(f'{cname}{tname}: 鄉鎮市區長重複')
                cc['chief'][tname] = {'cands': e['cands'], 'total': total}
            elif kind == 'village':
                tname = tn(a[3])
                cc['village'][tname] += 1
                if len(e['cands']) <= 1:
                    cc['villageUnc'][tname] += 1
    if 'extra_mayor' in R:
        rel, cname = R['extra_mayor']
        cands, stations = load_chiayi_2022(src, rel)
        cc = counties[cname]
        if cc['mayor'] is not None:
            problems.append(f'{cname}: 已有縣市長資料，未使用 {rel}')
        else:
            for s in stations:
                s['town'] = namer.town(cname, s['town'])
                s['village'] = namer.village_multi(cname, s['town'], s['village'])
            towns = {}
            for s in stations:
                towns.setdefault(s['town'], []).append(s)
            towns = {t: sum_rows(rs, len(cands)) for t, rs in towns.items()}
            cc['mayor'] = {'cands': cands, 'stations': stations, 'towns': towns, 'total': sum_rows(stations, len(cands)),
                           'note': '2022 年 12 月 18 日重行選舉'}
    for name, cc in counties.items():
        if cc['mayor'] is None:
            problems.append(f'{name}: 沒有縣市長資料')
        cc['council'].sort(key=lambda s: s['no'])
    return counties, problems


# ---------------------------------------------------------------- 全國地圖 JSON
def map_json(key, counties):
    out = {'round': key, 'label': ROUNDS[key]['label'], 'note': ROUNDS[key]['note'], 'counties': {}}
    for name, cc in counties.items():
        m = cc['mayor']
        n = len(m['cands'])
        towns = {}
        allt = list(m['towns'].keys())
        for t in allt:
            r = m['towns'][t]
            towns[t] = {'mayor': {'votes': r['votes'], 'valid': r['valid'], 'invalid': r['invalid'], 'cast': r['cast'],
                                  'electors': r['electors'], 'turnout': turnout(r)}}
            was = cc['townNames'].get(t, t)
            if was != t:
                towns[t]['was'] = was  # 當年的名稱（例：2009 年的中壢市，現為中壢區）
        unc = []
        for t, ch in sorted(cc['chief'].items()):
            if t not in towns:
                continue
            tot = ch['total']
            u = len(ch['cands']) <= 1
            ttl = title_of(cc['townNames'].get(t, t))
            towns[t]['townChief'] = {'title': ttl, 'cands': [{k: c[k] for k in ('no', 'name', 'party')} for c in ch['cands']],
                                     'votes': tot['votes'], 'uncontested': u, 'valid': tot['valid'], 'invalid': tot['invalid'],
                                     'cast': tot['cast'], 'electors': tot['electors'], 'turnout': turnout(tot)}
            if u:
                c0 = ch['cands'][0] if ch['cands'] else {'name': '', 'party': ''}
                unc.append(f'{cc["townNames"].get(t, t)}{ttl}:{c0["name"]}({c0["party"]})同額競選')
        cpv = collections.Counter()
        cvalid = 0
        tpv = collections.defaultdict(collections.Counter)
        tvalid = collections.Counter()
        for s in cc['council']:
            for c, v in zip(s['cands'], s['total']['votes']):
                cpv[c['party']] += v
            cvalid += s['total']['valid']
            for t, r in s['towns'].items():
                for c, v in zip(s['cands'], r['votes']):
                    tpv[t][c['party']] += v
                tvalid[t] += r['valid']
            nel = sum(1 for c in s['cands'] if c['elected'])
            if len(s['cands']) <= nel:
                who = '、'.join(f'{c["name"]}（{c["party"]}）' for c in s['cands'])
                unc.append(f'議員{s["id"]}:同額競選（{who}）')
        for t in towns:
            towns[t]['council'] = {'partyVotes': dict(tpv.get(t, {})), 'valid': tvalid.get(t, 0)}
            towns[t]['village'] = {'count': cc['village'].get(t, 0), 'uncontested': cc['villageUnc'].get(t, 0)}
        vc, vu = sum(cc['village'].values()), sum(cc['villageUnc'].values())
        if vc:
            unc.append(f'村里長:{vc}個村里中{vu}個同額競選')
        mt = m['total']
        out['counties'][name] = {
            'towns': towns, 'uncontested': unc,
            'mayor': {'cands': [{k: c[k] for k in ('no', 'name', 'party')} for c in m['cands']],
                      'total': {'votes': mt['votes'], 'valid': mt['valid'], 'invalid': mt['invalid'], 'cast': mt['cast'],
                                'electors': mt['electors'], 'turnout': turnout(mt)},
                      'uncontested': n <= 1, **({'note': m['note']} if m.get('note') else {})},
            'council': {'partyVotes': dict(cpv), 'valid': cvalid, 'sheets': len(cc['council'])},
            'village': {'count': vc, 'uncontested': vu},
            'ref': None,
        }
        if cc.get('was'):
            out['counties'][name]['was'] = cc['was']
    return out


# ---------------------------------------------------------------- 議員分頁 JSON
def jdump(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def town_cols(sh):
    cnt = collections.Counter(s['town'] for s in sh['stations'])
    out = {'town': [], 'nStations': [], 'votes': [], 'valid': [], 'invalid': [], 'cast': [], 'electors': []}
    for t, r in sh['towns'].items():
        out['town'].append(t); out['nStations'].append(cnt.get(t, 0)); out['votes'].append(r['votes'])
        for f in ('valid', 'invalid', 'cast', 'electors'):
            out[f].append(r[f])
    return out


def total_obj(sh):
    t = sh['total']
    return {'votes': t['votes'], 'valid': t['valid'], 'invalid': t['invalid'], 'cast': t['cast'], 'electors': t['electors'],
            'nStations': len(sh['stations'])}


def council_json(key, counties, namer, outdir):
    index = {'round': key, 'label': ROUNDS[key]['label'], 'note': ROUNDS[key]['note'], 'counties': [], 'parties': []}
    party_n = collections.Counter()
    unmatched, checks = [], []
    for name, cc in counties.items():
        allst = [s for sh in cc['council'] + [cc['mayor']] for s in sh['stations']]
        unit_of, members = build_units(allst)
        for s in allst:
            parts = split_village(s['village'])
            s['unit'] = unit_of[(s['town'], parts[0])] if parts else s['village']
        cdir = os.path.join(outdir, name)
        m = cc['mayor']
        for c in m['cands']:
            party_n[c['party']] += 1
        idx = {'code': cc['code'], 'name': name, 'nStations': len(m['stations']),
               'files': {'county': f'{name}/_county.json', 'geo': f'geo/{name}.json'}, 'districts': []}
        for sh in cc['council']:
            for c in sh['cands']:
                party_n[c['party']] += 1
            seats = sum(1 for c in sh['cands'] if c['elected'])
            obj = {'county': name, 'id': sh['id'], 'type': sh['type'], 'typeInferred': '一般' if sh['type'] == '一般' else '原住民',
                   'seats': seats, 'official': True,
                   'cands': [{k: c[k] for k in ('no', 'name', 'party')} for c in sh['cands']],
                   'elected': [c['elected'] for c in sh['cands']],
                   'stations': station_cols(sh['stations']), 'villages': village_cols(sh['stations'], members=members),
                   'towns': town_cols(sh), 'total': total_obj(sh)}
            jdump(obj, os.path.join(cdir, sh['id'] + '.json'))
            idx['districts'].append({'id': sh['id'], 'type': sh['type'], 'seats': seats, 'towns': list(sh['towns'].keys()),
                                     'nCands': len(sh['cands']), 'nStations': len(sh['stations']),
                                     'valid': sh['total']['valid'], 'electors': sh['total']['electors']})
            sv = sum_rows(sh['stations'], len(sh['cands']))
            checks.append((name, sh['id'], sh['type'], len(sh['stations']), sv, sh['total']))
        mobj = {'cands': [{k: c[k] for k in ('no', 'name', 'party')} for c in m['cands']],
                'stations': station_cols(m['stations']), 'villages': village_cols(m['stations'], members=members),
                'towns': town_cols(m), 'total': total_obj(m)}
        if m.get('note'):
            mobj['note'] = m['note']
        jdump({'code': cc['code'], 'name': name, 'round': key, 'mayor': mobj}, os.path.join(cdir, '_county.json'))
        checks.append((name, '縣市長', '', len(m['stations']), sum_rows(m['stations'], len(m['cands'])), m['total']))
        index['counties'].append(idx)
        # 圖資對應（沿用 2021 年村里圖）
        ak = namer.atlas.get(name, set())
        ev = collections.defaultdict(set)
        for s in allst:
            for p in split_village(s['village']):
                ev[(s['town'], p)].add((s['town'], s['st']))
        multi = {(t, p) for (t, u), ps in members.items() if len(ps) > 1 for p in ps}
        only_e = sorted(set(ev) - ak)
        only_g = sorted(ak - set(ev))
        for t, v in only_e:
            note = []
            if (t, v) in multi:
                note.append('合併投開票所的一部分')
            if PUA.search(v):
                note.append('疑似缺字')
            unmatched.append([name, t, v, '選舉資料有/圖資無', len(ev[(t, v)]), ';'.join(note)])
        for t, v in only_g:
            unmatched.append([name, t, v, '圖資有/選舉資料無', 0, ''])
        jdump({'noData': ['|'.join(k) for k in only_g],
               'unitOf': {f'{t}|{p}': f'{t}|{u}' for (t, p), u in sorted(unit_of.items()) if (t, p) in ak and u != p}},
              os.path.join(outdir, 'geomap', name + '.json'))
        idx['geoMatch'] = {'elecVill': len(ev), 'matched': len(set(ev) & ak), 'onlyE': len(only_e), 'onlyG': len(only_g)}
    index['parties'] = [{'name': p, 'nCands': n} for p, n in sorted(party_n.items(), key=lambda x: (-x[1], x[0]))]
    jdump(index, os.path.join(outdir, 'index.json'))
    with open(os.path.join(outdir, 'unmatched.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(['縣市', '行政區', '村里', '來源', '投開票所數', '備註'])
        w.writerows(unmatched)
    return index, checks


def write_report(key, index, checks, problems, namer):
    L = [f'# {ROUNDS[key]["label"]} 歷屆資料驗證\n', '由 `council/scripts/build_history.py` 產生；每次建置覆寫。\n', ROUNDS[key]['note'] + '\n']
    bad = [c for c in checks if (c[4]['valid'], c[4]['invalid'], c[4]['electors'], c[4]['votes']) !=
           (c[5]['valid'], c[5]['invalid'], c[5]['electors'], c[5]['votes'])]
    L.append(f'- 縣市：{len(index["counties"])}；議員選區：{sum(len(c["districts"]) for c in index["counties"])}；'
             f'縣市長投開票所：{sum(c["nStations"] for c in index["counties"])}')
    L.append(f'- 投開票所加總 ≠ 總計列：**{len(bad)}** 項')
    for c in bad[:50]:
        L.append(f'  - {c[0]} {c[1]}：所加總 有效 {c[4]["valid"]}／總計 {c[5]["valid"]}，選舉人 {c[4]["electors"]}／{c[5]["electors"]}')
    if problems:
        L.append('\n## 解析問題\n')
        L += [f'- {p}' for p in problems]
    L.append('\n## 村里圖資比對（2021 年村里圖）\n')
    L.append('| 縣市 | 選舉資料村里 | 吻合 | 選舉有/圖資無 | 圖資有/選舉無 |\n|---|---|---|---|---|')
    t = collections.Counter()
    for c in index['counties']:
        g = c['geoMatch']
        L.append(f'| {c["name"]} | {g["elecVill"]} | {g["matched"]} | {g["onlyE"]} | {g["onlyG"]} |')
        t.update(g)
    L.append(f'| **合計** | {t["elecVill"]} | {t["matched"]} | {t["onlyE"]} | {t["onlyG"]} |')
    L.append('\n## 名稱對應（舊名 → 現行名）\n')
    seen = set()
    for kind, county, a, b in namer.log:
        if (kind, county, a) in seen:
            continue
        seen.add((kind, county, a))
        L.append(f'- {kind}：{county} {a} → {b or "（保留原名）"}')
    os.makedirs(os.path.join(COUNCIL, 'reports'), exist_ok=True)
    open(os.path.join(COUNCIL, 'reports', f'history_{key}.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')
    return bad


def main():
    args = sys.argv[1:]
    rounds = list(ROUNDS)
    if '--rounds' in args:
        i = args.index('--rounds')
        rounds = [r for r in args[i + 1].split(',') if r]
        del args[i:i + 2]
    if len(args) != 1:
        sys.exit(__doc__)
    for r in rounds:
        if r not in ROUNDS:
            sys.exit(f'未知的屆次 {r}；可用：{", ".join(ROUNDS)}')
    src = Source(args[0])
    for key in rounds:
        namer = Namer()
        counties, problems = build_round(key, src, namer)
        mj = map_json(key, counties)
        jdump(mj, os.path.join(REPO, 'public', 'election-map', 'history', f'{key}.json'))
        outdir = os.path.join(COUNCIL, 'data', 'history', key)
        index, checks = council_json(key, counties, namer, outdir)
        bad = write_report(key, index, checks, problems, namer)
        unt = sum(1 for k, *_ in namer.log if k.endswith('（對不到）'))
        g = collections.Counter()
        for c in index['counties']:
            g.update(c['geoMatch'])
        print(f'{key}: {len(counties)} 縣市；加總不一致 {len(bad)}；行政區對不到 {unt}；問題 {len(problems)}；'
              f'村里吻合 {g["matched"]}/{g["elecVill"]}')
        for p in problems[:10]:
            print('  ', p)


if __name__ == '__main__':
    main()
