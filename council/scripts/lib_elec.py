"""選舉資料解析共用函式（由 build.py 匯入；請以 python3 -I 執行 build.py）。"""
import hashlib
import os
import re
import zipfile
try:  # 只有讀 2026 年的 Excel 檔（build.py）需要；build_history.py 讀 CSV 不需要
    import xlrd
    import openpyxl
except ImportError:  # pragma: no cover
    xlrd = openpyxl = None
import warnings

warnings.filterwarnings('ignore')

LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
COLS = ['有效票數', '無效票數', '投票數', '已領未投', '發出票數', '用餘票數', '選舉人數']  # A..G


def dec_name(s):
    return re.sub(r'#U([0-9a-fA-F]{4})', lambda m: chr(int(m[1], 16)), s)


# 解壓上限：中選會的投開票所明細 zip 解開後約數百 MB，留足餘裕，同時擋下壓縮炸彈。
MAX_MEMBERS = 100_000
MAX_MEMBER_BYTES = 512 * 1024 ** 2
MAX_TOTAL_BYTES = 4 * 1024 ** 3


def safe_extract(zip_path, out, *, max_members=MAX_MEMBERS,
                 max_member_bytes=MAX_MEMBER_BYTES, max_total_bytes=MAX_TOTAL_BYTES):
    """解壓 zip 到 out，並把 #Uxxxx 檔名轉回中文。回傳解碼後的成員名稱清單。

    - 拒絕會寫到 out 以外的項目：../、絕對路徑，以及解碼 #U002f 後才出現的斜線（Zip Slip）。
    - 限制成員數、單檔與總解壓量；邊解邊計數，不採信 zip 自己宣稱的大小（壓縮炸彈）。
    """
    root = os.path.realpath(out)
    os.makedirs(root, exist_ok=True)
    names = []
    total = 0
    with zipfile.ZipFile(zip_path) as z:
        infos = z.infolist()
        if len(infos) > max_members:
            raise ValueError(f'壓縮檔內有 {len(infos)} 個項目，超過上限 {max_members}')
        for info in infos:
            name = dec_name(info.filename)
            p = os.path.realpath(os.path.join(root, name))
            if os.path.commonpath([root, p]) != root:
                raise ValueError(f'壓縮檔內含不安全的路徑：{info.filename!r}')
            names.append(name)
            if info.is_dir():
                os.makedirs(p, exist_ok=True)
                continue
            os.makedirs(os.path.dirname(p), exist_ok=True)
            n = 0
            with z.open(info) as src, open(p, 'wb') as dst:
                while chunk := src.read(1 << 20):
                    n += len(chunk)
                    if n > max_member_bytes or total + n > max_total_bytes:
                        raise ValueError(f'解壓量超過上限：{info.filename!r}')
                    dst.write(chunk)
            total += n
    return names


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def norm_name(s):
    """行政區/村里名稱正規化：去所有空白、台→臺。"""
    return re.sub(r'\s', '', str(s)).replace('台', '臺')


def norm_party(p):
    p = str(p).strip()
    return '無黨籍' if p in ('無', '無黨籍及未經政黨推薦') else p


def norm_st(v):
    if isinstance(v, float) and v == int(v):
        v = int(v)
    s = str(v).strip()
    return s.lstrip('0') or ('0' if s else '')


def num(v):
    if isinstance(v, (int, float)):
        x = float(v)
    else:
        s = str(v).replace(',', '').strip()
        x = 0.0 if s in ('', '-') else float(s)
    return int(x) if x == int(x) else x


def is_total(v):
    return re.sub(r'\s', '', str(v)) == '總計'


def parse_cand(s):
    parts = [p.strip() for p in str(s).split('\n')]
    if len(parts) != 3:
        raise ValueError(f'候選人格式異常：{s!r}')
    return {'no': int(parts[0]), 'name': parts[1], 'party': norm_party(parts[2])}


def parse_sheet(sh, notes):
    """解析 3-1 / 3-2 工作表。回傳 dict。"""
    row2 = [str(sh.cell_value(1, c)).strip() for c in range(sh.ncols)]
    if row2[:3] != ['行政區別', '村里別', '投開票所別']:
        raise ValueError(f'{sh.name} 表頭異常 {row2[:3]}')
    acol = next(c for c, v in enumerate(row2) if v.startswith('A'))
    assert [row2[acol + i][:1] for i in range(8)] == LETTERS, f'{sh.name} A~H 欄順序異常'
    cands = [parse_cand(sh.cell_value(2, c)) for c in range(3, acol)]
    n = len(cands)
    stations, towns = [], {}
    cur = None
    seen = set()
    for r in range(5, sh.nrows):
        v0, v1 = sh.cell_value(r, 0), sh.cell_value(r, 1)
        if is_total(v0):
            continue
        s0, s1 = norm_name(v0), norm_name(v1)
        if not s0 and not s1:
            continue
        vals = [num(sh.cell_value(r, c)) for c in range(3, acol + 8)]
        if s0 and not s1:
            cur = s0
            if cur in towns:
                notes.append(f'{sh.name} 行政區合計列重複：{cur}')
            towns[cur] = vals
        else:
            town = s0 or cur
            if s0 and s0 != cur:
                notes.append(f'{sh.name} 第{r+1}列 col0 與 col1 同時有值：{s0}/{s1}')
                cur = s0
            st = norm_st(sh.cell_value(r, 2))
            if not st and all(str(sh.cell_value(r, c)).strip() == '' for c in range(3, acol + 8)):
                # 村里名稱折行的續行：併入上一個投開票所
                if stations:
                    stations[-1]['village'] += s1
                else:
                    notes.append(f'{sh.name} 第{r+1}列續行無前列')
                continue
            if (town, st) in seen:
                notes.append(f'{sh.name} 投開票所重複：{town} {st}')
            seen.add((town, st))
            stations.append({'town': town, 'village': s1, 'st': st, 'votes': vals[:n],
                             'valid': vals[n], 'invalid': vals[n + 1], 'cast': vals[n + 2],
                             'electors': vals[n + 6], 'rate': vals[n + 7]})
    return {'name': sh.name, 'cands': cands, 'stations': stations, 'towns': towns, 'n': n}


def check_sheet(sh):
    """投開票所加總 vs 行政區合計列；回傳 (townTotals, mismatches, extraNotes)。"""
    n = sh['n']
    sums = {}
    for s in sh['stations']:
        a = sums.setdefault(s['town'], [0] * (n + 4))
        for i, x in enumerate(s['votes']):
            a[i] += x
        a[n] += s['valid']; a[n + 1] += s['invalid']; a[n + 2] += s['cast']; a[n + 3] += s['electors']
    names = [f"候選人{c['no']}" for c in sh['cands']] + ['A有效票數', 'B無效票數', 'C投票數', 'G選舉人數']
    mism = []
    for t in sorted(set(sums) | set(sh['towns'])):
        if t not in sums or t not in sh['towns']:
            mism.append((t, '行政區缺合計列或缺投開票所', None, None))
            continue
        tv = sh['towns'][t]
        ref = tv[:n + 3] + [tv[n + 6]]
        for nm, x, y in zip(names, sums[t], ref):
            if abs(x - y) > 0.5:
                mism.append((t, nm, x, y))
    return mism


def apply_corrections(sheets, rows):
    """套用縣市長得票更正（config/corrections.csv）。投開票所與行政區合計一起改。

    sheets：{縣市: parse_sheet 的結果}。原得票與檔案不同，或更正後加總不等於有效票時停止。
    """
    touched = {}
    for r in rows:
        sh = sheets[r['縣市']]
        i = next(k for k, c in enumerate(sh['cands']) if c['no'] == int(r['號次']))
        s = next(s for s in sh['stations'] if (s['town'], s['st']) == (r['行政區'], r['所號']))
        old, new = int(r['原得票']), int(r['更正得票'])
        if s['votes'][i] != old:
            raise ValueError(f"更正與原始檔不符：{r}，原始檔為 {s['votes'][i]}")
        s['votes'][i] = new
        sh['towns'][r['行政區']][i] += new - old
        touched[(r['縣市'], s['town'], s['st'])] = s
    for k, s in touched.items():
        if sum(s['votes']) != s['valid']:
            raise ValueError(f'更正後得票加總不等於有效票：{k}')


def town_agg(sh):
    """行政區合計列 → columnar。"""
    n = sh['n']
    out = {'town': [], 'nStations': [], 'votes': [], 'valid': [], 'invalid': [], 'cast': [], 'electors': []}
    cnt = {}
    for s in sh['stations']:
        cnt[s['town']] = cnt.get(s['town'], 0) + 1
    for t, v in sh['towns'].items():
        out['town'].append(t); out['nStations'].append(cnt.get(t, 0)); out['votes'].append(v[:n])
        out['valid'].append(v[n]); out['invalid'].append(v[n + 1]); out['cast'].append(v[n + 2])
        out['electors'].append(v[n + 6])
    return out


def total_from_towns(sh):
    n = sh['n']
    t = {'votes': [0] * n, 'valid': 0, 'invalid': 0, 'cast': 0, 'electors': 0, 'nStations': len(sh['stations'])}
    for v in sh['towns'].values():
        for i in range(n):
            t['votes'][i] += v[i]
        t['valid'] += v[n]; t['invalid'] += v[n + 1]; t['cast'] += v[n + 2]; t['electors'] += v[n + 6]
    return t


def station_cols(rows, vote_key='votes'):
    return {'town': [r['town'] for r in rows], 'village': [r['village'] for r in rows],
            'st': [r['st'] for r in rows], 'unit': [r.get('unit', r['village']) for r in rows],
            vote_key: [r[vote_key] for r in rows],
            'valid': [r['valid'] for r in rows], 'invalid': [r['invalid'] for r in rows],
            'cast': [r['cast'] for r in rows], 'electors': [r['electors'] for r in rows]}


def village_cols(rows, vote_key='votes', members=None):
    """依 (行政區, 地圖單元) 聚合投開票所列 → columnar。row['unit'] 缺漏時以 row['village'] 代之。
    members: {(town, unit): [成員村里]}；輸出 members 欄（單一村里則為 [村里]）。"""
    agg = {}
    for r in rows:
        k = (r['town'], r.get('unit', r['village']))
        a = agg.get(k)
        v = r[vote_key] if isinstance(r[vote_key], list) else [r[vote_key]]
        if a is None:
            agg[k] = {'nStations': 1, 'v': list(v), 'valid': r['valid'], 'invalid': r['invalid'],
                      'cast': r['cast'], 'electors': r['electors']}
        else:
            a['nStations'] += 1
            a['v'] = [x + y for x, y in zip(a['v'], v)]
            for f in ('valid', 'invalid', 'cast', 'electors'):
                a[f] += r[f]
    out = {'town': [], 'village': [], 'members': [], 'nStations': [], vote_key: [], 'valid': [], 'invalid': [], 'cast': [], 'electors': []}
    for (t, vi), a in agg.items():
        out['town'].append(t); out['village'].append(vi); out['nStations'].append(a['nStations'])
        out['members'].append((members or {}).get((t, vi), [vi]))
        out[vote_key].append(a['v'] if isinstance(rows[0][vote_key], list) else a['v'][0])
        for f in ('valid', 'invalid', 'cast', 'electors'):
            out[f].append(a[f])
    return out


def split_village(v):
    return [p for p in v.split('、') if p]


def build_units(station_lists):
    """station_lists: 可迭代的投開票所列(dict, 含 town/village)。union-find 合併共站村里。
    回傳 (unit_of{(town,part)->unitName}, members{(town,unitName)->[parts sorted]})。"""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for r in station_lists:
        parts = [(r['town'], p) for p in split_village(r['village'])]
        for p in parts:
            find(p)
        for p in parts[1:]:
            parent[find(p)] = find(parts[0])
    groups = {}
    for p in list(parent):
        groups.setdefault(find(p), []).append(p)
    unit_of, members = {}, {}
    for g in groups.values():
        parts = sorted(p[1] for p in g)
        name = '、'.join(parts)
        town = g[0][0]
        members[(town, name)] = parts
        for p in g:
            unit_of[p] = name
    return unit_of, members


def parse_referendum(path, notes):
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True).active
    rows = list(ws.iter_rows(values_only=True))
    hdr = [str(x or '').strip() for x in rows[1]]
    acol = next(c for c, v in enumerate(hdr) if v.startswith('A'))
    assert acol == 5, f'公投 A 欄位置 {acol}'
    assert [hdr[acol + i][:1] for i in range(8)] == LETTERS
    assert '同意' in str(rows[2][3]) and '不同意' in str(rows[2][4]), rows[2][:6]
    stations, towns, total, cur = [], {}, None, None
    seen = set()
    for r in rows[3:]:
        v0, v1 = r[0] or '', r[1] or ''
        if not isinstance(r[3], (int, float)) and str(r[3] or '').strip() == '':
            continue
        vals = [num(x if x is not None else 0) for x in r[3:12]]  # agree, disagree, A..G(7)
        if is_total(v0):
            total = vals
            continue
        s0, s1 = norm_name(v0), norm_name(v1)
        if s0 and not s1:
            cur = s0
            towns[cur] = vals
        elif s1:
            town = s0 or cur
            st = norm_st(r[2])
            if not st and all(str(x if x is not None else '').strip() == '' for x in r[3:12]):
                if stations:
                    stations[-1]['village'] += s1
                else:
                    notes.append('公投 續行無前列')
                continue
            if (town, st) in seen:
                notes.append(f'公投 投開票所重複：{town} {st}')
            seen.add((town, st))
            stations.append({'town': town, 'village': s1, 'st': st, 'agree': vals[0], 'disagree': vals[1],
                             'valid': vals[2], 'invalid': vals[3], 'cast': vals[4],
                             'electors': vals[8]})
    return {'stations': stations, 'towns': towns, 'total': total}


def check_referendum(ref):
    """投開票所加總 vs 行政區列與總計列。回傳 mismatches。"""
    f = ['agree', 'disagree', 'valid', 'invalid', 'cast', 'electors']
    idx = [0, 1, 2, 3, 4, 8]
    mism = []
    tot = [0] * 6
    per = {}
    for s in ref['stations']:
        a = per.setdefault(s['town'], [0] * 6)
        for i, k in enumerate(f):
            a[i] += s[k]; tot[i] += s[k]
    for t in sorted(set(per) | set(ref['towns'])):
        if t not in per or t not in ref['towns']:
            mism.append((t, '行政區缺列或缺投開票所', None, None)); continue
        for k, i, x in zip(f, idx, per[t]):
            y = ref['towns'][t][i]
            if abs(x - y) > 0.5:
                mism.append((t, k, x, y))
    if ref['total'] is None:
        mism.append(('總計', '缺總計列', None, None))
    else:
        for k, i, x in zip(f, idx, tot):
            y = ref['total'][i]
            if abs(x - y) > 0.5:
                mism.append(('總計', k, x, y))
    return mism


def sheet_no(name):
    return int(re.search(r'\d+', name)[0])


def infer_indigenous(sheets):
    """sheets: {name: set(station keys)}。

    主要方法（依選區編號遞增貪婪）：一般選區編號在前、原住民選區在後；依序掃描，
    與已收錄的一般選區沒有共用任何投開票所者收為一般，其餘為原住民。
    另以任務指定的「重疊數最多者先移除」演算法計算作對照（spec_removed）。
    回傳 (indigenous_names, info{name:str}, spec_removed)。
    """
    order = sorted(sheets, key=sheet_no)
    gen, used = [], set()
    for a in order:
        if not (sheets[a] & used):
            gen.append(a)
            used |= sheets[a]
    ind = [a for a in order if a not in gen]
    # 對照：重疊數演算法
    remain = dict(sheets)
    spec = []
    while True:
        ov = {a: [b for b in remain if b != a and remain[a] & remain[b]] for a in remain}
        if not any(ov.values()):
            break
        pick = max(remain, key=lambda a: (len(ov[a]), len(remain[a])))
        spec.append(pick)
        del remain[pick]
    info = {}
    for a in order:
        if a in ind:
            ov = [b for b in gen if sheets[a] & sheets[b]]
            info[a] = f'與{len(ov)}個一般選區共用投開票所(本選區{len(sheets[a])}所)，推斷為原住民選區'
        else:
            info[a] = f'與編號較小的一般選區無共用投開票所(共{len(sheets[a])}所)，推斷為一般選區'
    return ind, info, sorted(spec, key=sheet_no)
