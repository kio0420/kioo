// 驗證 content/ 底下所有劇本。CI 會跑：node rails-of-empire/tools/validate.ts
import { readFileSync, readdirSync } from 'node:fs';
import { validateScenario } from '../core/schema.ts';

const root = new URL('../content/', import.meta.url);
let bad = 0;
for (const dir of readdirSync(root)) {
  const err = validateScenario(JSON.parse(readFileSync(new URL(`${dir}/scenario.json`, root), 'utf8')));
  if (err.length > 0) { bad += 1; console.error(`✗ ${dir}\n  ${err.join('\n  ')}`); } else console.log(`✓ ${dir}`);
}
if (bad > 0) process.exit(1);
