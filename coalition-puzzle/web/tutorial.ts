// T13：虛構國家教學關（3 分鐘學會：入閣、信任供給、容忍、裂縫與過半門檻）。
// 與真實歷史快照分開存放，不混進 content/snapshots/。
import type { Snapshot, Source } from '../core/types.ts';

export const TUTORIAL_SOURCES: Source[] = [
  {
    id: 'S901',
    title: '虛構示範國憲法示範條文（教學用）',
    publisher: '組閣拼圖教學關（虛構）',
    url: 'https://kio0420.github.io/kioo/coalition-puzzle/',
    published: '2025-01-01',
    accessed: '2027-01-02',
    type: 'official',
  },
  {
    id: 'S902',
    title: '虛構示範國政黨選前聲明示範（教學用）',
    publisher: '組閣拼圖教學關（虛構）',
    url: 'https://kio0420.github.io/kioo/coalition-puzzle/',
    published: '2025-01-01',
    accessed: '2027-01-02',
    type: 'news',
  },
];

export const TUTORIAL_SNAPSHOT: Snapshot = {
  id: 'tutorial-fictional',
  country: 'de',
  title: '教學關：虛構示範國，2025 年 1 月 1 日選舉結果（100 席）',
  as_of: '2025-01-01',
  status: 'settled',
  last_verified: '2027-01-02',
  seats: {
    statutory: 100,
    elected: 100,
    sitting: 100,
    basis: 'elected',
    source_ids: ['S901'],
  },
  blocs: [],
  actors: [
    { id: 'north', name: '北方黨（虛構）', name_orig: 'North Party', abbr: '北黨', kind: 'party', bloc: null, elected: 34, sitting: 34, source_ids: ['S901'] },
    { id: 'harbor', name: '港灣黨（虛構）', name_orig: 'Harbor Party', abbr: '港黨', kind: 'party', bloc: null, elected: 24, sitting: 24, source_ids: ['S901'] },
    { id: 'greenbelt', name: '林帶黨（虛構）', name_orig: 'Greenbelt Party', abbr: '林黨', kind: 'party', bloc: null, elected: 18, sitting: 18, source_ids: ['S901'] },
    { id: 'craft', name: '工會黨（虛構）', name_orig: 'Craft Party', abbr: '工黨', kind: 'party', bloc: null, elected: 16, sitting: 16, source_ids: ['S901'] },
    { id: 'island', name: '離島黨（虛構）', name_orig: 'Island Party', abbr: '島黨', kind: 'party', bloc: null, elected: 8, sitting: 8, source_ids: ['S901'] },
  ],
  rules: {
    majority_base: 'statutory',
    fallback: 'none',
    articles: [
      {
        instrument: '虛構示範國憲法',
        article: '示範第 1 條',
        summary: '法定 100 席，支持席次達 51 席即過半。50 席剛好一半不算過半。',
        source_ids: ['S901'],
      },
    ],
    not_modelled: ['本關為虛構教學關，僅用於熟悉入閣、信任供給、容忍與拒絕關係。'],
  },
  refusals: [
    {
      id: 'R901',
      from: 'north',
      to: 'craft',
      level: 'never_support',
      scope: 'national',
      valid_from: '2024-12-01',
      valid_to: null,
      ended_by: null,
      kind: 'party_resolution',
      condition: null,
      issuer: '虛構黨代表大會',
      summary: '北方黨決議不與工會黨共同執政，也不接受信任供給。',
      excerpt: '教學示範：不入閣、不信任供給（never_support）。',
      locator: '教學示範',
      source_ids: ['S902'],
    },
    {
      id: 'R902',
      from: 'harbor',
      to: 'greenbelt',
      level: 'never_coalition',
      scope: 'national',
      valid_from: '2024-12-10',
      valid_to: null,
      ended_by: null,
      kind: 'leader_statement',
      condition: null,
      issuer: '虛構黨主席',
      summary: '港灣黨表示不與林帶黨一起入閣，但未排除信任供給。',
      excerpt: '教學示範：不入閣，未排除信任供給（never_coalition）。',
      locator: '教學示範',
      source_ids: ['S902'],
    },
  ],
  aftermath: [
    {
      date: '2025-01-15',
      summary: '教學提示：試著把林帶黨改成「信任供給」，看看為什麼「不入閣」的裂縫會消失；而北方黨＋工會黨即使改成信任供給仍會被擋。',
      source_ids: ['S902'],
    },
  ],
};

export const TUTORIAL_STEPS = [
  '步驟 1：先在「只看算術」點選 北黨（34）＋ 港黨（24），支持 58 席即達 51 席門檻。',
  '步驟 2：切換到「加上政治」，試選 港黨＋林黨＋工黨：觀察「不入閣（never_coalition）」與「不合作（never_support）」的裂縫差別。',
  '步驟 3：在「已選的拼圖」把林黨從「入閣」改成「信任供給」，體驗不入閣仍可提供過半支持的做法。',
];
