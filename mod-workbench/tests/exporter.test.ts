import { describe, expect, it } from 'vitest';
import { exportMod, type FlagImages } from '../src/games/hoi4/exporter';
import { importBase } from '../src/games/hoi4/importer';
import { moveProvince, setOwner, setVictoryPoint, toggleCore } from '../src/games/hoi4/edit';
import { sampleProject } from '../src/games/hoi4/sample';
import { buildWorld } from '../src/games/hoi4/world';
import { hasBom } from '../src/io/text';
import { decodeTga, encodeTga } from '../src/io/tga';
import { unzip, zip } from '../src/io/zip';
import { parseLoc } from '../src/games/hoi4/importer';
import { parse, get, sub, items } from '../src/pdx/parser';
import { newProject, parseProject, renameTag, serializeProject, setPopularity } from '../src/model/project';
import { validate } from '../src/validate';
import { fixtureSource } from './helpers';

const solid = (w: number, h: number, c: [number, number, number, number]) => {
  const a = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) a.set(c, i * 4);
  return { w, h, rgba: a };
};
const flagSet = (): FlagImages['x'] => [solid(82, 52, [200, 16, 46, 255]), solid(41, 26, [200, 16, 46, 255]), solid(10, 7, [0, 46, 143, 255])];
const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b!).replace(/^\uFEFF/, '');

describe('sample project and export', async () => {
  const base = await importBase(fixtureSource());
  const { project: p, found } = sampleProject(base);
  p.flags.ROC!.png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFIAAAA0';

  it('finds Taiwan in the base data and gives it to the new country', () => {
    expect(found).toEqual([3]);
    const w = buildWorld(p, base);
    expect(w.states[3]).toMatchObject({ owner: 'ROC', cores: ['JAP', 'ROC'] });
    expect(p.countries.ROC!.capitalState).toBe(3);
  });

  it('passes validation without errors (warns that Japan loses its capital)', () => {
    const issues = validate(p, base);
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(issues.some((i) => i.code === 'CTY-002' && i.level === 'warning')).toBe(true);
  });

  const out = exportMod(p, base, { ROC: flagSet() }, { now: new Date('2026-12-23T00:00:00Z') });
  const F = 'roc_1949_example';

  it('writes descriptors without BOM and with the right fields', () => {
    const outer = out.files.get(`${F}.mod`)!, inner = out.files.get(`${F}/descriptor.mod`)!;
    expect(hasBom(outer)).toBe(false);
    expect(hasBom(inner)).toBe(false);
    expect(dec(outer)).toContain(`path="mod/${F}"`);
    expect(dec(inner)).not.toContain('path=');
    expect(dec(inner)).toContain('supported_version="1.17.*"');
    expect(dec(inner)).toContain('name="1949 中華民國架空（範例）"');
  });

  it('rewrites the changed state file under its base name, keeping the rest', () => {
    const t = dec(out.files.get(`${F}/history/states/3-Taiwan.txt`));
    const st = sub(parse(t).body, 'state')!;
    const h = sub(st, 'history')!;
    expect(get(h, 'owner')).toBe('ROC');
    expect(h.filter((n) => n.k === 'assign' && n.key === 'add_core_of').map((n) => (n as { value: { v: string } }).value.v)).toEqual(['JAP', 'ROC']);
    expect(get(h, 'add_claim_by')).toBe('CHI');
    expect(items(sub(st, 'provinces'))).toEqual(['7', '8']);
    expect(get(sub(sub(h, 'buildings')!, '7')!, 'naval_base')).toBe('3');
    expect(out.overwrites).toContain('history/states/3-Taiwan.txt');
    expect(out.files.has(`${F}/history/states/1-Fujian.txt`)).toBe(false);
  });

  it('writes the new country: tag, country file, colours, history, OOB, leader', () => {
    expect(dec(out.files.get(`${F}/common/country_tags/${F}_tags.txt`))).toContain('ROC = "countries/Republic of China.txt"');
    expect(dec(out.files.get(`${F}/common/countries/Republic of China.txt`))).toContain('color = rgb { 36 64 160 }');
    const colors = dec(out.files.get(`${F}/common/countries/colors.txt`));
    expect(colors).toContain('CHI = {');                 // base content kept
    expect(colors).toMatch(/ROC = \{\n\s+color = rgb \{ 36 64 160 \}\n\s+color_ui = rgb \{ 96 130 220 \}/);
    const hist = dec(out.files.get(`${F}/history/countries/ROC - Republic of China.txt`));
    expect(hist).toContain('capital = 3');
    expect(hist).toContain('oob = "ROC_1936"');
    expect(hist.indexOf('recruit_character = ROC_leader_1')).toBeLessThan(hist.indexOf('set_politics'));
    expect(hist).toMatch(/set_popularities = \{\n\s+democratic = 25\n\s+fascism = 10\n\s+communism = 10\n\s+neutrality = 55/);
    expect(hist).toContain('last_election = "1948.1.1"');
    const oob = dec(out.files.get(`${F}/history/units/ROC_1936.txt`));
    expect(oob).toContain('location = 7');                // the capital's victory point province
    expect(parse(oob).errors).toEqual([]);
    const ch = dec(out.files.get(`${F}/common/characters/${F}_ROC.txt`));
    expect(ch).toContain('ideology = despotism');
    for (const f of [...out.files.keys()].filter((k) => k.endsWith('.txt'))) expect(parse(dec(out.files.get(f))).errors, f).toEqual([]);
  });

  it('writes three flag sizes per ideology as 32-bit TGA', () => {
    for (const [dir, w, h] of [['gfx/flags/', 82, 52], ['gfx/flags/medium/', 41, 26], ['gfx/flags/small/', 10, 7]] as const) {
      for (const name of ['ROC', 'ROC_communism', 'ROC_neutrality']) {
        const t = decodeTga(out.files.get(`${F}/${dir}${name}.tga`)!);
        expect([t.width, t.height]).toEqual([w, h]);
      }
    }
    const raw = out.files.get(`${F}/gfx/flags/ROC.tga`)!;
    expect(raw[16]).toBe(32);
    expect(raw[17]).toBe(0x08);
  });

  it('writes localisation with BOM, escaped values and a simplified Chinese file', () => {
    const en = out.files.get(`${F}/localisation/english/${F}_l_english.yml`)!;
    expect(hasBom(en)).toBe(true);
    expect(dec(en).startsWith('l_english:\n')).toBe(true);
    expect(parseLoc(dec(en))).toMatchObject({ ROC: 'Republic of China', ROC_DEF: 'the Republic of China', ROC_leader_1: 'Chiang Kai-shek' });
    const zh = out.files.get(`${F}/localisation/simp_chinese/${F}_l_simp_chinese.yml`)!;
    expect(hasBom(zh)).toBe(true);
    expect(parseLoc(dec(zh)).ROC).toBe('中華民國');
  });

  it('lists every file in the manifest and zips them', () => {
    const m = JSON.parse(dec(out.files.get(`${F}/.hoiwb-manifest.json`)));
    expect(m.files).toContain('history/states/3-Taiwan.txt');
    expect(m.files.length).toBe([...out.files.keys()].filter((k) => k.startsWith(F + '/')).length);
    const z = unzip(zip(out.files));
    expect([...z.keys()].sort()).toEqual([...out.files.keys()].sort());
    expect(z.get(`${F}/gfx/flags/small/ROC.tga`)).toEqual(out.files.get(`${F}/gfx/flags/small/ROC.tga`));
  });
});

describe('editing operations', async () => {
  const base = await importBase(fixtureSource());

  it('moves a province between adjacent states in the same region, and refuses across regions', () => {
    const p = newProject();
    expect(moveProvince(p, base, 3, 2)).toMatch(/戰略區/);   // Fujian → Zhejiang: different regions
    expect(p.states).toEqual({});
    expect(moveProvince(p, base, 3, 3)).toMatch(/不相鄰/);
  });

  it('keeps the project a pure diff: undoing a change by hand removes the patch', () => {
    const p = newProject();
    setOwner(p, base, 1, 'JAP', false);
    expect(p.states[1]).toEqual({ id: 1, owner: 'JAP' });
    setOwner(p, base, 1, 'CHI', false);
    expect(p.states[1]).toBeUndefined();
    toggleCore(p, base, 2, 'JAP');
    toggleCore(p, base, 2, 'JAP');
    expect(p.states[2]).toBeUndefined();
  });

  it('victory points can be moved and validated', () => {
    const p = newProject();
    setVictoryPoint(p, base, 1, 15);
    expect(buildWorld(p, base).states[1]!.victoryPoints).toEqual([[2, 5], [1, 15]]);
    p.states[1]!.victoryPoints = [[7, 3]];
    expect(validate(p, base).some((i) => i.code === 'MAP-006')).toBe(true);
  });

  it('exports state changes only and writes nothing for new countries when there are none', () => {
    const p = newProject('測試', 'test_mod');
    setOwner(p, base, 2, 'JAP', true);
    const out = exportMod(p, base, {});
    expect([...out.files.keys()].sort()).toEqual(['test_mod.mod', 'test_mod/.hoiwb-manifest.json', 'test_mod/descriptor.mod', 'test_mod/history/states/2-Zhejiang.txt']);
    const t = dec(out.files.get('test_mod/history/states/2-Zhejiang.txt'));
    expect(t.startsWith('# 由策略遊戲 Mod 工作台產生')).toBe(true);
    expect(get(sub(sub(parse(t).body, 'state')!, 'history')!, 'owner')).toBe('JAP');
  });
});

describe('validation catches broken projects', async () => {
  const base = await importBase(fixtureSource());
  const { project } = sampleProject(base);

  it('flags bad tags, popularities, missing leaders, flags and names', () => {
    const p = structuredClone(project);
    p.meta.folder = 'Bad Folder';
    p.meta.supportedVersion = 'latest';
    p.countries.ROC!.popularities.neutrality = 80;
    p.countries.ROC!.leaders = [];
    delete p.flags.ROC;
    delete p.strings.ROC_ADJ;
    p.strings['bad key'] = { en: 'x' };
    const codes = new Set(validate(p, base).map((i) => i.code));
    for (const c of ['MOD-001', 'MOD-003', 'CTY-003', 'CTY-004', 'CTY-005', 'CTY-006', 'LOC-001']) expect(codes, c).toContain(c);
  });

  it('flags tags that clash with the base game or are reserved', () => {
    const p = structuredClone(project);
    renameTag(p, 'ROC', 'CHI');
    expect(validate(p, base).find((i) => i.code === 'CTY-001')?.message).toMatch(/原版已經有了/);
    renameTag(p, 'CHI', 'TAG');
    expect(validate(p, base).find((i) => i.code === 'CTY-001')?.message).toMatch(/保留字/);
    expect(p.strings.TAG_DEF?.en).toBe('the Republic of China');
    expect(buildWorld(p, base).states[3]!.owner).toBe('TAG');
  });

  it('quick fix makes popularities add up to 100', () => {
    const p = structuredClone(project);
    p.countries.ROC!.popularities = { democratic: 50, fascism: 50, communism: 50, neutrality: 50 };
    validate(p, base).find((i) => i.code === 'CTY-003')!.fix!.apply(p);
    expect(Object.values(p.countries.ROC!.popularities).reduce((a, b) => a + b)).toBe(100);
    expect(setPopularity({ democratic: 25, fascism: 25, communism: 25, neutrality: 25 }, 'democratic', 70)).toEqual({ democratic: 70, fascism: 10, communism: 10, neutrality: 10 });
  });

  it('warns about colours too close to a neighbour', () => {
    const p = structuredClone(project);
    p.countries.ROC!.colorMap = [219, 219, 222];
    p.states[1] = { id: 1, owner: 'ROC' };
    p.states[2] = { id: 2, owner: 'JAP' };
    expect(validate(p, base).some((i) => i.code === 'CTY-008')).toBe(true);
  });
});

describe('project file', () => {
  it('round-trips and rejects other files', () => {
    const p = newProject('x', 'x');
    expect(parseProject(serializeProject(p)).meta.folder).toBe('x');
    expect(() => parseProject('{"format":"other"}')).toThrow(/不是工作台/);
    expect(() => parseProject('{"format":"hoiwb","formatVersion":9,"game":"hoi4"}')).toThrow(/比這個工作台新/);
  });

  it('TGA round-trips pixels', () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 1, 2, 3, 4]);
    expect(decodeTga(encodeTga(2, 2, rgba)).rgba).toEqual(rgba);
  });
});
