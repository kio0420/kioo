// 命令列的檔案讀寫（只在 Node 用）。

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { csvToTxns, txnsToCsv } from '../core/csv.ts';
import type { EngineInput, RuleSet } from '../core/rules.ts';
import type { GroundTruth, World, WorldMeta } from '../core/types.ts';

const json = (v: unknown) => JSON.stringify(v, null, 1) + '\n';

export function writeWorld(dir: string, world: World, truth: GroundTruth): string[] {
  mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {
    'meta.json': json(world.meta),
    'persons.json': json(world.persons),
    'companies.json': json(world.companies),
    'accounts.json': json(world.accounts),
    'countries.json': json(world.countries),
    'watchlist.json': json(world.watchlist),
    'transactions.csv': txnsToCsv(world.transactions),
    // 答案另外存，規則引擎讀不到這兩個檔。
    'ground_truth.json': json({ instances: truth.instances }),
    'decoys.json': json({ decoys: truth.decoys }),
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return Object.keys(files);
}

const readJson = <T>(dir: string, name: string): T => JSON.parse(readFileSync(join(dir, name), 'utf8')) as T;

/** 規則引擎能看到的資料：不讀 ground_truth.json 與 decoys.json。 */
export function readEngineInput(dir: string): EngineInput & { meta: WorldMeta } {
  const meta = readJson<WorldMeta>(dir, 'meta.json');
  return {
    meta,
    accounts: readJson(dir, 'accounts.json'),
    persons: readJson(dir, 'persons.json'),
    companies: readJson(dir, 'companies.json'),
    transactions: csvToTxns(readFileSync(join(dir, 'transactions.csv'), 'utf8')),
    start: meta.start,
    countries: readJson(dir, 'countries.json'),
    watchlist: readJson(dir, 'watchlist.json'),
  };
}

export function readTruth(dir: string): GroundTruth {
  return {
    instances: readJson<{ instances: GroundTruth['instances'] }>(dir, 'ground_truth.json').instances,
    decoys: readJson<{ decoys: GroundTruth['decoys'] }>(dir, 'decoys.json').decoys,
  };
}

export function readRules(path: string): RuleSet {
  return JSON.parse(readFileSync(path, 'utf8')) as RuleSet;
}

export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, json(value));
}

/** 資料夾內所有檔案的 SHA-256（依檔名排序後合併），用來確認同種子輸出相同。 */
export function dirHash(dir: string): string {
  const h = createHash('sha256');
  for (const f of readdirSync(dir).sort()) {
    h.update(f);
    h.update(readFileSync(join(dir, f)));
  }
  return h.digest('hex');
}
