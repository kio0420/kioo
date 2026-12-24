import { newCountry, newProject, setStr } from '../../model/project';
import type { GameEvent, Project } from '../../model/types';
import type { Node } from '../../pdx/ast';
import { blk, set } from '../../pdx/printer';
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

  // A five-event chain with one branch: 1 → (2 | 3) → 4 → 5. Event 1 fires at game start.
  const ns = 'roc1949';
  const fire = (id: string, days: number): Node => set('country_event', blk([set('id', id), set('days', days)]));
  const ev = (n: number, zh: [string, string], en: [string, string], options: { zh: string; en: string; effects: Node[] }[]): GameEvent => {
    const id = `${ns}.${n}`;
    S(`${id}.t`, zh[0], en[0]);
    S(`${id}.d`, zh[1], en[1]);
    return {
      id, kind: 'country', title: `${id}.t`, desc: `${id}.d`, triggeredOnly: true, fireOnlyOnce: false, hidden: false, trigger: [],
      options: options.map((o, i) => {
        const k = `${id}.${String.fromCharCode(97 + i)}`;
        S(k, o.zh, o.en);
        return { name: k, aiChance: { base: 1, modifiers: [] }, effects: o.effects };
      }),
    };
  };
  const chain: GameEvent[] = [
    ev(1, ['政府遷臺', '中央政府遷到臺北，百廢待舉。今後要先安定民生，還是先整軍備戰？'], ['The Government Moves to Taipei', 'The central government has moved to Taipei, and much remains to be rebuilt. Should we first settle daily life, or prepare for war?'], [
      { zh: '先推土地改革', en: 'Start with land reform', effects: [set('add_stability', '0.05'), fire(`${ns}.2`, 30)] },
      { zh: '先整頓軍隊', en: 'Reorganise the army first', effects: [set('add_war_support', '0.05'), fire(`${ns}.3`, 30)] },
    ]),
    ev(2, ['三七五減租', '佃農的地租降到收成的三成七五。'], ['Rent Reduction', 'Tenant rents are capped at 37.5 percent of the harvest.'], [
      { zh: '繼續推動', en: 'Keep going', effects: [set('add_political_power', 50), fire(`${ns}.4`, 60)] },
    ]),
    ev(3, ['金門防衛', '前線的島嶼需要增援。'], ['Defending Kinmen', 'The islands on the front line need reinforcements.'], [
      { zh: '增派部隊', en: 'Send more troops', effects: [set('add_war_support', '0.05'), fire(`${ns}.4`, 60)] },
    ]),
    ev(4, ['美援到來', '第一批援助物資運抵基隆港。'], ['American Aid Arrives', 'The first shipment of aid reaches the port of Keelung.'], [
      { zh: '用在建設', en: 'Spend it on rebuilding', effects: [set('add_political_power', 100), fire(`${ns}.5`, 90)] },
    ]),
    ev(5, ['新的時代', '島上的日子慢慢安定下來。'], ['A New Era', 'Life on the island slowly settles down.'], [
      { zh: '展望未來', en: 'Look ahead', effects: [set('add_stability', '0.05')] },
    ]),
  ];
  chain[0]!.startup = { tag, days: 1 };
  p.events = [{ namespace: ns, fileName: `${ns}.txt`, events: chain }];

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
