"""Convert a Google My Maps KMZ/KML (points in folders) into a compact overlay for the China map.

Usage: python3 -I kml_overlay.py <in.kmz|in.kml> <out.json> <id> [author] [source url]

Output:
  {"id", "title", "author", "source", "about", "aboutLinks",
   "folders": [{"name", "colour"}],
   "points":  [[lon, lat, folder, name, text, [links], images]]}
Descriptions are reduced to plain text (<br> becomes a line break, other tags are dropped) and
links are kept separately; images hosted by Google My Maps are not kept (their URLs expire), only
counted. Nothing from the file is ever treated as HTML by the page.
"""
import html
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = {'k': 'http://www.opengis.net/kml/2.2'}
# one colour per folder, in folder order; cycles if there are more folders
PALETTE = ['#1f5fbf', '#0f8b8d', '#2a9df4', '#c0392b', '#e67e22', '#8e44ad', '#4c8c2b', '#8b1a1a', '#8d6e63', '#607d8b',
           '#d35400', '#16a085']
URL = re.compile(r'https?://[^\s<>"\']+')
SKIP_LINK = re.compile(r'googleusercontent\.com/|/hostedimage/')


def read_kml(path):
    if path.lower().endswith('.kmz'):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.lower().endswith('.kml'))
            return z.read(name)
    return open(path, 'rb').read()


def plain(desc):
    t = re.sub(r'(?i)<br\s*/?>|</p>|</div>', '\n', desc or '')
    t = re.sub(r'(?is)<img[^>]*>', '', t)
    t = re.sub(r'(?s)<[^>]+>', '', t)
    t = html.unescape(t)
    t = URL.sub('', t)
    t = re.sub(r'[‎‏​]', '', t.replace('\xa0', ' '))
    t = re.sub(r'[ \t　]+', ' ', t)
    t = re.sub(r'\n\s*\n+', '\n', t)
    return '\n'.join(line.strip() for line in t.split('\n')).strip()


def links(*texts):
    out = []
    for text in texts:
        for u in URL.findall(html.unescape(text or '')):
            u = u.rstrip('.,;)）。')
            if not SKIP_LINK.search(u) and u not in out:
                out.append(u)
    return out


def main():
    src, out, oid = sys.argv[1], sys.argv[2], sys.argv[3]
    author = sys.argv[4] if len(sys.argv) > 4 else ''
    source = sys.argv[5] if len(sys.argv) > 5 else ''
    root = ET.fromstring(read_kml(src))
    doc = root.find('k:Document', NS)
    folders, points = [], []
    for fi, folder in enumerate(doc.findall('k:Folder', NS)):
        folders.append({'name': re.sub(r'[‎‏​]', '', folder.findtext('k:name', namespaces=NS) or '').strip(), 'colour': PALETTE[fi % len(PALETTE)]})
        for pm in folder.iter('{%s}Placemark' % NS['k']):
            c = pm.findtext('.//k:Point/k:coordinates', namespaces=NS)
            if not c:
                continue
            lon, lat = (float(v) for v in c.strip().split(',')[:2])
            name = re.sub(r'\s+', ' ', (pm.findtext('k:name', namespaces=NS) or '').replace('‎', '')).strip()
            desc = pm.findtext('k:description', namespaces=NS) or ''
            media = ' '.join(v.text or '' for v in pm.iterfind('.//k:Data/k:value', NS))
            images = len(re.findall(r'(?i)<img', desc)) + len([u for u in URL.findall(media) if SKIP_LINK.search(u)])
            points.append([round(lon, 6), round(lat, 6), fi, name, plain(desc), links(desc, media), images])
    result = {'id': oid, 'title': (doc.findtext('k:name', namespaces=NS) or '').strip(), 'author': author, 'source': source,
              'about': plain(doc.findtext('k:description', namespaces=NS) or ''),
              'aboutLinks': links(doc.findtext('k:description', namespaces=NS) or ''), 'folders': folders, 'points': points}
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, separators=(',', ':'))
    print(len(folders), 'folders', len(points), 'points', file=sys.stderr)


if __name__ == '__main__':
    main()
