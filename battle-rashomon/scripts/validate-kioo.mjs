#!/usr/bin/env node
// Zero-dependency CI validator for battle-rashomon inside kioo.
// Checks source_id format, source_tier & secondary_quoted original_document_ref,
// neutral topic naming (no own_ prefix), required structured scope, units,
// min <= max bounds, bilateral + historiography coverage, and cross-file references.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BATTLES_DIR = join(ROOT, 'data', 'battles');
const HISTORIAN_CASES_PATH = join(ROOT, 'data', 'historian-cases.json');

const SOURCE_ID_RE = /^SRC-[A-Z0-9]+-[A-Z0-9]+-[0-9]{3}$/;
const VALID_TIERS = new Set(['primary', 'secondary_quoted', 'historiography']);
const VALID_QUALIFIERS = new Set([
  'destroyed',
  'damaged',
  'destroyed_or_damaged',
  'kia',
  'kia_and_mia',
  'total_casualties',
  'pow',
  'deployed',
  'sunk',
  'sunk_or_damaged',
]);

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function validateScope(scope, label, errors) {
  if (!scope || typeof scope !== 'object') {
    errors.push(`${label}: missing structured scope`);
    return;
  }
  if (typeof scope.time_window_utc !== 'string' || !scope.time_window_utc.trim()) {
    errors.push(`${label}: missing scope.time_window_utc`);
  }
  if (!VALID_QUALIFIERS.has(scope.qualifier)) {
    errors.push(`${label}: invalid scope.qualifier "${scope.qualifier}"`);
  }
  if (!Array.isArray(scope.includes) || !Array.isArray(scope.excludes)) {
    errors.push(`${label}: scope.includes and scope.excludes must be arrays`);
  }
  if (typeof scope.note !== 'string' || !scope.note.trim()) {
    errors.push(`${label}: missing scope.note`);
  }
}

const errors = [];
const allSourceIds = new Set();
const allAssessmentIds = new Set();

const battleDirs = readdirSync(BATTLES_DIR).filter((name) =>
  statSync(join(BATTLES_DIR, name)).isDirectory(),
);

if (battleDirs.length === 0) {
  errors.push('No battle directories found under battle-rashomon/data/battles');
}

for (const slug of battleDirs) {
  const dir = join(BATTLES_DIR, slug);
  const battle = readJson(join(dir, 'battle.json'));
  const sources = readJson(join(dir, 'sources.json'));
  const events = readJson(join(dir, 'events.json'));
  const excerpts = readJson(join(dir, 'excerpts.json'));
  const claims = readJson(join(dir, 'claims.json'));
  const assessments = readJson(join(dir, 'assessments.json'));

  if (battle.id !== slug) {
    errors.push(`[${slug}] battle.json id "${battle.id}" does not match directory name`);
  }

  const sourceMap = new Map();
  let hasSideA = false;
  let hasSideB = false;
  let hasHistoriography = false;

  for (const s of sources) {
    if (!SOURCE_ID_RE.test(s.id ?? '')) {
      errors.push(`[${slug}] invalid source_id "${s.id}"`);
    }
    if (sourceMap.has(s.id)) {
      errors.push(`[${slug}] duplicate source_id "${s.id}"`);
    }
    sourceMap.set(s.id, s);
    allSourceIds.add(s.id);

    if (!VALID_TIERS.has(s.source_tier)) {
      errors.push(`[${slug}] ${s.id}: invalid source_tier "${s.source_tier}"`);
    }
    if (s.source_tier === 'secondary_quoted' && (!s.original_document_ref || !String(s.original_document_ref).trim())) {
      errors.push(`[${slug}] ${s.id}: secondary_quoted missing original_document_ref`);
    }
    if (!s.citation_location || !String(s.citation_location).trim()) {
      errors.push(`[${slug}] ${s.id}: missing citation_location`);
    }
    if (s.side === 'side_a' && (s.source_tier === 'primary' || s.source_tier === 'secondary_quoted')) hasSideA = true;
    if (s.side === 'side_b' && (s.source_tier === 'primary' || s.source_tier === 'secondary_quoted')) hasSideB = true;
    if (s.source_tier === 'historiography') hasHistoriography = true;
  }

  if (!hasSideA || !hasSideB || !hasHistoriography) {
    errors.push(`[${slug}] fails bilateral + historiography inclusion standard`);
  }

  const eventIds = new Set();
  for (const ev of events) {
    if (eventIds.has(ev.id)) errors.push(`[${slug}] duplicate event_id "${ev.id}"`);
    eventIds.add(ev.id);
  }

  const excerptIds = new Set();
  for (const ex of excerpts) {
    if (excerptIds.has(ex.id)) errors.push(`[${slug}] duplicate excerpt_id "${ex.id}"`);
    excerptIds.add(ex.id);
    if (!sourceMap.has(ex.source_id)) {
      errors.push(`[${slug}] ${ex.id}: unknown source_id "${ex.source_id}"`);
    }
    for (const eid of ex.event_ids ?? []) {
      if (!eventIds.has(eid)) errors.push(`[${slug}] ${ex.id}: unknown event_id "${eid}"`);
    }
    if (!ex.translator_note || !String(ex.translator_note).trim()) {
      errors.push(`[${slug}] ${ex.id}: missing translator_note`);
    }
  }

  const claimIds = new Set();
  for (const c of claims) {
    if (claimIds.has(c.id)) errors.push(`[${slug}] duplicate claim_id "${c.id}"`);
    claimIds.add(c.id);
    if (typeof c.topic !== 'string' || c.topic.startsWith('own_')) {
      errors.push(`[${slug}] ${c.id}: invalid or non-neutral topic "${c.topic}"`);
    }
    if (!c.unit || typeof c.unit !== 'string') {
      errors.push(`[${slug}] ${c.id}: missing unit`);
    }
    if (!sourceMap.has(c.source_id)) {
      errors.push(`[${slug}] ${c.id}: unknown source_id "${c.source_id}"`);
    }
    if (c.event_id !== null && !eventIds.has(c.event_id)) {
      errors.push(`[${slug}] ${c.id}: unknown event_id "${c.event_id}"`);
    }
    if (c.excerpt_id !== null && !excerptIds.has(c.excerpt_id)) {
      errors.push(`[${slug}] ${c.id}: unknown excerpt_id "${c.excerpt_id}"`);
    }
    if (c.value?.min !== null && c.value?.max !== null && c.value.min > c.value.max) {
      errors.push(`[${slug}] ${c.id}: value.min (${c.value.min}) > value.max (${c.value.max})`);
    }
    validateScope(c.scope, `[${slug}] ${c.id}`, errors);
  }

  for (const a of assessments) {
    allAssessmentIds.add(a.id);
    if (!Array.isArray(a.source_ids) || a.source_ids.length === 0) {
      errors.push(`[${slug}] ${a.id}: missing source_ids`);
    } else {
      let hasHistRef = false;
      for (const sid of a.source_ids) {
        const s = sourceMap.get(sid);
        if (!s) errors.push(`[${slug}] ${a.id}: unknown source_id "${sid}"`);
        else if (s.source_tier === 'historiography') hasHistRef = true;
      }
      if (!hasHistRef) {
        errors.push(`[${slug}] ${a.id}: must cite at least one historiography source`);
      }
    }
    if (a.value?.min > a.value?.max) {
      errors.push(`[${slug}] ${a.id}: value.min > value.max`);
    }
    validateScope(a.scope, `[${slug}] ${a.id}`, errors);
  }
}

const historianCases = readJson(HISTORIAN_CASES_PATH);
for (const hc of historianCases) {
  if (!allAssessmentIds.has(hc.answer?.assessment_id)) {
    errors.push(`[historian] ${hc.id}: unknown assessment_id "${hc.answer?.assessment_id}"`);
  }
  for (const ex of hc.initial_excerpts ?? []) {
    if (!allSourceIds.has(ex.source_id)) {
      errors.push(`[historian] ${hc.id}: unknown source_id "${ex.source_id}"`);
    }
  }
  if (!Array.isArray(hc.clues) || hc.clues.length === 0) {
    errors.push(`[historian] ${hc.id}: missing clues`);
  }
}

if (errors.length > 0) {
  console.error('battle-rashomon data validation FAILED:\n' + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log(
  `battle-rashomon data OK: ${battleDirs.length} battles, ${allSourceIds.size} sources, ${allAssessmentIds.size} assessments, ${historianCases.length} historian cases.`,
);
