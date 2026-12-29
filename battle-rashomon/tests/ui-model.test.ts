import { describe, expect, it } from 'vitest';
import { INTERNAL_RECORD_CAVEAT } from '../src/domain/comparability';
import {
  SUPPORTED_BATTLE_IDS,
  listBattleSummaries,
  loadAllBattles,
  loadBattleById,
  loadGuningtouBattle,
  loadMidwayBattle,
  loadNomonhanBattle,
} from '../src/data/loadBattle';
import {
  SINGLE_BATTLE_SCOPE_CAVEAT,
  buildBattleReadingModel,
  buildClaimInspection,
  buildDiscrepancyRows,
  formatClaimStance,
  formatPurposeLabel,
  formatValueRange,
} from '../src/ui/model';
import { renderApp } from '../src/ui/renderApp';

describe('T06 UI model & archival side-by-side reader', () => {
  const dataset = loadMidwayBattle();
  const model = buildBattleReadingModel(dataset);

  it('loads midway-1942 static JSON dataset with all four layers', () => {
    expect(dataset.battle.id).toBe('midway-1942');
    expect(dataset.events).toHaveLength(9);
    expect(dataset.excerpts).toHaveLength(24);
    expect(dataset.claims).toHaveLength(38);
    expect(dataset.sources).toHaveLength(10);
    expect(dataset.assessments).toHaveLength(10);
  });

  it('aligns EV-MIDWAY-01..09 in chronological order with left/right excerpts', () => {
    expect(model.rows.map((r) => r.event.id)).toEqual([
      'EV-MIDWAY-01',
      'EV-MIDWAY-02',
      'EV-MIDWAY-03',
      'EV-MIDWAY-04',
      'EV-MIDWAY-05',
      'EV-MIDWAY-06',
      'EV-MIDWAY-07',
      'EV-MIDWAY-08',
      'EV-MIDWAY-09',
    ]);

    // EV-MIDWAY-01..06 have excerpts on both sides -> connected
    for (let i = 0; i < 6; i += 1) {
      const row = model.rows[i];
      expect(row?.hasSideA).toBe(true);
      expect(row?.hasSideB).toBe(true);
      expect(row?.hasConnection).toBe(true);
    }
  });

  it('marks single-sided events (EV-MIDWAY-07, 08, 09) as unmatched without connection', () => {
    const ev07 = model.rows.find((r) => r.event.id === 'EV-MIDWAY-07');
    const ev08 = model.rows.find((r) => r.event.id === 'EV-MIDWAY-08');
    const ev09 = model.rows.find((r) => r.event.id === 'EV-MIDWAY-09');

    expect(ev07).toBeDefined();
    expect(ev07?.hasSideA).toBe(true);
    expect(ev07?.hasSideB).toBe(false);
    expect(ev07?.hasConnection).toBe(false);

    expect(ev08).toBeDefined();
    expect(ev08?.hasSideA).toBe(false);
    expect(ev08?.hasSideB).toBe(true);
    expect(ev08?.hasConnection).toBe(false);

    expect(ev09).toBeDefined();
    expect(ev09?.hasSideA).toBe(true);
    expect(ev09?.hasSideB).toBe(false);
    expect(ev09?.hasConnection).toBe(false);
  });

  it('separates orphan excerpts (event_ids: []) from aligned event rows', () => {
    expect(model.orphans.sideA.map((ex) => ex.id)).toEqual(['EX-MIDWAY-A-012']);
    expect(model.orphans.sideB.map((ex) => ex.id)).toEqual(['EX-MIDWAY-B-012']);

    const alignedExcerptIds = new Set(
      model.rows.flatMap((r) => [...r.sideAExcerpts, ...r.sideBExcerpts].map((ex) => ex.id)),
    );
    expect(alignedExcerptIds.has('EX-MIDWAY-A-012')).toBe(false);
    expect(alignedExcerptIds.has('EX-MIDWAY-B-012')).toBe(false);
  });

  it('formats exact values, ranges, null values, stances, and purposes', () => {
    expect(formatValueRange({ min: 45, max: 45 })).toBe('45');
    expect(formatValueRange({ min: 2, max: 3 })).toBe('2–3');
    expect(formatValueRange({ min: 3057, max: 3057 })).toBe('3,057');
    expect(formatValueRange({ min: null, max: null })).toBe('查無資料');

    const ownLoss = dataset.claimById.get('CL-MIDWAY-0025')!;
    const oppLoss = dataset.claimById.get('CL-MIDWAY-0018')!;
    expect(formatClaimStance(ownLoss)).toBe('自報損失');
    expect(formatClaimStance(oppLoss)).toBe('宣稱敵損');
    expect(formatPurposeLabel('internal')).toBe('內部文件');
    expect(formatPurposeLabel('public')).toBe('公開公報');
  });

  it('builds claim inspection with 6 clues, secondary_quoted metadata, multiplier, and assessment', () => {
    const inspection = buildClaimInspection(dataset, 'CL-MIDWAY-0010');
    expect(inspection).not.toBeNull();
    expect(inspection?.clues).toHaveLength(6);
    expect(inspection?.caveat).toBe(INTERNAL_RECORD_CAVEAT);
    expect(inspection?.source.source_tier).toBe('secondary_quoted');
    expect(inspection?.source.original_document_ref).toContain('VMF-221');

    const vsInternal = inspection?.comparisons.find((c) => c.peerClaim.id === 'CL-MIDWAY-0011');
    expect(vsInternal?.comparability.comparable).toBe(true);
    expect(vsInternal?.multiplier?.display).toBe('8.8x');

    expect(inspection?.assessments.map((a) => a.assessment.id)).toEqual(['AS-MIDWAY-003']);
  });

  it('handles zero denominator, incomparable scopes, underreporting, and null values in inspection', () => {
    // Zero denominator: B-17 hits (1 vs 0)
    const b17 = buildClaimInspection(dataset, 'CL-MIDWAY-0007');
    const b17Comp = b17?.comparisons.find((c) => c.peerClaim.id === 'CL-MIDWAY-0008');
    expect(b17Comp?.multiplier?.status).toBe('zero_denominator');
    expect(b17Comp?.multiplier?.display).toBe('無法計算（內部紀錄為 0）');

    // Incomparable scope: sunk_or_damaged vs damaged
    const landHits = buildClaimInspection(dataset, 'CL-MIDWAY-0005');
    const landComp = landHits?.comparisons.find((c) => c.peerClaim.id === 'CL-MIDWAY-0006');
    expect(landComp?.comparability.comparable).toBe(false);
    expect(landComp?.comparability.mismatchedFields).toContain('scope.qualifier');
    expect(landComp?.multiplier?.status).toBe('incomparable');

    // Underreported range: US June 6 communiqué (2-3) vs IJN internal (4) -> 0.5x - 0.8x
    const june6 = buildClaimInspection(dataset, 'CL-MIDWAY-0023');
    const june6Comp = june6?.comparisons.find((c) => c.peerClaim.id === 'CL-MIDWAY-0025');
    expect(june6Comp?.multiplier?.status).toBe('underreported');
    expect(june6Comp?.multiplier?.display).toContain('低報／未察覺');
    expect(june6Comp?.multiplier?.display).toContain('0.5x – 0.8x');

    // Null value claim: CL-MIDWAY-0038
    const nullClaim = buildClaimInspection(dataset, 'CL-MIDWAY-0038');
    const nullComp = nullClaim?.comparisons.find((c) => c.peerClaim.id === 'CL-MIDWAY-0034');
    expect(nullComp?.comparability.comparable).toBe(false);
    expect(nullComp?.comparability.mismatchedFields).toContain('value');
  });

  it('renders bilingual vs zh_only modes, historiography toggle, missing stamps, orphans, and drawer', () => {
    const htmlBilingual = renderApp(model, dataset, {
      displayMode: 'bilingual',
      showAssessments: false,
      activeEventId: 'EV-MIDWAY-01',
      selectedClaimId: null,
    });
    expect(htmlBilingual).toContain('excerpt-original');
    expect(htmlBilingual).toContain('對側無對應紀錄');
    expect(htmlBilingual).toContain('對不上的孤立片段（無對應事件錨點）');
    expect(htmlBilingual).toContain('EX-MIDWAY-A-012');
    expect(htmlBilingual).toContain('EX-MIDWAY-B-012');
    expect(htmlBilingual).not.toContain('inline-assessment__reasoning');

    const htmlZhWithAssessmentsAndDrawer = renderApp(model, dataset, {
      displayMode: 'zh_only',
      showAssessments: true,
      activeEventId: 'EV-MIDWAY-03',
      selectedClaimId: 'CL-MIDWAY-0010',
    });
    expect(htmlZhWithAssessmentsAndDrawer).not.toContain('class="excerpt-original"');
    expect(htmlZhWithAssessmentsAndDrawer).toContain('inline-assessment__reasoning');
    expect(htmlZhWithAssessmentsAndDrawer).toContain('二手轉引');
    expect(htmlZhWithAssessmentsAndDrawer).toContain(INTERNAL_RECORD_CAVEAT);
    expect(htmlZhWithAssessmentsAndDrawer).toContain('8.8x');
  });
});

describe('T08 three-battle switcher & discrepancy/multiplier model', () => {
  it('loads all three battles completely with non-empty data across all four layers', () => {
    const allBattles = loadAllBattles();
    expect(allBattles.map((d) => d.battle.id)).toEqual([...SUPPORTED_BATTLE_IDS]);

    for (const battleId of SUPPORTED_BATTLE_IDS) {
      const ds = loadBattleById(battleId);
      expect(ds.battle.id).toBe(battleId);
      expect(ds.battle.title.length).toBeGreaterThan(0);
      expect(ds.events.length).toBeGreaterThanOrEqual(8);
      expect(ds.excerpts.length).toBeGreaterThan(0);
      expect(ds.claims.length).toBeGreaterThanOrEqual(30);
      expect(ds.sources.length).toBeGreaterThan(0);
      expect(ds.assessments.length).toBeGreaterThan(0);
    }

    const summaries = listBattleSummaries();
    expect(summaries).toHaveLength(3);
    expect(summaries.map((s) => s.id)).toEqual([
      'midway-1942',
      'nomonhan-1939',
      'guningtou-1949',
    ]);
    expect(summaries[0]?.sidesLabel).toBe('美軍 vs 日軍');
    expect(summaries[1]?.sidesLabel).toBe('日軍 vs 蘇軍');
    expect(summaries[2]?.sidesLabel).toBe('國軍 vs 共軍');
  });

  it('builds Midway discrepancy rows with computable multipliers, zero-denominator refusals, incomparable refusals, and internal-vs-public gaps', () => {
    const midway = loadMidwayBattle();
    const rows = buildDiscrepancyRows(midway);
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.every((r) => r.battleId === 'midway-1942')).toBe(true);

    // Computable exact multiplier: 53 / 6 = 8.8x
    const raidIjn = rows.find((r) => r.groupId === 'CG-MIDWAY-RAID-IJN-AC-LOST');
    expect(raidIjn?.status).toBe('computable');
    expect(raidIjn?.comparisons[0]?.multiplier.display).toBe('8.8x');
    expect(raidIjn?.assessments.length).toBeGreaterThan(0);

    // Computable with underreporting & internal-vs-public gap (大本營 1 vs 南雲詳報 4)
    const ijnCv = rows.find((r) => r.groupId === 'CG-MIDWAY-IJN-CV-SUNK');
    expect(ijnCv?.status).toBe('computable');
    expect(ijnCv?.comparisons.some((c) => c.multiplier.status === 'underreported')).toBe(true);
    expect(ijnCv?.internalVsPublicGaps).toHaveLength(1);
    expect(ijnCv?.internalVsPublicGaps[0]?.publicClaim.id).toBe('CL-MIDWAY-0026');
    expect(ijnCv?.internalVsPublicGaps[0]?.internalClaim.id).toBe('CL-MIDWAY-0025');

    // Zero denominator refusal: B-17 hits (1 vs 0) & IJN BB damaged (3 vs 0)
    const b17 = rows.find((r) => r.groupId === 'CG-MIDWAY-B17-HITS');
    expect(b17?.status).toBe('zero_denominator');
    expect(b17?.hasZeroDenominator).toBe(true);
    expect(b17?.comparisons[0]?.isComputable).toBe(false);
    expect(b17?.comparisons[0]?.multiplier.display).toBe('無法計算（內部紀錄為 0）');

    const bbDamaged = rows.find((r) => r.groupId === 'CG-MIDWAY-IJN-BB-DAMAGED');
    expect(bbDamaged?.status).toBe('zero_denominator');

    // Incomparable refusal with explicit checkComparability reasons
    const landHits = rows.find((r) => r.groupId === 'CG-MIDWAY-LANDBASED-HITS');
    expect(landHits?.status).toBe('incomparable');
    expect(landHits?.hasIncomparable).toBe(true);
    expect(landHits?.incomparableReasons.some((r) => r.includes('口徑不同'))).toBe(true);

    const usPersonnel = rows.find((r) => r.groupId === 'CG-MIDWAY-US-PERSONNEL');
    expect(usPersonnel?.status).toBe('incomparable');
    expect(usPersonnel?.incomparableReasons.some((r) => r.includes('口徑不同'))).toBe(true);
  });

  it('builds Nomonhan discrepancy rows with computable multipliers, zero-denominator refusal, and incomparable refusals', () => {
    const nomonhan = loadNomonhanBattle();
    const rows = buildDiscrepancyRows(nomonhan);
    expect(rows.length).toBeGreaterThanOrEqual(12);
    expect(rows.every((r) => r.battleId === 'nomonhan-1939')).toBe(true);

    // Computable exact + internal-vs-public gap
    const airIja = rows.find((r) => r.groupId === 'CG-NOMONHAN-TOTAL-AIR-IJA-LOST');
    expect(airIja?.status).toBe('computable');
    expect(airIja?.comparisons[0]?.multiplier.display).toBe('3.6x');
    expect(airIja?.internalVsPublicGaps).toHaveLength(1);

    // Computable + incomparable scope variant (operational_losses)
    const airUssr = rows.find((r) => r.groupId === 'CG-NOMONHAN-TOTAL-AIR-USSR-LOST');
    expect(airUssr?.status).toBe('computable');
    expect(airUssr?.comparisons[0]?.multiplier.display).toBe('5.8x');
    expect(airUssr?.hasIncomparable).toBe(true);
    expect(airUssr?.incomparableReasons.some((r) => r.includes('包含範圍'))).toBe(true);

    // Zero denominator refusal: June 26 air combat (3 vs 0)
    const june26 = rows.find((r) => r.groupId === 'CG-NOMONHAN-JUNE26-AIR-IJA');
    expect(june26?.status).toBe('zero_denominator');
    expect(june26?.hasZeroDenominator).toBe(true);
    expect(june26?.comparisons[0]?.multiplier.display).toBe('無法計算（內部紀錄為 0）');

    // Incomparable refusal: kia vs kia_and_mia & destroyed vs destroyed_or_damaged
    const kiaVsMia = rows.find((r) => r.groupId === 'CG-NOMONHAN-USSR-KIA-VS-KIAMIA');
    expect(kiaVsMia?.status).toBe('incomparable');
    expect(kiaVsMia?.incomparableReasons.some((r) => r.includes('口徑不同'))).toBe(true);

    const ijaTanks = rows.find((r) => r.groupId === 'CG-NOMONHAN-TOTAL-IJA-TANKS');
    expect(ijaTanks?.status).toBe('incomparable');
    expect(ijaTanks?.incomparableReasons.some((r) => r.includes('口徑不同'))).toBe(true);
  });

  it('builds Guningtou discrepancy rows with computable ranges, underreporting, internal-vs-public gaps, and incomparable refusals', () => {
    const guningtou = loadGuningtouBattle();
    const rows = buildDiscrepancyRows(guningtou);
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.every((r) => r.battleId === 'guningtou-1949')).toBe(true);

    // Computable underreporting + internal-vs-public gap
    const garrison = rows.find((r) => r.groupId === 'CG-GUNINGTOU-ROC-GARRISON');
    expect(garrison?.status).toBe('computable');
    expect(garrison?.comparisons[0]?.multiplier.status).toBe('underreported');
    expect(garrison?.internalVsPublicGaps).toHaveLength(1);

    // Computable POW pairs + incomparable shipped-to-Taiwan POW claim (CL-GUNINGTOU-0023)
    const plaPow = rows.find((r) => r.groupId === 'CG-GUNINGTOU-PLA-POW');
    expect(plaPow?.status).toBe('computable');
    expect(plaPow?.hasIncomparable).toBe(true);
    expect(plaPow?.incomparableReasons.some((r) => r.includes('時間窗不同'))).toBe(true);

    // Computable ROC total casualties + incomparable KIA/MIA variant (CL-GUNINGTOU-0031)
    const rocCas = rows.find((r) => r.groupId === 'CG-GUNINGTOU-ROC-CASUALTIES');
    expect(rocCas?.status).toBe('computable');
    expect(rocCas?.hasIncomparable).toBe(true);
    expect(rocCas?.incomparableReasons.some((r) => r.includes('口徑不同'))).toBe(true);

    // Zero denominator check: synthetic zero-denominator in Guningtou schema is strictly refused
    const guningtouWithZero = {
      ...guningtou,
      claims: guningtou.claims.map((c) =>
        c.id === 'CL-GUNINGTOU-0012' ? { ...c, value: { min: 0, max: 0 } } : c,
      ),
    };
    const zeroRows = buildDiscrepancyRows(guningtouWithZero);
    const boatsZero = zeroRows.find((r) => r.groupId === 'CG-GUNINGTOU-PLA-BOATS');
    expect(boatsZero?.status).toBe('zero_denominator');
    expect(boatsZero?.comparisons[0]?.multiplier.display).toBe('無法計算（內部紀錄為 0）');
  });

  it('renders discrepancy view with battle tabs, dynamic side names, range bars, refusals, and both fixed caveats', () => {
    const nomonhan = loadNomonhanBattle();
    const nomonhanModel = buildBattleReadingModel(nomonhan);
    const html = renderApp(nomonhanModel, nomonhan, {
      viewMode: 'discrepancy',
      displayMode: 'bilingual',
      showAssessments: false,
      activeEventId: nomonhanModel.rows[0]?.event.id ?? null,
      selectedClaimId: null,
    });

    // Three battle tabs rendered
    expect(html).toContain('data-battle-id="midway-1942"');
    expect(html).toContain('data-battle-id="nomonhan-1939"');
    expect(html).toContain('data-battle-id="guningtou-1949"');

    // Dynamic side names (IJA / USSR, not hardcoded USN)
    expect(html).toContain('諾門罕戰役（1939）');
    expect(html).toContain('日軍 vs 蘇軍');
    expect(html).not.toContain('跨國際換日線日期提示（6/4 vs 6/5）');

    // Both caveats rendered
    expect(html).toContain(INTERNAL_RECORD_CAVEAT);
    expect(html).toContain(SINGLE_BATTLE_SCOPE_CAVEAT);

    // Proportional bars, range segment, zero-denominator refusal, incomparable refusal, internal-public gap
    expect(html).toContain('disc-bar-solid');
    expect(html).toContain('disc-bar-range');
    expect(html).toContain('無法計算（內部紀錄為 0）');
    expect(html).toContain('不可比較');
    expect(html).toContain('內外落差');
    expect(html).toContain('data-claim-id="CL-NOMONHAN-0027"');
  });
});
