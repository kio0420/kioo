import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateBattleDir } from '../scripts/validate-data.mjs';

const tempDirs: string[] = [];

function createTempBattleDir(overrides: Record<string, unknown> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'battle-rashomon-test-'));
  tempDirs.push(dir);

  const fixture = {
    'battle.json': {
      id: 'midway-1942',
      title: '中途島海戰',
      date_range_utc: '1942-06-04T00:00Z/1942-06-07T23:59Z',
      theater_timezone: 'UTC-11 / UTC+9',
      sides: {
        side_a: { name: '美國海軍', short_name: '美方', code: 'USN', local_timezone: 'UTC-11' },
        side_b: { name: '日本帝國海軍', short_name: '日方', code: 'IJN', local_timezone: 'UTC+9' },
      },
      summary: '1942 年 6 月中太平洋航母決戰。',
      status: 'draft',
    },
    'sources.json': [
      {
        id: 'SRC-MIDWAY-USN-001',
        battle_id: 'midway-1942',
        source_tier: 'primary',
        side: 'side_a',
        title: 'CINCPAC Action Report',
        author_or_org: 'U.S. Pacific Fleet',
        doc_type: 'action_report',
        purpose: 'internal',
        date_written: '1942-06-28',
        language: 'en',
        url: 'https://www.history.navy.mil/example',
        accessed_on: '2026-12-29',
        citation_location: 'Section IV',
        license_or_access: 'Public Domain',
      },
      {
        id: 'SRC-MIDWAY-IJN-001',
        battle_id: 'midway-1942',
        source_tier: 'secondary_quoted',
        side: 'side_b',
        title: 'Shattered Sword',
        author_or_org: 'Parshall & Tully',
        doc_type: 'battle_report_quoted',
        purpose: 'internal',
        date_written: '2005',
        language: 'en',
        url: null,
        accessed_on: '2026-12-29',
        citation_location: 'p. 388',
        license_or_access: 'Print Reference (short numerical excerpt)',
        original_document_ref: '第一航空艦隊戰鬥詳報（1942-06-15）',
      },
      {
        id: 'SRC-MIDWAY-STUDY-001',
        battle_id: 'midway-1942',
        source_tier: 'historiography',
        side: 'neutral',
        title: 'Shattered Sword: The Untold Story of the Battle of Midway',
        author_or_org: 'Jonathan Parshall & Anthony Tully',
        doc_type: 'monograph',
        purpose: 'scholarly',
        date_written: '2005',
        language: 'en',
        url: null,
        accessed_on: '2026-12-29',
        citation_location: 'Appendix',
        license_or_access: 'Copyrighted (citations & figures only)',
      },
    ],
    'events.json': [
      {
        id: 'EV-MIDWAY-01',
        battle_id: 'midway-1942',
        order: 1,
        title: '第一日航母空戰',
        time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
        local_time_note: '美方 6/4 (UTC-11) / 日方 6/5 (UTC+9)',
        summary: '雙方艦載機交戰。',
      },
    ],
    'excerpts.json': [
      {
        id: 'EX-MIDWAY-A-001',
        battle_id: 'midway-1942',
        side: 'side_a',
        source_id: 'SRC-MIDWAY-USN-001',
        event_ids: ['EV-MIDWAY-01'],
        original_text: 'Sample short excerpt.',
        original_lang: 'en',
        translation_zh: '示範短摘。',
        translator_note: '本專案翻譯',
        made_on: '1942-06-28',
        doc_type: 'action_report',
        purpose: 'internal',
        citation_location: 'p. 12',
      },
    ],
    'claims.json': [
      {
        id: 'CL-MIDWAY-0001',
        battle_id: 'midway-1942',
        event_id: 'EV-MIDWAY-01',
        topic: 'aircraft_lost',
        subject: 'side_a',
        claimed_by: 'side_a',
        value: { min: 20, max: 20 },
        unit: 'aircraft',
        scope: {
          time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
          qualifier: 'destroyed',
          includes: ['carrier_aircraft'],
          excludes: ['damaged'],
          note: '當日確認損失艦載機',
        },
        comparison_group_id: 'CG-MIDWAY-US-AIR-DAY1',
        made_on: '1942-06-28',
        doc_type: 'action_report',
        purpose: 'internal',
        revision_status: 'final',
        verifiability: 'high',
        author_stake: 'medium',
        source_id: 'SRC-MIDWAY-USN-001',
        excerpt_id: 'EX-MIDWAY-A-001',
        notes: '',
      },
    ],
    'assessments.json': [
      {
        id: 'AS-MIDWAY-001',
        battle_id: 'midway-1942',
        comparison_group_id: 'CG-MIDWAY-US-AIR-DAY1',
        topic: 'aircraft_lost',
        subject: 'side_a',
        value: { min: 20, max: 22 },
        unit: 'aircraft',
        scope: {
          time_window_utc: '1942-06-04T00:00Z/1942-06-04T23:59Z',
          qualifier: 'destroyed',
          includes: ['carrier_aircraft'],
          excludes: ['damaged'],
          note: '當日確認損失艦載機',
        },
        source_ids: ['SRC-MIDWAY-STUDY-001'],
        reasoning: '綜合雙方檔案核對結果。',
        scholarly_consensus: 'strong',
      },
    ],
    ...overrides,
  };

  for (const [filename, content] of Object.entries(fixture)) {
    fs.writeFileSync(path.join(dir, filename), JSON.stringify(content, null, 2), 'utf-8');
  }

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('validateBattleDir (JSON Schema & cross-file integrity)', () => {
  it('passes when all 6 files satisfy schemas and referential integrity', () => {
    const dir = createTempBattleDir();
    const result = validateBattleDir(dir);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('fails when a claim is missing structured scope', () => {
    const dir = createTempBattleDir();
    const claimsPath = path.join(dir, 'claims.json');
    const claims = JSON.parse(fs.readFileSync(claimsPath, 'utf-8'));
    delete claims[0].scope;
    fs.writeFileSync(claimsPath, JSON.stringify(claims, null, 2));

    const result = validateBattleDir(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('scope'))).toBe(true);
  });

  it('fails when a claim is missing source_id or uses invalid source_id format', () => {
    const dirMissing = createTempBattleDir();
    const claimsPath = path.join(dirMissing, 'claims.json');
    const claims = JSON.parse(fs.readFileSync(claimsPath, 'utf-8'));
    delete claims[0].source_id;
    fs.writeFileSync(claimsPath, JSON.stringify(claims, null, 2));

    const resMissing = validateBattleDir(dirMissing);
    expect(resMissing.valid).toBe(false);
    expect(resMissing.errors.some((e) => e.includes('source_id'))).toBe(true);

    const dirBadFormat = createTempBattleDir();
    const claimsPath2 = path.join(dirBadFormat, 'claims.json');
    const claims2 = JSON.parse(fs.readFileSync(claimsPath2, 'utf-8'));
    claims2[0].source_id = 'S001';
    fs.writeFileSync(claimsPath2, JSON.stringify(claims2, null, 2));

    const resBadFormat = validateBattleDir(dirBadFormat);
    expect(resBadFormat.valid).toBe(false);
    expect(resBadFormat.errors.some((e) => e.includes('source_id'))).toBe(true);
  });

  it('fails when topic starts with own_ prefix', () => {
    const dir = createTempBattleDir();
    const claimsPath = path.join(dir, 'claims.json');
    const claims = JSON.parse(fs.readFileSync(claimsPath, 'utf-8'));
    claims[0].topic = 'own_aircraft_lost';
    fs.writeFileSync(claimsPath, JSON.stringify(claims, null, 2));

    const result = validateBattleDir(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('topic'))).toBe(true);
  });

  it('fails when a secondary_quoted source omits original_document_ref', () => {
    const dir = createTempBattleDir();
    const sourcesPath = path.join(dir, 'sources.json');
    const sources = JSON.parse(fs.readFileSync(sourcesPath, 'utf-8'));
    delete sources[1].original_document_ref;
    fs.writeFileSync(sourcesPath, JSON.stringify(sources, null, 2));

    const result = validateBattleDir(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('original_document_ref'))).toBe(true);
  });

  it('fails when claim references a non-existent source_id', () => {
    const dir = createTempBattleDir();
    const claimsPath = path.join(dir, 'claims.json');
    const claims = JSON.parse(fs.readFileSync(claimsPath, 'utf-8'));
    claims[0].source_id = 'SRC-MIDWAY-USN-999';
    fs.writeFileSync(claimsPath, JSON.stringify(claims, null, 2));

    const result = validateBattleDir(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('SRC-MIDWAY-USN-999'))).toBe(true);
  });

  it('fails when assessment has no historiography source in source_ids', () => {
    const dir = createTempBattleDir();
    const assessmentsPath = path.join(dir, 'assessments.json');
    const assessments = JSON.parse(fs.readFileSync(assessmentsPath, 'utf-8'));
    assessments[0].source_ids = ['SRC-MIDWAY-USN-001'];
    fs.writeFileSync(assessmentsPath, JSON.stringify(assessments, null, 2));

    const result = validateBattleDir(dir);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('historiography'))).toBe(true);
  });
});
