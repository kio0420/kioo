import type { ClaimRecord, EventRecord, RevisionStatus, SourceRecord } from '../types/schema';

export const INTERNAL_RECORD_CAVEAT = '內部紀錄也不等於絕對真相';

export type ComparabilityMismatchField =
  | 'battle_id'
  | 'subject'
  | 'unit'
  | 'comparison_group_id'
  | 'scope.qualifier'
  | 'scope.time_window_utc'
  | 'scope.includes'
  | 'scope.excludes'
  | 'value';

export interface ComparabilityResult {
  comparable: boolean;
  reasons: string[];
  mismatchedFields: ComparabilityMismatchField[];
}

export type MultiplierStatus =
  | 'incomparable'
  | 'zero_denominator'
  | 'unbounded_upper'
  | 'zero_numerator'
  | 'exact'
  | 'range'
  | 'underreported';

export interface MultiplierResult {
  status: MultiplierStatus;
  comparable: boolean;
  min: number | null;
  max: number | null;
  display: string;
  reasons: string[];
  caveat: string;
}

export type CredibilityClueKey =
  | 'stance'
  | 'purpose'
  | 'time_distance'
  | 'source_tier'
  | 'verifiability'
  | 'author_stake_and_revision';

export interface CredibilityClue {
  key: CredibilityClueKey;
  category: string;
  label: string;
  detail: string;
}

function normalizeStringSet(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function areSetsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, idx) => item === b[idx]);
}

function isValidNonNegativeNumber(v: number | null): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function formatRatio(value: number): string {
  return `${value.toFixed(1)}x`;
}

/**
 * Check whether two claims satisfy all 8 comparability conditions in docs/RULES.md Section 3.2.
 */
export function checkComparability(
  claimA: ClaimRecord,
  claimB: ClaimRecord,
): ComparabilityResult {
  const reasons: string[] = [];
  const mismatchedFields: ComparabilityMismatchField[] = [];

  // 1. battle_id
  if (claimA.battle_id !== claimB.battle_id) {
    mismatchedFields.push('battle_id');
    reasons.push(`戰役不同：${claimA.battle_id} vs ${claimB.battle_id}`);
  }

  // 2. subject
  if (claimA.subject !== claimB.subject) {
    mismatchedFields.push('subject');
    reasons.push(`描述對象不同：${claimA.subject} vs ${claimB.subject}`);
  }

  // 3. unit
  if (claimA.unit !== claimB.unit) {
    mismatchedFields.push('unit');
    reasons.push(`單位不同：${claimA.unit} vs ${claimB.unit}`);
  }

  // 4. comparison_group_id
  if (
    claimA.comparison_group_id === null ||
    claimB.comparison_group_id === null ||
    claimA.comparison_group_id !== claimB.comparison_group_id
  ) {
    mismatchedFields.push('comparison_group_id');
    reasons.push(
      `可比群組不同或未分組：${claimA.comparison_group_id ?? 'null'} vs ${claimB.comparison_group_id ?? 'null'}`,
    );
  }

  // 5. scope.qualifier
  if (claimA.scope.qualifier !== claimB.scope.qualifier) {
    mismatchedFields.push('scope.qualifier');
    reasons.push(`口徑不同：${claimA.scope.qualifier} vs ${claimB.scope.qualifier}`);
  }

  // 6. scope.time_window_utc
  if (claimA.scope.time_window_utc !== claimB.scope.time_window_utc) {
    mismatchedFields.push('scope.time_window_utc');
    reasons.push(
      `時間窗不同：${claimA.scope.time_window_utc} vs ${claimB.scope.time_window_utc}`,
    );
  }

  // 7. scope.includes & scope.excludes (sorted deduplicated sets)
  const includesA = normalizeStringSet(claimA.scope.includes);
  const includesB = normalizeStringSet(claimB.scope.includes);
  if (!areSetsEqual(includesA, includesB)) {
    mismatchedFields.push('scope.includes');
    reasons.push(
      `包含範圍（includes）不同：[${includesA.join(', ')}] vs [${includesB.join(', ')}]`,
    );
  }

  const excludesA = normalizeStringSet(claimA.scope.excludes);
  const excludesB = normalizeStringSet(claimB.scope.excludes);
  if (!areSetsEqual(excludesA, excludesB)) {
    mismatchedFields.push('scope.excludes');
    reasons.push(
      `排除範圍（excludes）不同：[${excludesA.join(', ')}] vs [${excludesB.join(', ')}]`,
    );
  }

  // 8. non-negative numeric value.min and value.max on both sides
  const aValid =
    isValidNonNegativeNumber(claimA.value.min) &&
    isValidNonNegativeNumber(claimA.value.max) &&
    claimA.value.min <= claimA.value.max;
  const bValid =
    isValidNonNegativeNumber(claimB.value.min) &&
    isValidNonNegativeNumber(claimB.value.max) &&
    claimB.value.min <= claimB.value.max;

  if (!aValid || !bValid) {
    mismatchedFields.push('value');
    reasons.push('數值缺漏或無效（須為非負數字且 min <= max）');
  }

  return {
    comparable: reasons.length === 0,
    reasons,
    mismatchedFields,
  };
}

/**
 * Compute inflation/discrepancy multiplier according to docs/RULES.md Section 4:
 *   multiplier = opponentClaim (claimed_by !== subject) / internalClaim (claimed_by === subject && purpose === 'internal')
 */
export function computeMultiplier(
  opponentClaim: ClaimRecord,
  internalClaim: ClaimRecord,
): MultiplierResult {
  const roleErrors: string[] = [];

  if (opponentClaim.claimed_by === opponentClaim.subject) {
    roleErrors.push('分子須為對方宣稱（claimed_by !== subject）');
  }
  if (internalClaim.claimed_by !== internalClaim.subject) {
    roleErrors.push('分母須為當事方自身紀錄（claimed_by === subject）');
  }
  if (internalClaim.purpose !== 'internal') {
    roleErrors.push('分母須為內部紀錄（purpose === "internal"），不得以公開公報作分母');
  }

  const comp = checkComparability(opponentClaim, internalClaim);
  const allReasons = [...roleErrors, ...comp.reasons];

  if (allReasons.length > 0) {
    return {
      status: 'incomparable',
      comparable: false,
      min: null,
      max: null,
      display: '不可比較',
      reasons: allReasons,
      caveat: INTERNAL_RECORD_CAVEAT,
    };
  }

  const nMin = opponentClaim.value.min as number;
  const nMax = opponentClaim.value.max as number;
  const dMin = internalClaim.value.min as number;
  const dMax = internalClaim.value.max as number;

  // Denominator is identically 0
  if (dMin === 0 && dMax === 0) {
    return {
      status: 'zero_denominator',
      comparable: true,
      min: null,
      max: null,
      display: '無法計算（內部紀錄為 0）',
      reasons: [],
      caveat: INTERNAL_RECORD_CAVEAT,
    };
  }

  // Denominator lower bound is 0, upper bound > 0
  if (dMin === 0 && dMax > 0) {
    const lower = nMin / dMax;
    return {
      status: 'unbounded_upper',
      comparable: true,
      min: lower,
      max: null,
      display: `≥ ${formatRatio(lower)}（內部紀錄下界為 0）`,
      reasons: [],
      caveat: INTERNAL_RECORD_CAVEAT,
    };
  }

  // Numerator is 0 and denominator > 0
  if (nMin === 0 && nMax === 0) {
    return {
      status: 'zero_numerator',
      comparable: true,
      min: 0,
      max: 0,
      display: '0.0x（未宣稱／未察覺）',
      reasons: [],
      caveat: INTERNAL_RECORD_CAVEAT,
    };
  }

  // Exact vs Exact
  if (nMin === nMax && dMin === dMax) {
    const ratio = nMin / dMin;
    if (ratio < 1) {
      return {
        status: 'underreported',
        comparable: true,
        min: ratio,
        max: ratio,
        display: `低報／未察覺（${formatRatio(ratio)}）`,
        reasons: [],
        caveat: INTERNAL_RECORD_CAVEAT,
      };
    }
    return {
      status: 'exact',
      comparable: true,
      min: ratio,
      max: ratio,
      display: formatRatio(ratio),
      reasons: [],
      caveat: INTERNAL_RECORD_CAVEAT,
    };
  }

  // Range vs Range (or Exact vs Range): [N_min / D_max, N_max / D_min]
  const minRatio = nMin / dMax;
  const maxRatio = nMax / dMin;
  const rangeText = `${formatRatio(minRatio)} – ${formatRatio(maxRatio)}`;

  if (maxRatio < 1) {
    return {
      status: 'underreported',
      comparable: true,
      min: minRatio,
      max: maxRatio,
      display: `低報／未察覺（${rangeText}）`,
      reasons: [],
      caveat: INTERNAL_RECORD_CAVEAT,
    };
  }

  return {
    status: 'range',
    comparable: true,
    min: minRatio,
    max: maxRatio,
    display: rangeText,
    reasons: [],
    caveat: INTERNAL_RECORD_CAVEAT,
  };
}

const REVISION_RANK: Record<RevisionStatus, number> = {
  initial: 1,
  revised: 2,
  final: 3,
};

/**
 * Select the default internal denominator claim from a comparison group:
 * prefers purpose === 'internal', claimed_by === subject, and highest revision_status (final > revised > initial).
 */
export function selectPreferredInternalClaim(claims: ClaimRecord[]): ClaimRecord | null {
  const internalOwnClaims = claims.filter(
    (c) => c.claimed_by === c.subject && c.purpose === 'internal',
  );
  if (internalOwnClaims.length === 0) return null;

  return [...internalOwnClaims].sort((a, b) => {
    const rankDiff = REVISION_RANK[b.revision_status] - REVISION_RANK[a.revision_status];
    if (rankDiff !== 0) return rankDiff;
    return b.made_on.localeCompare(a.made_on);
  })[0] ?? null;
}

function parseDateToUtcDayMs(dateStr: string): number | null {
  const fullDateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (fullDateMatch) {
    const year = Number(fullDateMatch[1]);
    const month = Number(fullDateMatch[2]);
    const day = Number(fullDateMatch[3]);
    return Date.UTC(year, month - 1, day);
  }
  const yearMonthMatch = /^(\d{4})-(\d{2})$/.exec(dateStr.trim());
  if (yearMonthMatch) {
    return Date.UTC(Number(yearMonthMatch[1]), Number(yearMonthMatch[2]) - 1, 1);
  }
  const yearMatch = /^(\d{4})$/.exec(dateStr.trim());
  if (yearMatch) {
    return Date.UTC(Number(yearMatch[1]), 0, 1);
  }
  return null;
}

function extractIntervalEndDateMs(timeWindowUtc: string): number | null {
  const parts = timeWindowUtc.split('/');
  const endPart = parts[parts.length - 1] ?? timeWindowUtc;
  return parseDateToUtcDayMs(endPart);
}

function deriveTimeDistanceLabel(
  madeOn: string,
  timeWindowUtc: string,
): { label: string; detail: string } {
  const madeMs = parseDateToUtcDayMs(madeOn);
  const eventEndMs = extractIntervalEndDateMs(timeWindowUtc);

  if (madeMs === null || eventEndMs === null) {
    return {
      label: '事後整理',
      detail: `成文日期 ${madeOn}，事件時間窗 ${timeWindowUtc}`,
    };
  }

  const diffDays = Math.floor((madeMs - eventEndMs) / (24 * 60 * 60 * 1000));

  if (diffDays <= 0) {
    return {
      label: '當日／戰役中',
      detail: `成文於 ${madeOn}（戰役時間窗內或當日）`,
    };
  }
  if (diffDays <= 30) {
    return {
      label: '戰後 30 日內',
      detail: `成文於 ${madeOn}（距事件結束約 ${diffDays} 日）`,
    };
  }
  return {
    label: '事後整理',
    detail: `成文於 ${madeOn}（距事件結束超過 30 日，約 ${diffDays} 日）`,
  };
}

/**
 * Derive the 6 non-scored credibility clue tags defined in docs/RULES.md Section 5.
 */
export function deriveCredibilityClues(
  claim: ClaimRecord,
  source: SourceRecord,
  event?: EventRecord | null,
): CredibilityClue[] {
  // 1. Stance
  const isOwnLoss = claim.subject === claim.claimed_by;
  const stanceClue: CredibilityClue = {
    key: 'stance',
    category: '立場方向',
    label: isOwnLoss ? '說自己的損失' : '說對方的損失',
    detail: isOwnLoss
      ? '當事方記錄自身狀況，通常較有機會清點名冊或殘骸'
      : '對敵方戰果的估計，受戰場混亂與重複回報影響較大',
  };

  // 2. Purpose
  const purposeClue: CredibilityClue = {
    key: 'purpose',
    category: '文件目的',
    label: claim.purpose === 'internal' ? '內部文件' : '公開宣傳／公報',
    detail:
      claim.purpose === 'internal'
        ? `文件類型：${claim.doc_type}（供內部作戰或檢討使用）`
        : `文件類型：${claim.doc_type}（對外發布，須考量士氣與宣傳因素）`,
  };

  // 3. Time distance
  const timeWindow = event?.time_window_utc ?? claim.scope.time_window_utc;
  const timeDistance = deriveTimeDistanceLabel(claim.made_on, timeWindow);
  const timeDistanceClue: CredibilityClue = {
    key: 'time_distance',
    category: '時間距離',
    label: timeDistance.label,
    detail: timeDistance.detail,
  };

  // 4. Source tier
  let tierLabel: string;
  let tierDetail: string;
  if (source.source_tier === 'primary') {
    tierLabel = '一級檔案';
    tierDetail = `${source.title}（${source.citation_location}）`;
  } else if (source.source_tier === 'secondary_quoted') {
    tierLabel = '二手權威轉引';
    tierDetail = source.original_document_ref
      ? `轉引自 ${source.title}（${source.citation_location}）；原件：${source.original_document_ref}`
      : `轉引自 ${source.title}（${source.citation_location}）`;
  } else {
    tierLabel = '後來研究';
    tierDetail = `${source.title}（${source.citation_location}）`;
  }
  const sourceTierClue: CredibilityClue = {
    key: 'source_tier',
    category: '來源層級',
    label: tierLabel,
    detail: tierDetail,
  };

  // 5. Verifiability
  const verifiabilityMap = {
    high: {
      label: '高可核對性',
      detail: '有艦名／機號／名冊等可逐項核對之紀錄',
    },
    medium: {
      label: '中可核對性',
      detail: '有部隊建制層級之統計紀錄',
    },
    low: {
      label: '低可核對性',
      detail: '主要為目視估算，缺乏殘骸或名冊佐證',
    },
  } as const;
  const verInfo = verifiabilityMap[claim.verifiability];
  const verifiabilityClue: CredibilityClue = {
    key: 'verifiability',
    category: '可核對性',
    label: verInfo.label,
    detail: verInfo.detail,
  };

  // 6. Author stake & revision status
  const stakeMap = {
    high: '高利害（涉升遷／究責）',
    medium: '中利害',
    low: '低利害',
  } as const;
  const revisionMap = {
    initial: '初報',
    revised: '修訂版',
    final: '定稿',
  } as const;
  const stakeRevisionClue: CredibilityClue = {
    key: 'author_stake_and_revision',
    category: '作者利害與修訂',
    label: `${stakeMap[claim.author_stake]}・${revisionMap[claim.revision_status]}`,
    detail: `利害程度：${claim.author_stake}；修訂狀態：${claim.revision_status}`,
  };

  return [
    stanceClue,
    purposeClue,
    timeDistanceClue,
    sourceTierClue,
    verifiabilityClue,
    stakeRevisionClue,
  ];
}
