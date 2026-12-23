// 命令列：M0 完成標準「同種子兩次輸出雜湊相同」，以及 gen → run → eval 跑完一輪。

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirHash } from '../cli/io.ts';

const CLI = fileURLToPath(new URL('../cli/aml.ts', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'aml-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function aml(...args: string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout;
}

test('同種子產生兩次，輸出檔雜湊相同', () => {
  aml('gen', '--preset', 'tiny', '--seed', '42', '--out', join(tmp, 'a'));
  aml('gen', '--preset', 'tiny', '--seed', '42', '--out', join(tmp, 'b'));
  aml('gen', '--preset', 'tiny', '--seed', '43', '--out', join(tmp, 'c'));
  assert.equal(dirHash(join(tmp, 'a')), dirHash(join(tmp, 'b')));
  assert.notEqual(dirHash(join(tmp, 'a')), dirHash(join(tmp, 'c')));
  for (const f of ['meta.json', 'persons.json', 'companies.json', 'accounts.json', 'transactions.csv', 'ground_truth.json', 'decoys.json', 'watchlist.json', 'countries.json']) {
    assert.ok(existsSync(join(tmp, 'a', f)), f);
  }
});

test('gen → stats → run → eval 跑完一輪，成績單寫出來', () => {
  const w = join(tmp, 'a');
  assert.match(aml('stats', '--world', w), /時段分布/);
  assert.match(aml('run', '--world', w), /命中/);
  const out = aml('eval', '--world', w, '--contrib');
  assert.match(out, /偵測率/);
  const report = JSON.parse(readFileSync(join(w, 'report.json'), 'utf8'));
  assert.equal(report.recall.total, JSON.parse(readFileSync(join(w, 'ground_truth.json'), 'utf8')).instances.length);
  assert.ok(Array.isArray(report.contribution.rules));
});

test('規則檔有錯時命令列會說哪裡錯', () => {
  assert.match(aml('check-rules'), /格式正確/);
  const r = spawnSync(process.execPath, [CLI, 'run', '--world', join(tmp, 'a'), '--rules', join(tmp, 'a', 'meta.json')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /錯誤/);
});
