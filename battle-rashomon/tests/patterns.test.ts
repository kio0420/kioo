import { describe, expect, it } from 'vitest';
import { loadAllBattles } from '../src/data/loadBattle';
import {
  EXAGGERATION_CAUSES,
  PATTERNS_V1_DISCLAIMER,
  buildPatternCategories,
} from '../src/domain/patterns';
import { renderPatternsView } from '../src/ui/renderPatterns';

describe('T12 Exaggeration Causes & Patterns v1', () => {
  it('aggregates patterns strictly by metric/event type across all 3 battles without NaN/Infinity', () => {
    const datasets = loadAllBattles();
    const categories = buildPatternCategories(datasets);

    expect(categories.map((c) => c.key)).toEqual([
      'air_combat',
      'naval_and_armor',
      'personnel_and_force',
      'scope_incomparable',
      'internal_vs_public',
    ]);

    for (const cat of categories) {
      expect(cat.caseCount).toBeGreaterThan(0);
      if (cat.ratioMin !== null) expect(Number.isFinite(cat.ratioMin)).toBe(true);
      if (cat.ratioMax !== null) expect(Number.isFinite(cat.ratioMax)).toBe(true);
    }

    const air = categories.find((c) => c.key === 'air_combat')!;
    expect(air.ratioMax).toBeGreaterThan(3);
  });

  it('provides 6 cited non-malicious and structural exaggeration causes', () => {
    expect(EXAGGERATION_CAUSES).toHaveLength(6);
    for (const cause of EXAGGERATION_CAUSES) {
      expect(cause.mechanism.length).toBeGreaterThan(20);
      expect(cause.examples.length).toBeGreaterThan(0);
      for (const ex of cause.examples) {
        expect(ex.sourceRef).toMatch(/SRC-/);
      }
    }
  });

  it('renders Patterns v1 view with explicit v1.0 sample disclaimer and no country ranking', () => {
    const html = renderPatternsView(loadAllBattles());
    expect(html).toContain(PATTERNS_V1_DISCLAIMER);
    expect(html).toContain('空戰擊落宣稱');
    expect(html).toContain('多機與多單位重複宣稱');
    expect(html).toContain('data-action="jump-battle-discrepancy"');
    expect(html).not.toContain('誠實度排行');
  });
});
