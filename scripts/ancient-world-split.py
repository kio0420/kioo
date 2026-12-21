"""Split the full polity list into the file the map loads first and the files it loads when the year reaches them.

  python3 scripts/ancient-world-split.py split --in full.json --dir public/ancient-world/data --cuts 1500,1800
      writes polities.json (periods up to 1500), polities-1501-1800.json and polities-1801-2000.json
      (--cuts 1500,1800,2000 also writes polities-2001-2025.json, as the map does since the 2025 extension)
  python3 scripts/ancient-world-split.py join --dir public/ancient-world/data --out full.json
      puts them back together (e.g. as --base for ancient-world-basemaps.mjs)

Every file holds whole polity entries (id, names, years, colour, note …) with only the periods of its years;
a period that crosses a cut is cut in two. app.js and whatif.js append the later files' periods to the
entries with the same id. The last year of the last file is the last period end in the input.
"""
import argparse, glob, json, os, re

def dump(obj, path):
    with open(path, 'w') as f:
        f.write(json.dumps(obj, ensure_ascii=False, separators=(',', ':')) + '\n')

ap = argparse.ArgumentParser()
ap.add_argument('mode', choices=['split', 'join'])
ap.add_argument('--in', dest='inp')
ap.add_argument('--dir', required=True)
ap.add_argument('--cuts', default='1500,1800')
ap.add_argument('--out')
a = ap.parse_args()

if a.mode == 'split':
    full = json.load(open(a.inp))
    last = max(q['end'] for p in full for q in p['periods'])
    cuts = [int(c) for c in a.cuts.split(',')]
    ranges = [(-10**9, cuts[0])] + [(cuts[i] + 1, cuts[i + 1] if i + 1 < len(cuts) else last) for i in range(len(cuts))]
    for old in glob.glob(os.path.join(a.dir, 'polities-*.json')): os.remove(old)
    for lo, hi in ranges:
        out = []
        for p in full:
            ps = [{**q, 'start': max(q['start'], lo), 'end': min(q['end'], hi)} for q in p['periods'] if q['start'] <= hi and q['end'] >= lo]
            if ps: out.append({**p, 'periods': ps})
        name = 'polities.json' if lo < -10**8 else f'polities-{lo}-{hi}.json'
        dump(out, os.path.join(a.dir, name))
        print(name, len(out), 'polities', os.path.getsize(os.path.join(a.dir, name)), 'bytes')
else:
    files = sorted(glob.glob(os.path.join(a.dir, 'polities-*.json')), key=lambda f: int(re.search(r'polities-(-?\d+)-', f).group(1)))
    full, byid = [], {}
    for f in [os.path.join(a.dir, 'polities.json')] + files:
        for p in json.load(open(f)):
            if p['id'] in byid:
                prev = byid[p['id']]
                # a period cut in two by the split is joined again
                if prev['periods'] and p['periods'] and prev['periods'][-1]['end'] + 1 == p['periods'][0]['start'] \
                        and {k: v for k, v in prev['periods'][-1].items() if k not in ('start', 'end')} == {k: v for k, v in p['periods'][0].items() if k not in ('start', 'end')}:
                    prev['periods'][-1] = {**prev['periods'][-1], 'end': p['periods'][0]['end']}
                    p['periods'] = p['periods'][1:]
                prev['periods'] += p['periods']
            else:
                byid[p['id']] = p
                full.append(p)
    dump(full, a.out)
    print(len(full), 'polities')
