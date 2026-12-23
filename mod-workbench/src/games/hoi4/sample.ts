import { newCountry, newProject, setStr } from '../../model/project';
import type { Project } from '../../model/types';
import type { BaseIndex } from './base';
import { setOwner } from './edit';

// The example project: a "1949 Republic of China on Taiwan" alternate start. The states are
// found by name in the player's own game data, so nothing from the game is stored here.

const TAIWAN = /^(taiwan|formosa|penghu|pescadores)$|台湾|臺灣|澎湖/i;

export function sampleProject(base: BaseIndex | null): { project: Project; found: number[] } {
  const p = newProject('1949 中華民國架空（範例）', 'roc_1949_example', base && base.version !== 'unknown' ? base.version.split('.').slice(0, 2).join('.') + '.*' : '1.17.*');
  p.meta.version = '0.1.0';
  if (base) p.baseGame = { version: base.version, fingerprint: base.fingerprint };
  const tag = 'ROC';
  const c = newCountry(tag, [36, 64, 160]);
  c.colorUi = [96, 130, 220];
  c.graphicalCulture = 'asian_gfx';
  c.graphicalCulture2d = 'asian_2d';
  c.politics = { ruling: 'neutrality', lastElection: '1948.1.1', electionFrequency: 72, electionsAllowed: false };
  c.popularities = { democratic: 25, fascism: 10, communism: 10, neutrality: 55 };
  c.stability = 0.45; c.warSupport = 0.6; c.researchSlots = 3;
  c.leaders = [{ id: `${tag}_leader_1`, name: `${tag}_leader_1`, ideology: 'despotism', traits: [] }];
  p.countries[tag] = c;
  p.flags[tag] = { png: '', template: { pattern: 'canton', colors: ['#c8102e', '#002e8f', '#ffffff'], emblem: 'sun' } };

  const S = (k: string, zh: string, en: string) => { setStr(p, k, 'zh-Hant', zh); setStr(p, k, 'en', en); };
  S(tag, '中華民國', 'Republic of China');
  S(`${tag}_DEF`, '中華民國', 'the Republic of China');
  S(`${tag}_ADJ`, '中華民國', 'Chinese');
  S(`${tag}_neutrality_party`, '國民黨', 'KMT');
  S(`${tag}_neutrality_party_long`, '中國國民黨', 'Kuomintang');
  S(`${tag}_democratic_party`, '青年黨', 'YCP');
  S(`${tag}_democratic_party_long`, '中國青年黨', 'Young China Party');
  S(`${tag}_leader_1`, '蔣中正', 'Chiang Kai-shek');

  const found: number[] = [];
  if (base) {
    for (const s of Object.values(base.states)) {
      const en = base.names.en[s.name] ?? '', zh = base.names.zh[s.name] ?? '';
      if (TAIWAN.test(en.trim()) || TAIWAN.test(zh)) found.push(s.id);
    }
    found.sort((a, b) => a - b);
    for (const id of found) setOwner(p, base, id, tag, true);
    if (found.length) c.capitalState = found[0]!;
  }
  return { project: p, found };
}
