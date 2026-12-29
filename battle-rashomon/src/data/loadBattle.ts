import midwayBattleRaw from '../../data/battles/midway-1942/battle.json';
import midwayEventsRaw from '../../data/battles/midway-1942/events.json';
import midwayExcerptsRaw from '../../data/battles/midway-1942/excerpts.json';
import midwayClaimsRaw from '../../data/battles/midway-1942/claims.json';
import midwaySourcesRaw from '../../data/battles/midway-1942/sources.json';
import midwayAssessmentsRaw from '../../data/battles/midway-1942/assessments.json';

import nomonhanBattleRaw from '../../data/battles/nomonhan-1939/battle.json';
import nomonhanEventsRaw from '../../data/battles/nomonhan-1939/events.json';
import nomonhanExcerptsRaw from '../../data/battles/nomonhan-1939/excerpts.json';
import nomonhanClaimsRaw from '../../data/battles/nomonhan-1939/claims.json';
import nomonhanSourcesRaw from '../../data/battles/nomonhan-1939/sources.json';
import nomonhanAssessmentsRaw from '../../data/battles/nomonhan-1939/assessments.json';

import guningtouBattleRaw from '../../data/battles/guningtou-1949/battle.json';
import guningtouEventsRaw from '../../data/battles/guningtou-1949/events.json';
import guningtouExcerptsRaw from '../../data/battles/guningtou-1949/excerpts.json';
import guningtouClaimsRaw from '../../data/battles/guningtou-1949/claims.json';
import guningtouSourcesRaw from '../../data/battles/guningtou-1949/sources.json';
import guningtouAssessmentsRaw from '../../data/battles/guningtou-1949/assessments.json';

import type {
  AssessmentRecord,
  BattleMetadata,
  ClaimRecord,
  EventRecord,
  ExcerptRecord,
  SourceRecord,
} from '../types/schema';

export const SUPPORTED_BATTLE_IDS = [
  'midway-1942',
  'nomonhan-1939',
  'guningtou-1949',
] as const;

export type BattleId = (typeof SUPPORTED_BATTLE_IDS)[number];

export const DEFAULT_BATTLE_ID: BattleId = 'midway-1942';

export interface BattleTabSummary {
  id: BattleId;
  title: string;
  shortTitle: string;
  year: string;
  sidesCode: string;
  sidesLabel: string;
}

export interface BattleDataset {
  battle: BattleMetadata;
  events: EventRecord[];
  excerpts: ExcerptRecord[];
  claims: ClaimRecord[];
  sources: SourceRecord[];
  assessments: AssessmentRecord[];
  sourceById: Map<string, SourceRecord>;
  eventById: Map<string, EventRecord>;
  excerptById: Map<string, ExcerptRecord>;
  claimById: Map<string, ClaimRecord>;
  assessmentsByGroupId: Map<string, AssessmentRecord[]>;
}

function buildDataset(
  battle: BattleMetadata,
  events: EventRecord[],
  excerpts: ExcerptRecord[],
  claims: ClaimRecord[],
  sources: SourceRecord[],
  assessments: AssessmentRecord[],
): BattleDataset {
  const sortedEvents = [...events].sort((a, b) => a.order - b.order);
  const sourceById = new Map<string, SourceRecord>(sources.map((s) => [s.id, s]));
  const eventById = new Map<string, EventRecord>(sortedEvents.map((e) => [e.id, e]));
  const excerptById = new Map<string, ExcerptRecord>(excerpts.map((ex) => [ex.id, ex]));
  const claimById = new Map<string, ClaimRecord>(claims.map((c) => [c.id, c]));

  const assessmentsByGroupId = new Map<string, AssessmentRecord[]>();
  for (const assessment of assessments) {
    const existing = assessmentsByGroupId.get(assessment.comparison_group_id) ?? [];
    existing.push(assessment);
    assessmentsByGroupId.set(assessment.comparison_group_id, existing);
  }

  return {
    battle,
    events: sortedEvents,
    excerpts,
    claims,
    sources,
    assessments,
    sourceById,
    eventById,
    excerptById,
    claimById,
    assessmentsByGroupId,
  };
}

const datasetCache = new Map<BattleId, BattleDataset>();

export function isSupportedBattleId(battleId: string): battleId is BattleId {
  return (SUPPORTED_BATTLE_IDS as readonly string[]).includes(battleId);
}

export function loadMidwayBattle(): BattleDataset {
  return loadBattleById('midway-1942');
}

export function loadNomonhanBattle(): BattleDataset {
  return loadBattleById('nomonhan-1939');
}

export function loadGuningtouBattle(): BattleDataset {
  return loadBattleById('guningtou-1949');
}

export function loadBattleById(battleId: string): BattleDataset {
  if (!isSupportedBattleId(battleId)) {
    throw new Error(`Unsupported battle_id: ${battleId}`);
  }

  const cached = datasetCache.get(battleId);
  if (cached) return cached;

  let dataset: BattleDataset;
  if (battleId === 'midway-1942') {
    dataset = buildDataset(
      midwayBattleRaw as BattleMetadata,
      midwayEventsRaw as EventRecord[],
      midwayExcerptsRaw as ExcerptRecord[],
      midwayClaimsRaw as ClaimRecord[],
      midwaySourcesRaw as SourceRecord[],
      midwayAssessmentsRaw as AssessmentRecord[],
    );
  } else if (battleId === 'nomonhan-1939') {
    dataset = buildDataset(
      nomonhanBattleRaw as BattleMetadata,
      nomonhanEventsRaw as EventRecord[],
      nomonhanExcerptsRaw as ExcerptRecord[],
      nomonhanClaimsRaw as ClaimRecord[],
      nomonhanSourcesRaw as SourceRecord[],
      nomonhanAssessmentsRaw as AssessmentRecord[],
    );
  } else {
    dataset = buildDataset(
      guningtouBattleRaw as BattleMetadata,
      guningtouEventsRaw as EventRecord[],
      guningtouExcerptsRaw as ExcerptRecord[],
      guningtouClaimsRaw as ClaimRecord[],
      guningtouSourcesRaw as SourceRecord[],
      guningtouAssessmentsRaw as AssessmentRecord[],
    );
  }

  datasetCache.set(battleId, dataset);
  return dataset;
}

export function loadAllBattles(): BattleDataset[] {
  return SUPPORTED_BATTLE_IDS.map((id) => loadBattleById(id));
}

function extractShortTitleAndYear(title: string, id: BattleId): { shortTitle: string; year: string } {
  const match = /^(.+?)[（(](\d{4})[）)]$/.exec(title.trim());
  if (match && match[1] && match[2]) {
    return { shortTitle: match[1].trim(), year: match[2] };
  }
  const idYear = /(\d{4})$/.exec(id)?.[1] ?? '';
  return { shortTitle: title, year: idYear };
}

export function listBattleSummaries(): BattleTabSummary[] {
  return SUPPORTED_BATTLE_IDS.map((id) => {
    const { battle } = loadBattleById(id);
    const { shortTitle, year } = extractShortTitleAndYear(battle.title, id);
    const sideA = battle.sides.side_a;
    const sideB = battle.sides.side_b;
    const sidesCode = `${sideA.code ?? 'SIDE A'} vs ${sideB.code ?? 'SIDE B'}`;
    const sidesLabel = `${sideA.short_name ?? sideA.name} vs ${sideB.short_name ?? sideB.name}`;

    return {
      id,
      title: battle.title,
      shortTitle,
      year,
      sidesCode,
      sidesLabel,
    };
  });
}
