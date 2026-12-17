"""總統大選地圖（1996–2024）資料管線。

用法（在 repo 根目錄）：
  python3 -I president-map/build.py 來源 [--years 1996,2000,...]

來源是中選會「選舉資料庫」voteData 的資料夾（或 votedata.zip），例如 GitHub 上 kiang/db.cec.gov.tw 的 voteData/。
只讀總統選舉的資料夾，不解壓整包。原始檔不放進 repo。

產出：
  public/president-map/data/{年}.json            全國：候選人、全國／縣市／鄉鎮市區得票（縣市、鄉鎮一律用現行名稱，當年名稱放 was）
  public/president-map/data/{年}/{縣市}.json     該縣市每個投開票所與村里（地圖單元）的得票，以及對 2021 年村里圖的 noData／unitOf
  president-map/reports/{年}.md                   加總驗證、名稱對應、村里圖資比對
"""
import sys, os, re, json, glob, collections

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(REPO, 'council', 'scripts'))
from lib_elec import norm_name, station_cols, village_cols, split_village, build_units  # noqa: E402
from build_history import Source, Namer, zc, ival, jdump, PUA  # noqa: E402

OUT = os.path.join(REPO, 'public', 'president-map', 'data')

# 各屆：資料夾、投票日、屆次。suffix：2016 年的檔名多了 _P1。
YEARS = {
    1996: {'dir': '9任總統', 'date': '1996-03-23', 'term': 9},
    2000: {'dir': '2000年10任總統', 'date': '2000-03-18', 'term': 10},
    2004: {'dir': '2004   11任總統', 'date': '2004-03-20', 'term': 11},
    2008: {'dir': '2008 12任總統', 'date': '2008-03-22', 'term': 12},
    2012: {'dir': '20120114-總統及立委/總統', 'date': '2012-01-14', 'term': 13},
    2016: {'dir': '2016總統立委/總統', 'date': '2016-01-16', 'term': 14, 'suffix': '_P1'},
    2020: {'dir': '2020總統立委/總統', 'date': '2020-01-11', 'term': 15},
    2024: {'dir': '2024總統立委/總統', 'date': '2024-01-13', 'term': 16},
}
# 五都改制（2010）與桃園升格（2014）前的縣市 → 現行縣市
COUNTY_RENAME = {'臺北縣': '新北市', '桃園縣': '桃園市', '臺中縣': '臺中市', '臺南縣': '臺南市', '高雄縣': '高雄市'}
# 名稱對不上、要人工指定的鄉鎮市區（現行縣市, 當年名稱）→ 現行名稱
TOWN_FIX = {
    ('臺南市', '中區'): '中西區', ('臺南市', '西區'): '中西區',  # 2004 年 1 月合併
    ('高雄市', '三民鄉'): '那瑪夏區',                             # 高雄縣三民鄉 2008 年改名那瑪夏鄉
}
# 政黨：連署、無 → 無黨籍（連署參選的獨立候選人）
PARTY_FIX = {'連署': '無黨籍', '無': '無黨籍', '無黨籍及未經政黨推薦': '無黨籍'}
# 縣市排列順序（同九合一地圖：六都、縣、市、離島）
ORDER = ['臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市', '基隆市', '新竹市', '嘉義市', '宜蘭縣', '新竹縣',
         '苗栗縣', '彰化縣', '南投縣', '雲林縣', '嘉義縣', '屏東縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣']


def rows(src, rel, name, suffix):
    stem, ext = os.path.splitext(name)
    alt = f'{rel}/{stem}{suffix}{ext}'
    return src.rows(alt if src.exists(alt) else f'{rel}/{name}')   # 2016 年的 elpaty.csv 沒有 _P1


# 異體字：中選會舊資料與 2021 年村里圖資的寫法不同（例如「公舘」與「公館」）。
# 只在同一鄉鎮市區內唯一對得上時才換。
VARIANT = {a: b for a, b in ('舘館', '磘窯', '双雙', '峯峰', '豊豐', '廍部', '坂板', '厦廈', '萡箔', '濂濓',
                             '脚腳', '晋晉', '壳殼', '塩鹽', '谷穀', '嵵時', '岐歧', '里村')}


def vkey(n):
    return ''.join(VARIANT.get(ch, ch) for ch in n)


class PNamer(Namer):
    def village(self, county, town, n):
        out = super().village(county, town, n)
        if out != n or (town, n) in self.atlas.get(county, set()) or not n:
            return out
        k = vkey(n)
        cands = [v for (t, v) in self.atlas.get(county, set()) if t == town and vkey(v) == k]
        if len(cands) == 1:
            self.log.append(('村里（異體字）', county, town + n, cands[0]))
            return cands[0]
        return n


def load(src, year):
    Y = YEARS[year]
    rel, sfx = Y['dir'], Y.get('suffix', '')
    base = {}
    for r in rows(src, rel, 'elbase.csv', sfx):
        base[(zc(r[0]), zc(r[1]), zc(r[3]), zc(r[4]))] = norm_name(r[5])   # (省, 縣市, 鄉鎮, 村里)，不看選區碼
    party = {}
    for r in rows(src, rel, 'elpaty.csv', sfx):
        if len(r) >= 2:
            p = r[1].strip()
            party[zc(r[0])] = PARTY_FIX.get(p, p)
    cands = {}
    for r in rows(src, rel, 'elcand.csv', sfx):
        no = int(r[5])
        c = cands.setdefault(no, {'no': no, 'name': None, 'vp': None, 'party': party.get(zc(r[7]), '無黨籍'), 'elected': False})
        if r[15].strip() == 'Y':          # 副總統候選人列
            c['vp'] = r[6].strip()
        else:
            c['name'] = r[6].strip()
            c['party'] = party.get(zc(r[7]), '無黨籍')
            c['elected'] = r[14].strip() == '*'
    cands = [cands[k] for k in sorted(cands)]
    nos = [c['no'] for c in cands]
    tks = collections.defaultdict(dict)
    for r in rows(src, rel, 'elctks.csv', sfx):
        key = (zc(r[0]), zc(r[1]), zc(r[3]), zc(r[4]), zc(r[5]))
        tks[key][int(r[6])] = ival(r[7])    # 重複列（同一鍵同一號次）只留一份
    prof = {}
    for r in rows(src, rel, 'elprof.csv', sfx):
        key = (zc(r[0]), zc(r[1]), zc(r[3]), zc(r[4]), zc(r[5]))
        prof[key] = {'valid': ival(r[6]), 'invalid': ival(r[7]), 'cast': ival(r[8]), 'electors': ival(r[9])}
    recs = {}
    for key, v in tks.items():
        pr = prof.get(key, {'valid': 0, 'invalid': 0, 'cast': 0, 'electors': 0})
        recs[key] = dict(pr, votes=[v.get(n, 0) for n in nos])
    return cands, base, recs


def add(a, b):
    a['votes'] = [x + y for x, y in zip(a['votes'], b['votes'])]
    for f in ('valid', 'invalid', 'cast', 'electors'):
        a[f] += b[f]
    a['nStations'] = a.get('nStations', 0) + b.get('nStations', 0)


def zero(n):
    return {'votes': [0] * n, 'valid': 0, 'invalid': 0, 'cast': 0, 'electors': 0, 'nStations': 0}


def same(a, b):
    return all(a[f] == b[f] for f in ('votes', 'valid', 'invalid', 'cast', 'electors'))


def build_year(year, src, namer):
    """整理一屆。中選會檔案有三層明細：投開票所列、村里合計列、鄉鎮合計列，大多數年份三者一致。
    少數地方不一致時（見 README），每個鄉鎮以兩層相符的那組為準：
      投開票所 = 鄉鎮列：正常。
      投開票所 = 村里列 ≠ 鄉鎮列：鄉鎮列錯（例：2004 桃園縣的鄉鎮列錯位），用投開票所加總。
      村里列 = 鄉鎮列 ≠ 投開票所：投開票所列錯（例：2004 臺東縣），鄉鎮用鄉鎮列、村里用村里列，投開票所表標示不符。
      三者都不同：鄉鎮用鄉鎮列，村里與投開票所用投開票所列，標示不符。
    """
    cands, base, recs = load(src, year)
    n = len(cands)
    problems, log = [], []
    # 縣市：(省, 縣市碼) 且名稱不是「臺灣省」「福建省」「全國」
    cty = {}
    for (p, c, t, v), nm in base.items():
        if t == '0' and v == '0' and nm not in ('全國', '臺灣省', '福建省'):
            cty[(p, c)] = nm

    def town_of(cname, raw):
        if (cname, raw) in TOWN_FIX:
            log.append(('行政區（人工）', cname, raw, TOWN_FIX[(cname, raw)]))
            return TOWN_FIX[(cname, raw)]
        return namer.town(cname, raw)

    file_total = None
    raw = collections.defaultdict(lambda: {'S': zero(n), 'V': zero(n), 'T': None, 'st': [], 'vr': []})
    for key, r in recs.items():
        p, c, t, v, st = key
        if p == '0':
            file_total = r
            continue
        if (p, c) not in cty or t == '0':
            continue  # 省、縣市合計列：由鄉鎮往上加
        g = raw[(p, c, t)]
        if st != '0':
            g['st'].append((key, r))
            add(g['S'], dict(r, nStations=1))
        elif v != '0':
            g['vr'].append((key, r))
            add(g['V'], dict(r, nStations=0))
        else:
            g['T'] = dict(r, nStations=0)

    counties = {}
    bad, off = [], []
    for (p, c, t), g in raw.items():
        raw_c = cty[(p, c)]
        cname = COUNTY_RENAME.get(raw_c, raw_c)
        cc = counties.setdefault(cname, {'name': cname, 'was': set(), 'stations': [], 'villageRows': [], 'towns': {},
                                         'townWas': collections.defaultdict(set), 'off': set(), 'total': zero(n)})
        cc['was'].add(raw_c)
        traw = base.get((p, c, t, '0'), t)
        tname = town_of(cname, traw)
        cc['townWas'][tname].add(traw)
        S, V, T = g['S'], g['V'], g['T']
        label = f'{raw_c}{traw}'
        if T is None:
            T = S
            bad.append(f'{label}：沒有鄉鎮合計列，用投開票所加總')
        use_st = True
        if same(S, T):
            tot_ = dict(S)
        elif g['vr'] and same(S, V):
            tot_ = dict(S)
            bad.append(f'{label}：鄉鎮合計列和投開票所、村里不符，用投開票所加總（有效票 {T["valid"]:,} → {S["valid"]:,}）')
        elif g['vr'] and same(V, T):
            tot_ = dict(T, nStations=S['nStations'])
            use_st = False
            bad.append(f'{label}：投開票所列加總和村里、鄉鎮合計不符，村里用村里合計列（有效票 {S["valid"]:,} → {T["valid"]:,}）')
        else:
            tot_ = dict(T, nStations=S['nStations'])
            bad.append(f'{label}：投開票所加總和鄉鎮合計列不符，鄉鎮用合計列（有效票 {S["valid"]:,} / {T["valid"]:,}）')
        if not same(S, tot_):
            cc['off'].add(tname)
            off.append(label)
        for key, r in g['st']:
            vraw = base.get((p, c, t, key[3]), '（代碼 %s）' % key[3])
            cc['stations'].append(dict(r, town=tname, village=namer.village_multi(cname, tname, vraw), st=key[4],
                                       nStations=1, map=use_st))
        if not use_st:
            for key, r in g['vr']:
                vraw = base.get((p, c, t, key[3]), '（代碼 %s）' % key[3])
                cc['villageRows'].append(dict(r, town=tname, village=namer.village_multi(cname, tname, vraw), st='', nStations=0))
        tw = cc['towns'].setdefault(tname, zero(n))
        add(tw, tot_)
        add(cc['total'], tot_)
    nat = zero(n)
    for cc in counties.values():
        add(nat, cc['total'])
    if file_total is None:
        problems.append('檔案沒有全國合計列')
    elif not same(nat, file_total):
        problems.append('全國：各鄉鎮加總和全國合計列不同 ' +
                        str({f: (nat[f], file_total[f]) for f in ('votes', 'valid', 'invalid', 'cast', 'electors') if nat[f] != file_total[f]}))
    official = {k: file_total[k] for k in ('votes', 'valid', 'invalid', 'cast', 'electors')} if file_total else None
    return {'cands': cands, 'counties': counties, 'total': nat, 'official': official, 'bad': bad, 'off': off,
            'problems': problems, 'log': log}


def tot(o):
    return {'votes': o['votes'], 'valid': o['valid'], 'invalid': o['invalid'], 'cast': o['cast'], 'electors': o['electors'],
            'nStations': o['nStations']}


def write_year(year, R, namer):
    Y = YEARS[year]
    names = sorted(R['counties'], key=lambda x: ORDER.index(x) if x in ORDER else 99)
    out = {'year': year, 'term': Y['term'], 'date': Y['date'], 'cands': R['cands'], 'total': tot(R['total']), 'counties': {}}
    geo_rows = []
    os.makedirs(os.path.join(OUT, str(year)), exist_ok=True)
    for cname in names:
        cc = R['counties'][cname]
        towns = {}
        for tname in sorted(cc['towns']):
            o = tot(cc['towns'][tname])
            was = sorted(cc['townWas'][tname])
            if was != [tname]:
                o['was'] = '、'.join(was)
            towns[tname] = o
        co = {'total': tot(cc['total']), 'towns': towns}
        if cc['was'] != {cname}:
            co['was'] = '、'.join(sorted(cc['was']))
        out['counties'][cname] = co
        # 村里（地圖單元）與投開票所
        sts = sorted(cc['stations'], key=lambda s: (s['town'], int(s['st']) if s['st'].isdigit() else 10 ** 9, s['st']))
        maprows = [s for s in sts if s['map']] + cc['villageRows']
        unit_of, members = build_units(sts + cc['villageRows'])
        for s in sts + cc['villageRows']:
            parts = split_village(s['village'])
            s['unit'] = unit_of[(s['town'], parts[0])] if parts else s['village']
        ak = namer.atlas.get(cname, set())
        ev = {(s['town'], p) for s in sts for p in split_village(s['village'])}
        only_e, only_g = sorted(ev - ak), sorted(ak - ev)
        geo_rows.append((cname, len(ev), len(ev & ak), len(only_e), len(only_g)))
        vc = village_cols(maprows, members=members)
        nst = collections.Counter((s['town'], s['unit']) for s in sts)
        vc['nStations'] = [nst.get((t, u), 0) for t, u in zip(vc['town'], vc['village'])]
        cobj = {'county': cname, 'year': year, 'stations': station_cols(sts), 'villages': vc,
                'off': sorted(cc['off']),   # 投開票所加總和官方合計不符的鄉鎮（前端標示）
                'noData': ['|'.join(k) for k in only_g],
                'unitOf': {f'{t}|{p}': f'{t}|{u}' for (t, p), u in sorted(unit_of.items()) if (t, p) in ak and u != p},
                'unmatched': ['|'.join(k) for k in only_e]}
        jdump(cobj, os.path.join(OUT, str(year), cname + '.json'))
    jdump(out, os.path.join(OUT, f'{year}.json'))
    return geo_rows


def write_report(year, R, geo_rows, namer):
    L = [f'# {year} 年總統選舉資料驗證\n', '由 `president-map/build.py` 產生；每次建置覆寫。\n']
    c = R['cands']
    L.append('| 號次 | 總統 | 副總統 | 政黨 | 得票 | 當選 |\n|---|---|---|---|---|---|')
    for i, x in enumerate(c):
        L.append(f'| {x["no"]} | {x["name"]} | {x["vp"]} | {x["party"]} | {R["total"]["votes"][i]:,} | {"✓" if x["elected"] else ""} |')
    ns = sum(cc['total']['nStations'] for cc in R['counties'].values())
    L.append(f'\n- 縣市 {len(R["counties"])}；鄉鎮市區 {sum(len(cc["towns"]) for cc in R["counties"].values())}；投開票所 {ns}')
    o = R['official']
    L.append(f'- 中選會全國合計：有效 {o["valid"]:,}、無效 {o["invalid"]:,}、投票 {o["cast"]:,}、選舉人 {o["electors"]:,}' if o else '- 檔案沒有全國合計列')
    L.append(f'- 合計列不一致、改用其他層級：**{len(R["bad"])}** 個鄉鎮；投開票所加總和採用的合計不同：**{len(R["off"])}** 個鄉鎮')
    L += [f'  - {b}' for b in R['bad'][:80]]
    if R['problems']:
        L.append('\n## 解析問題\n')
        L += [f'- {p}' for p in R['problems']]
    L.append('\n## 村里圖資比對（2021 年村里圖）\n')
    L.append('| 縣市 | 選舉資料村里 | 吻合 | 選舉有/圖資無 | 圖資有/選舉無 |\n|---|---|---|---|---|')
    t = [0, 0, 0, 0]
    for g in geo_rows:
        L.append('| ' + ' | '.join(str(x) for x in g) + ' |')
        t = [a + b for a, b in zip(t, g[1:])]
    L.append('| **合計** | ' + ' | '.join(str(x) for x in t) + ' |')
    L.append('\n## 名稱對應（舊名 → 現行名）\n')
    seen = set()
    for kind, county, a, b in R['log'] + namer.log:
        if (kind, county, a) in seen:
            continue
        seen.add((kind, county, a))
        L.append(f'- {kind}：{county} {a} → {b or "（保留原名）"}')
    os.makedirs(os.path.join(HERE, 'reports'), exist_ok=True)
    open(os.path.join(HERE, 'reports', f'{year}.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')
    return t


def main():
    args = sys.argv[1:]
    years = list(YEARS)
    if '--years' in args:
        i = args.index('--years')
        years = [int(y) for y in args[i + 1].split(',') if y]
        del args[i:i + 2]
    if len(args) != 1:
        sys.exit(__doc__)
    for y in years:
        if y not in YEARS:
            sys.exit(f'未知的年份 {y}；可用：{", ".join(map(str, YEARS))}')
    src = Source(args[0])
    index = []
    for y in years:
        namer = PNamer()
        R = build_year(y, src, namer)
        geo_rows = write_year(y, R, namer)
        g = write_report(y, R, geo_rows, namer)
        unt = [x for x in R['log'] + namer.log if x[0].endswith('（對不到）')]
        win = next(c for c in R['cands'] if c['elected'])
        print(f'{y}: {len(R["counties"])} 縣市；改用其他層級 {len(R["bad"])}；投開票所不符 {len(R["off"])}；問題 {len(R["problems"])}；行政區對不到 {len(unt)}；村里吻合 {g[1]}/{g[0]}；當選 {win["name"]}')
        for b in R['problems'] + R['bad'][:3] + [f'對不到：{u[1]}{u[2]}' for u in unt[:10]]:
            print('  ', b)
    # 年份清單（前端的年份列）：讀現有的各年檔案，只建部分年份時也不會漏
    for f in sorted(glob.glob(os.path.join(OUT, '[0-9][0-9][0-9][0-9].json'))):
        d = json.load(open(f, encoding='utf-8'))
        index.append({'year': d['year'], 'term': d['term'], 'date': d['date'],
                      'winner': next(c['name'] for c in d['cands'] if c['elected'])})
    jdump({'years': index}, os.path.join(OUT, 'index.json'))


if __name__ == '__main__':
    main()
