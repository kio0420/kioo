// 東線戰前推演 T04：資訊隔離。對手只拿得到證據與帶誤差的估計；core/ 不用系統時間與亂數。
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { estimate, toEvidence, type Evidence } from '../core/shared/evidence.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); // eastern-front-eve/
const CORE = join(ROOT, 'core');

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

// 去掉註解，字串原樣保留（匯入路徑與 URL 都在字串裡）
const stripComments = (src: string): string =>
  src.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str) => str ?? '');

// 回傳違規的匯入（空陣列代表通過）。只檢查 core/<劇本>/enemy*.ts；允許 core/shared/ 底下的檔與同資料夾的 enemy*.ts。
export function badImports(path: string, source: string): string[] {
  const p = path.replaceAll('\\', '/');
  if (!/(^|\/)core\/[^/]+\/enemy[^/]*\.ts$/.test(p)) return [];
  const code = stripComments(source);
  const specs: string[] = [];
  const pick = (re: RegExp) => { for (const m of code.matchAll(re)) specs.push(m[1]); };
  pick(/\bimport\s+(?!\s*['"])[^;'"]*?\sfrom\s*['"]([^'"]+)['"]/g); // import x from / import type {x} from
  pick(/\bexport\s[^;'"]*?\sfrom\s*['"]([^'"]+)['"]/g);            // export {x} from / export * from
  pick(/\bimport\s*['"]([^'"]+)['"]/g);                            // import 'x'
  pick(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g);                  // import('x')
  const bad = specs.filter((s) => {
    if (!s.startsWith('./') && !s.startsWith('../')) return true; // 套件與 node: 內建模組都不准
    const target = posix.normalize(posix.join(posix.dirname(p), s));
    if (/(^|\/)core\/shared\/.+/.test(target)) return false;
    const base = posix.basename(target);
    return !(posix.dirname(target) === posix.dirname(p) && /^enemy.*\.ts$/.test(base));
  });
  if (/\bimport\s*\(\s*(?!['"])/.test(code)) bad.push('import() 不是字面字串，無法檢查');
  return bad;
}

test('toEvidence 多出來的欄位（真假、真實部署）一律丟掉', () => {
  const input = { day: 3, sector: 'north', channel: 'air', sign: 1, points: 2, flaw: 0.5, fake: true, actual: 9 };
  const out: Evidence = toEvidence(input as Evidence);
  assert.deepEqual(Object.keys(out).sort(), ['channel', 'day', 'flaw', 'points', 'sector', 'sign']);
  assert.equal(out.day, 3);
  assert.equal(out.flaw, 0.5);
});

test('estimate 只輸出 week、subject、spread、value，同種子同值、不同種子不同值', () => {
  const a = estimate(7, 2, '假的部隊', 1000, 0.1);
  assert.deepEqual(Object.keys(a).sort(), ['spread', 'subject', 'value', 'week']);
  assert.deepEqual(estimate(7, 2, '假的部隊', 1000, 0.1), a);
  assert.notEqual(estimate(8, 2, '假的部隊', 1000, 0.1).value, a.value);
});

test('estimate 1000 個種子都落在真實值的 ±spread 之內', () => {
  const truth = 1000, spread = 0.1;
  for (let seed = 0; seed < 1000; seed++) {
    const { value } = estimate(seed, 1, '假的部隊', truth, spread);
    assert.ok(Math.abs(value - truth) <= spread * truth + 1e-9, `seed ${seed} 得到 ${value}`);
  }
});

test('badImports 抓得到禁止的匯入，放行 core/shared 與同資料夾的 enemy*.ts', () => {
  const src = [
    "import type { Truth } from './truth.ts';",
    "import { state } from '../kursk/state.ts';",
    "import { Evidence } from '../shared/evidence.ts';",
    "import { board } from './enemy-board.ts';",
  ].join('\n');
  assert.deepEqual(badImports('core/kursk/enemy-ai.ts', src), ['./truth.ts', '../kursk/state.ts']);
});

test('badImports 涵蓋五種匯入寫法', () => {
  const bad = (s: string) => badImports('core/kursk/enemy-ai.ts', s);
  assert.deepEqual(bad("import { a } from './x-bad.ts';"), ['./x-bad.ts']);
  assert.deepEqual(bad("import type { A } from './x-bad.ts';"), ['./x-bad.ts']);
  assert.deepEqual(bad("export { a } from './x-bad.ts';"), ['./x-bad.ts']);
  assert.deepEqual(bad("export * from './x-bad.ts';"), ['./x-bad.ts']);
  assert.deepEqual(bad("import './x-bad.ts';"), ['./x-bad.ts']);
  assert.deepEqual(bad("const m = await import('./x-bad.ts');"), ['./x-bad.ts']);
  assert.deepEqual(bad("const m = await import(name);"), ['import() 不是字面字串，無法檢查']);
});

test('badImports 不檢查非 enemy 的檔，也不受註解裡的匯入影響', () => {
  const src = "import { t } from './truth.ts';";
  assert.deepEqual(badImports('core/kursk/truth.ts', src), []);
  assert.deepEqual(badImports('core/kursk/enemy-ai.ts', `// import { t } from './truth.ts';`), []);
});

test('實際的 core/ 全部檔案，enemy*.ts 沒有越權匯入', () => {
  const files = walk(CORE).filter((f) => f.endsWith('.ts'));
  for (const f of files) {
    const rel = relative(ROOT, f).replaceAll('\\', '/');
    assert.deepEqual(badImports(rel, readFileSync(f, 'utf8')), [], rel);
  }
});

test('core/ 全部 .ts 不用系統時間、亂數或加密（先去掉註解）', () => {
  const files = walk(CORE).filter((f) => f.endsWith('.ts'));
  for (const f of files) {
    const rel = relative(ROOT, f).replaceAll('\\', '/');
    const src = stripComments(readFileSync(f, 'utf8'));
    for (const bad of [/Math\.random/, /\bDate\b/, /performance\.now/, /process\.hrtime/, /crypto/]) {
      assert.doesNotMatch(src, bad, `${rel} 用了 ${bad}`);
    }
  }
});
