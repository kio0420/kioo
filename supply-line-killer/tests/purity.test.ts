import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CORE_DIR = join(import.meta.dirname, '..', 'core');

const FORBIDDEN_CAMPAIGN_TERMS = [
  /napoleon/i,
  /russia/i,
  /moscow/i,
  /1812/,
  /rommel/i,
  /africa/i,
  /alamein/i,
  /tripoli/i,
  /imphal/i,
  /kohima/i,
  /burma/i,
  /拿破崙/,
  /征俄/,
  /莫斯科/,
  /隆美爾/,
  /北非/,
  /英帕爾/,
  /科希馬/,
  /日軍/,
];

const FORBIDDEN_NONDETERMINISM = [
  /\bMath\.random\b/,
  /\bDate\.now\b/,
  /\bnew\s+Date\b/,
  /\bperformance\.now\b/,
  /\bwindow\b/,
  /\bdocument\b/,
];

describe('SPEC §9: core purity and campaign-agnostic guardrails', () => {
  const coreFiles = readdirSync(CORE_DIR).filter((f) => f.endsWith('.ts'));

  it('has TypeScript source files in core/', () => {
    expect(coreFiles.length).toBeGreaterThan(0);
  });

  for (const file of coreFiles) {
    it(`core/${file} contains no campaign names or non-deterministic APIs`, () => {
      const content = readFileSync(join(CORE_DIR, file), 'utf8');
      for (const pattern of FORBIDDEN_CAMPAIGN_TERMS) {
        expect(content, `Forbidden campaign term ${pattern} found in core/${file}`).not.toMatch(pattern);
      }
      for (const pattern of FORBIDDEN_NONDETERMINISM) {
        expect(content, `Forbidden API ${pattern} found in core/${file}`).not.toMatch(pattern);
      }
    });
  }
});
