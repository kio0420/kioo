"""產生 2010 年縣市合併前的縣市界線：data/geo-era.json

臺中縣／臺中市、臺南縣／臺南市、高雄縣／高雄市 在 2010 年 12 月合併。九合一地圖的
geo.json 只有現行縣市，這裡把現行鄉鎮市區的界線依當年歸屬合併（去掉相鄰鄉鎮共用的邊），
得到舊縣市的外框。只用 Python 標準函式庫。

用法（在 repo 根目錄）：python3 -I president-map/build_era_geo.py
"""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GEO = ROOT / 'public/election-map/geo.json'
OUT = ROOT / 'public/president-map/data/geo-era.json'

# 2010 年以前的省轄市轄區（現行名稱）；同縣市的其他鄉鎮市區屬於當年的縣
OLD_CITY = {
    '臺中市': ['中區', '東區', '南區', '西區', '北區', '北屯區', '西屯區', '南屯區'],
    '臺南市': ['中西區', '東區', '南區', '北區', '安平區', '安南區'],
    '高雄市': ['鹽埕區', '鼓山區', '左營區', '楠梓區', '三民區', '新興區', '前金區',
              '苓雅區', '前鎮區', '旗津區', '小港區'],
}
COUNTY_OF = {'臺中市': '臺中縣', '臺南市': '臺南縣', '高雄市': '高雄縣'}
NUM = re.compile(r'-?\d*\.?\d+')


def rings(d):
    """'M x y l dx dy ... z' 路徑 → 以 0.1 為單位的整數座標環。"""
    out = []
    for seg in re.split(r'[zZ]', d):
        seg = seg.strip()
        if not seg:
            continue
        body = seg[1:] if seg[0] in 'Mm' else seg
        li = body.find('l')
        head = NUM.findall(body if li < 0 else body[:li])
        x, y = round(float(head[0]) * 10), round(float(head[1]) * 10)
        pts = [(x, y)]
        if li >= 0:
            r = NUM.findall(body[li + 1:])
            for i in range(0, len(r) - 1, 2):
                x += round(float(r[i]) * 10)
                y += round(float(r[i + 1]) * 10)
                pts.append((x, y))
        if pts[0] != pts[-1]:
            pts.append(pts[0])
        out.append(pts)
    return out


MIN_AREA = 10  # 地圖座標單位平方（viewBox 1000×1200）


def ring_area(r):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(r, r[1:]))) / 2 / 100


def despike(r, near=6, span=60, tiny=3):
    """剪掉外框上「出去又折回來」的細長尖刺（共用邊沒對上留下的）。
    near：兩點距離（0.1 單位）；span：最多跨幾個頂點；tiny：剪掉那段圍出的面積上限。"""
    pts = r[:-1]
    changed = True
    while changed:
        changed = False
        n = len(pts)
        for i in range(n):
            for k in range(2, min(span, n - 2)):
                j = (i + k) % n
                (x1, y1), (x2, y2) = pts[i], pts[j]
                if abs(x1 - x2) > near or abs(y1 - y2) > near:
                    continue
                seg = [pts[(i + t) % n] for t in range(k + 1)] + [pts[i]]
                if ring_area(seg) <= tiny:
                    keep = [pts[(j + t) % n] for t in range(n - k + 1)]
                    pts = keep[:-1] if keep[0] == keep[-1] else keep
                    changed = True
                    break
            if changed:
                break
    return pts + [pts[0]]


def dissolve(ds):
    """合併多個路徑：只留下出現一次的邊，再串成環。"""
    cnt = defaultdict(int)
    edges = []
    for d in ds:
        for ring in rings(d):
            for a, b in zip(ring, ring[1:]):
                if a == b:
                    continue
                edges.append((a, b))
                cnt[frozenset((a, b))] += 1
    keep = [e for e in edges if cnt[frozenset(e)] == 1]
    nxt = defaultdict(list)
    for a, b in keep:
        nxt[a].append(b)
    used = set()
    out = []
    for a, b in keep:
        if (a, b) in used:
            continue
        ring = [a]
        cur, to = a, b
        while True:
            used.add((cur, to))
            ring.append(to)
            if to == a:
                break
            cands = [n for n in nxt[to] if (to, n) not in used]
            if not cands:
                break
            cur, to = to, cands[0]
        out.append(ring)
    # 相鄰鄉鎮的共用邊偶爾頂點不一致，會留下細長的碎片；面積很小的環丟掉
    # （舊縣市沒有這麼小的島）。留下的環可能包含洞（臺中縣圍住臺中市），頁面用 evenodd 填色。
    out = [despike(r) for r in out if len(r) > 3 and ring_area(r) >= MIN_AREA]
    parts = []
    for ring in out:
        x0, y0 = ring[0]
        s = [f'M{x0 / 10:g} {y0 / 10:g}l']
        px, py = x0, y0
        for x, y in ring[1:-1]:
            s.append(f'{(x - px) / 10:g} {(y - py) / 10:g}')
            px, py = x, y
        parts.append(' '.join(s) + 'z')
    return ''.join(parts), len(keep), len(edges)


def main():
    g = json.loads(GEO.read_text(encoding='utf-8'))
    towns = g['towns']
    res = {}
    for cur, city in OLD_CITY.items():
        names = [k.split('|', 1)[1] for k in towns if k.startswith(cur + '|')]
        missing = [t for t in city if t not in names]
        if missing:
            sys.exit(f'{cur} 的 geo.json 裡找不到：{missing}')
        groups = {cur: city, COUNTY_OF[cur]: [t for t in names if t not in city]}
        for name, ts in groups.items():
            d, kept, total = dissolve([towns[cur + '|' + t]['d'] for t in ts])
            res[name] = {'d': d, 'towns': ts, 'from': cur}
            print(f'{name}: {len(ts)} 個鄉鎮市區，{total} 條邊留下 {kept} 條外框，{d.count("z")} 個環')
    OUT.write_text(json.dumps({'note': '2010 年縣市合併前的縣市界線，由 president-map/build_era_geo.py 產生', 'counties': res},
                              ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print('寫入', OUT.relative_to(ROOT), OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
