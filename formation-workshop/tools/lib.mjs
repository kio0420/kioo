// 編制工坊：內容檢查（docs/MODEL.md 第 2 節與 5.6）。不依賴任何套件。
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CAPS = ['hold', 'assault', 'indirect', 'anti_armor', 'air_def', 'recon', 'engineer', 'sustain', 'command'];
const SCHEMAS = ['component', 'formation', 'scenario', 'sources', 'comparison'];

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const listJson = (dir) => readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

export function loadSchemas(root = ROOT) {
  return Object.fromEntries(SCHEMAS.map((n) => [n, readJson(join(root, 'schema', `${n}.schema.json`))]));
}

/** Reads content/. Each item keeps the file it came from. */
export function loadContent(root = ROOT) {
  const c = join(root, 'content');
  const many = (sub) => listJson(join(c, sub)).map((f) => ({ file: `content/${sub}/${f}`, data: readJson(join(c, sub, f)) }));
  return {
    components: many('components'),
    formations: many('formations'),
    scenarios: many('scenarios'),
    comparisons: many('comparisons'),
    sources: { file: 'content/sources.json', data: readJson(join(c, 'sources.json')) },
  };
}

// ---- A small JSON Schema subset: type, enum, pattern, minLength, minimum, maximum,
// required, properties, additionalProperties: false, items, minItems, maxItems, oneOf.
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeOk = (v, t) => (Array.isArray(t) ? t : [t]).some((x) => typeOf(v) === x || (x === 'number' && typeof v === 'number'));

export function checkSchema(value, schema, path = '$') {
  const errs = [];
  if (schema.oneOf) {
    const ok = schema.oneOf.filter((s) => checkSchema(value, s, path).length === 0).length;
    if (ok !== 1) errs.push(`${path}: 不符合任一允許的格式`);
    return errs;
  }
  if (schema.type && !typeOk(value, schema.type)) return [`${path}: 型別應為 ${[].concat(schema.type).join('/')}`];
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${path}: 只能是 ${schema.enum.join('、')}`);
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) errs.push(`${path}: 不可為空`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errs.push(`${path}: 格式不符 ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${path}: 不可小於 ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${path}: 不可大於 ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) errs.push(`${path}: 至少 ${schema.minItems} 項`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errs.push(`${path}: 最多 ${schema.maxItems} 項`);
    if (schema.items) value.forEach((v, i) => errs.push(...checkSchema(v, schema.items, `${path}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required ?? []) if (!(k in value)) errs.push(`${path}: 缺少欄位 ${k}`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) errs.push(...checkSchema(v, schema.properties[k], `${path}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${path}: 不認識的欄位 ${k}`);
    }
  }
  return errs;
}

// ---- 第 2 節：由 role_breakdown 算等級
const LEVEL_STEPS = [[70, 5], [45, 4], [25, 3], [10, 2]];

export function levelFromShare(per100) {
  if (per100 <= 0) return 0;
  for (const [min, lv] of LEVEL_STEPS) if (per100 >= min) return lv;
  return 1;
}

/** Returns { cap: level } computed from a game component's role_breakdown (uses the min counts). */
export function computeLevels(comp) {
  const people = comp.personnel.min;
  const out = {};
  for (const cap of CAPS) {
    let eq = 0;
    for (const g of comp.role_breakdown) {
      if (g.primary.includes(cap)) eq += g.count.min;
      else if (g.secondary.includes(cap)) eq += 0.25 * g.count.min;
    }
    let lv = levelFromShare((eq / people) * 100);
    if ((comp.no_dedicated_equipment ?? []).includes(cap)) lv = Math.min(lv, 3);
    if (cap === 'hold' && comp.self_defense_only) lv = 1;
    out[cap] = lv;
  }
  return out;
}

// ---- 地名：情境與編制的文字不可出現真實地點（清單會再擴充）
export const PLACE_DENYLIST = readFileSync(join(ROOT, 'tools', 'place-denylist.txt'), 'utf8')
  .split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));

const FORBIDDEN_KEYS = ['dismount', 'dismounted', 'dismount_infantry', 'supply', 'supplies', 'total_personnel', '可下車步兵'];

function findForbiddenKeys(v, path, out) {
  if (Array.isArray(v)) v.forEach((x, i) => findForbiddenKeys(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.includes(k)) out.push(`${path}.${k}`);
      findForbiddenKeys(x, `${path}.${k}`, out);
    }
}

const sumWeights = (o) => Object.values(o).reduce((a, b) => a + b, 0);

function coversHours(segs, hours) {
  const s = [...segs].sort((a, b) => a.from - b.from);
  if (!s.length || s[0].from !== 0 || s.at(-1).to !== hours) return false;
  return s.every((x, i) => x.to > x.from && (i === 0 || s[i - 1].to === x.from));
}

/**
 * Checks all content. Returns [{ code, file, msg }]; empty means everything passed.
 * Codes: schema, duplicate-id, missing-source, unknown-source, sourced-mixes-game, unknown-component,
 * echelon-mismatch, level-mismatch, breakdown-sum, crew-missing, coverage, weights, stored-derived, place-name.
 */
export function validate(content, schemas) {
  const errs = [];
  const add = (code, file, msg) => errs.push({ code, file, msg });

  const items = [
    ...content.components.map((x) => ['component', x]),
    ...content.formations.map((x) => ['formation', x]),
    ...content.scenarios.map((x) => ['scenario', x]),
    ...content.comparisons.map((x) => ['comparison', x]),
    ['sources', content.sources],
  ];
  for (const [kind, { file, data }] of items) {
    for (const m of checkSchema(data, schemas[kind])) add('schema', file, m);
    const bad = [];
    findForbiddenKeys(data, '$', bad);
    for (const p of bad) add('stored-derived', file, `${p}：可下車步兵、總人數與供給一律由程式算，不可存檔`);
  }
  if (errs.length) return errs; // later checks assume valid shapes

  const sourceIds = new Set(content.sources.data.map((s) => s.id));
  const comps = new Map();
  const seen = new Set();
  const uniq = (file, id) => {
    if (seen.has(id)) add('duplicate-id', file, `id 重複：${id}`);
    seen.add(id);
  };

  for (const { file, data: c } of content.components) {
    uniq(file, c.id);
    comps.set(c.id, c);
    if (c.basis === 'sourced' && c.source_ids.length === 0) add('missing-source', file, 'basis 為 sourced 時必須有 source_ids');
    for (const s of c.source_ids) if (!sourceIds.has(s)) add('unknown-source', file, `sources.json 沒有 ${s}`);
    if (c.basis === 'game' && !c.id.startsWith('g-')) add('schema', file, '虛構零件的 id 要以 g- 開頭');
    if (c.is_infantry && !c.crew) add('crew-missing', file, '步兵組件必須有 crew（查不到填 null）');
    if (c.basis === 'game') {
      if (!c.role_breakdown) { add('schema', file, 'basis 為 game 時必須有 role_breakdown'); continue; }
      for (const k of ['min', 'max']) {
        const sum = c.role_breakdown.reduce((a, g) => a + g.count[k], 0);
        if (sum !== c.personnel[k]) add('breakdown-sum', file, `role_breakdown 人數 ${k} 合計 ${sum}，personnel 為 ${c.personnel[k]}`);
      }
      const want = computeLevels(c);
      for (const cap of CAPS) {
        const got = c.capabilities[cap];
        const lowerWithNote = got < want[cap] && (c.rating_notes ?? '').includes('取低');
        if (got !== want[cap] && !lowerWithNote)
          add('level-mismatch', file, `${cap} 寫 ${got} 級，依第 2 節算出 ${want[cap]} 級`);
      }
    }
  }

  const forms = new Map();
  for (const { file, data: f } of content.formations) {
    uniq(file, f.id);
    forms.set(f.id, f);
    if (f.basis === 'sourced') {
      if (f.source_ids.length === 0) add('missing-source', file, 'basis 為 sourced 時必須有 source_ids');
      for (const k of ['origin_label', 'design_intent', 'design_cost'])
        if (!f[k]) add('schema', file, `basis 為 sourced 時必須有 ${k}`);
    }
    for (const s of f.source_ids) if (!sourceIds.has(s)) add('unknown-source', file, `sources.json 沒有 ${s}`);
    for (const { component_id } of f.components) {
      const c = comps.get(component_id);
      if (!c) add('unknown-component', file, `找不到組件 ${component_id}`);
      else if (f.basis === 'sourced' && c.basis !== 'sourced')
        add('sourced-mixes-game', file, `真實編制不可使用虛構零件 ${component_id}`);
    }
  }

  const scens = new Map();
  for (const { file, data: s } of content.scenarios) {
    uniq(file, s.id);
    scens.set(s.id, s);
    if (!coversHours(s.phases, s.hours)) add('coverage', file, 'phases 必須連續蓋滿 0 到 hours');
    for (const cap of CAPS) if (!coversHours(s.demand[cap], s.hours)) add('coverage', file, `demand.${cap} 沒有連續蓋滿 0 到 ${s.hours}`);
    for (const k of ['infantry_required', 'attrition_rate', 'resupply'])
      if (!coversHours(s[k], s.hours)) add('coverage', file, `${k} 沒有連續蓋滿 0 到 ${s.hours}`);
    if (Math.abs(sumWeights(s.weights) - 1) > 1e-9) add('weights', file, `weights 合計 ${sumWeights(s.weights)}，應為 1`);
    const text = [s.name, s.terrain_note, ...Object.values(s.demand_rationale), ...s.phases.map((p) => p.label)].join('\n');
    for (const p of PLACE_DENYLIST) if (text.includes(p)) add('place-name', file, `出現真實地名「${p}」，情境地形必須虛構`);
  }

  for (const { file, data: list } of content.comparisons) {
    for (const cmp of list) {
      const s = scens.get(cmp.scenario_id);
      if (!s) { add('unknown-component', file, `找不到情境 ${cmp.scenario_id}`); continue; }
      const fs = cmp.formation_ids.map((id) => forms.get(id));
      if (fs.some((f) => !f)) { add('unknown-component', file, `${cmp.id}：有找不到的編制`); continue; }
      const ech = new Set([s.echelon, ...fs.map((f) => f.echelon)]);
      if (ech.size > 1)
        add('echelon-mismatch', file, `${cmp.id}：營與旅不可直接比較（${[...ech].join('、')}）。BCT 是旅，BTG 是營級特遣隊。`);
    }
  }
  return errs;
}
