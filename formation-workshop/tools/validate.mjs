#!/usr/bin/env node
// 編制工坊：檢查 content/ 的所有資料（CI 用）。用法：node formation-workshop/tools/validate.mjs
import { loadContent, loadSchemas, validate } from './lib.mjs';

const content = loadContent();
const errs = validate(content, loadSchemas());
const n = content.components.length + content.formations.length + content.scenarios.length;
if (errs.length) {
  for (const e of errs) console.error(`::error file=formation-workshop/${e.file}::[${e.code}] ${e.msg}`);
  console.error(`編制工坊：${errs.length} 個問題`);
  process.exit(1);
}
console.log(`編制工坊：${n} 個檔案檢查通過（${content.components.length} 組件、${content.formations.length} 編制、${content.scenarios.length} 情境）`);
