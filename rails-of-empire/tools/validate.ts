// 驗證 content/ 底下所有劇本，以及有電腦對手設定的劇本的 ai.json。CI 會跑：node rails-of-empire/tools/validate.ts
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { validateScenario } from '../core/schema.ts';

const root = new URL('../content/', import.meta.url);
let bad = 0;
for (const dir of readdirSync(root)) {
  const raw = JSON.parse(readFileSync(new URL(`${dir}/scenario.json`, root), 'utf8')) as { edges?: { id: string }[] };
  const err = validateScenario(raw);
  const aiFile = new URL(`${dir}/ai.json`, root);
  if (existsSync(aiFile)) {
    const edges = new Set((raw.edges ?? []).map((e) => e.id));
    const ai = JSON.parse(readFileSync(aiFile, 'utf8')) as { goals?: Record<string, { id: string; weight: number; edges: string[] }[]> };
    for (const f of ['russia', 'japan', 'qing']) {
      const gs = ai.goals?.[f];
      if (!Array.isArray(gs) || gs.length === 0) { err.push(`ai.json 缺少 ${f} 的目標路線`); continue; }
      for (const g of gs) {
        if (!(typeof g.weight === 'number' && g.weight > 0)) err.push(`ai.json ${f}.${g.id} 的權重要是正數`);
        for (const e of g.edges) if (!edges.has(e)) err.push(`ai.json ${f}.${g.id} 的路段 ${e} 不存在`);
      }
    }
  }
  if (err.length > 0) { bad += 1; console.error(`✗ ${dir}\n  ${err.join('\n  ')}`); } else console.log(`✓ ${dir}`);
}
if (bad > 0) process.exit(1);
