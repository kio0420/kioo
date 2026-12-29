import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SCHEMAS_DIR = path.join(REPO_ROOT, 'schemas');

const SCHEMA_FILES = {
  battle: 'battle.schema.json',
  sources: 'sources.schema.json',
  events: 'events.schema.json',
  excerpts: 'excerpts.schema.json',
  claims: 'claims.schema.json',
  assessments: 'assessments.schema.json',
};

const DATA_FILES = {
  battle: 'battle.json',
  sources: 'sources.json',
  events: 'events.json',
  excerpts: 'excerpts.json',
  claims: 'claims.json',
  assessments: 'assessments.json',
};

let cachedValidators = null;

function getValidators() {
  if (cachedValidators) {
    return cachedValidators;
  }

  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);

  const validators = {};
  for (const [key, filename] of Object.entries(SCHEMA_FILES)) {
    const schemaPath = path.join(SCHEMAS_DIR, filename);
    const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));
    validators[key] = ajv.compile(schema);
  }

  cachedValidators = validators;
  return validators;
}

function formatAjvErrors(filename, ajvErrors) {
  return (ajvErrors ?? []).map((err) => {
    const loc = err.instancePath ? `${filename}${err.instancePath}` : filename;
    return `[schema] ${loc}: ${err.message}`;
  });
}

function normalizeScopeSignature(scope) {
  const includes = [...new Set(scope.includes ?? [])].sort().join(',');
  const excludes = [...new Set(scope.excludes ?? [])].sort().join(',');
  return JSON.stringify({
    time_window_utc: scope.time_window_utc,
    qualifier: scope.qualifier,
    includes,
    excludes,
  });
}

/**
 * Validate a single battle directory against the 6 JSON schemas and cross-file
 * referential integrity rules defined in docs/RULES.md.
 *
 * @param {string} battleDir
 * @returns {{ valid: boolean, battleDir: string, errors: string[], warnings: string[] }}
 */
export function validateBattleDir(battleDir) {
  const resolvedDir = path.resolve(battleDir);
  const errors = [];
  const warnings = [];
  const validators = getValidators();
  const parsed = {};

  // 1. Ensure all 6 required files exist, parse as JSON, and pass JSON Schema validation
  for (const [key, filename] of Object.entries(DATA_FILES)) {
    const filePath = path.join(resolvedDir, filename);
    if (!fs.existsSync(filePath)) {
      errors.push(`[missing] Required file not found: ${filename}`);
      continue;
    }

    let data;
    try {
      data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch (err) {
      errors.push(`[json] Failed to parse ${filename}: ${err.message}`);
      continue;
    }

    parsed[key] = data;
    const validate = validators[key];
    if (!validate(data)) {
      errors.push(...formatAjvErrors(filename, validate.errors));
    }
  }

  // Stop before cross-file checks if any file is missing or failed to parse
  if (Object.keys(parsed).length < Object.keys(DATA_FILES).length) {
    return { valid: false, battleDir: resolvedDir, errors, warnings };
  }

  const { battle, sources, events, excerpts, claims, assessments } = parsed;
  const battleId = battle && typeof battle === 'object' ? battle.id : null;

  // Helper to collect unique IDs
  const collectIdMap = (items, filename) => {
    const map = new Map();
    if (!Array.isArray(items)) return map;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.id === 'string') {
        if (map.has(item.id)) {
          errors.push(`[duplicate] ${filename}: duplicate id "${item.id}"`);
        } else {
          map.set(item.id, item);
        }
      }
      if (battleId && item.battle_id && item.battle_id !== battleId) {
        errors.push(
          `[battle_id] ${filename} (${item.id ?? 'unknown'}): battle_id "${item.battle_id}" does not match battle.json id "${battleId}"`,
        );
      }
    }
    return map;
  };

  const sourceMap = collectIdMap(sources, 'sources.json');
  const eventMap = collectIdMap(events, 'events.json');
  const excerptMap = collectIdMap(excerpts, 'excerpts.json');
  collectIdMap(claims, 'claims.json');
  collectIdMap(assessments, 'assessments.json');

  // 2. Cross-file referential integrity: excerpts
  if (Array.isArray(excerpts)) {
    for (const excerpt of excerpts) {
      if (!excerpt || typeof excerpt !== 'object') continue;
      if (typeof excerpt.source_id === 'string' && !sourceMap.has(excerpt.source_id)) {
        errors.push(
          `[ref] excerpts.json (${excerpt.id}): source_id "${excerpt.source_id}" not found in sources.json`,
        );
      }
      if (Array.isArray(excerpt.event_ids)) {
        for (const eventId of excerpt.event_ids) {
          if (!eventMap.has(eventId)) {
            errors.push(
              `[ref] excerpts.json (${excerpt.id}): event_id "${eventId}" not found in events.json`,
            );
          }
        }
      }
    }
  }

  // 3. Cross-file referential integrity & value range checks: claims
  const groupScopes = new Map();
  if (Array.isArray(claims)) {
    for (const claim of claims) {
      if (!claim || typeof claim !== 'object') continue;

      if (typeof claim.source_id === 'string' && !sourceMap.has(claim.source_id)) {
        errors.push(
          `[ref] claims.json (${claim.id}): source_id "${claim.source_id}" not found in sources.json`,
        );
      }
      if (claim.event_id !== null && typeof claim.event_id === 'string' && !eventMap.has(claim.event_id)) {
        errors.push(
          `[ref] claims.json (${claim.id}): event_id "${claim.event_id}" not found in events.json`,
        );
      }
      if (
        claim.excerpt_id !== null &&
        typeof claim.excerpt_id === 'string' &&
        !excerptMap.has(claim.excerpt_id)
      ) {
        errors.push(
          `[ref] claims.json (${claim.id}): excerpt_id "${claim.excerpt_id}" not found in excerpts.json`,
        );
      }

      if (claim.value && typeof claim.value === 'object') {
        const { min, max } = claim.value;
        const minIsNull = min === null;
        const maxIsNull = max === null;
        if (minIsNull !== maxIsNull) {
          errors.push(
            `[value] claims.json (${claim.id}): value.min and value.max must either both be numbers or both be null`,
          );
        } else if (typeof min === 'number' && typeof max === 'number' && min > max) {
          errors.push(
            `[value] claims.json (${claim.id}): value.min (${min}) cannot be greater than value.max (${max})`,
          );
        }
      }

      if (claim.comparison_group_id && claim.scope && typeof claim.scope === 'object') {
        const sig = normalizeScopeSignature(claim.scope);
        const existing = groupScopes.get(claim.comparison_group_id);
        if (!existing) {
          groupScopes.set(claim.comparison_group_id, { claimId: claim.id, sig });
        } else if (existing.sig !== sig) {
          warnings.push(
            `[scope-diff] comparison_group_id "${claim.comparison_group_id}": ${existing.claimId} and ${claim.id} have different structured scopes (front-end will mark incomparable)`,
          );
        }
      }
    }
  }

  // 4. Cross-file referential integrity & historiography requirement: assessments
  if (Array.isArray(assessments)) {
    for (const assessment of assessments) {
      if (!assessment || typeof assessment !== 'object') continue;

      if (assessment.value && typeof assessment.value === 'object') {
        const { min, max } = assessment.value;
        if (typeof min === 'number' && typeof max === 'number' && min > max) {
          errors.push(
            `[value] assessments.json (${assessment.id}): value.min (${min}) cannot be greater than value.max (${max})`,
          );
        }
      }

      if (Array.isArray(assessment.source_ids)) {
        let hasHistoriography = false;
        for (const sourceId of assessment.source_ids) {
          const src = sourceMap.get(sourceId);
          if (!src) {
            errors.push(
              `[ref] assessments.json (${assessment.id}): source_id "${sourceId}" not found in sources.json`,
            );
          } else if (src.source_tier === 'historiography') {
            hasHistoriography = true;
          }
        }
        if (!hasHistoriography) {
          errors.push(
            `[ref] assessments.json (${assessment.id}): source_ids must include at least one source with source_tier === "historiography"`,
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    battleDir: resolvedDir,
    errors,
    warnings,
  };
}

/**
 * Scan data/battles/*\/ and validate all battle directories.
 *
 * @param {string} [battlesRoot]
 */
export function validateAllBattles(battlesRoot = path.join(REPO_ROOT, 'data', 'battles')) {
  // Always compile schemas up front so schema syntax errors are caught even with 0 battles
  getValidators();

  if (!fs.existsSync(battlesRoot)) {
    return { valid: true, battleCount: 0, results: [] };
  }

  const entries = fs
    .readdirSync(battlesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  const results = entries.map((entry) =>
    validateBattleDir(path.join(battlesRoot, entry.name)),
  );

  const valid = results.every((r) => r.valid);
  return { valid, battleCount: results.length, results };
}

function runCli() {
  const targetDir = process.argv[2];
  if (targetDir) {
    const result = validateBattleDir(targetDir);
    for (const warn of result.warnings) {
      console.warn(`WARN  ${warn}`);
    }
    if (!result.valid) {
      console.error(`FAIL  ${result.battleDir}`);
      for (const err of result.errors) {
        console.error(`  - ${err}`);
      }
      process.exit(1);
    }
    console.log(`PASS  ${result.battleDir}`);
    process.exit(0);
  }

  const summary = validateAllBattles();
  if (summary.battleCount === 0) {
    console.log('No battle directories found under data/battles; JSON schemas compiled OK.');
    process.exit(0);
  }

  for (const result of summary.results) {
    for (const warn of result.warnings) {
      console.warn(`WARN  [${path.basename(result.battleDir)}] ${warn}`);
    }
    if (result.valid) {
      console.log(`PASS  ${path.basename(result.battleDir)}`);
    } else {
      console.error(`FAIL  ${path.basename(result.battleDir)}`);
      for (const err of result.errors) {
        console.error(`  - ${err}`);
      }
    }
  }

  if (!summary.valid) {
    process.exit(1);
  }
  console.log(`Validated ${summary.battleCount} battle(s) successfully.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli();
}
