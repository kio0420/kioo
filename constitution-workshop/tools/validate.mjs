#!/usr/bin/env node
// 憲法工坊：條文與史料檢查（CI 用）。用法：node constitution-workshop/tools/validate.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RESEARCH_FILE = 'research/claims.json';
const EXCERPT_MAX = 80; // 原文短摘只能是片段，不能整段抄
const ANY = 'any'; // 只有 bans 可以用

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const loadSchema = (name, root = ROOT) => readJson(join(root, 'schema', `${name}.schema.json`));

/** 回傳 { catalog, baseline: {file,data}, clauses: [{file,data}] }。 */
export function loadContent(root = ROOT) {
  const c = join(root, 'content');
  const clauses = readdirSync(join(c, 'clauses')).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: `content/clauses/${f}`, data: readJson(join(c, 'clauses', f)) }));
  return {
    catalog: readJson(join(c, 'catalog.json')),
    factions: readJson(join(c, 'factions.json')),
    contexts: readJson(join(c, 'contexts.json')),
    params: readJson(join(c, 'params.json')),
    baseline: { file: 'content/baseline.json', data: readJson(join(c, 'baseline.json')) },
    clauses,
  };
}

const optionsOf = (clause) => (Array.isArray(clause?.options) ? clause.options : []);

/** 條件可為 catalog.conditions、加 not: 前綴、或 "欄位=選項"。回傳錯誤訊息或 null。 */
function conditionError(raw, catalog, clauseById) {
  const cond = raw.startsWith('not:') ? raw.slice(4) : raw;
  if (cond.includes('=')) {
    const parts = cond.split('=');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return `條件格式錯誤：${raw}`;
    const [field, option] = parts;
    const clause = clauseById.get(field);
    if (!clause) return `欄位 ${field} 不存在`;
    if (!optionsOf(clause).some((o) => o.option === option)) return `${field} 沒有選項 ${option}`;
    return null;
  }
  return Object.hasOwn(catalog.conditions, cond) ? null : `條件 ${cond} 不在 catalog.conditions`;
}

/** 檢查 grants、bans、vague 的 actor、action、條件。clauseId 有值時再檢查 action 的 field。 */
function checkRules(ctx, file, where, rule, clauseId) {
  const { add, catalog, clauseById } = ctx;
  for (const kind of ['grants', 'bans', 'vague']) {
    (rule[kind] ?? []).forEach((e, i) => {
      const at = `${where} ${kind}[${i}]`;
      if (!(kind === 'bans' && e.actor === ANY) && !Object.hasOwn(catalog.actors, e.actor))
        add(file, `${at}: actor ${e.actor} 不在 catalog.actors`);
      if (!Object.hasOwn(catalog.actions, e.action)) add(file, `${at}: action ${e.action} 不在 catalog.actions`);
      // 不可修改條款管的就是修憲欄位的行動
      else if (clauseId && catalog.actions[e.action].field !== clauseId && !(clauseId === 'entrench' && kind !== 'grants' && catalog.actions[e.action].field === 'amend'))
        add(file, `${at}: action ${e.action} 的 field 是 ${catalog.actions[e.action].field}，應為 ${clauseId}`);
      for (const c of [...(e.needs ?? []), ...(e.when ?? [])]) {
        const m = conditionError(c, catalog, clauseById);
        if (m) add(file, `${at}: ${m}`);
      }
    });
  }
}

function checkMods(ctx, file, where, mods = {}) {
  for (const [k, v] of Object.entries(mods)) {
    if (!Object.hasOwn(ctx.catalog.mods, k)) ctx.add(file, `${where}: mods ${k} 不在 catalog.mods`);
    if (!Number.isInteger(v)) ctx.add(file, `${where}: mods ${k} 應為整數`);
  }
}

/** 五派、國情與參數：引用的欄位、選項、行為者、行動都要存在。 */
function checkSetup(ctx, { factions, contexts, params }) {
  const { add, catalog, clauseById } = ctx;
  const F = 'content/factions.json';
  const known = (name, where) => { if (!Object.hasOwn(factions.factions, name)) add(F, `${where}: 沒有派系 ${name}`); };
  for (const [id, f] of Object.entries(factions.factions)) {
    if (!Object.hasOwn(catalog.actors, f.actor)) add(F, `${id}: actor ${f.actor} 不在 catalog.actors`);
    for (const [field, scores] of Object.entries(f.scores)) {
      if (!clauseById.has(field)) { add(F, `${id}: 欄位 ${field} 不存在`); continue; }
      for (const [option, n] of Object.entries(scores)) {
        if (!optionsOf(clauseById.get(field)).some((o) => o.option === option)) add(F, `${id}: ${field} 沒有選項 ${option}`);
        if (!Number.isInteger(n) || Math.abs(n) > 3) add(F, `${id}: ${field}=${option} 的分數應為 -3 到 3 的整數`);
      }
    }
  }
  for (const [id, d] of Object.entries(factions.deals)) {
    [...Object.keys(d.gives), ...Object.keys(d.upsets)].forEach((n) => known(n, id));
    checkMods(ctx, F, id, d.mods);
  }
  for (const [axis, a] of Object.entries(contexts.axes)) {
    if (a.levels.length !== 3 || a.mods.length !== 3) add('content/contexts.json', `${axis}: 要剛好三級`);
    a.mods.forEach((m, i) => checkMods(ctx, 'content/contexts.json', `${axis}[${i}]`, m));
  }
  for (const a of [...Object.keys(params.harm), ...Object.keys(params.groups)])
    if (!Object.hasOwn(catalog.actions, a)) add('content/params.json', `action ${a} 不在 catalog.actions`);
}

function checkClause(ctx, file, clause) {
  const fileId = basename(file, '.json');
  if (clause.id !== fileId) ctx.add(file, `id ${clause.id} 與檔名 ${fileId} 不符`);
  const seen = new Set();
  clause.options.forEach((o, i) => {
    const where = `options[${i}]（${o.option}）`;
    if (o.id !== clause.id) ctx.add(file, `${where}: id ${o.id} 應為 ${clause.id}`);
    if (seen.has(o.option)) ctx.add(file, `option 重複：${o.option}`);
    seen.add(o.option);
    checkRules(ctx, file, where, o, clause.id);
    checkMods(ctx, file, where, o.mods);
  });
}

/** 回傳 [{file, msg}]；空陣列代表全部通過。 */
export function validateClauses(content, schema = loadSchema('clause')) {
  const errs = [];
  const add = (file, msg) => errs.push({ file, msg });
  const { catalog, baseline, clauses } = content;
  const clauseById = new Map(clauses.map(({ data }) => [data?.id, data]));
  const ctx = { add, catalog, clauseById };
  for (const { file, data } of clauses) {
    const schemaErrs = checkSchema(data, schema);
    if (schemaErrs.length) { schemaErrs.forEach((m) => add(file, m)); continue; }
    checkClause(ctx, file, data);
  }
  checkRules(ctx, baseline.file, 'baseline', baseline.data, null);
  checkSetup(ctx, content);
  return errs;
}

/** 回傳 [{file, msg}]。data 是 research/claims.json 解析後的物件。 */
export function validateResearch(data, schema = loadSchema('research')) {
  const file = RESEARCH_FILE;
  const errs = [];
  const add = (msg) => errs.push({ file, msg });
  const schemaErrs = checkSchema(data, schema);
  if (schemaErrs.length) return schemaErrs.map((msg) => ({ file, msg }));

  const sourceIds = new Set();
  for (const s of data.sources) {
    if (sourceIds.has(s.source_id)) add(`重複的 source_id ${s.source_id}`);
    sourceIds.add(s.source_id);
  }
  const claimById = new Map();
  for (const c of data.claims) {
    if (claimById.has(c.claim_id)) add(`重複的 claim_id ${c.claim_id}`);
    claimById.set(c.claim_id, c);
  }
  for (const c of data.claims) {
    if (!sourceIds.has(c.source_id)) add(`${c.claim_id} 的 source_id ${c.source_id} 不在 sources 裡`);
    for (const x of c.conflicts_with) {
      const other = claimById.get(x);
      if (x === c.claim_id) add(`${c.claim_id} 的 conflicts_with 指向自己`);
      else if (!other) add(`${c.claim_id} 的 conflicts_with 指向不存在的 ${x}`);
      else if (!other.conflicts_with.includes(c.claim_id)) add(`${c.claim_id} 與 ${x} 的矛盾關係只有單向`);
    }
    if (c.excerpt && [...c.excerpt].length > EXCERPT_MAX) add(`${c.claim_id} 的 excerpt 超過 ${EXCERPT_MAX} 字`);
  }
  return errs;
}

/** 預設憲法：14 欄都要有條號與連結，選項要存在，簡化處要寫。 */
export function validatePresets(presets, clauses, schema = loadSchema('preset'), fieldSchema = loadSchema('preset-field')) {
  const errs = [];
  const byId = new Map(clauses.map(({ data }) => [data.id, data]));
  for (const { file, data } of presets) {
    const add = (msg) => errs.push({ file, msg });
    const bad = checkSchema(data, schema);
    if (bad.length) { bad.forEach(add); continue; }
    if (data.id !== basename(file, '.json')) add(`id ${data.id} 與檔名不符`);
    for (const id of byId.keys()) if (!Object.hasOwn(data.fields, id)) add(`缺少欄位 ${id}`);
    for (const [id, f] of Object.entries(data.fields)) {
      if (!byId.has(id)) { add(`欄位 ${id} 不存在`); continue; }
      const wrong = checkSchema(f, fieldSchema);
      if (wrong.length) { wrong.forEach((m) => add(`${id}: ${m}`)); continue; }
      if (!optionsOf(byId.get(id)).some((o) => o.option === f.option)) add(`${id} 沒有選項 ${f.option}`);
      if (f.fit !== 'close' && !f.simplified?.trim()) add(`${id}: 不是完全對應，要寫簡化掉什麼`);
    }
  }
  return errs;
}

export function loadPresets(root = ROOT) {
  const dir = join(root, 'content/presets');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: `content/presets/${f}`, data: readJson(join(dir, f)) }));
}

/** 條文與史料全部檢查。research/claims.json 不存在時報錯。 */
export function runChecks(root = ROOT) {
  const errs = validateClauses(loadContent(root), loadSchema('clause', root));
  errs.push(...validatePresets(loadPresets(root), loadContent(root).clauses, loadSchema('preset', root), loadSchema('preset-field', root)));
  const p = join(root, RESEARCH_FILE);
  if (!existsSync(p)) errs.push({ file: RESEARCH_FILE, msg: '檔案不存在（史料由 T02 交件，尚未存在）' });
  else {
    const research = readJson(p);
    errs.push(...validateResearch(research, loadSchema('research', root)));
    const known = new Set((research.sources ?? []).map((s) => s.source_id));
    for (const { file, data } of loadContent(root).clauses)
      for (const o of optionsOf(data)) for (const id of o.source_ids ?? [])
        if (!known.has(id)) errs.push({ file, msg: `${o.option}: 來源 ${id} 不在 ${RESEARCH_FILE}` });
  }
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errs = runChecks();
  if (errs.length) {
    for (const e of errs) console.error(`::error file=constitution-workshop/${e.file}::${e.msg}`);
    console.error(`憲法工坊：${errs.length} 個問題`);
    process.exit(1);
  }
  const { clauses } = loadContent();
  const n = clauses.reduce((a, { data }) => a + data.options.length, 0);
  console.log(`憲法工坊：${clauses.length} 個條文、${n} 個選項、${loadPresets().length} 部預設憲法、史料檢查通過`);
}
