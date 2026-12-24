#!/usr/bin/env python3
"""王國、帝國的實際掌權者與政府首長（首相＋執政黨）→ data/rulers*.json 的 power 欄位。

兩步：
  1. wikidata：從 Wikidata 下載各國政府首長職位（P39 任職紀錄）與其政黨（P102），
     只留政權為君主制的年份，寫成 scripts/ancient-world-power/wikidata.json。
       python3 scripts/ancient-world-power.py wikidata [--raw 已下載的 holders.json parties.json 所在資料夾]
     （Wikidata 查詢服務限速時，每次查詢間隔約一分鐘。）
  2. apply：把 wikidata.json 與人工整理的 manual.json 併進 public/ancient-world/data/rulers*.json。
       python3 scripts/ancient-world-power.py apply

power 每筆是 [名字, 起, 迄, 職稱] 或 [名字, 起, 迄, 職稱, 政黨]，日期格式與 rulers 相同。
"""
import json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'public/ancient-world/data')
HERE = os.path.join(ROOT, 'scripts/ancient-world-power')
FILES = ['rulers.json', 'rulers-1501-2025.json']
MAX_YEAR = 2025

# 政權 id → [(職位 QID, 職稱, 起年, 迄年)]；起迄年是額外的限制（None 表示不限），再與政體為君主制的年份取交集
OFFICES = {
    'great_britain': [('Q14211', '首相', None, 1800)],
    'united_kingdom': [('Q14211', '首相', 1801, None)],
    'empire_of_japan': [('Q274948', '內閣總理大臣', None, None)],
    'japan': [('Q274948', '內閣總理大臣', None, None)],
    'sweden_modern': [('Q687075', '首相', None, None)],
    'norway_modern': [('Q2334076', '首相', None, None)],
    'denmark_modern': [('Q795477', '首相', None, None)],
    'netherlands': [('Q3058109', '首相', None, None)],
    'belgium': [('Q213107', '首相', None, None)],
    'luxembourg': [('Q1344632', '首相', None, None)],
    'liechtenstein': [('Q62396915', '首相', None, None)],
    'monaco': [('Q1655971', '國務大臣', None, None)],
    'spain': [('Q16020745', '首相', None, None), ('Q844587', '首相', None, None)],
    'portugal': [('Q1723031', '首相', None, None)],
    'italy': [('Q25160174', '總理', None, None)],
    'sardinia_kingdom': [('Q25174735', '首相', None, None)],
    'greece': [('Q4377230', '總理', None, None)],
    'romania': [('Q15304810', '總理', None, None)],
    'bulgaria': [('Q4404583', '總理', None, None)],
    'yugoslavia': [('Q1419999', '總理', None, None)],
    'serbia_modern': [('Q835586', '總理', None, None)],
    'montenegro': [('Q2353252', '總理', None, None)],
    'albania': [('Q16009376', '總理', None, None)],
    'hungary': [('Q3315094', '匈牙利總理', None, None)],
    'hungary_modern': [('Q3315094', '總理', None, None)],
    'austrian_empire': [('Q15902790', '總理', None, None)],
    'austria_hungary': [('Q15902790', '奧地利總理', None, None), ('Q3315094', '匈牙利總理', None, None)],
    'german_empire': [('Q7618907', '帝國宰相', None, None)],
    'prussia': [('Q621709', '首相', None, None)],
    'ottoman': [('Q15063567', '大維齊爾', None, None)],
    'qajar': [('Q13561063', '首相', None, None)],
    'iran_pahlavi': [('Q13561063', '首相', None, None)],
    'egypt_khedivate': [('Q1571396', '首相', None, None)],
    'egypt_kingdom': [('Q1571396', '首相', None, None)],
    'iraq': [('Q1476165', '總理', None, None)],
    'jordan': [('Q7243300', '首相', None, None)],
    'libya': [('Q15305714', '總理', None, None)],
    'morocco': [('Q19842743', '首相', None, None)],
    'saudi_arabia': [('Q1153839', '首相', None, None)],
    'kuwait': [('Q30100649', '首相', None, None)],
    'bahrain': [('Q58150', '首相', None, None)],
    'qatar': [('Q30100647', '首相', None, None)],
    'siam': [('Q12376089', '總理', None, None)],
    'nepal': [('Q30100626', '首相', None, None)],
    'bhutan': [('Q663871', '首相', None, None)],
    'cambodia_modern': [('Q1999325', '首相', None, None)],
    'laos_kingdom': [('Q778651', '首相', None, None)],
    'malaysia': [('Q862559', '首相', None, None)],
    'afghanistan': [('Q532240', '首相', None, None)],
    'ethiopian_empire': [('Q1788970', '首相', None, None)],
    'mongolia': [('Q903751', '總理', None, None)],
    'france_restoration': [('Q15135541', '首相（內閣會議主席）', None, None)],
    'ireland': [('Q4376681', '行政會議主席（總理）', None, None)],
    'canada': [('Q839078', '總理', None, None)],
    'australia': [('Q319145', '總理', None, None)],
    'new_zealand': [('Q1071117', '總理', None, None)],
    'jamaica': [('Q1430943', '總理', None, None)],
    'barbados': [('Q15921525', '總理', None, None)],
    'bahamas': [('Q565424', '總理', None, None)],
    'grenada': [('Q30100613', '總理', None, None)],
    'papua_new_guinea': [('Q1074656', '總理', None, None)],
    'solomon_islands': [('Q1425954', '總理', None, None)],
    'saint_lucia': [('Q30101433', '總理', None, None)],
    'saint_vincent': [('Q30101507', '總理', None, None)],
    'belize': [('Q862638', '總理', None, None)],
    'antigua': [('Q20682527', '總理', None, None)],
    'saint_kitts': [('Q30101336', '總理', None, None)],
    'lesotho': [('Q30101454', '總理', None, None)],
    'eswatini': [('Q30101440', '首相', None, None)],
}

MONARCHY = re.compile('王|帝|君主|蘇丹|汗|公國|埃米爾|沙皇|幕府|哈里發|酋長|納瓦卜|選侯|伯國|親王|法老|沙阿|自治領|攝政')


def load_rulers():
    return [json.load(open(os.path.join(DATA, f), encoding='utf-8')) for f in FILES]


def gov_segments(e, start, end):
    g = e.get('gov')
    if isinstance(g, str):
        return [(start, end, g)]
    return [(max(s[0], start), min(s[1], end), s[2]) for s in (g or [])]


def monarchy_years(e, start, end):
    """[(起, 迄)]：政體字串看起來是君主制的年份"""
    out = []
    for a, b, g in gov_segments(e, start, end):
        if a > b or '共和' in g or not MONARCHY.search(g):
            continue
        if out and out[-1][1] >= a - 1:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


# ---------- wikidata ----------

def sparql(query):
    req = urllib.request.Request('https://query.wikidata.org/sparql',
                                 data=urllib.parse.urlencode({'query': query, 'format': 'json'}).encode(),
                                 headers={'User-Agent': 'ancient-world-map-build/1.0 (static site data build)',
                                          'Accept': 'application/sparql-results+json',
                                          'Content-Type': 'application/x-www-form-urlencoded'})
    for i in range(8):
        try:
            r = json.load(urllib.request.urlopen(req, timeout=180))
            return [{k: v['value'] for k, v in b.items()} for b in r['results']['bindings']]
        except Exception as e:  # noqa: BLE001 — rate limits come back as HTTP 429
            print('retry:', e, file=sys.stderr)
            time.sleep(70)
    raise SystemExit('Wikidata 查詢失敗')


LABELS = '''OPTIONAL{{?{v} rdfs:label ?zhtw FILTER(lang(?zhtw)="zh-tw")}} OPTIONAL{{?{v} rdfs:label ?zhhant FILTER(lang(?zhhant)="zh-hant")}}
 OPTIONAL{{?{v} rdfs:label ?zhhk FILTER(lang(?zhhk)="zh-hk")}} OPTIONAL{{?{v} rdfs:label ?zh FILTER(lang(?zh)="zh")}} OPTIONAL{{?{v} rdfs:label ?en FILTER(lang(?en)="en")}}'''


def fetch(raw):
    hp, pp = os.path.join(raw, 'holders.json'), os.path.join(raw, 'parties.json')
    if not os.path.exists(hp):
        offs = sorted({o[0] for v in OFFICES.values() for o in v})
        rows = sparql('SELECT ?o ?p ?s ?e ?zhtw ?zhhant ?zhhk ?zh ?en WHERE { VALUES ?o { %s } ?p p:P39 ?st . ?st ps:P39 ?o .'
                      ' FILTER NOT EXISTS { ?st wikibase:rank wikibase:DeprecatedRank } OPTIONAL{?st pq:P580 ?s} OPTIONAL{?st pq:P582 ?e} %s }'
                      % (' '.join('wd:' + x for x in offs), LABELS.format(v='p')))
        json.dump(rows, open(hp, 'w'), ensure_ascii=False)
        time.sleep(62)
    holders = json.load(open(hp))
    if not os.path.exists(pp):
        ps = sorted({r['p'].rsplit('/', 1)[1] for r in holders})
        rows = sparql('SELECT ?p ?party ?s ?e ?rank ?zhtw ?zhhant ?zhhk ?zh ?en WHERE { VALUES ?p { %s } ?p p:P102 ?st . ?st ps:P102 ?party .'
                      ' ?st wikibase:rank ?rank . OPTIONAL{?st pq:P580 ?s} OPTIONAL{?st pq:P582 ?e} %s }'
                      % (' '.join('wd:' + x for x in ps), LABELS.format(v='party')))
        json.dump(rows, open(pp, 'w'), ensure_ascii=False)
        time.sleep(62)
    parties = json.load(open(pp))
    dp = os.path.join(raw, 'party_dates.json')
    if not os.path.exists(dp):
        ids = sorted({r['party'].rsplit('/', 1)[1] for r in parties})
        rows = sparql('SELECT ?x ?inc ?dis WHERE { VALUES ?x { %s } OPTIONAL{?x wdt:P571 ?inc} OPTIONAL{?x wdt:P576 ?dis} }'
                      % ' '.join('wd:' + i for i in ids))
        json.dump(rows, open(dp, 'w'))
    for r in json.load(open(dp)):
        k = r['x'].rsplit('/', 1)[1]
        d = PARTY_DATES.setdefault(k, [None, None])
        for i, f in ((0, 'inc'), (1, 'dis')):
            m = re.match(r'^(-?\d+)-', r.get(f, ''))
            if m:
                y = int(m.group(1))
                d[i] = y if d[i] is None else (min(d[i], y) if i == 0 else max(d[i], y))
    return holders, parties


PARTY_DATES = {}  # 政黨 QID → [成立年, 解散年]


def to_trad(s):
    try:
        import opencc  # opencc-python-reimplemented
    except ImportError:
        return s
    to_trad.cc = getattr(to_trad, 'cc', None) or opencc.OpenCC('s2tw')
    return to_trad.cc.convert(s)


def label(r):
    for k in ('zhtw', 'zhhant', 'zhhk', 'zh'):
        if r.get(k):
            # 繁體標籤裡也常混著簡體字；人名、黨名裡的「里」不轉成「裡」
            return to_trad(r[k]).replace('裡', '里').replace('裏', '里').replace('託', '托')
    return r.get('en') or ''


def day(s):
    """Wikidata 時間 → 'YYYY-MM-DD'（西元後）；看不懂就回 None"""
    if not s:
        return None
    m = re.match(r'^(-?)(\d+)-(\d\d)-(\d\d)T', s)
    if not m or m.group(1):
        return None
    return '%d-%s-%s' % (int(m.group(2)), m.group(3), m.group(4))


NAME_FIX = {'溫斯頓·丘吉爾': '溫斯頓·邱吉爾'}  # 台灣慣用譯名
PARTY_DROP = {'liberals', 'lmb', '希臘軍政府時期', '自由主義', '反對黨'}  # 不是政黨名稱的標籤
PARTY_WORDS = [('意大利', '義大利'), ('新西蘭', '紐西蘭'), ('老撾', '寮國'), ('黑山', '蒙特內哥羅'), ('澳大利亞', '澳洲'),
               ('聖基茨和尼維斯', '聖克里斯多福及尼維斯')]


def party_name(n):
    n = re.sub(r' \([^()]*\)$', '', n)
    if n in PARTY_DROP:
        return ''
    for a, b in PARTY_WORDS:
        n = n.replace(a, b)
    return n


def party_of(pid, start, end, parties):
    st = [p for p in parties if p['p'].endswith('/' + pid)]
    if not st:
        return ''
    mid = start
    dated = []
    for p in st:
        a, b = day(p.get('s')), day(p.get('e'))
        if a or b:
            if (not a or a <= mid) and (not b or b >= mid):
                dated.append(p)
    cand = dated or [p for p in st if not p.get('s') and not p.get('e')]
    sy, ey = int(start[:4]), int(end[:4])

    def alive(p):  # 政黨在任期內存在
        inc, dis = PARTY_DATES.get(p['party'].rsplit('/', 1)[1], [None, None])
        return (inc is None or inc <= ey) and (dis is None or dis >= sy)
    cand = [p for p in cand if alive(p)]
    if len(cand) > 1:
        pref = [p for p in cand if p.get('rank', '').endswith('PreferredRank')]
        cand = pref or cand
    names = sorted({party_name(label(p)) for p in cand} - {''})
    if len(names) != 1:
        return ''
    n = names[0]
    return '無黨籍' if n in ('independent politician', '無黨籍政治人物', '獨立政治人物', '无党派人士', '無黨派人士') else n


def wikidata(raw):
    holders, parties = fetch(raw)
    R = {}
    for j in load_rulers():
        R.update(j['polities'])
    meta = {}
    for f in ['polities.json', 'polities-1501-1800.json', 'polities-1801-2000.json', 'polities-2001-2025.json']:
        for p in json.load(open(os.path.join(DATA, f), encoding='utf-8')):
            m = meta.setdefault(p['id'], [p['start'], p['end']])
            m[0], m[1] = min(m[0], p['start']), max(m[1], p['end'])
    manual = json.load(open(os.path.join(HERE, 'manual.json'), encoding='utf-8'))
    for pid, m in manual.items():
        if pid in R and 'gov' in m:
            R[pid]['gov'] = m['gov']
    out = {}
    report = []
    for pid, offs in OFFICES.items():
        ps, pe = meta[pid]
        windows = monarchy_years(R[pid], ps, min(pe, MAX_YEAR))
        entries = []
        for qid, title, lo, hi in offs:
            rows = {}
            for r in holders:
                if not r['o'].endswith('/' + qid):
                    continue
                s = day(r.get('s'))
                if not s:
                    continue
                person = r['p'].rsplit('/', 1)[1]
                k = (person, s)
                e = day(r.get('e'))
                if k in rows and rows[k]['e'] and (not e or e < rows[k]['e']):
                    continue
                rows[k] = {'p': person, 's': s, 'e': e, 'name': NAME_FIX.get(label(r), label(r))}
            terms = sorted(rows.values(), key=lambda t: t['s'])
            # 同一人連續的任期（同一天卸任又就任）併成一段
            merged = []
            for t in terms:
                if merged and merged[-1]['p'] == t['p'] and merged[-1]['e'] and merged[-1]['e'] >= t['s']:
                    if not t['e'] or (merged[-1]['e'] and t['e'] > merged[-1]['e']):
                        merged[-1]['e'] = t['e']
                    continue
                merged.append(dict(t))
            for i, t in enumerate(merged):
                if not t['e']:
                    later = [u['s'] for u in merged[i + 1:] if u['s'] > t['s']]
                    t['e'] = later[0] if later else str(MAX_YEAR)
            for t in merged:
                sy, ey = int(t['s'][:4]), int(t['e'][:4])
                for a, b in windows:
                    a2 = max(a, lo) if lo else a
                    b2 = min(b, hi) if hi else b
                    if ey < a2 or sy > b2 or not t['name']:
                        continue
                    s = t['s'] if sy >= a2 else str(a2)
                    e = t['e'] if ey <= b2 else str(b2)
                    item = [t['name'], s, e, title]
                    pa = party_of(t['p'], t['s'], t['e'], parties)
                    if pa:
                        item.append(pa)
                    entries.append(item)
        seen, uniq = set(), []
        for x in sorted(entries, key=lambda x: x[1]):
            k = (x[0], x[1][:4])
            if k not in seen:
                seen.add(k)
                uniq.append(x)
        entries = sorted(uniq, key=lambda x: (x[3], x[1]))
        if entries:
            out[pid] = entries
        cover = len({y for x in entries for y in range(int(x[1][:4]), int(x[2][:4]) + 1)})
        span = sum(b - a + 1 for a, b in windows)
        report.append('%-18s %4d 筆  涵蓋 %3d/%3d 年  %s' % (pid, len(entries), cover, span, windows))
    json.dump({'_note': '由 ancient-world-power.py wikidata 從 Wikidata（P39 政府首長任職紀錄、P102 政黨）產生，只留君主制的年份。CC0。',
               'polities': out}, open(os.path.join(HERE, 'wikidata.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print('\n'.join(report))


# ---------- apply ----------

def apply():
    manual = json.load(open(os.path.join(HERE, 'manual.json'), encoding='utf-8'))
    wd = json.load(open(os.path.join(HERE, 'wikidata.json'), encoding='utf-8'))['polities']
    files = load_rulers()
    n = 0
    for j in files:
        for pid, e in j['polities'].items():
            e.pop('power', None)
            m = manual.get(pid, {})
            if 'gov' in m:
                e['gov'] = m['gov']
            if 'rulers_replace' in m:
                e['rulers'] = m['rulers_replace']
            if 'rulers_add' in m:
                have = {tuple(r) for r in e.get('rulers', [])}
                e['rulers'] = e.get('rulers', []) + [r for r in m['rulers_add'] if tuple(r) not in have]
            for k in ('title', 'src'):
                if k in m:
                    e[k] = m[k]
            skip = m.get('wikidata_skip', [])
            wdl = [x for x in wd.get(pid, []) if not any(a <= int(x[1][:4]) <= b for a, b in skip)]
            power = list(m.get('power', [])) + wdl
            if power:
                e['power'] = power
                n += 1
        # 鍵的順序：power 放在 rulers 後面
        for pid, e in j['polities'].items():
            if 'power' in e:
                p = e.pop('power')
                e['power'] = p
    for j in files:
        j['note'] = j['note'].split(' power：')[0] + ' power：實際掌權者與政府首長，每筆 [名字, 起, 迄, 職稱, 政黨（選填）]，由 scripts/ancient-world-power.py 產生。'
    for f, j in zip(FILES, files):
        txt = json.dumps(j, ensure_ascii=False, separators=(',', ':'))
        open(os.path.join(DATA, f), 'w', encoding='utf-8').write(txt)
    print('power 寫進', n, '個政權')


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'wikidata':
        raw = sys.argv[sys.argv.index('--raw') + 1] if '--raw' in sys.argv else HERE
        wikidata(raw)
    elif cmd == 'apply':
        apply()
    else:
        print(__doc__)
