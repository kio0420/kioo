#!/usr/bin/env python3
"""Download the Wikidata facts that build.py turns into public/ancient-world/data/wars.json.

The wars are the Wikidata items listed in qids.json (item -> number of Wikipedia sitelinks,
used only to order the list on the page). For each one this asks the Wikidata Query Service for:
start/end/point in time with their precision, the en/zh labels, coordinates (P625, or P625 of its
P276 location), non-human participants (P710/P1268), the en/zh Wikipedia article titles, and the
battles, sieges and operations that are "part of" it (P361, one or two levels) with coordinates.

Usage: python3 scripts/ancient-world-wars/fetch.py CACHE_DIR
Writes CACHE_DIR/detail.json and CACHE_DIR/battles.json (raw SPARQL bindings).
"""
import json, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ENDPOINT = 'https://query.wikidata.org/sparql'
UA = 'kioo-ancient-world-map/1.0 (static site data build)'

DETAIL = '''SELECT ?w ?p ?v ?prec ?lang ?lab WHERE { VALUES ?w { %s }
  { ?w p:P580/psv:P580 [wikibase:timeValue ?v; wikibase:timePrecision ?prec]. BIND("start" AS ?p) }
  UNION { ?w p:P582/psv:P582 [wikibase:timeValue ?v; wikibase:timePrecision ?prec]. BIND("end" AS ?p) }
  UNION { ?w p:P585/psv:P585 [wikibase:timeValue ?v; wikibase:timePrecision ?prec]. BIND("point" AS ?p) }
  UNION { ?w rdfs:label ?lab. BIND(LANG(?lab) AS ?lang) FILTER(LANG(?lab) IN ("en","zh","zh-tw","zh-hant","zh-hk")) BIND("label" AS ?p) }
  UNION { ?w wdt:P625 ?v. BIND("coord" AS ?p) }
  UNION { ?w wdt:P276 ?loc. ?loc wdt:P625 ?v. BIND("loccoord" AS ?p) }
  UNION { ?w wdt:P710|wdt:P1268 ?x. FILTER NOT EXISTS { ?x wdt:P31 wd:Q5 } ?x rdfs:label ?lab. BIND(STR(?x) AS ?v)
          BIND(LANG(?lab) AS ?lang) FILTER(LANG(?lab) IN ("en","zh","zh-tw","zh-hant")) BIND("part" AS ?p) }
  UNION { ?sl schema:about ?w; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?lab. BIND("enwiki" AS ?p) }
  UNION { ?sl schema:about ?w; schema:isPartOf <https://zh.wikipedia.org/>; schema:name ?lab. BIND("zhwiki" AS ?p) }
}'''

# battle, siege, military operation, military campaign, naval battle, offensive, military engagement, invasion-like engagement
BATTLES = '''SELECT ?w ?b ?c ?t ?prec ?en ?zh ?zhtw ?sl WHERE { VALUES ?w { %s }
  ?b wdt:P361|wdt:P361/wdt:P361 ?w . ?b wdt:P625 ?c . ?b wikibase:sitelinks ?sl .
  FILTER EXISTS { VALUES ?bt { wd:Q178561 wd:Q188055 wd:Q645883 wd:Q831663 wd:Q1261499 wd:Q2001676 wd:Q182832 wd:Q2223653 } ?b wdt:P31 ?bt }
  OPTIONAL { ?b p:P585|p:P580 [psv:P585|psv:P580 [wikibase:timeValue ?t; wikibase:timePrecision ?prec]] }
  OPTIONAL { ?b rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?b rdfs:label ?zh FILTER(LANG(?zh)="zh") }
  OPTIONAL { ?b rdfs:label ?zhtw FILTER(LANG(?zhtw)="zh-tw") }
}'''


def query(q):
    url = ENDPOINT + '?' + urllib.parse.urlencode({'query': q})
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/sparql-results+json'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)['results']['bindings']
        except Exception as e:  # rate limits and timeouts: wait and retry
            print('retry', attempt + 1, e, file=sys.stderr)
            time.sleep(10 * (attempt + 1))
    raise SystemExit('Wikidata query failed')


def main():
    cache = sys.argv[1]
    os.makedirs(cache, exist_ok=True)
    qids = list(json.load(open(os.path.join(HERE, 'qids.json'))))
    detail, battles = [], []
    for i in range(0, len(qids), 40):
        vals = ' '.join('wd:' + q for q in qids[i:i + 40])
        detail += query(DETAIL % vals)
        battles += query(BATTLES % vals)
        print(f'{min(i + 40, len(qids))}/{len(qids)}', file=sys.stderr)
    json.dump(detail, open(os.path.join(cache, 'detail.json'), 'w'))
    json.dump(battles, open(os.path.join(cache, 'battles.json'), 'w'))


if __name__ == '__main__':
    main()
