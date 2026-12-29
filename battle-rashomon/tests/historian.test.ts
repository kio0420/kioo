import { describe, expect, it } from 'vitest';
import {
  createInitialHistorianState,
  loadHistorianCases,
  resetHistorianCase,
  revealHistorianAnswer,
  revealNextClue,
  scoreIntervalEstimate,
  selectHistorianCase,
  updateHistorianEstimate,
} from '../src/domain/historianScoring';
import { renderHistorianView } from '../src/ui/renderHistorian';

describe('T11 Historian Mode log-scale interval scoring & state', () => {
  it('scores an exact match to the scholarly interval as 100 (calibrated)', () => {
    const res = scoreIntervalEstimate({ min: 248, max: 258 }, { min: 248, max: 258 });
    expect(res.score).toBe(100);
    expect(res.calibration).toBe('calibrated');
    expect(res.overlaps).toBe(true);
    expect(res.distance).toBe(0);
    expect(res.excessWidth).toBe(0);
  });

  it('penalizes overly wide intervals as too_wide with low score', () => {
    const res = scoreIntervalEstimate({ min: 1, max: 1000 }, { min: 11, max: 11 });
    expect(res.overlaps).toBe(true);
    expect(res.calibration).toBe('too_wide');
    expect(res.score).toBeLessThan(20);
  });

  it('penalizes narrow off-target intervals as too_narrow_miss', () => {
    const res = scoreIntervalEstimate({ min: 40, max: 45 }, { min: 11, max: 11 });
    expect(res.overlaps).toBe(false);
    expect(res.calibration).toBe('too_narrow_miss');
    expect(res.score).toBeLessThan(25);
  });

  it('recognizes close misses as near_miss with moderate score', () => {
    const res = scoreIntervalEstimate({ min: 13, max: 15 }, { min: 11, max: 11 });
    expect(res.overlaps).toBe(false);
    expect(res.calibration).toBe('near_miss');
    expect(res.score).toBeGreaterThan(60);
  });

  it('is scale-invariant across small counts (11) and large counts (3,249)', () => {
    const small = scoreIntervalEstimate({ min: 8, max: 16 }, { min: 11, max: 11 });
    const large = scoreIntervalEstimate({ min: 2400, max: 4800 }, { min: 3249, max: 3249 });
    expect(Math.abs(small.score - large.score)).toBeLessThanOrEqual(4);
    expect(small.calibration).toBe('calibrated');
    expect(large.calibration).toBe('calibrated');
  });

  it('handles zero values, inverted min/max, and negative inputs safely', () => {
    const swapped = scoreIntervalEstimate({ min: 20, max: 10 }, { min: 11, max: 11 });
    expect(swapped.normalizedEstimate).toEqual({ min: 10, max: 20 });
    expect(swapped.overlaps).toBe(true);

    const neg = scoreIntervalEstimate({ min: -5, max: 0 }, { min: 0, max: 0 });
    expect(neg.normalizedEstimate).toEqual({ min: 0, max: 0 });
    expect(neg.score).toBe(100);
  });

  it('loads 6 curated cases across all 3 battles and transitions state cleanly', () => {
    const cases = loadHistorianCases();
    expect(cases).toHaveLength(6);
    const battleIds = new Set(cases.map((c) => c.battle_id));
    expect(battleIds).toEqual(new Set(['midway-1942', 'nomonhan-1939', 'guningtou-1949']));

    let state = createInitialHistorianState(cases);
    expect(state.revealedClues).toBe(0);
    expect(state.history).toHaveLength(0);

    state = updateHistorianEstimate(state, 9, 15);
    state = revealNextClue(state, cases);
    expect(state.revealedClues).toBe(1);
    expect(state.history).toHaveLength(1);
    expect(state.history[0].estimate).toEqual({ min: 9, max: 15 });

    state = revealHistorianAnswer(state, cases);
    expect(state.revealed).toBe(true);
    expect(state.scoreResult?.calibration).toBe('calibrated');
    expect(state.completedScores[cases[0].id]).toBeDefined();

    const html = renderHistorianView(state, cases);
    expect(html).toContain('史家模式');
    expect(html).toContain('研究考證依據');
    expect(html).toContain(cases[0].answer.assessment_id);

    state = resetHistorianCase(state, cases);
    expect(state.revealed).toBe(false);
    expect(state.revealedClues).toBe(0);

    state = selectHistorianCase(state, cases[2].id, cases);
    expect(state.activeCaseId).toBe(cases[2].id);
  });
});
