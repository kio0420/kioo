import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const CORE_DIR = join(ROOT, 'core');
const CONTENT_DIR = join(ROOT, 'content');
const CAMPAIGNS_DIR = join(CONTENT_DIR, 'campaigns');

const FORBIDDEN_IMPERIAL_IN_CODE = [/\bmiles?\b/i, /\bgallons?\b/i, /\bpounds?\b/i, /\blbs?\b/i, /\byards?\b/i];

describe('T13: SI unit consistency, link validity, and scenario referential audit', () => {
  it('uses SI units exclusively across core/ (no imperial units)', () => {
    const files = readdirSync(CORE_DIR).filter((f) => f.endsWith('.ts'));
    for (const file of files) {
      const content = readFileSync(join(CORE_DIR, file), 'utf8');
      for (const re of FORBIDDEN_IMPERIAL_IN_CODE) {
        expect(content, `Imperial unit ${re} found in core/${file}`).not.toMatch(re);
      }
    }
  });

  it('validates all external URLs in content/sources.json are well-formed HTTPS and unique', () => {
    const raw = JSON.parse(readFileSync(join(CONTENT_DIR, 'sources.json'), 'utf8')) as {
      sources: Array<{ id: string; url: string }>;
    };
    const seenUrls = new Set<string>();
    for (const s of raw.sources) {
      const parsed = new URL(s.url);
      expect(parsed.protocol, `Non-HTTPS URL in ${s.id}: ${s.url}`).toBe('https:');
      expect(parsed.hostname.length).toBeGreaterThan(3);
      expect(seenUrls.has(s.url), `Duplicate URL in sources.json: ${s.url}`).toBe(false);
      seenUrls.add(s.url);
    }
  });

  it('validates all scenarios reference existing campaigns and never score casualties', () => {
    const campaignIds = new Set(
      readdirSync(CAMPAIGNS_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(readFileSync(join(CAMPAIGNS_DIR, f), 'utf8')).id as string),
    );
    const scenariosRaw = readFileSync(join(CONTENT_DIR, 'scenarios.json'), 'utf8');
    expect(scenariosRaw).not.toMatch(/\bscore\b|\bpoints\b|得分|計分/i);

    const parsed = JSON.parse(scenariosRaw) as {
      scenarios: Array<{ id: string; campaignId: string }>;
    };
    expect(parsed.scenarios.length).toBeGreaterThanOrEqual(4);
    for (const sc of parsed.scenarios) {
      expect(campaignIds.has(sc.campaignId), `Unknown campaignId "${sc.campaignId}" in scenario ${sc.id}`).toBe(true);
    }
  });
});
