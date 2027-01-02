#!/usr/bin/env node
// 戰機設計局：檢查 research/*.json 的史料與 schema（CI 用）。用法：node fighter-bureau/tools/validate.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const loadSchema = (name) => readJson(join(ROOT, 'schema', `${name}.schema.json`));

export const loadResearch = () => {
  const dir = join(ROOT, 'research');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ file: `research/${f}`, data: readJson(join(dir, f)) }));
};

export function validate(files, schema = loadSchema('research')) {
  const errs = [];
  const add = (file, msg) => errs.push({ file, msg });
  const seenSources = new Set();
  const recordMap = new Map();

  for (const { file, data } of files) {
    const schemaErrs = checkSchema(data, schema);
    schemaErrs.forEach((m) => add(file, m));
    if (schemaErrs.length) continue;

    const localSources = new Set();
    for (const s of data.sources) {
      if (seenSources.has(s.source_id)) add(file, `重複的 source_id ${s.source_id}`);
      seenSources.add(s.source_id);
      localSources.add(s.source_id);
    }

    for (const ac of data.aircraft) {
      for (const r of ac.records) {
        if (recordMap.has(r.record_id)) add(file, `重複的 record_id ${r.record_id}`);
        recordMap.set(r.record_id, { file, record: r });
        if (!localSources.has(r.source_id)) {
          add(file, `${r.record_id} 的 source_id ${r.source_id} 不在本檔 sources 裡`);
        }
      }
    }
  }

  // Symmetric conflicts_with check
  for (const [id, { file, record }] of recordMap.entries()) {
    for (const otherId of record.conflicts_with) {
      if (!recordMap.has(otherId)) {
        add(file, `${id} 的 conflicts_with 指向不存在的 ${otherId}`);
      } else if (!recordMap.get(otherId).record.conflicts_with.includes(id)) {
        add(file, `${id} 列了矛盾 ${otherId}，但 ${otherId} 未列回 ${id}`);
      }
    }
  }

  return errs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = loadResearch();
  const errs = validate(files);
  if (errs.length) {
    for (const e of errs) console.error(`::error file=fighter-bureau/${e.file}::${e.msg}`);
    console.error(`戰機設計局：${errs.length} 個問題`);
    process.exit(1);
  }
  const acCount = files.reduce((a, f) => a + f.data.aircraft.length, 0);
  const recCount = files.reduce((a, f) => a + f.data.aircraft.reduce((b, ac) => b + ac.records.length, 0), 0);
  console.log(`戰機設計局：${files.length} 個史料檔、${acCount} 種機型、${recCount} 筆試飛紀錄檢查通過`);
}
