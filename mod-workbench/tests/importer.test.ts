import { describe, expect, it } from 'vitest';
import { importBase } from '../src/games/hoi4/importer';
import { fixtureSource } from './helpers';

describe('HOI4 importer on the mini fixture', async () => {
  const b = await importBase(fixtureSource());

  it('reads version, map and provinces', () => {
    expect(b.version).toBe('1.17.0');
    expect(b.map).toMatchObject({ width: 64, height: 32 });
    expect(b.report.problems).toEqual([]);
    expect(Object.keys(b.provinces)).toHaveLength(10);
    expect(b.provinces[9]!.type).toBe('sea');
    expect(b.map!.ids[0]).toBe(4);           // top-left pixel is Zhejiang's first province
    expect(b.map!.ids[31 * 64]).toBe(1);     // bottom-left is Fujian
    expect(b.adjacency[3]).toContain(6);
    expect(b.adjacency[7]).toContain(9);
  });

  it('reads states with history, buildings and victory points', () => {
    expect(b.maxStateId).toBe(3);
    const fj = b.states[1]!;
    expect(fj).toMatchObject({ owner: 'CHI', cores: ['CHI'], claims: [], category: 'town', manpower: 1200000, provinces: [1, 2, 3], file: '1-Fujian.txt' });
    expect(fj.buildings).toEqual({ infrastructure: 2, industrial_complex: 1 });
    expect(fj.provinceBuildings).toEqual({ 3: { naval_base: 1 } });
    expect(fj.victoryPoints).toEqual([[2, 5]]);
    expect(b.states[3]!.claims).toEqual(['CHI']);
    expect(b.provinceState[8]).toBe(3);
    expect(b.provinceRegion[3]).toBe(1);
  });

  it('reads countries, colours and names, skipping dynamic tags', () => {
    expect(Object.keys(b.countries).sort()).toEqual(['CHI', 'JAP']);
    expect(b.countries.CHI).toMatchObject({ capital: 2, colorMap: [115, 160, 103], colorUi: [172, 239, 155], graphicalCulture: 'asian_gfx', historyFile: 'CHI - China.txt' });
    expect(b.countries.JAP!.colorMap).toEqual([219, 219, 219]);
    expect(b.names.en.STATE_3).toBe('Taiwan');
    expect(b.names.zh.CHI).toBe('中国');
    expect(b.stateCategories.city!.slots).toBe(6);
    expect(b.buildings.naval_base).toEqual({ maxLevel: 10, sharesSlots: false, provincial: true });
    expect(b.ideologies.democratic).toContain('liberalism');
    expect(b.report.encodings).toMatchObject({ utf8bom: 4 });
  });
});
