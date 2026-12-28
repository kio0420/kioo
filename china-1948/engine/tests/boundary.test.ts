// 介面層讀不到真實狀態（規格書 T04 的完成條件）。
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Game } from '../index.ts';
import { scriptedGame } from './helpers.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)); // china-1948/
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const code = walk(ROOT).filter((p) => /\.(ts|mjs|js)$/.test(p));

// 只有裁判才知道的東西：偏差、真實兵力、吃空缺係數、信任、士氣、洩密程度、敵軍真實位置、命令真正的執行結果
// （orders_executed 的 claimed 是指揮部自稱的執行情形，玩家看得到）
const SECRET_KEYS = ['bias', 'truth_ref', 'actual', 'k', 'trust', 'morale', 'leak', 'enemy', 'states', 'ledger', 'ammo', 'food', 'E', 'band'];

function keysDeep(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
}

test('整局的每個畫面都沒有裁判才知道的欄位', () => {
  const { views } = scriptedGame(1948);
  const keys = keysDeep(views);
  for (const k of SECRET_KEYS) assert.ok(!keys.has(k), `畫面裡出現了 ${k}`);
});

test('遊戲物件本身看不到真實狀態', () => {
  const g = new Game(1948);
  assert.deepEqual(Object.keys(g), []);
  assert.equal(JSON.stringify(g), '{"turn":1}');
  assert.equal((g as unknown as Record<string, unknown>).ref, undefined);
  assert.equal((g as unknown as Record<string, unknown>).s, undefined);
});

test('改畫面不會改到遊戲', () => {
  const g = new Game(1948);
  g.endTurn();
  const v = g.view();
  v.inbox[0].claims.own_strength = 999;
  v.forces[0].paper = 999;
  assert.notEqual(g.view().inbox[0].claims.own_strength, 999);
  assert.notEqual(g.view().forces[0].paper, 999);
});

test('真實檔案要等推演結束才能打開', () => {
  const g = new Game(1948);
  assert.throws(() => g.archive(), /推演結束/);
  for (let t = 1; t <= g.view().lastTurn; t++) g.endTurn();
  assert.ok(g.archive().reports.length > 0);
});

test('只有 engine/index.ts 可以匯入 engine/core', () => {
  for (const p of code) {
    const rel = relative(ROOT, p).replaceAll('\\', '/');
    if (rel.startsWith('engine/core/') || rel === 'engine/index.ts' || rel.startsWith('engine/tests/')) continue;
    assert.doesNotMatch(readFileSync(p, 'utf8'), /from\s+['"][^'"]*core\//, `${rel} 直接匯入了 engine/core`);
  }
});

test('核心不用系統時間與 Math.random', () => {
  for (const p of code.filter((x) => /engine\/(core\/|index\.ts)/.test(x.replaceAll('\\', '/')))) {
    const src = readFileSync(p, 'utf8').replace(/\/\/.*$/gm, '');
    for (const bad of [/Math\.random/, /\bDate\b/, /performance\.now/, /process\.hrtime/, /crypto/]) {
      assert.doesNotMatch(src, bad, `${relative(ROOT, p)} 用了 ${bad}`);
    }
  }
});
