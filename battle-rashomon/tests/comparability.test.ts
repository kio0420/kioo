import { describe, expect, it } from 'vitest';
import {
  INTERNAL_RECORD_CAVEAT,
  checkComparability,
  computeMultiplier,
  deriveCredibilityClues,
  selectPreferredInternalClaim,
} from '../src/domain/comparability';
import type { ClaimRecord, EventRecord, SourceRecord } from '../src/types/schema';

function makeClaim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return {
    id: 'CL-MIDWAY-0001',
    battle_id: 'midway-1942',
    event_id: 'EV-MIDWAY-01',
    topic: 'aircraft_lost',
    subject: 'side_a',
    claimed_by: 'side_b',
    value: { min: 40, max: 40 },
    unit: 'aircraft',
    scope: {
      time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
      qualifier: 'destroyed',
      includes: ['carrier_aircraft'],
      excludes: ['damaged', 'operational_losses'],
      note: '當日確認損失艦載機，不含擊傷與非戰鬥損耗',
    },
    comparison_group_id: 'CG-MIDWAY-US-AIR-DAY1',
    made_on: '1942-06-10',
    doc_type: 'press_release',
    purpose: 'public',
    revision_status: 'initial',
    verifiability: 'low',
    author_stake: 'high',
    source_id: 'SRC-MIDWAY-IJN-001',
    excerpt_id: 'EX-MIDWAY-B-001',
    notes: '',
    ...overrides,
  };
}

function makeInternalClaim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return makeClaim({
    id: 'CL-MIDWAY-0002',
    claimed_by: 'side_a',
    value: { min: 20, max: 20 },
    made_on: '1942-06-28',
    doc_type: 'action_report',
    purpose: 'internal',
    revision_status: 'final',
    verifiability: 'high',
    author_stake: 'medium',
    source_id: 'SRC-MIDWAY-USN-001',
    excerpt_id: 'EX-MIDWAY-A-001',
    ...overrides,
  });
}

function makeSource(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: 'SRC-MIDWAY-USN-001',
    battle_id: 'midway-1942',
    source_tier: 'primary',
    side: 'side_a',
    title: 'CINCPAC Action Report, Battle of Midway',
    author_or_org: 'U.S. Pacific Fleet',
    doc_type: 'action_report',
    purpose: 'internal',
    date_written: '1942-06-28',
    language: 'en',
    url: 'https://www.history.navy.mil/example',
    accessed_on: '2026-12-29',
    citation_location: 'Section IV, p. 12',
    license_or_access: 'Public Domain',
    ...overrides,
  };
}

const sampleEvent: EventRecord = {
  id: 'EV-MIDWAY-01',
  battle_id: 'midway-1942',
  order: 1,
  title: '第一日空襲與反擊',
  time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
  local_time_note: '美方 1942-06-04 (UTC-11) / 日方 1942-06-05 (UTC+9)',
  summary: '雙方航空兵力交戰',
};

describe('comparability & multiplier rules (docs/RULES.md Section 3-6)', () => {
  it('Case 1: rejects mixing destroyed_or_damaged with destroyed', () => {
    const opp = makeClaim({
      topic: 'aircraft_lost_or_damaged',
      value: { min: 50, max: 50 },
      scope: {
        time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
        qualifier: 'destroyed_or_damaged',
        includes: ['carrier_aircraft'],
        excludes: ['operational_losses'],
        note: '擊落擊傷合計',
      },
    });
    const own = makeInternalClaim();

    const comp = checkComparability(opp, own);
    expect(comp.comparable).toBe(false);
    expect(comp.mismatchedFields).toContain('scope.qualifier');
    expect(comp.reasons.some((r) => r.includes('destroyed_or_damaged'))).toBe(true);

    const mult = computeMultiplier(opp, own);
    expect(mult.status).toBe('incomparable');
    expect(mult.display).toBe('不可比較');
    expect(mult.caveat).toBe(INTERNAL_RECORD_CAVEAT);
  });

  it('Case 2: rejects mixing KIA only with KIA + MIA', () => {
    const opp = makeClaim({
      topic: 'personnel_kia',
      unit: 'personnel',
      comparison_group_id: 'CG-MIDWAY-US-KIA',
      scope: {
        time_window_utc: '1942-06-04T00:00Z/1942-06-07T23:59Z',
        qualifier: 'kia',
        includes: [],
        excludes: ['mia', 'wia'],
        note: '僅計算確認陣亡',
      },
    });
    const own = makeInternalClaim({
      topic: 'personnel_kia',
      unit: 'personnel',
      comparison_group_id: 'CG-MIDWAY-US-KIA',
      scope: {
        time_window_utc: '1942-06-04T00:00Z/1942-06-07T23:59Z',
        qualifier: 'kia_and_mia',
        includes: ['mia'],
        excludes: ['wia'],
        note: '含失蹤人員',
      },
    });

    const comp = checkComparability(opp, own);
    expect(comp.comparable).toBe(false);
    expect(comp.mismatchedFields).toContain('scope.qualifier');
    expect(comp.mismatchedFields).toContain('scope.includes');
  });

  it('Case 3: allows cross-timezone date alignment when UTC time_window_utc matches, rejects when UTC differs', () => {
    const opp = makeClaim({
      made_on: '1942-06-05', // JST date
      value: { min: 40, max: 40 },
    });
    const own = makeInternalClaim({
      made_on: '1942-06-04', // Midway local date
      value: { min: 20, max: 20 },
    });

    const mult = computeMultiplier(opp, own);
    expect(mult.comparable).toBe(true);
    expect(mult.status).toBe('exact');
    expect(mult.min).toBe(2);
    expect(mult.display).toBe('2.0x');

    const differentWindow = makeInternalClaim({
      scope: {
        ...own.scope,
        time_window_utc: '1942-06-05T00:00Z/1942-06-05T23:59Z',
      },
    });
    const compDiff = checkComparability(opp, differentWindow);
    expect(compDiff.comparable).toBe(false);
    expect(compDiff.mismatchedFields).toContain('scope.time_window_utc');
  });

  it('Case 4: computes high multiplier for duplicate overclaiming without altering raw records', () => {
    const opp = makeClaim({
      value: { min: 3, max: 3 },
      notes: '多機重複宣稱同一目標，保留原公報數字不擅自去重',
    });
    const own = makeInternalClaim({
      value: { min: 1, max: 1 },
    });

    const mult = computeMultiplier(opp, own);
    expect(mult.status).toBe('exact');
    expect(mult.min).toBe(3);
    expect(mult.display).toBe('3.0x');
    expect(opp.notes).toContain('重複宣稱');
  });

  it('Case 5: retains both initial and revised internal reports and prefers revised/final as denominator', () => {
    const initialInternal = makeInternalClaim({
      id: 'CL-MIDWAY-0010',
      value: { min: 10, max: 10 },
      made_on: '1942-06-05',
      revision_status: 'initial',
    });
    const revisedInternal = makeInternalClaim({
      id: 'CL-MIDWAY-0011',
      value: { min: 15, max: 15 },
      made_on: '1942-06-28',
      revision_status: 'revised',
    });

    const preferred = selectPreferredInternalClaim([initialInternal, revisedInternal]);
    expect(preferred?.id).toBe('CL-MIDWAY-0011');

    const opp = makeClaim({ value: { min: 30, max: 30 } });
    const mult = computeMultiplier(opp, preferred!);
    expect(mult.status).toBe('exact');
    expect(mult.min).toBe(2);
    expect(mult.display).toBe('2.0x');
  });

  it('Case 6: refuses division by zero when denominator is 0 and handles lower-bound 0 range', () => {
    const opp = makeClaim({ value: { min: 5, max: 5 } });
    const zeroInternal = makeInternalClaim({ value: { min: 0, max: 0 } });

    const zeroResult = computeMultiplier(opp, zeroInternal);
    expect(zeroResult.status).toBe('zero_denominator');
    expect(zeroResult.min).toBeNull();
    expect(zeroResult.max).toBeNull();
    expect(zeroResult.display).toBe('無法計算（內部紀錄為 0）');
    expect(zeroResult.caveat).toBe(INTERNAL_RECORD_CAVEAT);

    const zeroLowerRange = makeInternalClaim({ value: { min: 0, max: 2 } });
    const unboundedResult = computeMultiplier(opp, zeroLowerRange);
    expect(unboundedResult.status).toBe('unbounded_upper');
    expect(unboundedResult.min).toBeCloseTo(2.5, 5);
    expect(unboundedResult.max).toBeNull();
    expect(unboundedResult.display).toBe('≥ 2.5x（內部紀錄下界為 0）');
  });

  it('Case 7: allows secondary_quoted sources when scope matches and surfaces tier clue with original ref', () => {
    const quotedSource = makeSource({
      id: 'SRC-MIDWAY-IJN-002',
      source_tier: 'secondary_quoted',
      side: 'side_b',
      title: 'Shattered Sword',
      original_document_ref: '第一航空艦隊戰鬥詳報（1942-06-15）',
      citation_location: 'p. 388',
    });
    const opp = makeClaim({
      source_id: quotedSource.id,
      value: { min: 20, max: 20 },
    });
    const own = makeInternalClaim({ value: { min: 10, max: 10 } });

    const mult = computeMultiplier(opp, own);
    expect(mult.status).toBe('exact');
    expect(mult.display).toBe('2.0x');

    const clues = deriveCredibilityClues(opp, quotedSource, sampleEvent);
    expect(clues).toHaveLength(6);
    const tierClue = clues.find((c) => c.key === 'source_tier');
    expect(tierClue?.label).toBe('二手權威轉引');
    expect(tierClue?.detail).toContain('第一航空艦隊戰鬥詳報');
  });

  it('Case 8: rejects mixing operational_losses inclusion vs exclusion, while ignoring array order', () => {
    const oppWithOps = makeClaim({
      scope: {
        time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
        qualifier: 'destroyed',
        includes: ['carrier_aircraft', 'operational_losses'],
        excludes: ['damaged'],
        note: '含非戰鬥損耗',
      },
    });
    const ownWithoutOps = makeInternalClaim();

    const comp = checkComparability(oppWithOps, ownWithoutOps);
    expect(comp.comparable).toBe(false);
    expect(comp.mismatchedFields).toContain('scope.includes');
    expect(comp.mismatchedFields).toContain('scope.excludes');

    // Same set in different order + duplicate entries should be comparable
    const oppReordered = makeClaim({
      scope: {
        time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
        qualifier: 'destroyed',
        includes: ['carrier_aircraft', 'carrier_aircraft'],
        excludes: ['operational_losses', 'damaged'],
        note: '相同範圍不同順序',
      },
    });
    expect(checkComparability(oppReordered, ownWithoutOps).comparable).toBe(true);
  });

  it('Case 9: computes interval multiplier [min_a / max_b, max_a / min_b] for range vs range', () => {
    const opp = makeClaim({ value: { min: 30, max: 40 } });
    const own = makeInternalClaim({ value: { min: 15, max: 18 } });

    const mult = computeMultiplier(opp, own);
    expect(mult.status).toBe('range');
    expect(mult.min).toBeCloseTo(30 / 18, 5);
    expect(mult.max).toBeCloseTo(40 / 15, 5);
    expect(mult.display).toBe('1.7x – 2.7x');
  });

  it('Case 10: labels multiplier < 1 as underreported and handles numerator = 0', () => {
    const opp = makeClaim({
      topic: 'ship_sunk',
      unit: 'ships',
      comparison_group_id: 'CG-MIDWAY-US-SHIP-SUNK',
      value: { min: 2, max: 2 },
    });
    const own = makeInternalClaim({
      topic: 'ship_sunk',
      unit: 'ships',
      comparison_group_id: 'CG-MIDWAY-US-SHIP-SUNK',
      value: { min: 4, max: 4 },
    });

    const mult = computeMultiplier(opp, own);
    expect(mult.status).toBe('underreported');
    expect(mult.min).toBe(0.5);
    expect(mult.display).toBe('低報／未察覺（0.5x）');

    const zeroOpp = makeClaim({
      topic: 'ship_sunk',
      unit: 'ships',
      comparison_group_id: 'CG-MIDWAY-US-SHIP-SUNK',
      value: { min: 0, max: 0 },
    });
    const zeroNumResult = computeMultiplier(zeroOpp, own);
    expect(zeroNumResult.status).toBe('zero_numerator');
    expect(zeroNumResult.min).toBe(0);
    expect(zeroNumResult.max).toBe(0);
    expect(zeroNumResult.display).toBe('0.0x（未宣稱／未察覺）');
  });

  it('Case 11: excludes unmatched / null-group / null-value qualitative claims from multiplier', () => {
    const ungrouped = makeClaim({ comparison_group_id: null });
    const own = makeInternalClaim({ comparison_group_id: null });
    expect(checkComparability(ungrouped, own).comparable).toBe(false);
    expect(checkComparability(ungrouped, own).mismatchedFields).toContain('comparison_group_id');

    const qualitative = makeClaim({ value: { min: null, max: null } });
    const validOwn = makeInternalClaim();
    const res = computeMultiplier(qualitative, validOwn);
    expect(res.status).toBe('incomparable');
    expect(res.reasons.some((r) => r.includes('數值'))).toBe(true);
  });

  it('Case 12: enforces purpose === "internal" for denominator when public communiqué contradicts internal record', () => {
    const opp = makeClaim({
      topic: 'carrier_sunk',
      subject: 'side_b',
      claimed_by: 'side_a',
      unit: 'carriers',
      comparison_group_id: 'CG-MIDWAY-IJN-CV-SUNK',
      value: { min: 4, max: 4 },
    });
    const ownPublic = makeClaim({
      id: 'CL-MIDWAY-0020',
      topic: 'carrier_sunk',
      subject: 'side_b',
      claimed_by: 'side_b',
      unit: 'carriers',
      comparison_group_id: 'CG-MIDWAY-IJN-CV-SUNK',
      value: { min: 1, max: 1 },
      purpose: 'public',
      revision_status: 'final',
    });
    const ownInternal = makeClaim({
      id: 'CL-MIDWAY-0021',
      topic: 'carrier_sunk',
      subject: 'side_b',
      claimed_by: 'side_b',
      unit: 'carriers',
      comparison_group_id: 'CG-MIDWAY-IJN-CV-SUNK',
      value: { min: 4, max: 4 },
      purpose: 'internal',
      revision_status: 'final',
    });

    // Public communiqué cannot be used as denominator
    const badMult = computeMultiplier(opp, ownPublic);
    expect(badMult.status).toBe('incomparable');
    expect(badMult.reasons.some((r) => r.includes('purpose === "internal"'))).toBe(true);

    // Preferred internal selector skips public communiqué and picks internal record
    const preferred = selectPreferredInternalClaim([ownPublic, ownInternal]);
    expect(preferred?.id).toBe('CL-MIDWAY-0021');

    const goodMult = computeMultiplier(opp, preferred!);
    expect(goodMult.status).toBe('exact');
    expect(goodMult.min).toBe(1);
    expect(goodMult.display).toBe('1.0x');
  });

  it('derives all 6 non-scored credibility clues with accurate time distance buckets', () => {
    const src = makeSource();

    const sameDayClaim = makeInternalClaim({ made_on: '1942-06-04' });
    const sameDayClues = deriveCredibilityClues(sameDayClaim, src, sampleEvent);
    expect(sameDayClues).toHaveLength(6);
    expect(sameDayClues.find((c) => c.key === 'stance')?.label).toBe('說自己的損失');
    expect(sameDayClues.find((c) => c.key === 'purpose')?.label).toBe('內部文件');
    expect(sameDayClues.find((c) => c.key === 'time_distance')?.label).toBe('當日／戰役中');
    expect(sameDayClues.find((c) => c.key === 'source_tier')?.label).toBe('一級檔案');

    const within30Claim = makeInternalClaim({ made_on: '1942-06-28' });
    const within30Clues = deriveCredibilityClues(within30Claim, src, sampleEvent);
    expect(within30Clues.find((c) => c.key === 'time_distance')?.label).toBe('戰後 30 日內');

    const laterClaim = makeInternalClaim({ made_on: '1942-09-01' });
    const laterClues = deriveCredibilityClues(laterClaim, src, sampleEvent);
    expect(laterClues.find((c) => c.key === 'time_distance')?.label).toBe('事後整理');
  });
});
