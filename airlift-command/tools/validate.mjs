#!/usr/bin/env node
// 歷史空運調度：檢查 research/*.json 的史料、飛機型錄與統計表加總（CI 用）。用法：node airlift-command/tools/validate.mjs
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSchema } from '../../formation-workshop/tools/lib.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
export const loadSchema = (name) => readJson(join(ROOT, 'schema', `${name}.schema.json`));

export function validateAircraftFile(relPath = 'research/aircraft-ww2.json') {
  const errs = [];
  const full = join(ROOT, relPath);
  if (!existsSync(full)) return [{ file: relPath, msg: '檔案不存在' }];
  const data = readJson(full);
  const schema = loadSchema('aircraft');
  for (const m of checkSchema(data, schema)) errs.push({ file: relPath, msg: m });
  if (errs.length) return errs;

  const sourceIds = new Set();
  for (const s of data.sources) {
    if (sourceIds.has(s.source_id)) errs.push({ file: relPath, msg: `重複的 source_id ${s.source_id}` });
    sourceIds.add(s.source_id);
  }
  const acIds = new Set();
  for (const ac of data.aircraft) {
    if (acIds.has(ac.id)) errs.push({ file: relPath, msg: `重複的飛機 id ${ac.id}` });
    acIds.add(ac.id);
    for (const sid of ac.source_ids) {
      if (!sourceIds.has(sid)) errs.push({ file: relPath, msg: `${ac.id} 引用不存在的 source_id ${sid}` });
    }
    if (ac.empty_kg !== null && ac.mtow_kg !== null && ac.mtow_kg <= ac.empty_kg) {
      errs.push({ file: relPath, msg: `${ac.id} 的 mtow_kg 必須大於 empty_kg` });
    }
  }
  return errs;
}

export function validateCampaignFile(relPath = 'research/campaigns-baseline.json') {
  const errs = [];
  const full = join(ROOT, relPath);
  if (!existsSync(full)) return [{ file: relPath, msg: '檔案不存在' }];
  const data = readJson(full);
  const schema = loadSchema('campaigns');
  for (const m of checkSchema(data, schema)) errs.push({ file: relPath, msg: m });
  if (errs.length) return errs;

  const sourceIds = new Set();
  for (const s of data.sources) {
    if (sourceIds.has(s.source_id)) errs.push({ file: relPath, msg: `重複的 source_id ${s.source_id}` });
    sourceIds.add(s.source_id);
  }

  const factMap = new Map();
  for (const f of data.facts) {
    if (factMap.has(f.fact_id)) errs.push({ file: relPath, msg: `重複的 fact_id ${f.fact_id}` });
    factMap.set(f.fact_id, f);
    if (!sourceIds.has(f.source_id)) errs.push({ file: relPath, msg: `${f.fact_id} 引用不存在的 source_id ${f.source_id}` });
  }
  for (const [id, f] of factMap.entries()) {
    for (const otherId of f.conflicts_with) {
      if (!factMap.has(otherId)) errs.push({ file: relPath, msg: `${id} 的 conflicts_with 指向不存在的 ${otherId}` });
      else if (!factMap.get(otherId).conflicts_with.includes(id)) {
        errs.push({ file: relPath, msg: `${id} 列了矛盾 ${otherId}，但 ${otherId} 未列回 ${id}` });
      }
    }
  }

  // CLAUDE.md: 匯入統計表時必須檢查加總，不符就停下來回報
  for (const t of data.tables) {
    if (!sourceIds.has(t.source_id)) errs.push({ file: relPath, msg: `${t.table_id} 引用不存在的 source_id ${t.source_id}` });
    const sum = t.items.reduce((acc, item) => acc + item.value, 0);
    if (Math.abs(sum - t.declared_total) > t.tolerance) {
      errs.push({
        file: relPath,
        msg: `${t.table_id} 加總不符：細項和為 ${sum}，宣告總數為 ${t.declared_total}（容差 ${t.tolerance}）`,
      });
    }
  }

  return errs;
}

export function validateAll() {
  return [...validateAircraftFile(), ...validateCampaignFile()];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errs = validateAll();
  if (errs.length) {
    for (const e of errs) console.error(`::error file=airlift-command/${e.file}::${e.msg}`);
    console.error(`歷史空運調度：${errs.length} 個問題`);
    process.exit(1);
  }
  console.log('歷史空運調度：飛機型錄、雙戰役史料與統計表加總檢查通過');
}
