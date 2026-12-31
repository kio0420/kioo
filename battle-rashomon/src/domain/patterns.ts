import type { BattleDataset, BattleId } from '../data/loadBattle';
import type { NeutralTopic } from '../types/schema';
import { buildDiscrepancyRows, formatTopicLabel } from '../ui/model';

export interface ExaggerationCauseExample {
  battleId: BattleId;
  battleLabel: string;
  summary: string;
  sourceRef: string;
}

export interface ExaggerationCause {
  id: string;
  title: string;
  subtitle: string;
  mechanism: string;
  clueToWatch: string;
  examples: ExaggerationCauseExample[];
}

export type PatternCategoryKey =
  | 'air_combat'
  | 'naval_and_armor'
  | 'personnel_and_force'
  | 'scope_incomparable'
  | 'internal_vs_public';

export interface PatternCaseItem {
  battleId: BattleId;
  battleTitle: string;
  groupId: string;
  topicLabel: string;
  multiplierText: string;
  minRatio: number | null;
  maxRatio: number | null;
  note: string;
}

export interface PatternCategorySummary {
  key: PatternCategoryKey;
  title: string;
  description: string;
  caseCount: number;
  ratioMin: number | null;
  ratioMax: number | null;
  items: PatternCaseItem[];
}

export const PATTERNS_V1_DISCLAIMER =
  'v1.0 初版・樣本僅限本專案收錄之三場戰役（中途島 1942、諾門罕 1939、古寧頭 1949），嚴格依事件與指標類型歸納，不做跨戰役國家統計或誠實度排名。';

export const EXAGGERATION_CAUSES: ExaggerationCause[] = [
  {
    id: 'CAUSE-01',
    title: '多機與多單位重複宣稱（Overclaiming）',
    subtitle: '高速混戰中，多人同時射擊同一目標',
    mechanism:
      '在空戰或防空火網下，一架冒煙或俯衝脫離的戰機往往被多名戰鬥機飛行員與地面砲手各自登記為「擊落」。各分隊回報向上彙總時若缺乏殘骸編號核對，宣稱數自然呈倍數膨脹，並不必然出於惡意造假。',
    clueToWatch: '觀察該指標是否屬「目視估算無殘骸（verifiability: low）」及高速混戰空域。',
    examples: [
      {
        battleId: 'midway-1942',
        battleLabel: '中途島 1942',
        summary: '6/4 上午中途島空襲，美軍戰鬥機與防空砲合計宣稱擊落 53 架日機；日軍初報未歸還 6 架，後來研究確認全損 11 架。',
        sourceRef: 'SRC-MIDWAY-USN-005 / SRC-MIDWAY-STUDY-001',
      },
      {
        battleId: 'nomonhan-1939',
        battleLabel: '諾門罕 1939',
        summary: '全役日軍宣稱擊落蘇機逾 1,200 架（檔案實損 208 架），蘇軍宣稱擊落日機 586 架（檔案實損 162–163 架）。',
        sourceRef: 'SRC-NOMONHAN-STUDY-001 / SRC-NOMONHAN-STUDY-003',
      },
    ],
  },
  {
    id: 'CAUSE-02',
    title: '高空煙霧、火光與艦種誤認（Fog of War）',
    subtitle: '能見度受限、目標機動或搶修造成重複辨識',
    mechanism:
      '高空水平投彈常把水柱與近失彈誤判為直接命中；海戰中受損艦艇若迅速撲滅大火並恢復航速，次波攻擊隊可能將同一艘艦誤認成另一艘完好敵艦，導致擊沉數加倍。',
    clueToWatch: '留意攻擊高度、夜間／濃煙環境，以及對側是否有搶修紀錄或艦種特徵相近。',
    examples: [
      {
        battleId: 'midway-1942',
        battleLabel: '中途島 1942',
        summary: '約克鎮號迅速滅火恢復 19 節航速，使飛龍號兩波攻擊隊誤判擊沉兩艘不同美軍航母；美軍追擊戰亦將重巡三隈、最上誤報為戰艦。',
        sourceRef: 'SRC-MIDWAY-USN-001 / SRC-MIDWAY-IJN-001',
      },
      {
        battleId: 'midway-1942',
        battleLabel: '中途島 1942',
        summary: 'B-17 高空水平轟炸回報命中並於 6/6 誤把緊急下潛之美軍潛艦報為擊沉日軍巡洋艦，日方紀錄實為 0 命中。',
        sourceRef: 'SRC-MIDWAY-USN-004 / SRC-MIDWAY-IJN-003',
      },
    ],
  },
  {
    id: 'CAUSE-03',
    title: '統計口徑與時間窗不同（Scope Mismatch）',
    subtitle: '看起來互相矛盾，其實量的是不同東西',
    mechanism:
      '戰報間的巨大差距，有相當比例來自範圍（scope）不一致：例如只算陣亡 vs 含失蹤與負傷、只算未歸還機 vs 含返航報廢機、只計單一反攻階段 vs 全戰役四個月、或是否計入船工民夫與非戰鬥損耗。',
    clueToWatch: '比較前先核對結構化 scope：時間窗（UTC）、傷亡／損毀口徑與包含排除項目。',
    examples: [
      {
        battleId: 'nomonhan-1939',
        battleLabel: '諾門罕 1939',
        summary: '冷戰時期流傳之蘇軍傷亡 9,284 人實為僅計 8/20 後反攻階段；全役檔案總傷亡為 25,655–27,880 人。',
        sourceRef: 'SRC-NOMONHAN-STUDY-002',
      },
      {
        battleId: 'guningtou-1949',
        battleLabel: '古寧頭 1949',
        summary: '國軍 1,267 人僅計陣亡與失蹤（kia_and_mia），加計負傷 1,982 人後全役總傷亡為 3,249 人；登島共軍 8,736（正規軍）vs 9,086（含 350 船工民夫）。',
        sourceRef: 'SRC-GUNINGTOU-STUDY-001 / SRC-GUNINGTOU-ROC-004',
      },
    ],
  },
  {
    id: 'CAUSE-04',
    title: '未掌控戰場導致缺乏核對條件',
    subtitle: '撤退或孤立一方只能靠戰中印象估算敵損',
    mechanism:
      '掌控戰場的一方能清點俘虜、繳獲裝備與己方兵籍名冊；未能佔領戰場、或在廣闊洋面遠距交戰的一方，幾乎無法事後核實敵方人員傷亡，估計往往高度發散。',
    clueToWatch: '檢查哪一方在戰後控制戰場、並擁有撫卹／醫院／艦艇名冊。',
    examples: [
      {
        battleId: 'guningtou-1949',
        battleLabel: '古寧頭 1949',
        summary: '共軍登島部隊未能佔領戰場且全數失去建制，戰史宣稱斃傷國軍 6,000–9,000 人，與國軍兵籍名冊 3,249 人相差約 2–3 倍。',
        sourceRef: 'SRC-GUNINGTOU-PLA-003 / SRC-GUNINGTOU-ROC-004',
      },
    ],
  },
  {
    id: 'CAUSE-05',
    title: '戰時保密與對外公報需求（Public vs Internal）',
    subtitle: '同一方的公開發表與內部詳報經常自相矛盾',
    mechanism:
      '基於避免洩漏己方弱點、維繫民心士氣或防止敵方確認戰果，軍方公開公報（purpose: public）常會延遲公布重大艦損、縮減自損口徑或放大敵損，與同期內部戰鬥詳報（purpose: internal）形成鮮明落差。',
    clueToWatch: '優先區分文件目的：內部詳報通常比對外公報更接近實況，但仍非絕對真相。',
    examples: [
      {
        battleId: 'midway-1942',
        battleLabel: '中途島 1942',
        summary: '日本大本營 6/10 公開發表僅報空母 1 喪失、1 大破、35 機未歸還（內部詳報 4 航母全損）；美國海軍部亦延遲三個月至 9/16 才公開約克鎮號沉沒。',
        sourceRef: 'SRC-MIDWAY-IJN-002 / SRC-MIDWAY-USN-003',
      },
      {
        battleId: 'nomonhan-1939',
        battleLabel: '諾門罕 1939',
        summary: '關東軍對外公報稱自軍機損不足 50 架，內部紀錄則為 162 架。',
        sourceRef: 'SRC-NOMONHAN-IJA-004 / SRC-NOMONHAN-STUDY-001',
      },
    ],
  },
  {
    id: 'CAUSE-06',
    title: '非戰鬥損耗與跨部隊移交重複清點',
    subtitle: '後勤事故、返修車輛與多單位交接造成數字飄移',
    mechanism:
      '作戰期間的機械故障、迫降損毀、修復後重返建制的戰車，以及俘虜在不同師團之間移交時的重複登記，都會讓同一方在不同時間點產出彼此出入的統計表。',
    clueToWatch: '查看是否區分「永久報廢 vs 修復歸建」、「戰鬥損失 vs 非戰鬥損耗」與「初報 vs 修訂版」。',
    examples: [
      {
        battleId: 'nomonhan-1939',
        battleLabel: '諾門罕 1939',
        summary: '日軍 42 輛受損戰車中有 29 輛修復歸建、僅 13 輛永久報廢；蘇軍 250 架總損機中含 42 架非戰鬥損耗。',
        sourceRef: 'SRC-NOMONHAN-STUDY-001 / SRC-NOMONHAN-STUDY-004',
      },
      {
        battleId: 'guningtou-1949',
        battleLabel: '古寧頭 1949',
        summary: '國軍早期各師彙報俘虜 7,059–7,364 人疑含移交重計；基隆後送名冊為 3,719 人（不含現場歸隊者），雙邊研究估為 3,900–5,175 人。',
        sourceRef: 'SRC-GUNINGTOU-STUDY-001 / SRC-GUNINGTOU-ROC-003',
      },
    ],
  },
];

function classifyTopic(topic: NeutralTopic): 'air_combat' | 'naval_and_armor' | 'personnel_and_force' {
  if (topic.startsWith('aircraft_')) return 'air_combat';
  if (
    topic.startsWith('ship_') ||
    topic.startsWith('carrier_') ||
    topic === 'tanks_destroyed' ||
    topic === 'artillery_destroyed'
  ) {
    return 'naval_and_armor';
  }
  return 'personnel_and_force';
}

export function buildPatternCategories(
  datasets: BattleDataset[],
): PatternCategorySummary[] {
  const buckets: Record<PatternCategoryKey, PatternCaseItem[]> = {
    air_combat: [],
    naval_and_armor: [],
    personnel_and_force: [],
    scope_incomparable: [],
    internal_vs_public: [],
  };

  for (const dataset of datasets) {
    const rows = buildDiscrepancyRows(dataset);
    for (const row of rows) {
      const topicLabel = formatTopicLabel(row.topic);

      for (const comp of row.comparisons) {
        const mult = comp.multiplier;
        if (
          mult.status === 'exact' ||
          mult.status === 'range' ||
          mult.status === 'underreported' ||
          mult.status === 'zero_numerator' ||
          mult.status === 'unbounded_upper'
        ) {
          const key = classifyTopic(row.topic);
          buckets[key].push({
            battleId: dataset.battle.id as BattleId,
            battleTitle: dataset.battle.title,
            groupId: row.groupId,
            topicLabel,
            multiplierText: mult.display,
            minRatio: mult.min,
            maxRatio: mult.max,
            note: row.scope.note,
          });
        } else if (mult.status === 'zero_denominator') {
          const key = classifyTopic(row.topic);
          buckets[key].push({
            battleId: dataset.battle.id as BattleId,
            battleTitle: dataset.battle.title,
            groupId: row.groupId,
            topicLabel,
            multiplierText: '無法計算（分母為 0）',
            minRatio: null,
            maxRatio: null,
            note: row.scope.note,
          });
        }
      }

      if (row.hasIncomparable || row.scopeVariants.length > 0) {
        buckets.scope_incomparable.push({
          battleId: dataset.battle.id as BattleId,
          battleTitle: dataset.battle.title,
          groupId: row.groupId,
          topicLabel,
          multiplierText: '不可比較（口徑／範圍不同）',
          minRatio: null,
          maxRatio: null,
          note: row.incomparableReasons[0] ?? row.scope.note,
        });
      }

      if (row.internalVsPublicGaps.length > 0) {
        buckets.internal_vs_public.push({
          battleId: dataset.battle.id as BattleId,
          battleTitle: dataset.battle.title,
          groupId: row.groupId,
          topicLabel,
          multiplierText: '同方公開公報 ≠ 內部紀錄',
          minRatio: null,
          maxRatio: null,
          note: row.scope.note,
        });
      }
    }
  }

  const meta: Array<{ key: PatternCategoryKey; title: string; description: string }> = [
    {
      key: 'air_combat',
      title: '空戰擊落宣稱',
      description: '高速混戰與多機重複計功最常見的領域，倍數落差通常最高（3x–9x）。',
    },
    {
      key: 'naval_and_armor',
      title: '艦艇與裝甲損毀',
      description: '受煙霧、高空投彈誤判與修復歸建口徑影響，常出現目標誤認或 0 分母案例。',
    },
    {
      key: 'personnel_and_force',
      title: '人員傷亡與兵力規模',
      description: '較易受情報估計與是否掌控戰場影響，落差多落在 1.5x–3x 或低報（<1x）。',
    },
    {
      key: 'scope_incomparable',
      title: '口徑／時間窗不同（拒絕計算）',
      description: '表面數字懸殊，但因包含／排除條件不同，依法拒絕計算膨脹倍數。',
    },
    {
      key: 'internal_vs_public',
      title: '同方內外落差（公開公報 vs 內部詳報）',
      description: '同一交戰方對外發表與內部檔案不一致的案例，顯示保密與宣傳效應。',
    },
  ];

  return meta.map((m) => {
    const items = buckets[m.key];
    const numericMins = items
      .map((i) => i.minRatio)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const numericMaxs = items
      .map((i) => i.maxRatio)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    return {
      key: m.key,
      title: m.title,
      description: m.description,
      caseCount: items.length,
      ratioMin: numericMins.length > 0 ? Math.min(...numericMins) : null,
      ratioMax: numericMaxs.length > 0 ? Math.max(...numericMaxs) : null,
      items,
    };
  });
}
