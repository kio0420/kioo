#!/usr/bin/env node
// 1948 抉擇：檢查 research/*.json 的史料（CI 用）。用法：node china-1948/tools/validate.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const loadSchema = (name) => readJson(join(ROOT, 'schema', `${name}.schema.json`));
export const loadResearch = () =>
  readdirSync(join(ROOT, 'research')).filter((f) => f.endsWith('.json') && f !== 'names.json').sort() // names.json 是對照表，由 engine/tests/names.test.ts 檢查
    .map((f) => ({ file: `research/${f}`, data: readJson(join(ROOT, 'research', f)) }));

const EXCERPT_MAX = 80; // 原文短摘只能是片段，不能整段抄

/** 回傳 [{file, msg}]；空陣列代表全部通過。 */
export function validate(files, schema = loadSchema('research')) {
  const errs = [];
  const add = (file, msg) => errs.push({ file, msg });
  const seen = new Set();
  const claimIds = new Set(files.flatMap((f) => f.data.claims?.map((c) => c.claim_id) ?? []));
  for (const { file, data } of files) {
    const schemaErrs = checkSchema(data, schema);
    schemaErrs.forEach((m) => add(file, m));
    if (schemaErrs.length) continue;
    const sourceIds = new Set();
    for (const s of data.sources) {
      if (seen.has(s.source_id)) add(file, `重複的 source_id ${s.source_id}`);
      seen.add(s.source_id); sourceIds.add(s.source_id);
    }
    for (const c of data.claims) {
      if (seen.has(c.claim_id)) add(file, `重複的 claim_id ${c.claim_id}`);
      seen.add(c.claim_id);
      if (!sourceIds.has(c.source_id)) add(file, `${c.claim_id} 的 source_id ${c.source_id} 不在本檔 sources 裡`);
      for (const x of c.conflicts_with) if (!claimIds.has(x)) add(file, `${c.claim_id} 的 conflicts_with 指向不存在的 ${x}`);
      if (c.excerpt && c.excerpt.length > EXCERPT_MAX) add(file, `${c.claim_id} 的 excerpt 超過 ${EXCERPT_MAX} 字`);
    }
  }
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = loadResearch();
  const errs = validate(files);
  if (errs.length) {
    for (const e of errs) console.error(`::error file=china-1948/${e.file}::${e.msg}`);
    console.error(`1948 抉擇：${errs.length} 個問題`);
    process.exit(1);
  }
  const n = files.reduce((a, f) => a + f.data.claims.length, 0);
  console.log(`1948 抉擇：${files.length} 個史料檔、${n} 筆說法檢查通過`);
}
