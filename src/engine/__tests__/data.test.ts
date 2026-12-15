import { describe, expect, it } from 'vitest';
import questions from '../../../data/questions.json';
import axes from '../../../data/axes.json';
import { buildQuiz } from '..';
import type { Question } from '..';

const Q = questions as Question[];

describe('real data', () => {
  it('has 288 questions, 12 axes', () => {
    expect(Q).toHaveLength(288);
    expect(axes).toHaveLength(12);
  });
  it('buildQuiz counts', () => {
    expect(buildQuiz(Q, 'full', { seed: 1 }).items).toHaveLength(288);
    expect(buildQuiz(Q, 'quick', { seed: 1 }).items).toHaveLength(60);
    expect(buildQuiz(Q, 'mini', { seed: 1 }).items).toHaveLength(36);
  });
});

// ---- Phase 2 data: ideology extension, extra ideologies, countries, parties ----
import ideologiesJson from '../../../data/ideologies.json';
import extJson from '../../../data/ideology-coords-ext.json';
import extraJson from '../../../data/ideologies-extra.json';
import countriesJson from '../../../data/countries.json';
import partiesJson from '../../../data/parties.json';
import figuresJson from '../../../data/figures.json';
import { matchEntities } from '..';
import { mergeIdeologies } from '../../ui/data';
import type { Ideology } from '..';

type Rec = { id: string; coords: Record<string, number | null>; sources?: Record<string, string> };
const AXIS_IDS = (axes as { id: string }[]).map((a) => a.id);
const upstream = ideologiesJson as unknown as Ideology[];
const UP_AXES = Object.keys(upstream[0].coords);
const NEW_AXES = AXIS_IDS.filter((a) => !UP_AXES.includes(a));
const ext = (extJson as unknown as { ideologies: Rec[] }).ideologies;
const extra = (extraJson as unknown as { ideologies: (Rec & Record<string, string>)[] }).ideologies;
const countries = (countriesJson as unknown as { countries: (Rec & { era: string; period: string })[] }).countries;
const parties = (partiesJson as unknown as { parties: (Rec & { period: string; asof: number })[] }).parties;
const figureIds = (figuresJson as unknown as { figures: { id: string }[] }).figures.map((f) => f.id);

const nonNull = (r: Rec) => Object.entries(r.coords).filter(([, v]) => v !== null) as [string, number][];

function commonChecks(name: string, list: Rec[]) {
  describe(`${name}: shared rules`, () => {
    it('ids are unique', () => {
      expect(new Set(list.map((r) => r.id)).size).toBe(list.length);
    });
    it('every coord is a number in 0-100 or null', () => {
      for (const r of list) {
        for (const [k, v] of Object.entries(r.coords)) {
          expect(AXIS_IDS, `${r.id}.${k}`).toContain(k);
          expect(v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100), `${r.id}.${k}=${v}`).toBe(true);
        }
      }
    });
    it('every non-null coord has a non-empty source, and no source is orphaned', () => {
      for (const r of list) {
        for (const [k] of nonNull(r)) {
          expect(typeof r.sources?.[k] === 'string' && r.sources[k].trim().length > 0, `${r.id}.${k} source`).toBe(true);
        }
        for (const k of Object.keys(r.sources ?? {})) expect(r.coords[k], `${r.id}.${k} orphan source`).not.toBeNull();
      }
    });
  });
}
commonChecks('ideology-coords-ext', ext);
commonChecks('ideologies-extra', extra);
commonChecks('countries', countries);
commonChecks('parties', parties);

describe('ideology-coords-ext.json', () => {
  it('covers the 38 upstream ideologies by id, each once', () => {
    expect(ext).toHaveLength(upstream.length);
    const ids = new Set(upstream.map((i) => i.id));
    for (const e of ext) expect(ids.has(e.id), e.id).toBe(true);
  });
  it('only has the 8 non-upstream axes (never overrides upstream coordinates)', () => {
    expect(NEW_AXES).toHaveLength(8);
    for (const e of ext) {
      expect(Object.keys(e.coords).sort(), e.id).toEqual([...NEW_AXES].sort());
    }
  });
  it('merging leaves upstream coordinates untouched and yields 12 axis keys', () => {
    const merged = mergeIdeologies(upstream, ext, extra as unknown as Ideology[]);
    expect(merged).toHaveLength(upstream.length + extra.length);
    upstream.forEach((u, i) => {
      for (const k of UP_AXES) expect(merged[i].coords[k]).toBe(u.coords[k]);
      expect(Object.keys(merged[i].coords)).toHaveLength(12);
    });
  });
});

describe('ideologies-extra.json', () => {
  it('ids do not clash with upstream ideologies', () => {
    const ids = new Set(upstream.map((i) => i.id));
    for (const e of extra) expect(ids.has(e.id), e.id).toBe(false);
  });
  it('has all 12 axis keys, names, desc_zh, desc_en and a link', () => {
    for (const e of extra) {
      expect(Object.keys(e.coords).sort(), e.id).toEqual([...AXIS_IDS].sort());
      for (const f of ['name_zh', 'name_en', 'desc_zh', 'desc_en', 'link']) {
        expect(typeof e[f] === 'string' && e[f].trim().length > 0, `${e.id}.${f}`).toBe(true);
      }
      expect(e.link).toMatch(/^https?:\/\//);
    }
  });
});

describe('countries.json and parties.json', () => {
  it('every country and party has at least 8 axes with a number and all 12 keys', () => {
    for (const r of [...countries, ...parties]) {
      expect(Object.keys(r.coords).sort(), r.id).toEqual([...AXIS_IDS].sort());
      expect(nonNull(r).length, r.id).toBeGreaterThanOrEqual(8);
    }
  });
  it('ids are unique across countries, parties and figures', () => {
    const all = [...countries, ...parties].map((r) => r.id);
    expect(new Set(all).size).toBe(all.length);
    for (const id of all) expect(figureIds).not.toContain(id);
  });
  it('countries carry era and period; parties carry period and as-of year', () => {
    for (const c of countries) {
      expect(['current', 'historical']).toContain(c.era);
      expect(c.period.trim().length).toBeGreaterThan(0);
    }
    expect(countries.some((c) => c.era === 'current')).toBe(true);
    expect(countries.some((c) => c.era === 'historical')).toBe(true);
    for (const p of parties) {
      expect(p.period.trim().length).toBeGreaterThan(0);
      expect(Number.isInteger(p.asof) && p.asof >= 1990 && p.asof <= 2030).toBe(true);
    }
  });
  it('matchEntities with minShared 8 returns every country/party for a neutral user', () => {
    const neutral = Object.fromEntries(AXIS_IDS.map((a) => [a, 50]));
    expect(matchEntities(neutral, countries, { axes: AXIS_IDS, minShared: 8, k: 100 })).toHaveLength(countries.length);
    expect(matchEntities(neutral, parties, { axes: AXIS_IDS, minShared: 8, k: 100 })).toHaveLength(parties.length);
  });
});

describe('merged ideology database', () => {
  it('matchIdeologies now compares on more than the 4 upstream axes', async () => {
    const { matchIdeologies } = await import('..');
    const merged = mergeIdeologies(upstream, ext, extra as unknown as Ideology[]);
    const scores = Object.fromEntries(AXIS_IDS.map((a) => [a, 70]));
    const top = matchIdeologies(scores, merged, 5);
    expect(top).toHaveLength(5);
    expect(Math.max(...top.map((m) => m.sharedAxes))).toBeGreaterThan(4);
  });
});
