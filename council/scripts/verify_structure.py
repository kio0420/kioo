"""驗證中選會投開票所明細 zip 的結構是否符合預期。

用法：python3 -I verify_structure.py <zip 路徑> <解壓目錄>
"""
import re, sys, zipfile, pathlib, collections
import xlrd, openpyxl

ZIP, OUT = sys.argv[1], pathlib.Path(sys.argv[2])
dec = lambda s: re.sub(r'#U([0-9a-fA-F]{4})', lambda m: chr(int(m[1], 16)), s)

# 1. 解壓並轉回中文檔名
bad_names = 0
with zipfile.ZipFile(ZIP) as z:
    for info in z.infolist():
        name = dec(info.filename)
        if '#U' in name: bad_names += 1
        p = OUT / name
        if info.is_dir(): p.mkdir(parents=True, exist_ok=True); continue
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(z.read(info))
root = next(OUT.iterdir())
issues = []
def bad(msg): issues.append(msg)
print(f'解壓完成：{root.name}，殘留 #U 檔名 {bad_names} 個')

num = lambda v: float(str(v).replace(',', '')) if str(v).strip() not in ('', '-') else 0.0
KINDS = ['3-1', '3-2', '3-3', '3-4', '3-5']
LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

# 2. 計票資料夾
cdirs = sorted((root / '計票').iterdir())
print(f'計票縣市資料夾：{len(cdirs)} 個')
missing = {}
for d in cdirs:
    files = {k: [f for f in d.iterdir() if f'3-{k[-1]}-' in f.name] for k in KINDS}
    miss = [k for k, v in files.items() if not v]
    if miss: missing[d.name] = miss
    if not re.match(r'^\d{5}\D+$', d.name): bad(f'資料夾名稱不是「代碼+縣市名」：{d.name}')
if missing:
    bad('不是每個縣市都有 5 個 .xls：' + '；'.join(f'{k} 缺 {",".join(v)}' for k, v in missing.items()))

stats = collections.Counter()
mism = []
for d in cdirs:
    for f in sorted(d.glob('*.xls')):
        kind = re.search(r'3-(\d)-', f.name)[0][:3]
        wb = xlrd.open_workbook(f)
        for sh in wb.sheets():
            stats[f'{kind} 工作表'] += 1
            if kind == '3-2' and not re.fullmatch(r'第\d+選舉區|.*原住民.*|.*選舉區', sh.name):
                bad(f'{d.name} 3-2 工作表名稱非「第N選舉區」：{sh.name}')
            if kind == '3-2' and not re.fullmatch(r'第\d+選舉區', sh.name):
                stats['3-2 非「第N選舉區」名稱：' + sh.name] += 1
            row2 = [str(sh.cell_value(1, c)).strip() for c in range(sh.ncols)]
            if kind != '3-5' and row2[:3] != ['行政區別', '村里別', '投開票所別']:
                bad(f'{d.name} {kind} {sh.name} 第2列前3欄={row2[:3]}')
            if kind == '3-5':
                stats['3-5 第2列前3欄=' + '/'.join(row2[:3])] += 1
                continue  # 村里長格式另計，不在本次議員分析範圍
            try:
                acol = next(c for c, v in enumerate(row2) if v.startswith('A'))
            except StopIteration:
                bad(f'{d.name} {kind} {sh.name} 找不到 A 有效票數欄'); continue
            heads = [row2[acol + i][:1] for i in range(8)]
            if heads != LETTERS: bad(f'{d.name} {kind} {sh.name} A~H 欄順序={heads}')
            cands = [str(sh.cell_value(2, c)) for c in range(3, acol)]
            for c in cands:
                if c and len(c.split('\n')) != 3:
                    bad(f'{d.name} {kind} {sh.name} 候選人格式異常：{c!r}')
            if kind == '3-4' and any(str(sh.cell_value(r, 0)).endswith('選舉區') for r in range(5, sh.nrows)):
                stats['3-4 工作表內含多個選舉區區塊'] += 1
                continue
            # 驗證：投開票所加總 = 行政區合計列
            cur, tot, acc = None, None, None
            def flush():
                if tot is not None and acc is not None:
                    for i, (a, b) in enumerate(zip(acc, tot)):
                        if i == len(acc) - 1: continue  # 投票率不能加總
                        if abs(a - b) > 0.5: mism.append((d.name, kind, sh.name, cur, i, a, b))
            for r in range(5, sh.nrows):
                v0, v1 = str(sh.cell_value(r, 0)).strip(), str(sh.cell_value(r, 1)).strip()
                vals = [num(sh.cell_value(r, c)) for c in range(3, acol + 8)]
                if re.sub(r'\s', '', v0) == '總計':
                    stats['總計列'] += 1; continue
                if v0 and not v1:
                    flush(); cur, tot, acc = v0, vals, [0.0] * len(vals); stats['行政區合計列'] += 1
                elif v1:
                    if acc is None: bad(f'{d.name} {kind} {sh.name} 第{r+1}列投開票所出現在行政區合計列之前'); continue
                    acc = [a + b for a, b in zip(acc, vals)]; stats['投開票所列'] += 1
                    if isinstance(sh.cell_value(r, 3), str) and ',' in sh.cell_value(r, 3): stats['含千分位字串的格子(抽樣)'] += 1
            flush()

# 3. 公投
rdirs = sorted((root / '公投').iterdir())
print(f'公投縣市資料夾：{len(rdirs)} 個')
lead_space = 0
for d in rdirs:
    for f in d.glob('*.xlsx'):
        ws = openpyxl.load_workbook(f, read_only=True).active
        rows = list(ws.iter_rows(values_only=True))
        hdr = ' | '.join(str(x).replace('\n', '') for x in rows[1] if x)
        stats['公投表頭：' + hdr[:80]] += 1
        for r in rows[2:]:
            if r[0] and str(r[0]) != str(r[0]).strip(): lead_space += 1
print(f'公投行政區名前有空白的列：{lead_space}')

print('\n== 統計 ==')
for k, v in sorted(stats.items()): print(f'{k}: {v}')
print(f'\n== 加總不一致：{len(mism)} 筆 ==')
for m in mism[:30]: print(m)
print(f'\n== 與預期不符：{len(issues)} 項 ==')
for i in issues: print('-', i)
