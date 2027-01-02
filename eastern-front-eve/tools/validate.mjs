#!/usr/bin/env node
// 東線戰前推演：檢查 research/*.json 的史料（CI 用）。用法：node eastern-front-eve/tools/validate.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const loadSchema = (name) => readJson(join(ROOT, 'schema', `${name}.schema.json`));
// 正式史料還沒寫完時 research/ 裡可能沒有 json，回傳空陣列。
export const loadResearch = () => {
  const dir = join(ROOT, 'research');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: `research/${f}`, data: readJson(join(dir, f)) }));
};

const EXCERPT_MAX = 80; // 原文短摘只能是片段，不能整段抄
const NEEDS_SCOPE = ['strength', 'reserve', 'loss']; // 有數字的兵力、預備隊、損失一定要講範圍

/** 回傳 [{file, msg}]；空陣列代表全部通過。 */
export function validate(files, schema = loadSchema('research')) {
  const errs = [];
  const add = (file, msg) => errs.push({ file, msg });
  const seen = new Set();
  const claimOf = new Map(); // 全部檔案的 claim_id -> { file, claim }，矛盾可跨檔
  for (const { file, data } of files) {
    for (const c of Array.isArray(data.claims) ? data.claims : []) claimOf.set(c?.claim_id, { file, claim: c });
  }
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
      for (const x of c.conflicts_with) {
        if (!claimOf.has(x)) add(file, `${c.claim_id} 的 conflicts_with 指向不存在的 ${x}`);
        else if (!claimOf.get(x).claim?.conflicts_with?.includes(c.claim_id)) add(file, `${c.claim_id} 列了 ${x}，但 ${x} 沒有列回 ${c.claim_id}`);
      }
      if (c.excerpt && Array.from(c.excerpt).length > EXCERPT_MAX) add(file, `${c.claim_id} 的 excerpt 超過 ${EXCERPT_MAX} 字`);
      if (NEEDS_SCOPE.includes(c.topic) && c.value !== null && c.scope === null) add(file, `${c.claim_id} 有 value 但 scope 不可為 null（要說明數字包含哪些部隊）`);
      if (c.topic === 'fortification' && c.status === null) add(file, `${c.claim_id} 是工事，status 不可為 null（計畫或已完成要分清楚）`);
    }
  }
  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = loadResearch();
  const errs = validate(files);
  if (errs.length) {
    for (const e of errs) console.error(`::error file=eastern-front-eve/${e.file}::${e.msg}`);
    console.error(`東線戰前推演：${errs.length} 個問題`);
    process.exit(1);
  }
  const n = files.reduce((a, f) => a + f.data.claims.length, 0);
  console.log(`東線戰前推演：${files.length} 個史料檔、${n} 筆說法檢查通過`);
}
