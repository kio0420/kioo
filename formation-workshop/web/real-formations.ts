// 編制工坊 T14：真實營級編制的公開資料與設計理由（只展示、不模擬）。
// 全部依據 docs/research/T02-battalions.md 與 content/sources.json，不推估未公開員額。

import sourcesJson from '../content/sources.json';

export interface SourceRef {
  id: string;
  title: string;
  publisher: string;
  url: string;
  published: string | null;
  accessed: string;
  locator: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface RealFormationDossier {
  id: string;
  name: string;
  originLabel: string;
  echelon: 'battalion';
  status: 'standing' | 'task_organized' | 'planned';
  statusLabel: string;
  year: number;
  confidence: 'high' | 'medium' | 'low';
  personnelNote: string;
  structure: string;
  designIntent: string;
  designCost: string;
  controversies: string[];
  sourceIds: string[];
}

export const SOURCES_MAP: ReadonlyMap<string, SourceRef> = new Map(
  (sourcesJson as SourceRef[]).map((s) => [s.id, s]),
);

export const REAL_FORMATION_DOSSIERS: readonly RealFormationDossier[] = [
  {
    id: 'roc-cab-2019',
    name: '國軍聯合兵種營（現行版）',
    originLabel: '國軍',
    echelon: 'battalion',
    status: 'standing',
    statusLabel: '常設編制',
    year: 2019,
    confidence: 'high',
    personnelNote: '員額未公開（只展示、不模擬）',
    structure: '營部及戰鬥支援連、火力連（含監偵、迫砲、反裝甲、狙擊等），加上戰車為主型（2 戰車連＋1 機步連）或機步為主型（2 機步連＋1 戰車連），共 5 個連級單位。',
    designIntent: '將原本分散在旅或軍團層級的監偵、反裝甲與曲射火力下放進常設營，縮短從發現目標到火力支援的反應鏈，讓營具備獨立遂行聯兵作戰的能力。',
    designCost: '在 5 個連級單位內塞進多種專業排組，壓縮單純機動步兵與支援緩衝空間；同時 2025 年起出現是否將反裝甲排或無人機組收歸旅直屬的爭論。',
    controversies: [
      '公開刊物未載明聯兵營專屬總員額，媒體推算值不可當成正式編制數字。',
      '2025 年起媒體對反裝甲排與無人機組是否改為旅直屬說法不一，目前查無國防部正式公告。',
    ],
    sourceIds: ['tw-armor-259', 'tw-arty-193', 'tw-armor-268'],
  },
  {
    id: 'us-cab-2021',
    name: '美軍聯兵營（CAB，裝甲旅戰鬥隊）',
    originLabel: '美軍',
    echelon: 'battalion',
    status: 'standing',
    statusLabel: '常設編制',
    year: 2021,
    confidence: 'high',
    personnelNote: '員額未公開（只展示、不模擬；通用營範圍不套用）',
    structure: '營部及營部連（HHC，含偵察排、重迫砲排、醫務排等）＋裝甲為主型（2 戰車連＋1 機步連）或機步為主型（1 戰車連＋2 機步連）；另由旅支援營配屬 1 個前進支援連（FSC）。',
    designIntent: '2014 年為讓每個裝甲旅戰鬥隊擁有第三個機動營，將原本 2 戰車＋2 機步改為 2+1 與 1+2 兩種常設編組，換取旅層級更高的機動編組彈性，並靠旅支援營配屬 FSC 維持後勤。',
    designCost: '每個營減少一個戰鬥連後，裝甲為主型僅剩 1 個機步連，下車步兵與長時間拉鋸的輪替厚度變薄；近年軍方刊物屢有恢復 2+2 編組的呼聲。',
    controversies: [
      '前進支援連（FSC）屬旅支援營配屬而非營建制，討論營級規模時口徑不一。',
      '現行準則維持 2+1／1+2，恢復 2+2 目前仍屬軍方刊物作者建議，非正式定案。',
    ],
    sourceIds: ['us-atp-3-90-5', 'us-hanes-kay-2025', 'us-milrev-2023'],
  },
  {
    id: 'ru-btg-2021',
    name: '俄軍營級戰術群（BTG）',
    originLabel: '俄軍',
    echelon: 'battalion',
    status: 'task_organized',
    statusLabel: '任務編組',
    year: 2021,
    confidence: 'low',
    personnelNote: '官方標準 700–900 人、實際估計 350–900 人（爭議大且連級車組未齊，只展示、不模擬）',
    structure: '以 1 個摩步營或戰車營為核心，臨時配屬戰車連、2–3 個砲兵連（或自走砲營）、反戰車、防空與工兵支援單位；Finabel 與 RUSI 對防空與砲兵規模寫法不同。',
    designIntent: '在合約兵人力不足的限制下，集中團或旅裡戰備最齊的火力與裝甲，快速拼出能以大量曲射火力壓制對手的營級特遣隊。',
    designCost: '帳面上火力種類齊全，但步兵嚴重不足——一旦缺員又須先補滿載具車組，能下車清查與固守的人數急遽萎縮；2022 年底後已大致停止以 BTG 方式部署。',
    controversies: [
      'Finabel（2023）與 Grau & Bartles（RUSI，2022）在砲兵與防空規模上記載不同，須並列不合併。',
      '帳面標準人數（700–900）與實戰實際規模（400–600，全距 350–900）落差極大。',
    ],
    sourceIds: ['ru-finabel-2023', 'ru-kofman-lee-2022', 'ru-grau-bartles-2022', 'uk-mod-2022-11'],
  },
  {
    id: 'pla-cab-2021',
    name: '解放軍合成營（重／中／輕型）',
    originLabel: '解放軍',
    echelon: 'battalion',
    status: 'standing',
    statusLabel: '常設編制',
    year: 2021,
    confidence: 'medium',
    personnelNote: '重／中型員額查無直接公開數字（只展示、不模擬）',
    structure: '營部連＋4 個戰鬥連（重型為 2 坦克＋2 裝步；中型為 3 裝步＋1 突擊車；輕型為 4 摩步）＋火力連＋保障連／支援連，合計約 7 至 8 個連級單位。',
    designIntent: '2017 年「軍—旅—營」改制後將合成營設為常設基本作戰單元，把火力、支援與保障全部內建進營級，追求單營具備完整的獨立作戰與後勤自持能力。',
    designCost: '單營下轄多達 7 至 8 個連級單位，遠超傳統三至四個連的營級架構，對營部參謀容量、通信網路與跨兵種協同訓練提出極高負擔。',
    controversies: [
      '各公開研究對連數（5–6、6–8、7–9）與支援連是否併入「支援保障連」記載互異。',
      '輕型約 600–800 人說法出自國軍刊物且可能同源；重、中型無直接公開人數。',
    ],
    sourceIds: ['pla-gao-32215', 'pla-liu-590', 'pla-tradoc-2025'],
  },
];
