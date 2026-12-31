import {
  INTERNAL_RECORD_CAVEAT,
  checkComparability,
  computeMultiplier,
  deriveCredibilityClues,
  selectPreferredInternalClaim,
  type ComparabilityResult,
  type CredibilityClue,
  type MultiplierResult,
} from '../domain/comparability';
import type { BattleDataset } from '../data/loadBattle';
import type {
  AssessmentRecord,
  BattleMetadata,
  ClaimPurpose,
  ClaimRecord,
  ClaimScope,
  EventRecord,
  ExcerptRecord,
  NeutralTopic,
  NullableValueRange,
  ScholarlyConsensus,
  ScopeQualifier,
  Side,
  SourceRecord,
  SourceTier,
} from '../types/schema';

export const SINGLE_BATTLE_SCOPE_CAVEAT =
  '僅限單一戰役內對照，不做跨戰役國家排名或統計';

export interface AlignedEventRow {
  event: EventRecord;
  sideAExcerpts: ExcerptRecord[];
  sideBExcerpts: ExcerptRecord[];
  hasSideA: boolean;
  hasSideB: boolean;
  hasConnection: boolean;
  sideAClaims: ClaimRecord[];
  sideBClaims: ClaimRecord[];
  claims: ClaimRecord[];
  assessments: AssessmentRecord[];
}

export interface OrphanExcerptsGroup {
  sideA: ExcerptRecord[];
  sideB: ExcerptRecord[];
}

export interface BattleReadingModel {
  battle: BattleMetadata;
  rows: AlignedEventRow[];
  orphans: OrphanExcerptsGroup;
  unassignedClaims: ClaimRecord[];
}

export type ComparisonRelation =
  | 'opponent_vs_internal'
  | 'internal_vs_public_own'
  | 'same_side_revision'
  | 'same_group_peer';

export interface ClaimComparisonEntry {
  peerClaim: ClaimRecord;
  peerSource: SourceRecord | null;
  relation: ComparisonRelation;
  relationLabel: string;
  isPreferredDenominator: boolean;
  comparability: ComparabilityResult;
  multiplier: MultiplierResult | null;
}

export interface ResolvedAssessment {
  assessment: AssessmentRecord;
  sources: SourceRecord[];
}

export interface ClaimInspectionSummary {
  claim: ClaimRecord;
  source: SourceRecord;
  event: EventRecord | null;
  excerpt: ExcerptRecord | null;
  clues: CredibilityClue[];
  groupClaims: ClaimRecord[];
  preferredInternalDenominator: ClaimRecord | null;
  comparisons: ClaimComparisonEntry[];
  assessments: ResolvedAssessment[];
  caveat: string;
}

const UNIT_LABELS: Record<string, string> = {
  ships: '艘艦船',
  vessels: '艘船隻',
  carriers: '艘航母',
  battleships: '艘戰艦',
  aircraft: '架戰機',
  personnel: '人',
  tanks: '輛戰車',
  artillery: '門火砲',
};

const TOPIC_LABELS: Record<NeutralTopic, string> = {
  aircraft_lost: '戰機損失',
  aircraft_damaged: '戰機受損',
  aircraft_lost_or_damaged: '戰機損失或受損',
  ship_sunk: '艦艇沉沒',
  ship_damaged: '艦艇受損',
  ship_sunk_or_damaged: '艦艇沉沒或受損',
  carrier_sunk: '航空母艦沉沒',
  carrier_damaged: '航空母艦受損',
  personnel_kia: '人員陣亡',
  personnel_mia: '人員失蹤',
  personnel_wia: '人員負傷',
  personnel_pow: '人員被俘',
  personnel_casualties_total: '人員總傷亡',
  force_deployed_ships: '投入艦艇兵力',
  force_deployed_aircraft: '投入航空兵力',
  force_deployed_personnel: '投入人員兵力',
  tanks_destroyed: '戰車摧毀',
  artillery_destroyed: '火砲摧毀',
};

const QUALIFIER_LABELS: Record<ScopeQualifier, string> = {
  destroyed: '確認摧毀／擊落（destroyed）',
  damaged: '受損（damaged）',
  destroyed_or_damaged: '摧毀或受損合計（destroyed_or_damaged）',
  kia: '確認陣亡（kia）',
  kia_and_mia: '陣亡與失蹤合計（kia_and_mia）',
  total_casualties: '總傷亡（total_casualties）',
  pow: '被俘（pow）',
  deployed: '投入兵力（deployed）',
  sunk: '確認沉沒（sunk）',
  sunk_or_damaged: '沉沒或受損合計（sunk_or_damaged）',
};

export function formatValueRange(value: NullableValueRange): string {
  if (value.min === null || value.max === null) {
    return '查無資料';
  }
  const minText = value.min.toLocaleString('en-US');
  const maxText = value.max.toLocaleString('en-US');
  return value.min === value.max ? minText : `${minText}–${maxText}`;
}

export function formatUnitLabel(unit: string): string {
  return UNIT_LABELS[unit] ?? unit;
}

export function formatTopicLabel(topic: NeutralTopic): string {
  return TOPIC_LABELS[topic] ?? topic;
}

export function formatQualifierLabel(qualifier: ScopeQualifier): string {
  return QUALIFIER_LABELS[qualifier] ?? qualifier;
}

export function formatClaimStance(claim: ClaimRecord): string {
  const isOwn = claim.subject === claim.claimed_by;
  if (claim.topic.startsWith('force_deployed_')) {
    return isOwn ? '自報兵力' : '估計敵軍兵力';
  }
  return isOwn ? '自報損失' : '宣稱敵損';
}

export function formatPurposeLabel(purpose: ClaimPurpose): string {
  return purpose === 'internal' ? '內部文件' : '公開公報';
}

export function formatSourceTierLabel(tier: SourceTier): string {
  if (tier === 'primary') return '一級檔案';
  if (tier === 'secondary_quoted') return '二手轉引';
  return '後來研究';
}

export function formatConsensusLabel(consensus: ScholarlyConsensus): string {
  if (consensus === 'strong') return '學界高度共識';
  if (consensus === 'moderate') return '學界中度共識';
  return '學界仍有爭議';
}

export function getSideShortName(battle: BattleMetadata, side: Side): string {
  const info = side === 'side_a' ? battle.sides.side_a : battle.sides.side_b;
  return info.short_name ?? info.name;
}

export function buildBattleReadingModel(dataset: BattleDataset): BattleReadingModel {
  const sortedEvents = [...dataset.events].sort((a, b) => a.order - b.order);

  const rows: AlignedEventRow[] = sortedEvents.map((event) => {
    const sideAExcerpts = dataset.excerpts.filter(
      (ex) => ex.side === 'side_a' && ex.event_ids.includes(event.id),
    );
    const sideBExcerpts = dataset.excerpts.filter(
      (ex) => ex.side === 'side_b' && ex.event_ids.includes(event.id),
    );
    const claims = dataset.claims.filter((c) => c.event_id === event.id);
    const sideAClaims = claims.filter((c) => c.claimed_by === 'side_a');
    const sideBClaims = claims.filter((c) => c.claimed_by === 'side_b');

    const seenAssessmentIds = new Set<string>();
    const assessments: AssessmentRecord[] = [];
    for (const claim of claims) {
      if (!claim.comparison_group_id) continue;
      const groupAssessments = dataset.assessmentsByGroupId.get(claim.comparison_group_id) ?? [];
      for (const assessment of groupAssessments) {
        if (!seenAssessmentIds.has(assessment.id)) {
          seenAssessmentIds.add(assessment.id);
          assessments.push(assessment);
        }
      }
    }

    const hasSideA = sideAExcerpts.length > 0;
    const hasSideB = sideBExcerpts.length > 0;

    return {
      event,
      sideAExcerpts,
      sideBExcerpts,
      hasSideA,
      hasSideB,
      hasConnection: hasSideA && hasSideB,
      sideAClaims,
      sideBClaims,
      claims,
      assessments,
    };
  });

  const orphans: OrphanExcerptsGroup = {
    sideA: dataset.excerpts.filter((ex) => ex.event_ids.length === 0 && ex.side === 'side_a'),
    sideB: dataset.excerpts.filter((ex) => ex.event_ids.length === 0 && ex.side === 'side_b'),
  };

  const unassignedClaims = dataset.claims.filter((c) => c.event_id === null);

  return {
    battle: dataset.battle,
    rows,
    orphans,
    unassignedClaims,
  };
}

const RELATION_ORDER: Record<ComparisonRelation, number> = {
  opponent_vs_internal: 1,
  internal_vs_public_own: 2,
  same_side_revision: 3,
  same_group_peer: 4,
};

export function buildClaimInspection(
  dataset: BattleDataset,
  claimId: string,
): ClaimInspectionSummary | null {
  const claim = dataset.claimById.get(claimId);
  if (!claim) return null;

  const source = dataset.sourceById.get(claim.source_id);
  if (!source) return null;

  const event = claim.event_id ? (dataset.eventById.get(claim.event_id) ?? null) : null;
  const excerpt = claim.excerpt_id ? (dataset.excerptById.get(claim.excerpt_id) ?? null) : null;
  const clues = deriveCredibilityClues(claim, source, event);

  const allGroupClaims = claim.comparison_group_id
    ? dataset.claims.filter((c) => c.comparison_group_id === claim.comparison_group_id)
    : [];
  const groupClaims = allGroupClaims.filter((c) => c.id !== claim.id);
  const preferredInternalDenominator = selectPreferredInternalClaim(allGroupClaims);

  const comparisons: ClaimComparisonEntry[] = groupClaims
    .map((peerClaim): ClaimComparisonEntry => {
      const peerSource = dataset.sourceById.get(peerClaim.source_id) ?? null;
      const comparability = checkComparability(claim, peerClaim);

      const claimIsOwn = claim.claimed_by === claim.subject;
      const peerIsOwn = peerClaim.claimed_by === peerClaim.subject;
      const claimIsInternalOwn = claimIsOwn && claim.purpose === 'internal';
      const peerIsInternalOwn = peerIsOwn && peerClaim.purpose === 'internal';

      let relation: ComparisonRelation;
      let relationLabel: string;
      let multiplier: MultiplierResult | null = null;
      let isPreferredDenominator = false;

      if (!claimIsOwn && peerIsInternalOwn) {
        relation = 'opponent_vs_internal';
        isPreferredDenominator = preferredInternalDenominator?.id === peerClaim.id;
        relationLabel = isPreferredDenominator
          ? '對照當事方內部紀錄（預設分母）'
          : '對照當事方內部紀錄';
        multiplier = computeMultiplier(claim, peerClaim);
      } else if (claimIsInternalOwn && !peerIsOwn) {
        relation = 'opponent_vs_internal';
        isPreferredDenominator = preferredInternalDenominator?.id === claim.id;
        relationLabel = '對照敵方宣稱（以本筆內部紀錄為分母）';
        multiplier = computeMultiplier(peerClaim, claim);
      } else if (claimIsOwn && peerIsOwn && claim.purpose !== peerClaim.purpose) {
        relation = 'internal_vs_public_own';
        relationLabel = '同方內外落差（內部紀錄 vs 公開公報）';
      } else if (claim.claimed_by === peerClaim.claimed_by) {
        relation = 'same_side_revision';
        relationLabel = '同方不同時點／修訂紀錄';
      } else {
        relation = 'same_group_peer';
        relationLabel = '同群組公開公報（依規則不作分母）';
        multiplier = !claimIsOwn
          ? computeMultiplier(claim, peerClaim)
          : computeMultiplier(peerClaim, claim);
      }

      return {
        peerClaim,
        peerSource,
        relation,
        relationLabel,
        isPreferredDenominator,
        comparability,
        multiplier,
      };
    })
    .sort((a, b) => {
      const orderDiff = RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation];
      if (orderDiff !== 0) return orderDiff;
      if (a.isPreferredDenominator !== b.isPreferredDenominator) {
        return a.isPreferredDenominator ? -1 : 1;
      }
      return a.peerClaim.id.localeCompare(b.peerClaim.id);
    });

  const rawAssessments = claim.comparison_group_id
    ? (dataset.assessmentsByGroupId.get(claim.comparison_group_id) ?? [])
    : [];
  const assessments: ResolvedAssessment[] = rawAssessments.map((assessment) => ({
    assessment,
    sources: assessment.source_ids
      .map((sid) => dataset.sourceById.get(sid))
      .filter((s): s is SourceRecord => Boolean(s)),
  }));

  return {
    claim,
    source,
    event,
    excerpt,
    clues,
    groupClaims,
    preferredInternalDenominator,
    comparisons,
    assessments,
    caveat: INTERNAL_RECORD_CAVEAT,
  };
}

export type DiscrepancyRowStatus =
  | 'computable'
  | 'zero_denominator'
  | 'incomparable'
  | 'single_side_only';

export interface DiscrepancyComparison {
  opponentClaim: ClaimRecord;
  internalClaim: ClaimRecord;
  comparability: ComparabilityResult;
  multiplier: MultiplierResult;
  isComputable: boolean;
}

export interface InternalPublicGapEntry {
  publicClaim: ClaimRecord;
  internalClaim: ClaimRecord;
  comparability: ComparabilityResult;
}

export interface IncomparableScopeVariant {
  claim: ClaimRecord;
  referenceClaim: ClaimRecord;
  comparability: ComparabilityResult;
}

export interface DiscrepancyRow {
  groupId: string;
  battleId: string;
  subject: Side;
  topic: NeutralTopic;
  unit: string;
  event: EventRecord | null;
  scope: ClaimScope;
  status: DiscrepancyRowStatus;
  opponentClaims: ClaimRecord[];
  ownInternalClaims: ClaimRecord[];
  ownPublicClaims: ClaimRecord[];
  preferredInternalClaim: ClaimRecord | null;
  comparisons: DiscrepancyComparison[];
  internalVsPublicGaps: InternalPublicGapEntry[];
  scopeVariants: IncomparableScopeVariant[];
  incomparableReasons: string[];
  hasComputable: boolean;
  hasZeroDenominator: boolean;
  hasIncomparable: boolean;
  assessments: ResolvedAssessment[];
  caveat: string;
}

function resolveEarliestEvent(
  claims: ClaimRecord[],
  eventById: Map<string, EventRecord>,
): EventRecord | null {
  let earliest: EventRecord | null = null;
  for (const claim of claims) {
    if (!claim.event_id) continue;
    const ev = eventById.get(claim.event_id);
    if (!ev) continue;
    if (!earliest || ev.order < earliest.order) {
      earliest = ev;
    }
  }
  return earliest;
}

/**
 * Build single-battle discrepancy rows grouped by comparison_group_id.
 * Strictly operates within a single BattleDataset (never cross-battle).
 */
export function buildDiscrepancyRows(dataset: BattleDataset): DiscrepancyRow[] {
  const groups = new Map<string, ClaimRecord[]>();

  for (const claim of dataset.claims) {
    if (!claim.comparison_group_id) continue;
    const bucket = groups.get(claim.comparison_group_id) ?? [];
    bucket.push(claim);
    groups.set(claim.comparison_group_id, bucket);
  }

  const rows: DiscrepancyRow[] = [];

  for (const [groupId, groupClaims] of groups.entries()) {
    const opponentClaims = groupClaims.filter((c) => c.claimed_by !== c.subject);
    const ownInternalClaims = groupClaims.filter(
      (c) => c.claimed_by === c.subject && c.purpose === 'internal',
    );
    const ownPublicClaims = groupClaims.filter(
      (c) => c.claimed_by === c.subject && c.purpose === 'public',
    );
    const preferredInternalClaim = selectPreferredInternalClaim(groupClaims);

    const comparisons: DiscrepancyComparison[] = [];
    if (opponentClaims.length > 0 && ownInternalClaims.length > 0 && preferredInternalClaim) {
      for (const oppClaim of opponentClaims) {
        const comparableInternals = ownInternalClaims.filter(
          (ic) => checkComparability(oppClaim, ic).comparable,
        );
        const targetInternal =
          comparableInternals.length > 0
            ? (selectPreferredInternalClaim(comparableInternals) ?? preferredInternalClaim)
            : preferredInternalClaim;
        const comparability = checkComparability(oppClaim, targetInternal);
        const multiplier = computeMultiplier(oppClaim, targetInternal);
        const isComputable =
          multiplier.comparable &&
          multiplier.status !== 'incomparable' &&
          multiplier.status !== 'zero_denominator';

        comparisons.push({
          opponentClaim: oppClaim,
          internalClaim: targetInternal,
          comparability,
          multiplier,
          isComputable,
        });
      }
    }

    const firstComputable = comparisons.find((c) => c.isComputable) ?? null;
    const referenceClaim =
      firstComputable?.internalClaim ?? preferredInternalClaim ?? groupClaims[0]!;

    const internalVsPublicGaps: InternalPublicGapEntry[] = [];
    if (ownInternalClaims.length > 0 && ownPublicClaims.length > 0 && preferredInternalClaim) {
      for (const pubClaim of ownPublicClaims) {
        const comparableInternals = ownInternalClaims.filter(
          (ic) => checkComparability(pubClaim, ic).comparable,
        );
        const targetInternal =
          comparableInternals.length > 0
            ? (selectPreferredInternalClaim(comparableInternals) ?? preferredInternalClaim)
            : preferredInternalClaim;
        const comparability = checkComparability(pubClaim, targetInternal);
        internalVsPublicGaps.push({
          publicClaim: pubClaim,
          internalClaim: targetInternal,
          comparability,
        });
      }
    }

    const scopeVariants: IncomparableScopeVariant[] = [];
    const ownClaims = [...ownInternalClaims, ...ownPublicClaims];
    for (const ownClaim of ownClaims) {
      if (ownClaim.id === referenceClaim.id) continue;
      const comp = checkComparability(ownClaim, referenceClaim);
      if (!comp.comparable) {
        scopeVariants.push({
          claim: ownClaim,
          referenceClaim,
          comparability: comp,
        });
      }
    }

    const reasonSet = new Set<string>();
    for (const comp of comparisons) {
      if (!comp.comparability.comparable || comp.multiplier.status === 'incomparable') {
        for (const r of comp.multiplier.reasons) {
          reasonSet.add(r);
        }
      }
    }
    for (const variant of scopeVariants) {
      for (const r of variant.comparability.reasons) {
        reasonSet.add(r);
      }
    }
    const incomparableReasons = [...reasonSet];

    const hasComputable = comparisons.some((c) => c.isComputable);
    const hasZeroDenominator = comparisons.some(
      (c) => c.multiplier.status === 'zero_denominator',
    );
    const hasIncomparable =
      comparisons.some((c) => c.multiplier.status === 'incomparable') ||
      scopeVariants.length > 0;

    let status: DiscrepancyRowStatus;
    if (hasComputable) {
      status = 'computable';
    } else if (hasZeroDenominator) {
      status = 'zero_denominator';
    } else if (hasIncomparable) {
      status = 'incomparable';
    } else {
      status = 'single_side_only';
    }

    const rawAssessments = dataset.assessmentsByGroupId.get(groupId) ?? [];
    const assessments: ResolvedAssessment[] = rawAssessments.map((assessment) => ({
      assessment,
      sources: assessment.source_ids
        .map((sid) => dataset.sourceById.get(sid))
        .filter((s): s is SourceRecord => Boolean(s)),
    }));

    const event = resolveEarliestEvent(groupClaims, dataset.eventById);

    rows.push({
      groupId,
      battleId: dataset.battle.id,
      subject: referenceClaim.subject,
      topic: referenceClaim.topic,
      unit: referenceClaim.unit,
      event,
      scope: referenceClaim.scope,
      status,
      opponentClaims,
      ownInternalClaims,
      ownPublicClaims,
      preferredInternalClaim: firstComputable?.internalClaim ?? preferredInternalClaim,
      comparisons,
      internalVsPublicGaps,
      scopeVariants,
      incomparableReasons,
      hasComputable,
      hasZeroDenominator,
      hasIncomparable,
      assessments,
      caveat: INTERNAL_RECORD_CAVEAT,
    });
  }

  return rows.sort((a, b) => {
    const orderA = a.event?.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.event?.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return a.groupId.localeCompare(b.groupId);
  });
}
