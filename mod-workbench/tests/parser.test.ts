import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colorOf, find, get, items, parse, sub } from '../src/pdx/parser';
import { print, strip } from '../src/pdx/printer';
import { FIXTURE, fixtureFiles } from './helpers';

const roundTrip = (src: string) => {
  const a = parse(src);
  const b = parse(print(a.body));
  expect(b.errors).toEqual([]);
  expect(strip(b.body)).toEqual(strip(a.body));
};

describe('Paradox script parser', () => {
  it('reads assignments, comparisons, blocks and lists', () => {
    const r = parse('owner = GER\nhas_stability > 0.5\nnum_of_factories >= 10\nprovinces = { 301 302 355 }\nhistory = { add_core_of = GER }');
    expect(r.errors).toEqual([]);
    expect(get(r.body, 'owner')).toBe('GER');
    const cmp = r.body[1]!;
    expect(cmp.k === 'assign' && cmp.op).toBe('>');
    expect(r.body[2]!.k === 'assign' && (r.body[2] as { op: string }).op).toBe('>=');
    expect(items(sub(r.body, 'provinces'))).toEqual(['301', '302', '355']);
    expect(get(sub(r.body, 'history')!, 'add_core_of')).toBe('GER');
  });

  it('keeps strings with escapes, comments, dates and numeric keys', () => {
    const r = parse('SCO = "countries/Scot\\"land.txt" # tag\n1939.9.1 = { owner = GER }\nbuildings = { 302 = { bunker = 2 } }\nlast_election = "1936.1.1"\n# whole line');
    expect(r.errors).toEqual([]);
    expect(get(r.body, 'SCO')).toBe('countries/Scot"land.txt');
    expect((r.body[0] as { comment?: string }).comment).toBe(' tag');
    expect(find(r.body, '1939.9.1')?.value.t).toBe('block');
    expect(get(sub(sub(r.body, 'buildings')!, '302')!, 'bunker')).toBe('2');
    expect(r.body[4]).toMatchObject({ k: 'comment', text: ' whole line' });
  });

  it('reads colours, scopes and variables', () => {
    const r = parse('color = rgb { 2 10 222 }\nc2 = hsv { 0.5 0.6 0.7 }\nset_variable = { var:my_var = 3 }\nx = [?y]\nROOT = { FROM = { tag = GER } }\nlimit = { a != b c ?= d }');
    expect(r.errors).toEqual([]);
    expect(colorOf(find(r.body, 'color')!.value)).toEqual([2, 10, 222]);
    expect(colorOf(find(r.body, 'c2')!.value)).toHaveLength(3);
    expect(get(r.body, 'x')).toBe('[?y]');
    const lim = sub(r.body, 'limit')!;
    expect(lim.map((n) => (n as { op: string }).op)).toEqual(['!=', '?=']);
  });

  it('recovers from bracket errors and reports them with line numbers', () => {
    const extra = parse('a = { b = 1 }\n}\nc = 2');
    expect(extra.errors).toHaveLength(1);
    expect(extra.errors[0]).toMatchObject({ code: 'unmatched-close', line: 2 });
    expect(get(extra.body, 'c')).toBe('2');
    const missing = parse('a = {\n  b = 1\n');
    expect(missing.errors[0]).toMatchObject({ code: 'unclosed', line: 1 });
    expect(get(sub(missing.body, 'a')!, 'b')).toBe('1');
  });

  it('round-trips every fixture script', () => {
    for (const [path, bytes] of fixtureFiles()) {
      if (!path.endsWith('.txt')) continue;
      roundTrip(new TextDecoder().decode(bytes));
    }
    roundTrip('a = { b = { c = "x y" } d = { 1 2 3 } } # end\ne = rgb { 1 2 3 }\n"quoted key" = yes');
  });

  it('prints flat lists inline and nested blocks indented', () => {
    const src = readFileSync(join(FIXTURE, 'history/states/3-Taiwan.txt'), 'utf8');
    const out = print(parse(src).body);
    expect(out).toContain('provinces = { 7 8 }');
    expect(out).toContain('    history = {\n        owner = JAP');
  });
});
