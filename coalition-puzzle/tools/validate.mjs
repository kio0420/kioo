#!/usr/bin/env node
// 組閣拼圖：快照與來源檢查（CI 用）。用法：node coalition-puzzle/tools/validate.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES_FILE = 'content/sources.json';
const DATE_KEYS = new Set(['as_of', 'last_verified', 'date', 'valid_from', 'valid_to', 'published', 'accessed']);
const FREE_TEXT_KEYS = new Set(['excerpt', 'locator', 'name_orig']); // 原文欄位，允許出現禁用詞
const BANNED_WORDS = ['目前', '現在'];

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const loadSchema = (name) => readJson(join(ROOT, 'schema', `${name}.schema.json`));
const SNAPSHOT_SCHEMA = loadSchema('snapshot');
const SOURCES_SCHEMA = loadSchema('sources');

/** 回傳 { sources, snapshots: [{file,data}] }。sources.json 不存在當 []。 */
export function loadContent(root = ROOT) {
  const c = join(root, 'content');
  const dir = join(c, 'snapshots');
  const sourcesPath = join(root, SOURCES_FILE);
  return {
    sources: existsSync(sourcesPath) ? readJson(sourcesPath) : [],
    snapshots: existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
        .map((f) => ({ file: `content/snapshots/${f}`, data: readJson(join(dir, f)) }))
      : [],
  };
}

const dupes = (xs) => [...new Set(xs.filter((x, i) => xs.indexOf(x) !== i))];

/** 遞迴走訪每一個 key/value（含陣列內的物件）。 */
function eachEntry(value, path, visit) {
  if (Array.isArray(value)) value.forEach((v, i) => eachEntry(v, `${path}[${i}]`, visit));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      visit(k, v, `${path}.${k}`);
      eachEntry(v, `${path}.${k}`, visit);
    }
  }
}

/** 遞迴走訪所有字串，略過原文欄位。 */
function eachString(value, path, visit) {
  if (typeof value === 'string') visit(value, path);
  else if (Array.isArray(value)) value.forEach((v, i) => eachString(v, `${path}[${i}]`, visit));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (!FREE_TEXT_KEYS.has(k)) eachString(v, `${path}.${k}`, visit);
  }
}

/** 真的存在的日期（擋掉 2025-02-30）。 */
function isRealDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(0);
  t.setUTCFullYear(y, mo - 1, d);
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function checkDates(file, value, root, add) {
  eachEntry(value, root, (k, v, p) => {
    if (DATE_KEYS.has(k) && typeof v === 'string' && !isRealDate(v)) add(file, `日期不存在：${p} = ${v}`);
  });
}

function checkSeats(file, s, add) {
  const { seats } = s;
  for (const f of ['elected', 'sitting']) {
    const total = seats[f];
    if (total === null) {
      s.actors.forEach((a) => {
        if (a[f] !== null) add(file, `席次總和錯誤：seats.${f} 為 null，但 ${a.id} 的 ${f} 為 ${a[f]}`);
      });
      continue;
    }
    s.actors.forEach((a) => {
      if (a[f] === null) add(file, `席次總和錯誤：seats.${f} 為 ${total}，但 ${a.id} 的 ${f} 為 null`);
    });
    const sum = s.actors.reduce((x, a) => x + (a[f] ?? 0), 0);
    if (sum !== total) add(file, `席次總和錯誤：seats.${f} 為 ${total}，各黨相加為 ${sum}`);
    if (total > seats.statutory) add(file, `席次總和錯誤：seats.${f} 為 ${total}，大於法定席次 ${seats.statutory}`);
  }
  if (seats[seats.basis] === null) {
    add(file, `席次總和錯誤：basis 為 ${seats.basis}，但 seats.${seats.basis} 為 null`);
  }
}

function checkRefusals(file, s, add) {
  const actorById = new Map(s.actors.map((a) => [a.id, a]));
  const blocIds = new Set(s.blocs.map((b) => b.id));
  // 成員以其聯盟代表；聯盟以自己代表。同一代表即同一聯盟。
  const endpoint = (id) => {
    if (actorById.has(id)) return { bloc: actorById.get(id).bloc };
    if (blocIds.has(id)) return { bloc: id };
    return null;
  };
  s.refusals.forEach((r) => {
    const w = `refusals ${r.id}`;
    const from = endpoint(r.from);
    const to = endpoint(r.to);
    if (!from) add(file, `${w}：from ${r.from} 不存在`);
    if (!to) add(file, `${w}：to ${r.to} 不存在`);
    if (r.from === r.to) add(file, `${w}：from 與 to 相同`);
    else if (from && to && from.bloc !== null && from.bloc === to.bloc) {
      add(file, `${w}：from 與 to 屬於同一聯盟，不可記為拒絕`);
    }
    if (r.valid_to !== null && r.valid_to < r.valid_from) {
      add(file, `${w}：valid_to ${r.valid_to} 早於 valid_from ${r.valid_from}`);
    }
    if (r.valid_from > s.as_of) add(file, `${w}：valid_from ${r.valid_from} 晚於 as_of ${s.as_of}`);
    if (r.valid_to !== null && r.ended_by === null) add(file, `${w}：valid_to 有值但 ended_by 為 null`);
    if (r.valid_to === null && r.ended_by !== null) add(file, `${w}：valid_to 為 null 但 ended_by 有值`);
  });
}

function checkSnapshot(file, s, sourceIds, add) {
  const fileId = basename(file, '.json');
  if (s.id !== fileId) add(file, `id ${s.id} 與檔名 ${fileId} 不符`);

  // 1. id 唯一
  for (const id of dupes([...s.actors.map((a) => a.id), ...s.blocs.map((b) => b.id)])) {
    add(file, `actors 與 blocs 的 id 重複：${id}`);
  }
  for (const id of dupes(s.refusals.map((r) => r.id))) add(file, `refusals id 重複：${id}`);

  // 2. 所有 source_ids 都要存在
  eachEntry(s, '$', (k, v, p) => {
    if (k === 'source_ids' && Array.isArray(v)) {
      v.forEach((id) => { if (!sourceIds.has(id)) add(file, `缺來源 ${id}（${p}）`); });
    }
  });

  // 3. 席次
  checkSeats(file, s, add);

  // 4. 日期
  checkDates(file, s, '$', add);
  if (s.last_verified < s.as_of) add(file, `last_verified ${s.last_verified} 早於 as_of ${s.as_of}`);
  s.aftermath.forEach((a, i) => {
    if (a.date <= s.as_of) add(file, `aftermath[${i}] 日期 ${a.date} 須晚於 as_of ${s.as_of}`);
  });

  // 5. 聯盟
  const blocIds = new Set(s.blocs.map((b) => b.id));
  s.actors.forEach((a) => {
    if (a.bloc !== null && !blocIds.has(a.bloc)) add(file, `${a.id} 的 bloc ${a.bloc} 不存在`);
  });
  s.blocs.forEach((b) => {
    const n = s.actors.filter((a) => a.bloc === b.id).length;
    if (n < 2) add(file, `聯盟 ${b.id} 只有 ${n} 個成員，至少要 2 個`);
  });

  // 6. 拒絕關係
  checkRefusals(file, s, add);

  // 7. 爭議席次：採用值必須在 values 裡，且等於主體的欄位值
  const actorById = new Map(s.actors.map((a) => [a.id, a]));
  s.disputes.forEach((d, i) => {
    const actor = actorById.get(d.subject);
    if (!actor) { add(file, `disputes[${i}] 主體 ${d.subject} 不存在`); return; }
    if (!d.values.some((v) => v.value === d.used)) add(file, `disputes[${i}] 採用值 ${d.used} 不在 values 裡`);
    if (actor[d.field] !== d.used) {
      add(file, `disputes[${i}] 採用值 ${d.used} 與 ${d.subject} 的 ${d.field} 值 ${actor[d.field]} 不符`);
    }
  });

  // 8. 禁用詞與「其他」
  eachString(s, '$', (str, p) => {
    for (const w of BANNED_WORDS) if (str.includes(w)) add(file, `含禁用詞「${w}」：${p}`);
  });
  s.actors.forEach((a, i) => {
    if (a.name.trim() === '其他') add(file, `actors[${i}] 的 name 不可是「其他」`);
  });
}

/** 回傳 [{file,msg}]；空陣列代表通過。 */
export function validate(content) {
  const errs = [];
  const add = (file, msg) => errs.push({ file, msg });
  const { sources, snapshots } = content;

  // 先做 schema 檢查，不過就不做後續
  checkSchema(sources, SOURCES_SCHEMA).forEach((m) => add(SOURCES_FILE, m));
  for (const { file, data } of snapshots) {
    checkSchema(data, SNAPSHOT_SCHEMA).forEach((m) => add(file, m));
  }
  if (errs.length) return errs;

  for (const id of dupes(sources.map((x) => x.id))) add(SOURCES_FILE, `來源 id 重複：${id}`);
  checkDates(SOURCES_FILE, sources, '$', add);
  const sourceIds = new Set(sources.map((x) => x.id));

  for (const { file, data } of snapshots) checkSnapshot(file, data, sourceIds, add);
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const content = loadContent();
  const errs = validate(content);
  if (errs.length) {
    for (const e of errs) console.error(`::error file=coalition-puzzle/${e.file}::${e.msg}`);
    console.error(`組閣拼圖：${errs.length} 個問題`);
    process.exit(1);
  }
  console.log(`組閣拼圖：${content.snapshots.length} 個快照、${content.sources.length} 個來源，檢查通過`);
}
