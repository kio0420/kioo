// T09：文字版可以從頭玩到結算，存檔重播得到同一個結算。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offers } from '../core/offers.ts';
import { newGame, step } from '../core/sim.ts';
import { loadContent } from '../tools/load.ts';

const CLI = fileURLToPath(new URL('../cli/play.ts', import.meta.url));
const run = (args: string[], input = '') => execFileSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8', timeout: 60_000 });
const SECTIONS = ['【運輸】', '【財務】', '【公平】', '【政治存活】', '【誰受益、誰付出代價】', '【和真實歷史對照】'];

test('機器策略玩完 80 回合，結算四面成績單都在，沒有總分', () => {
  for (const bot of ['最大運量', '最低成本', '拖延']) {
    const out = run(['--bot', bot, '--seed', 'cli']);
    for (const s of SECTIONS) assert.ok(out.includes(s), `${bot} 少了 ${s}`);
    assert.ok(!out.includes('總分：'), bot);
    assert.ok(out.includes('第 80 回合'), bot);
  }
});

test('真人模式：一直按 Enter 也能玩到結算；打選項會生效', () => {
  const out = run(['--seed', 'cli'], '1a 2a\n' + '\n'.repeat(90));
  for (const s of SECTIONS) assert.ok(out.includes(s));
  assert.ok(out.includes('宣布設苗栗站'));
  assert.ok(out.includes('宣布設彰化站'));
});

test('存檔只有種子與決策，重播得到一樣的結算', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rps-'));
  const file = join(dir, 'save.json');
  const live = run(['--bot', '討好地方', '--seed', 'cli', '--save', file]);
  const save = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(save).sort(), ['decisions', 'seed']);
  const again = run(['--load', file]);
  const tail = (x: string) => x.slice(x.indexOf('════ 結算'));
  assert.equal(tail(again), tail(live).replace(/\n已存檔：.*\n?$/, '\n').replace(/\n+$/, '\n'));
});

test('每回合最多給 4 個決定，而且每個選項都合法', () => {
  const c = loadContent();
  let s = newGame(c, 'offers');
  for (let t = 0; t < 40; t++) {
    const list = offers(s, c);
    assert.ok(list.length <= 4);
    const pick = list.map((o) => o.choices[0].decision);
    const next = step(s, c, pick);
    const bad = next.log.filter((l) => l.turn === next.turn && l.text.startsWith('決定無效'));
    assert.deepEqual(bad, [], `第 ${next.turn} 回合`);
    s = next;
  }
});
