import { describe, expect, it } from 'vitest';
import {
  AXIS_ORDER, axisRarity, compareResults, encodeResult, matchByCategory, matchEntities, parseResultLink, rarePairs,
  type Entity,
} from '..';
import { mkAxis, neutral } from './fixtures';

const ent = (id: string, coords: Entity['coords']): Entity => ({ id, coords });
const opts = (axes: string[], minShared = 2, k = 10) => ({ axes, minShared, k });

describe('matchEntities', () => {
  const s = { a: 80, b: 50, c: 20 };
  it('excludes entities sharing too few axes', () => {
    const r = matchEntities(s, [ent('x', { a: 80, b: null }), ent('y', { a: 80, b: 50 })], opts(['a', 'b', 'c']));
    expect(r.map((m) => m.entity.id)).toEqual(['y']);
  });
  it('ignores axes outside opts.axes and null / undefined coordinates', () => {
    const r = matchEntities(s, [ent('x', { a: 70, b: 50, c: undefined, z: 0 })], opts(['a', 'b', 'c']));
    expect(r[0].sharedAxes).toBe(2);
    // RMS over the 2 shared axes only: sqrt((10^2 + 0^2) / 2)
    expect(r[0].similarity).toBeCloseTo(100 - Math.sqrt(50), 9);
  });
  it('similarity never goes below 0 and is 100 for an exact match', () => {
    const r = matchEntities({ a: 0, b: 0 }, [ent('far', { a: 100, b: 100 }), ent('same', { a: 0, b: 0 })], opts(['a', 'b']));
    expect(r.map((m) => [m.entity.id, m.similarity])).toEqual([['same', 100], ['far', 0]]);
  });
  it('breaks ties by id, regardless of input order', () => {
    const list = [ent('c', { a: 70, b: 50 }), ent('a', { a: 90, b: 50 }), ent('b', { a: 90, b: 50 })];
    expect(matchEntities(s, list, opts(['a', 'b'])).map((m) => m.entity.id)).toEqual(['a', 'b', 'c']);
    expect(matchEntities(s, [...list].reverse(), opts(['a', 'b'])).map((m) => m.entity.id)).toEqual(['a', 'b', 'c']);
  });
  it('tieBreak "input" keeps the input order', () => {
    const list = [ent('b', { a: 90, b: 50 }), ent('a', { a: 90, b: 50 })];
    expect(matchEntities(s, list, { ...opts(['a', 'b']), tieBreak: 'input' }).map((m) => m.entity.id)).toEqual(['b', 'a']);
  });
  it('truncates to k and treats missing scores as 50', () => {
    const list = [ent('a', { a: 50 }), ent('b', { a: 60 }), ent('c', { a: 90 })];
    expect(matchEntities({}, list, opts(['a'], 1, 2)).map((m) => m.entity.id)).toEqual(['a', 'b']);
  });
});

describe('matchByCategory', () => {
  const ax = [mkAxis('g1', 0), mkAxis('g2', 1), mkAxis('e1', 2), mkAxis('e2', 3)];
  ax[0].category = ax[1].category = 'government';
  ax[2].category = ax[3].category = 'economy';
  const scores = { g1: 90, g2: 90, e1: 10, e2: 10 };
  const list = [
    ent('gov', { g1: 90, g2: 90, e1: 90, e2: 90 }),
    ent('eco', { g1: 10, g2: 10, e1: 10, e2: 10 }),
    ent('thin', { g1: 90, e1: 10 }), // one axis per category: left out everywhere
  ];
  it('uses only each category and needs 2 axes there', () => {
    const r = matchByCategory(scores, list, ax, ['government', 'economy']);
    expect(r[0].category).toBe('government');
    expect(r[0].matches.map((m) => m.entity.id)).toEqual(['gov']);
    expect(r[0].matches[0].similarity).toBe(100);
    expect(r[1].matches.map((m) => m.entity.id)).toEqual(['eco']);
    expect(r[1].matches[0].sharedAxes).toBe(2);
  });
  it('returns an empty list for a category with no axes or no qualifying entity', () => {
    expect(matchByCategory(scores, list, ax, ['society'])[0].matches).toEqual([]);
  });
});

describe('axisRarity', () => {
  const x = mkAxis('x', 0, 'Secular', 'Religious');
  const z = mkAxis('z', 1);
  const y = mkAxis('y', 2);
  // 20 entries on x and z with values 0, 5, ..., 95 (median 47.5); only 10 on y.
  const db = Array.from({ length: 20 }, (_, i) => ent(`e${i}`, {
    x: i * 5, z: i * 5, ...(i < 10 ? { y: 90 } : {}),
  }));
  it('finds the rarest stance and the most typical axis by hand-computed values', () => {
    const r = axisRarity({ x: 90, z: 52, y: 99 }, db, [x, z, y])!;
    // x: only 95 lies beyond 90 on the first-pole side: 1 / 20
    expect(r.rarest.axis.id).toBe('x');
    expect(r.rarest.pole).toBe('first');
    expect(r.rarest.moreExtreme).toBe(1);
    expect(r.rarest.total).toBe(20);
    expect(r.rarest.share).toBeCloseTo(0.05, 12);
    // z: |52 - 47.5| = 4.5 is closer to the median than x: |90 - 47.5| = 42.5
    expect(r.commonest.axis.id).toBe('z');
    expect(r.commonest.median).toBe(47.5);
    expect(r.commonest.distance).toBeCloseTo(4.5, 12);
  });
  it('counts the second-pole side for scores below 50', () => {
    const r = axisRarity({ x: 7 }, db, [x])!;
    // values below 7: 0, 5 -> 2 / 20
    expect(r.rarest).toMatchObject({ pole: 'second', moreExtreme: 2, total: 20, share: 0.1 });
  });
  it('skips axes under the sample threshold and returns null when none qualify', () => {
    expect(axisRarity({ y: 99 }, db, [y])).toBeNull();
    expect(axisRarity({ x: 90 }, db.slice(0, 19), [x])).toBeNull();
    expect(axisRarity({ x: 90 }, [], [x])).toBeNull();
  });
  it('an exact 50 has no side, so it is never the rarest', () => {
    expect(axisRarity({ x: 50 }, db, [x])).toBeNull();
    expect(axisRarity({ x: 50, z: 99 }, db, [x, z])!.rarest.axis.id).toBe('z');
  });
});

describe('rarePairs', () => {
  const x = mkAxis('x', 0, 'Assimilationist', 'Multicultural');
  const y = mkAxis('y', 1, 'Progressive', 'Traditional');
  const w = mkAxis('w', 2);
  // 20 entries on x and y in four groups of 5.
  const group = (n: number, vx: number, vy: number, tag: string) =>
    Array.from({ length: 5 }, (_, i) => ent(`${tag}${n + i}`, { x: vx, y: vy }));
  const db = [...group(0, 80, 80, 'hh'), ...group(0, 80, 20, 'hl'), ...group(0, 20, 80, 'lh'), ...group(0, 20, 20, 'll')];
  it('counts the entries holding both of the user stances', () => {
    const r = rarePairs({ x: 90, y: 90, w: 50 }, db, [x, y, w])!;
    expect(r.a.axis.id).toBe('x');
    expect(r.b.axis.id).toBe('y');
    expect(r.a.pole).toBe('first');
    expect(r.total).toBe(20);
    expect(r.count).toBe(5);
    expect(r.share).toBe(0.25);
    expect(r.examples.map((e) => e.id)).toEqual(['hh0', 'hh1', 'hh2']);
  });
  it('uses the poles the user leans to (second pole = value <= 100 - threshold)', () => {
    const r = rarePairs({ x: 10, y: 90 }, db, [x, y])!;
    expect(r.a.pole).toBe('second');
    expect(r.count).toBe(5); // the "lh" group
    expect(r.examples.every((e) => e.id.startsWith('lh'))).toBe(true);
  });
  it('can report none holding both stances', () => {
    const none = [...group(0, 80, 20, 'hl'), ...group(0, 20, 80, 'lh'), ...group(0, 20, 20, 'll'), ...group(0, 20, 20, 'mm')];
    const r = rarePairs({ x: 90, y: 90 }, none, [x, y])!;
    expect(r.count).toBe(0);
    expect(r.examples).toEqual([]);
  });
  it('only leaning axes (>= 58%) take part; the default threshold is 58', () => {
    expect(rarePairs({ x: 90, y: 57 }, db, [x, y])).toBeNull();
    expect(rarePairs({ x: 90, y: 58 }, db, [x, y])).not.toBeNull();
  });
  it('picks the rarest pair of several', () => {
    // add z where only 'hh' entries carry a value pair with x: everybody on z leans first, so x+z is common
    const withZ = db.map((e, i) => ent(e.id, { ...e.coords, z: i < 5 ? 80 : 20 }));
    const z = mkAxis('z', 3);
    const r = rarePairs({ x: 90, y: 90, z: 90 }, withZ, [x, y, z])!;
    // x+y: 5/20, x+z: 5/20 (only hh has z high), y+z: 5/20 -> first strictly-lowest wins (x+y)
    expect([r.a.axis.id, r.b.axis.id]).toEqual(['x', 'y']);
    expect(r.share).toBe(0.25);
  });
  it('returns null when fewer than 20 entries carry both axes', () => {
    expect(rarePairs({ x: 90, y: 90 }, db.slice(0, 19), [x, y])).toBeNull();
    expect(rarePairs({ x: 90, y: 90 }, db, [x, y], 58, 21)).toBeNull();
  });
});

describe('compare', () => {
  const link = (s: Record<string, number>, extra = '') =>
    `https://example.com/kioo/result.html?${encodeResult({ scores: s, mode: 'quick' })}${extra}#frag`;
  const mid = neutral();

  it('rejects garbage links and malformed results', () => {
    for (const bad of ['', '   ', 'hello world', 'https://example.com/', 'result.html?m=quick&r=short',
      'https://x.test/?m=bogus&r=' + 'a'.repeat(24), '?r=' + '0'.repeat(24), 'x'.repeat(5000)]) {
      expect(parseResultLink(bad)).toBeNull();
    }
    // sc=9 without a valid r7 is not a valid result
    expect(parseResultLink(`?m=quick&r=${'a'.repeat(24)}&sc=9`)).toBeNull();
  });
  it('reads only the query string of any URL, ignoring host, path and fragment', () => {
    const r = parseResultLink(link({ ...mid, 'equality-markets': 70 }))!;
    expect(r.scores['equality-markets']).toBe(70);
    const bare = parseResultLink(encodeResult({ scores: mid, mode: 'full' }))!;
    expect(bare.mode).toBe('full');
    expect(parseResultLink(`  ${link(mid)}  `)).not.toBeNull();
  });
  it('compares same-scale results with the main scores', () => {
    const a = parseResultLink(link({ ...mid, 'federal-unitary': 20, 'equality-markets': 60 }))!;
    const b = parseResultLink(link({ ...mid, 'federal-unitary': 80, 'equality-markets': 50, 'secular-religious': 55 }))!;
    const c = compareResults(a, b);
    expect(c.usedScale7).toBe(false);
    expect(c.diffs).toHaveLength(12);
    expect(c.diffs.find((d) => d.axis === 'federal-unitary')!.diff).toBe(60);
    expect(c.diffs.find((d) => d.axis === 'equality-markets')!.diff).toBe(-10);
    expect(c.topDiff).toEqual(['federal-unitary', 'equality-markets', 'secular-religious']);
    // RMS over 12 axes: sqrt((60^2 + 10^2 + 5^2) / 12)
    expect(c.similarity).toBeCloseTo(100 - Math.sqrt((3600 + 100 + 25) / 12), 9);
  });
  it('identical results are 100% similar with no highlighted axes', () => {
    const a = parseResultLink(link(mid))!;
    const c = compareResults(a, a);
    expect(c.similarity).toBe(100);
    expect(c.topDiff).toEqual([]);
  });
  it('compares the 7-point equivalent when the scales differ', () => {
    const main9 = { ...mid, 'militarist-pacifist': 100 };
    const eq7 = { ...mid, 'militarist-pacifist': 80 };
    const nine = parseResultLink(`?${encodeResult({ scores: main9, scores7: eq7, mode: 'quick', scale: 9 })}`)!;
    const seven = parseResultLink(link({ ...mid, 'militarist-pacifist': 80 }))!;
    expect(nine.scale).toBe(9);
    const c = compareResults(nine, seven);
    expect(c.usedScale7).toBe(true);
    expect(c.a['militarist-pacifist']).toBe(80);
    expect(c.similarity).toBe(100);
    // order does not matter
    expect(compareResults(seven, nine).usedScale7).toBe(true);
    // both 9-point: main scores
    const both = compareResults(nine, nine);
    expect(both.usedScale7).toBe(false);
    expect(both.a['militarist-pacifist']).toBe(100);
  });
  it('covers all 12 axes by default', () => {
    expect(compareResults(parseResultLink(link(mid))!, parseResultLink(link(mid))!).diffs.map((d) => d.axis)).toEqual([...AXIS_ORDER]);
  });
});
