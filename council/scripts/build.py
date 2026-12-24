"""議員選舉分析資料管線入口。

用法（在 council/ 目錄下）：python3 -I scripts/build.py raw/source.zip
產出 data/、config/districts.csv（僅補缺列）、reports/validation.md、reports/unmatched_summary.md。
可重複執行（idempotent）；使用者編輯過的 config/districts.csv 不會被覆蓋。
"""
import sys, os, re, json, csv, glob, zipfile, subprocess, shutil, collections

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)  # council/
from lib_elec import *  # noqa

TYPES = ['一般', '平地原住民', '山地原住民', '原住民(待確認平地/山地)']
PENDING = '原住民(待確認平地/山地)'


def jdump(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def write_csv(path, header, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


# ---------------------------------------------------------------- 1. 解壓
def extract(zip_path):
    out = os.path.join(ROOT, 'raw', 'extract')
    marker = os.path.join(out, '.done')
    sig = 'sha256:' + file_sha256(zip_path)  # 內容雜湊：同大小、不同內容的 zip 也會重新解壓
    if os.path.exists(marker) and open(marker).read() == sig:
        return out
    shutil.rmtree(out, ignore_errors=True)
    safe_extract(zip_path, out)  # 防 Zip Slip 與壓縮炸彈，見 lib_elec.safe_extract
    open(marker, 'w').write(sig)
    return out


# ---------------------------------------------------------------- 2. 解析
def load_counties(ext):
    base = os.path.join(ext, '全國投開票所一覽表')
    notes = []
    counties = []
    for d in sorted(glob.glob(os.path.join(base, '計票', '*'))):
        m = re.match(r'(\d{5})(\D+)$', os.path.basename(d))
        code, name = m[1], norm_name(m[2])
        c = {'code': code, 'name': name, 'notes': []}
        f1 = glob.glob(os.path.join(d, '縣表3-1-*.xls'))
        f2 = glob.glob(os.path.join(d, '縣表3-2-*.xls'))
        assert len(f1) == 1 and len(f2) == 1, (name, f1, f2)
        wb1 = xlrd.open_workbook(f1[0])
        assert len(wb1.sheets()) == 1, f'{name} 3-1 工作表數 {len(wb1.sheets())}'
        c['mayor'] = parse_sheet(wb1.sheet_by_index(0), c['notes'])
        c['mayor_mism'] = check_sheet(c['mayor'])
        sheets = []
        for sh in xlrd.open_workbook(f2[0]).sheets():
            if not re.fullmatch(r'第\d+選舉區', sh.name):
                raise ValueError(f'{name} 3-2 工作表名稱非「第N選舉區」：{sh.name}')
            p = parse_sheet(sh, c['notes'])
            p['mism'] = check_sheet(p)
            sheets.append(p)
        sheets.sort(key=lambda s: sheet_no(s['name']))
        c['council'] = sheets
        rf = glob.glob(os.path.join(base, '公投', f'公投-{m[2]}', '*.xlsx')) or \
            glob.glob(os.path.join(base, '公投', f'公投-{name}', '*.xlsx'))
        assert len(rf) == 1, (name, rf)
        c['ref'] = parse_referendum(rf[0], c['notes'])
        c['ref_mism'] = check_referendum(c['ref'])
        counties.append(c)
        notes += [f'{name}: {n}' for n in c['notes']]
    return counties, notes


# ---------------------------------------------------------------- 3. 選區類型設定
def load_districts_cfg(path):
    cfg = {}
    if not os.path.exists(path):
        return cfg
    with open(path, encoding='utf-8-sig', newline='') as f:
        for i, r in enumerate(csv.DictReader(f), start=2):
            county, dist = norm_name(r['縣市']), r['選區'].strip()
            if not county and not dist:
                continue
            t = r['類型'].strip().replace('（', '(').replace('）', ')')
            if t == '':
                t = PENDING  # 空白視為待確認
            if t not in TYPES:
                raise ValueError(f'{path} 第{i}行 類型「{t}」不合法，允許：{TYPES}')
            s = r['應選席次'].strip()
            seats = None
            if s != '':
                try:
                    seats = int(float(s))
                except ValueError:
                    raise ValueError(f'{path} 第{i}行 應選席次「{s}」不是整數或空白')
            cfg[(county, dist)] = {'type': t, 'seats': seats, 'row': [r['縣市'], r['選區'], r['類型'], r['應選席次'], r['推斷依據']]}
    return cfg


def load_corrections():
    with open(os.path.join(ROOT, 'config', 'corrections.csv'), encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def sync_districts_csv(path, counties, inferred):
    """只補缺列，不覆蓋既有（使用者編輯過的）列。回傳最終 cfg。"""
    cfg = load_districts_cfg(path)
    added = []
    allrows = []
    for c in counties:
        for s in c['council']:
            key = (c['name'], s['name'])
            if key in cfg:
                allrows.append(cfg[key]['row'])
                continue
            ind, info = inferred[c['name']][s['name']]
            row = [c['name'], s['name'], PENDING if ind else '一般', '', info]
            allrows.append(row)
            added.append(row)
    known = {(c['name'], s['name']) for c in counties for s in c['council']}
    extra = [v['row'] for k, v in cfg.items() if k not in known]
    if added or not os.path.exists(path):
        write_csv(path, ['縣市', '選區', '類型', '應選席次', '推斷依據'], allrows + extra)
    cfg = load_districts_cfg(path)
    return cfg, added, [k for k in cfg if k not in known]


# ---------------------------------------------------------------- 4. 輸出
def skey(r):
    return (r['town'], r['st'])


def party_sums(sheet, st_rows=None):
    """每個投開票所 → {party: votes}"""
    out = {}
    for s in sheet['stations']:
        d = out.setdefault(skey(s), collections.Counter())
        for cnd, v in zip(sheet['cands'], s['votes']):
            d[cnd['party']] += v
    return out


def build_outputs(counties, cfg, inferred, geo_keys):
    DATA = os.path.join(ROOT, 'data')
    index = {'counties': [], 'parties': []}
    party_n = collections.Counter()
    cover = {}
    cross_conflicts = {}
    for c in counties:
        name = c['name']
        cdir = os.path.join(DATA, name)
        idx_c = {'code': c['code'], 'name': name, 'nStations': len(c['mayor']['stations']),
                 'files': {'county': f'{name}/_county.json', 'geo': f'geo/{name}.json',
                           'long': f'long/{name}.csv', 'cross': f'long/{name}_cross.csv'},
                 'districts': []}
        for cnd in c['mayor']['cands']:
            party_n[cnd['party']] += 1
        # ---- 選區
        long_rows = []
        for sh in c['council']:
            t = cfg[(name, sh['name'])]
            sh['type'], sh['seats'] = t['type'], t['seats']
            sh['inferred_ind'] = inferred[name][sh['name']][0]
            for cnd in sh['cands']:
                party_n[cnd['party']] += 1
            tot = total_from_towns(sh)
            obj = {'county': name, 'id': sh['name'], 'type': t['type'], 'typeInferred': '原住民' if sh['inferred_ind'] else '一般',
                   'seats': t['seats'], 'cands': sh['cands'],
                   'stations': station_cols(sh['stations']),
                   'villages': village_cols(sh['stations'], members=c['members']),
                   'towns': town_agg(sh), 'total': tot}
            sh['total'] = tot
            jdump(obj, os.path.join(cdir, sh['name'] + '.json'))
            idx_c['districts'].append({'id': sh['name'], 'type': t['type'], 'seats': t['seats'],
                                       'towns': list(sh['towns'].keys()), 'nCands': len(sh['cands']),
                                       'nStations': len(sh['stations']), 'valid': tot['valid'], 'electors': tot['electors']})
            for s in sh['stations']:
                for cnd, v in zip(sh['cands'], s['votes']):
                    long_rows.append([name, sh['name'], t['type'], s['town'], s['village'], s['st'], cnd['no'], cnd['name'],
                                      cnd['party'], v, s['valid'], s['invalid'], s['electors']])
        write_csv(os.path.join(DATA, 'long', f'{name}.csv'),
                  ['縣市', '選區', '選區類型', '行政區', '村里', '所號', '號次', '候選人', '政黨', '得票', '有效票', '無效票', '選舉人數'], long_rows)
        # ---- _county.json
        m, rf = c['mayor'], c['ref']
        for r in rf['stations']:
            r['v2'] = [r['agree'], r['disagree']]
        rv = village_cols([dict(r, votes=[r['agree'], r['disagree']]) for r in rf['stations']], members=c['members'])
        rv['agree'] = [v[0] for v in rv['votes']]; rv['disagree'] = [v[1] for v in rv['votes']]; del rv['votes']
        rt = {'town': [], 'nStations': [], 'agree': [], 'disagree': [], 'valid': [], 'invalid': [], 'cast': [], 'electors': []}
        cnt = collections.Counter(r['town'] for r in rf['stations'])
        for t, v in rf['towns'].items():
            rt['town'].append(t); rt['nStations'].append(cnt[t]); rt['agree'].append(v[0]); rt['disagree'].append(v[1])
            rt['valid'].append(v[2]); rt['invalid'].append(v[3]); rt['cast'].append(v[4]); rt['electors'].append(v[8])
        rtot = rf['total'] or [0] * 9
        county_obj = {
            'code': c['code'], 'name': name,
            'mayor': {'cands': m['cands'], 'stations': station_cols(m['stations']), 'villages': village_cols(m['stations'], members=c['members']),
                      'towns': town_agg(m), 'total': total_from_towns(m)},
            'referendum': {'stations': {k: [r[k] for r in rf['stations']] for k in
                                        ['town', 'village', 'unit', 'st', 'agree', 'disagree', 'valid', 'invalid', 'cast', 'electors']},
                           'villages': rv, 'towns': rt,
                           'total': {'agree': rtot[0], 'disagree': rtot[1], 'valid': rtot[2], 'invalid': rtot[3], 'cast': rtot[4],
                                     'electors': rtot[8], 'nStations': len(rf['stations'])}}}
        jdump(county_obj, os.path.join(cdir, '_county.json'))
        index['counties'].append(idx_c)
        # ---- 交叉表
        gen = [s for s in c['council'] if s['type'] == '一般']
        ind = [s for s in c['council'] if s['type'] != '一般']
        G = {}  # key -> (sheetname, row)
        for sh in gen:
            for s in sh['stations']:
                G.setdefault(skey(s), []).append((sh['name'], s))
        I = collections.defaultdict(list)
        for sh in ind:
            for s in sh['stations']:
                I[skey(s)].append((sh['name'], s))
        M = {skey(s): s for s in m['stations']}
        R = {skey(s): s for s in rf['stations']}
        gp = {}
        for sh in gen:
            gp.update(party_sums(sh))
        ip = {}
        for sh in ind:
            for k, d in party_sums(sh).items():
                ip.setdefault(k, collections.Counter()).update(d)
        mp = party_sums(m)

        def order(dicts):
            tot = collections.Counter()
            for d in dicts.values():
                tot.update(d)
            return [p for p, _ in sorted(tot.items(), key=lambda x: (-x[1], x[0]))]

        gparties, iparties, mparties = order(gp), order(ip), order(mp)
        keys = sorted(set(G) | set(I) | set(M) | set(R), key=lambda k: (k[0], int(k[1]) if k[1].isdigit() else 10**9, k[1]))
        header = (['縣市', '行政區', '村里', '村里單元', '所號', '議員一般選區', '議員原住民選區', '有議員一般', '有縣市長', '有公投', '議員一般_有效票']
                  + [f'議員一般_{p}' for p in gparties] + ['議員原住民_有效票'] + [f'議員原住民_{p}' for p in iparties]
                  + ['縣市長_有效票'] + [f'縣市長_{p}' for p in mparties] + ['公投同意', '公投不同意', '公投有效票', '公投無效票', '公投選舉人數'])
        rows = []
        conflicts = 0
        unit_name = {}
        for src in (G, I):
            for kk, v in src.items():
                unit_name.setdefault(kk, v[0][1].get('unit', ''))
        for src in (M, R):
            for kk, v in src.items():
                unit_name.setdefault(kk, v.get('unit', ''))
        for k in keys:
            vill = [x[0][1]['village'] for x in (G.get(k), I.get(k)) if x] + [x['village'] for x in (M.get(k), R.get(k)) if x]
            if len(set(vill)) > 1:
                conflicts += 1
            row = [name, k[0], vill[0] if vill else '', unit_name.get(k, ''), k[1],
                   '/'.join(sorted({n for n, _ in G.get(k, [])})), '/'.join(sorted({n for n, _ in I.get(k, [])})),
                   int(k in G), int(k in M), int(k in R)]
            row.append(sum(s['valid'] for _, s in G[k]) if k in G else '')
            row += [gp[k].get(p, 0) if k in gp else '' for p in gparties]
            row.append(sum(s['valid'] for _, s in I[k]) if k in I else '')
            row += [ip[k].get(p, 0) if k in ip else '' for p in iparties]
            row.append(M[k]['valid'] if k in M else '')
            row += [mp[k].get(p, 0) if k in mp else '' for p in mparties]
            if k in R:
                r = R[k]
                row += [r['agree'], r['disagree'], r['valid'], r['invalid'], r['electors']]
            else:
                row += ['', '', '', '', '']
            rows.append(row)
        write_csv(os.path.join(DATA, 'long', f'{name}_cross.csv'), header, rows)
        gk, mk, rk, ik = set(G), set(M), set(R), set(I)
        multi = sum(1 for k, v in G.items() if len(v) != 1)
        cover[name] = {'general': len(gk), 'mayor': len(mk), 'ref': len(rk), 'ind': len(ik), 'union': len(keys),
                       'g&m': len(gk & mk), 'g&r': len(gk & rk), 'm&r': len(mk & rk), 'all3': len(gk & mk & rk),
                       'g-m': len(gk - mk), 'm-g': len(mk - gk), 'g-r': len(gk - rk), 'r-g': len(rk - gk),
                       'm-r': len(mk - rk), 'r-m': len(rk - mk), 'multiG': multi, 'indNotInG': len(ik - gk),
                       'villConflicts': conflicts,
                       'examples': {'g-r': sorted(gk - rk)[:3], 'r-g': sorted(rk - gk)[:3], 'm-g': sorted(mk - gk)[:3]}}
    index['parties'] = [{'name': p, 'nCands': n} for p, n in sorted(party_n.items(), key=lambda x: (-x[1], x[0]))]
    jdump(index, os.path.join(DATA, 'index.json'))
    return cover


# ---------------------------------------------------------------- 5. 地圖
PUA = re.compile('[\ue000-\uf8ff]')


def run_geo():
    """執行 geo.mjs，回傳 {縣市: set((行政區,村里))}（圖資）。"""
    topo = os.path.join(ROOT, 'node_modules', 'taiwan-atlas', 'villages-10t.json')
    if not os.path.exists(topo):
        # 依 lockfile 安裝且不執行套件的安裝腳本，也不改寫 package-lock.json
        subprocess.check_call(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=ROOT)
    rawdir = os.path.join(ROOT, 'raw', 'geo_raw')
    subprocess.check_call(['node', os.path.join(HERE, 'geo.mjs'), topo, rawdir], cwd=ROOT, stdout=subprocess.DEVNULL)
    out = {}
    for f in glob.glob(os.path.join(rawdir, '*.json')):
        g = json.load(open(f, encoding='utf-8'))
        out[g['county']] = {tuple(k.split('|')) for k in g['villages']}
    return out


def apply_name_fixes(counties, atlas):
    """計票檔罕用字缺漏：同站碼 公投村里名 ≠ 計票村里名，且公投名各部分皆在圖資、計票名並非全在圖資 → 採公投拼法。"""
    rows = []
    for c in counties:
        ak = atlas[c['name']]
        ref = {(r['town'], r['st']): r['village'] for r in c['ref']['stations']}
        seen = set()
        for sh in c['council'] + [c['mayor']]:
            for s in sh['stations']:
                k = (s['town'], s['st'])
                rn = ref.get(k)
                if not rn or rn == s['village']:
                    continue
                okr = all((s['town'], p) in ak for p in split_village(rn))
                okc = all((s['town'], p) in ak for p in split_village(s['village']))
                if okr and not okc:
                    if (k, s['village']) not in seen:
                        seen.add((k, s['village']))
                        rows.append([c['name'], s['town'], s['st'], s['village'], rn])
                    s['village'] = rn
    write_csv(os.path.join(ROOT, 'reports', 'name_fixes.csv'), ['縣市', '行政區', '所號', '計票名稱', '公投名稱'], rows)
    return rows


def assign_units(counties):
    for c in counties:
        allst = [s for sh in c['council'] + [c['mayor']] for s in sh['stations']] + c['ref']['stations']
        unit_of, members = build_units(allst)
        for s in allst:
            parts = split_village(s['village'])
            s['unit'] = unit_of[(s['town'], parts[0])] if parts else s['village']
        c['unit_of'], c['members'] = unit_of, members


def finish_geo(counties, atlas):
    rawdir = os.path.join(ROOT, 'raw', 'geo_raw')
    unmatched_rows, summary = [], {}
    for c in counties:
        name = c['name']
        ak = atlas[name]
        # 選舉資料的個別村里（拆開合併名）→ 投開票所集合
        ev = collections.defaultdict(set)
        for sh in c['council'] + [c['mayor']]:
            for s in sh['stations']:
                for p in split_village(s['village']):
                    ev[(s['town'], p)].add((s['town'], s['st']))
        for s in c['ref']['stations']:
            for p in split_village(s['village']):
                ev[(s['town'], p)].add((s['town'], s['st']))
        multi_parts = {(t, p) for (t, u), ps in c['members'].items() if len(ps) > 1 for p in ps}
        geo = json.load(open(os.path.join(rawdir, name + '.json'), encoding='utf-8'))
        only_e = sorted(set(ev) - ak)
        only_g = sorted(ak - set(ev))
        for t, v in only_e:
            note = []
            if (t, v) in multi_parts:
                note.append('合併投開票所的一部分')
            if PUA.search(v):
                note.append('疑似缺字')
            unmatched_rows.append([name, t, v, '選舉資料有/圖資無', len(ev[(t, v)]), ';'.join(note)])
        for t, v in only_g:
            unmatched_rows.append([name, t, v, '圖資有/選舉資料無', 0, ''])
        geo['noData'] = ['|'.join(k) for k in only_g]
        geo['unitOf'] = {f'{t}|{p}': f'{t}|{u}' for (t, p), u in sorted(c['unit_of'].items())
                         if (t, p) in ak and u != p}
        geo.pop('dupKeys', None)
        jdump(geo, os.path.join(ROOT, 'data', 'geo', name + '.json'))
        et = {t for t, _ in ev}
        gt = set(geo['towns'])
        nmulti = sum(1 for ps in c['members'].values() if len(ps) > 1)
        summary[name] = {'elecVill': len(ev), 'geoVill': len(ak), 'matched': len(set(ev) & ak),
                         'onlyE': len(only_e), 'onlyG': len(only_g), 'units': len(c['members']), 'multiUnits': nmulti,
                         'onlyE_multi': sum(1 for k in only_e if k in multi_parts),
                         'onlyE_pua': sum(1 for k in only_e if PUA.search(k[1])),
                         'stationsInOnlyE': len({s for k in only_e for s in ev[k]}), 'stationsTotal': len({s for v in ev.values() for s in v}),
                         'townOnlyE': sorted(et - gt), 'townOnlyG': sorted(gt - et)}
    write_csv(os.path.join(ROOT, 'data', 'unmatched.csv'), ['縣市', '行政區', '村里', '來源', '投開票所數', '備註'], unmatched_rows)
    return summary, unmatched_rows


# ---------------------------------------------------------------- 6. 報告與測試
def rank_desc(vals, i):
    return 1 + sum(1 for v in vals if v > vals[i])


def run_test(counties):
    c = next(x for x in counties if x['name'] == '新北市')
    sh = next(s for s in c['council'] if s['name'] == '第5選舉區')
    res = []
    ok = True
    names = [x['name'] for x in sh['cands']]
    i = names.index('林子宇')
    tot = sh['total']
    votes = tot['votes'][i]
    pct = round(votes / tot['valid'] * 100, 2)
    rk = rank_desc(tot['votes'], i)
    vg = village_cols(sh['stations'], members=c['members'])
    j = next(k for k in range(len(vg['town'])) if vg['town'][k] == '板橋區' and vg['village'][k] == '和平里')
    vrk = rank_desc(vg['votes'][j], i)
    for label, got, exp in [('得票', votes, 27017), ('占有效票%', pct, 9.11), ('選區排名', rk, 4), ('和平里排名', vrk, 2)]:
        good = got == exp
        ok &= good
        res.append((label, got, exp, good))
    return ok, res, tot['valid'], vg['votes'][j]


def write_validation(counties, cfg, inferred, cover, geosum, cfg_added, cfg_extra, notes, test, fixes):
    L = []
    w = L.append
    w('# 驗證報告\n')
    w('由 `scripts/build.py` 自動產生；每次建置覆寫。\n')
    # 總覽
    nm = sum(len(s['mism']) for c in counties for s in c['council']) + sum(len(c['mayor_mism']) + len(c['ref_mism']) for c in counties)
    w(f'- 縣市數：{len(counties)}；議員選區工作表：{sum(len(c["council"]) for c in counties)}；投開票所列（議員，含原住民）：{sum(len(s["stations"]) for c in counties for s in c["council"])}')
    w(f'- 「投開票所加總 = 行政區合計列」不一致項目總數（議員＋縣市長＋公投）：**{nm}**')
    w(f'- 解析備註數：{len(notes)}\n')
    ok, res, _, _ = test
    w('## 測試案例（新北市 第5選舉區 林子宇）\n')
    w('| 項目 | 實際 | 預期 | 結果 |\n|---|---|---|---|')
    for label, got, exp, good in res:
        w(f'| {label} | {got} | {exp} | {"✓" if good else "✗"} |')
    w('')
    # 縣市長/公投
    w('## 縣市長與公投：投開票所加總 vs 合計列\n')
    w('| 縣市 | 縣市長有效票(所加總/合計) | 縣市長無效 | 縣市長選舉人 | 縣市長 | 公投有效票(所加總/總計列) | 公投選舉人 | 公投 |\n|---|---|---|---|---|---|---|---|')
    for c in counties:
        m = c['mayor']
        sv = sum(s['valid'] for s in m['stations']); si = sum(s['invalid'] for s in m['stations']); se = sum(s['electors'] for s in m['stations'])
        t = total_from_towns(m)
        rf = c['ref']
        rsv = sum(s['valid'] for s in rf['stations']); rse = sum(s['electors'] for s in rf['stations'])
        rt = rf['total'] or [0] * 9
        w(f'| {c["name"]} | {sv}/{t["valid"]} | {si}/{t["invalid"]} | {se}/{t["electors"]} | {"✓" if not c["mayor_mism"] else "✗"} '
          f'| {rsv}/{int(rt[2])} | {rse}/{int(rt[8])} | {"✓" if not c["ref_mism"] else "✗"} |')
    w('')
    # 議員
    w('## 議員選區：投開票所加總 vs 行政區合計列\n')
    w('「類型」為 config/districts.csv 設定值；「推斷」為依投開票所重疊推斷。')
    w('| 縣市 | 選區 | 類型 | 推斷 | 所數 | 有效票(所/合計) | 無效票(所/合計) | 選舉人(所/合計) | 一致 |\n|---|---|---|---|---|---|---|---|---|')
    for c in counties:
        for s in c['council']:
            sv = sum(x['valid'] for x in s['stations']); si = sum(x['invalid'] for x in s['stations']); se = sum(x['electors'] for x in s['stations'])
            t = s['total']
            good = not s['mism'] and (sv, si, se) == (t['valid'], t['invalid'], t['electors'])
            w(f'| {c["name"]} | {s["name"]} | {s["type"]} | {"原住民" if s["inferred_ind"] else "一般"} | {len(s["stations"])} | {sv}/{t["valid"]} | {si}/{t["invalid"]} | {se}/{t["electors"]} | {"✓" if good else "✗"} |')
    w('')
    w('### 不一致明細\n')
    any_m = False
    for c in counties:
        for label, ms in [('縣市長', c['mayor_mism']), ('公投', c['ref_mism'])] + [(s['name'], s['mism']) for s in c['council']]:
            for mm in ms:
                any_m = True
                w(f'- {c["name"]} {label} {mm[0]} {mm[1]} 所加總={mm[2]} 合計列={mm[3]}')
    if not any_m:
        w('無。')
    w('')
    # 推斷
    w('## 原住民選區推斷\n')
    w('方法：選區依編號遞增掃描，與已收錄的一般選區沒有共用投開票所者收為一般，其餘為原住民（慣例上原住民選區編號在後）。'
      '任務指定的「重疊數最多者先移除」演算法同時計算作對照；兩者不同的縣市以編號遞增法為準，因其結果使一般選區恰好分割全縣投開票所，而重疊數法在這些縣市會把一般選區誤判為原住民（見下表「對照」欄）。\n')
    w('| 縣市 | 一般選區數 | 推斷原住民選區 | 一般選區涵蓋所數 | 縣市長所數 | 一般選區是否恰好分割 | 重疊數法結果 | 兩法相同 |\n|---|---|---|---|---|---|---|---|')
    for c in counties:
        ind = [s['name'] for s in c['council'] if s['inferred_ind']]
        cv = cover[c['name']]
        spec = inferred[c['name']]['__spec__']
        part = cv['multiG'] == 0 and cv['general'] == cv['mayor'] and cv['g-m'] == 0 and cv['m-g'] == 0
        w(f'| {c["name"]} | {len(c["council"]) - len(ind)} | {"、".join(x[1:-3] for x in ind) or "無"} | {cv["general"]} | {cv["mayor"]} | {"✓" if part else "✗"} | {"、".join(x[1:-3] for x in spec) or "無"} | {"✓" if set(spec) == set(ind) else "✗"} |')
    w('')
    w('無法由檔案判斷平地/山地，原住民選區預設類型為「原住民(待確認平地/山地)」，請於 config/districts.csv 修正並填入應選席次。\n')
    if cfg_added:
        w(f'本次新增至 config/districts.csv 的列數：{len(cfg_added)}')
    if cfg_extra:
        w(f'config/districts.csv 中存在但資料中找不到的列：{cfg_extra}')
    diffs = [(c['name'], s['name'], s['type']) for c in counties for s in c['council']
             if (s['type'] == '一般') == s['inferred_ind']]
    if diffs:
        w('\n與推斷不一致的使用者設定：' + '；'.join(f'{a} {b}={t}' for a, b, t in diffs))
    w('')
    # 圖資
    w('## 村里圖資比對\n')
    w('合併投開票所依共站拆成個別村里並以 union-find 合成「地圖單元」；比對以個別村里為單位。名稱僅做 台→臺 與去空白正規化；唯一例外為 reports/name_fixes.csv 的公投拼法替換（%d 站）。明細見 data/unmatched.csv。\n' % len(fixes))
    w('| 縣市 | 單元數(含合併) | 合併單元數 | 選舉資料個別村里 | 圖資村里 | 吻合 | 選舉有/圖資無 | 其中合併所一部分 | 其中疑似缺字 | 圖資有/選舉無 | 圖資無的涵蓋所數/總所數 |\n|---|---|---|---|---|---|---|---|---|---|---|')
    for c in counties:
        g = geosum[c['name']]
        w(f'| {c["name"]} | {g["units"]} | {g["multiUnits"]} | {g["elecVill"]} | {g["geoVill"]} | {g["matched"]} | {g["onlyE"]} | {g["onlyE_multi"]} | {g["onlyE_pua"]} | {g["onlyG"]} | {g["stationsInOnlyE"]}/{g["stationsTotal"]} |')
    w('')
    # 站碼對接
    w('## 投開票所對接（站碼 = 行政區+所號，去前導零）\n')
    w('| 縣市 | 議員一般 | 縣市長 | 公投 | 三者皆有 | 一般有/縣市長無 | 縣市長有/一般無 | 一般有/公投無 | 公投有/一般無 | 縣市長有/公投無 | 公投有/縣市長無 | 一般選區重複站 | 村里名稱衝突 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    tot = collections.Counter()
    for c in counties:
        v = cover[c['name']]
        for k in v:
            if k != 'examples':
                tot[k] += v[k]
        w(f'| {c["name"]} | {v["general"]} | {v["mayor"]} | {v["ref"]} | {v["all3"]} | {v["g-m"]} | {v["m-g"]} | {v["g-r"]} | {v["r-g"]} | {v["m-r"]} | {v["r-m"]} | {v["multiG"]} | {v["villConflicts"]} |')
    w(f'| **合計** | {tot["general"]} | {tot["mayor"]} | {tot["ref"]} | {tot["all3"]} | {tot["g-m"]} | {tot["m-g"]} | {tot["g-r"]} | {tot["r-g"]} | {tot["m-r"]} | {tot["r-m"]} | {tot["multiG"]} | {tot["villConflicts"]} |')
    w('')
    ex = [(c['name'], v['examples']) for c in counties for v in [cover[c['name']]] if any(v['examples'].values())]
    if ex:
        w('未對接站碼範例（最多各 3 個）：')
        for n, e in ex:
            w(f'- {n}：{ {k: v for k, v in e.items() if v} }')
        w('')
    if notes:
        w('## 解析備註\n')
        for n in notes[:200]:
            w(f'- {n}')
    os.makedirs(os.path.join(ROOT, 'reports'), exist_ok=True)
    open(os.path.join(ROOT, 'reports', 'validation.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')


def write_unmatched_summary(geosum):
    L = ['# 村里圖資比對摘要\n', '以個別村里（合併投開票所已拆開）比對；名稱僅做 台→臺 與去空白，另加公投拼法替換（name_fixes.csv）。明細見 data/unmatched.csv。\n',
         '| 縣市 | 選舉資料個別村里 | 吻合 | 選舉有/圖資無 | 其中合併所一部分 | 其中疑似缺字 | 圖資有/選舉無 | 合併單元數 | 行政區僅選舉有 | 行政區僅圖資有 |', '|---|---|---|---|---|---|---|---|---|---|']
    t = collections.Counter()
    for n, g in geosum.items():
        L.append(f'| {n} | {g["elecVill"]} | {g["matched"]} | {g["onlyE"]} | {g["onlyE_multi"]} | {g["onlyE_pua"]} | {g["onlyG"]} | {g["multiUnits"]} | {"、".join(g["townOnlyE"]) or "-"} | {"、".join(g["townOnlyG"]) or "-"} |')
        for k in ('elecVill', 'matched', 'onlyE', 'onlyE_multi', 'onlyE_pua', 'onlyG', 'multiUnits'):
            t[k] += g[k]
    L.append(f'| **合計** | {t["elecVill"]} | {t["matched"]} | {t["onlyE"]} | {t["onlyE_multi"]} | {t["onlyE_pua"]} | {t["onlyG"]} | {t["multiUnits"]} | | |')
    open(os.path.join(ROOT, 'reports', 'unmatched_summary.md'), 'w', encoding='utf-8').write('\n'.join(L) + '\n')


def check_districts_cfg(cfg):
    """回傳 config/districts.csv 尚未完成的項目說明（空清單代表完整）。

    應選席次空白時，網站無法顯示當選、落選與當選線；原住民選區也必須分出平地或山地。
    """
    blank = sorted(f'{c}{d}' for (c, d), v in cfg.items() if v['seats'] is None)
    pending = sorted(f'{c}{d}' for (c, d), v in cfg.items() if v['type'] == PENDING)
    problems = []
    if blank:
        problems.append(f'應選席次空白 {len(blank)}/{len(cfg)} 個選區（例：{"、".join(blank[:3])}）')
    if pending:
        problems.append(f'原住民選區類型待確認（平地/山地）{len(pending)} 個（例：{"、".join(pending[:3])}）')
    return problems


def report_districts_cfg(cfg, strict):
    problems = check_districts_cfg(cfg)
    for msg in problems:
        print(f'警告：config/districts.csv {msg}；請依中選會公告補齊。', file=sys.stderr)
    if problems and strict:
        sys.exit('--strict：config/districts.csv 未完成，停止建置（尚未寫入任何輸出）。')


USAGE = ('用法：python3 -I scripts/build.py [--strict] raw/source.zip\n'
         '      python3 -I scripts/build.py --check-config   （只檢查 config/districts.csv）')


def main():
    args = sys.argv[1:]
    strict = '--strict' in args
    args = [a for a in args if a != '--strict']
    cfg_path = os.path.join(ROOT, 'config', 'districts.csv')
    if args == ['--check-config']:
        report_districts_cfg(load_districts_cfg(cfg_path), strict=True)
        print('config/districts.csv 完整。')
        return
    if len(args) != 1:
        sys.exit(USAGE)
    ext = extract(args[0])
    counties, notes = load_counties(ext)
    apply_corrections({c['name']: c['mayor'] for c in counties}, load_corrections())
    # 原住民推斷
    inferred = {}
    for c in counties:
        sets = {s['name']: {skey(x) for x in s['stations']} for s in c['council']}
        ind, info, spec = infer_indigenous(sets)
        inferred[c['name']] = {n: (n in ind, info[n]) for n in sets}
        inferred[c['name']]['__spec__'] = spec
        print(f'{c["name"]}: 原住民選區 {[n[1:-3] for n in ind] or "無"}', '' if set(spec) == set(ind) else f'(重疊數法: {[n[1:-3] for n in spec]})')
    cfg, added, extra = sync_districts_csv(cfg_path, counties, inferred)
    report_districts_cfg(cfg, strict)
    atlas = run_geo()
    fixes = apply_name_fixes(counties, atlas)
    assign_units(counties)
    cover = build_outputs(counties, cfg, inferred, None)
    geosum, _ = finish_geo(counties, atlas)
    test = run_test(counties)
    write_validation(counties, cfg, inferred, cover, geosum, added, extra, notes, test, fixes)
    write_unmatched_summary(geosum)
    nmis = sum(len(s['mism']) for c in counties for s in c['council']) + sum(len(c['mayor_mism']) + len(c['ref_mism']) for c in counties)
    print(f'名稱修正(公投拼法)：{len(fixes)}；合併村里單元：{sum(g["multiUnits"] for g in geosum.values())}')
    print(f'加總不一致項：{nmis}；新增 districts.csv 列：{len(added)}')
    for label, got, exp, good in test[1]:
        print(f'測試 {label}: {got} (預期 {exp}) {"OK" if good else "FAIL"}')
    if not test[0]:
        raise AssertionError('測試案例失敗：新北市 第5選舉區 林子宇')


if __name__ == '__main__':
    main()
