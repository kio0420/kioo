import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeMaxRangeKm, type TransportSpec } from '../core/index';

const CONTENT_DIR = join(import.meta.dirname, '..', 'content');
const CAMPAIGNS_DIR = join(CONTENT_DIR, 'campaigns');

interface SourceEntry {
  id: string;
  title: string;
  author: string;
  year: number | null;
  type: string;
  url: string;
  accessedDate: string;
  location: string;
  notes: string;
}

interface CampaignJson {
  id: string;
  name: string;
  yearLabel: string;
  summary: string;
  route: {
    depotLabel: string;
    frontLabel: string;
    defaultDistanceKm: number;
    minDistanceKm: number;
    maxDistanceKm: number;
    landmarks: Array<{ label: string; distanceKm: number }>;
  };
  transport: TransportSpec & {
    label: string;
    selfConsumptionLabel: string;
    cargoLabel: string;
    parameterNotes: string;
  };
  force: {
    troopCount: number;
    dailyDemandKg: number;
    dailyForageKg: number;
    bottleneckSummary: string;
  };
  historicalOutcome: {
    humanCostSummary: string;
    sourceIds: Array<string | null>;
  };
  controversies: Array<{
    topic: string;
    positions: string[];
    sourceIds: Array<string | null>;
  }>;
  sourceIds: Array<string | null>;
}

describe('T02 & T03: sources and campaign JSON integrity', () => {
  const sourcesRaw = JSON.parse(readFileSync(join(CONTENT_DIR, 'sources.json'), 'utf8')) as {
    version: string;
    sources: SourceEntry[];
  };

  const sourceIds = new Set<string>();

  it('validates sources.json entries and unique IDs', () => {
    expect(sourcesRaw.version).toBeTruthy();
    expect(sourcesRaw.sources.length).toBeGreaterThanOrEqual(8);
    for (const s of sourcesRaw.sources) {
      expect(s.id).toMatch(/^[a-z0-9-]+$/);
      expect(sourceIds.has(s.id)).toBe(false);
      sourceIds.add(s.id);
      expect(s.url).toMatch(/^https?:\/\//);
      expect(s.accessedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.location.length).toBeGreaterThan(0);
      expect(s.notes.length).toBeGreaterThan(0);
    }
  });

  const campaignFiles = readdirSync(CAMPAIGNS_DIR).filter((f) => f.endsWith('.json')).sort();

  it('contains all three baseline campaign JSON files', () => {
    expect(campaignFiles).toEqual([
      '1812-russia.json',
      '1941-north-africa.json',
      '1944-imphal.json',
    ]);
  });

  for (const file of campaignFiles) {
    it(`validates ${file} schema, core compatibility, and source references`, () => {
      const data = JSON.parse(readFileSync(join(CAMPAIGNS_DIR, file), 'utf8')) as CampaignJson;
      const validIds = new Set(sourcesRaw.sources.map((s) => s.id));

      expect(data.id).toMatch(/^[a-z0-9-]+$/);
      expect(data.name.length).toBeGreaterThan(0);
      expect(data.route.maxDistanceKm).toBeGreaterThan(data.route.minDistanceKm);
      expect(data.route.defaultDistanceKm).toBeGreaterThanOrEqual(data.route.minDistanceKm);
      expect(data.route.defaultDistanceKm).toBeLessThanOrEqual(data.route.maxDistanceKm);

      // Core engine must accept the campaign's transport spec without throwing
      const maxRange = computeMaxRangeKm(data.transport);
      expect(maxRange).toBeGreaterThan(0);

      // Every non-null source_id must exist in sources.json
      const allRefs = [
        ...data.sourceIds,
        ...data.historicalOutcome.sourceIds,
        ...data.controversies.flatMap((c) => c.sourceIds),
      ];
      expect(allRefs.length).toBeGreaterThan(0);
      for (const ref of allRefs) {
        if (ref !== null) {
          expect(validIds.has(ref), `Unknown sourceId "${ref}" in ${file}`).toBe(true);
        }
      }
    });
  }
});
