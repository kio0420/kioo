// T19：錯字、用語統一、連結檢查。
// 用法（repo 根目錄）：node route-politics-sim/tools/lint-text.mjs
// 檢查：文件裡的相對連結都存在；中文之間沒有半形逗號、冒號、分號；沒有重複的標點；
// 玩家看得到的文字（事件、劇本、網頁、核心說明）用語一致。research/ 是原文轉錄，只檢查連結。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', 'dist', '.vite']);

/** 用語：左邊不要用，改用右邊。 */
export const TERMS = [
  [/(?<![居人選市])民代(?!表)/, '民代', '民意代表'],
  [/蚊子館/, '蚊子館', '蚊子站'],
  [/自償比/, '自償比', '自償率'],
  [/運量預測/, '運量預測', '運量預估'],
  [/徵收補償倍率/, '徵收補償倍率', '徵收補償倍數'],
];

const CJK = '\\u3400-\\u9fff\\uf900-\\ufaff';
const HALF = new RegExp(`[${CJK}][,:;][${CJK}]`);
const DOUBLE = /([，。、；：！？])\1/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** 玩家看得到的字串：JSON 的字串值、原始碼的字串字面值與 JSX 文字（粗略，但夠抓錯字）。 */
function visibleText(file, text) {
  if (file.endsWith('.json')) {
    const out = [];
    const visit = (v) => (typeof v === 'string' ? out.push(v) : v && typeof v === 'object' && Object.values(v).forEach(visit));
    visit(JSON.parse(text));
    return out.join('\n');
  }
  return text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
}

export function lint(base = root) {
  const problems = [];
  const add = (file, line, msg) => problems.push(`${relative(base, file)}${line ? `:${line}` : ''}：${msg}`);
  for (const file of walk(base)) {
    const rel = relative(base, file);
    const text = readFileSync(file, 'utf8');
    if (file.endsWith('.md')) {
      text.split('\n').forEach((l, i) => {
        for (const m of l.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)) {
          const target = m[1];
          if (/^[a-z]+:/i.test(target)) continue;
          if (!existsSync(resolve(dirname(file), target))) add(file, i + 1, `連結找不到 ${target}`);
        }
      });
    }
    if (rel.startsWith('research') || rel === 'SPEC.md') continue;
    const player = /^(content|web\/src|core)\//.test(rel) && /\.(json|ts|tsx)$/.test(file);
    const doc = file.endsWith('.md');
    if (!player && !doc) continue;
    const body = player ? visibleText(file, text) : text;
    body.split('\n').forEach((l, i) => {
      const at = player ? 0 : i + 1;
      if (HALF.test(l)) add(file, at, `中文之間用了半形標點：${l.trim().slice(0, 40)}`);
      if (DOUBLE.test(l)) add(file, at, `重複的標點：${l.trim().slice(0, 40)}`);
      if (player) for (const [re, bad, good] of TERMS) if (re.test(l)) add(file, at, `用語「${bad}」改成「${good}」：${l.trim().slice(0, 40)}`);
    });
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = lint();
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`\n路線政治模擬器文字檢查：${problems.length} 個問題`);
    process.exit(1);
  }
  console.log('路線政治模擬器文字檢查：連結、標點、用語都通過');
}
