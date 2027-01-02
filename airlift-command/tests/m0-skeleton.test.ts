import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from '../core/shared/rng.ts';
import { filterPlayableAircraft, listMissingFields } from '../core/shared/catalog.ts';
import { kgToShortTons, shortTonsToKg, statuteMilesToKm } from '../core/shared/units.ts';
import { humpNetDeliveredKg } from '../core/hump/index.ts';
import { berlinLandingsPerHour } from '../core/berlin/index.ts';
import { validateAll } from '../tools/validate.mjs';
import type { AircraftRecord } from '../core/shared/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('airlift-command M0 T02–T03 骨架、史料與共用核心檢查', () => {
  it('research/*.json 通過 schema、來源、矛盾與統計表加總檢查', () => {
    const errs = validateAll();
    assert.deepEqual(errs, []);
  });

  it('含 null 欄位的飛機不可進入可遊玩型錄，完整來源機可進入', () => {
    const data = JSON.parse(readFileSync(join(ROOT, 'research/aircraft-ww2.json'), 'utf8')) as {
      aircraft: AircraftRecord[];
    };
    assert.equal(data.aircraft.length, 4);
    const playable = filterPlayableAircraft(data.aircraft);
    assert.equal(playable.length, 1);
    assert.equal(playable[0].id, 'c-47b-dk');
    for (const ac of data.aircraft.filter((x) => x.id !== 'c-47b-dk')) {
      assert.ok(listMissingFields(ac).length > 0, `${ac.id} 含缺漏欄位，應被排除`);
    }
  });

  it('core/ 禁止使用 Math.random 與系統時間', () => {
    for (const sub of ['shared', 'hump', 'berlin']) {
      const dir = join(ROOT, 'core', sub);
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
        const text = readFileSync(join(dir, f), 'utf8');
        assert.equal(/\bMath\.random\b/.test(text), false, `${sub}/${f} 不可出現 Math.random`);
        assert.equal(/\bDate\.now\b|\bnew Date\b/.test(text), false, `${sub}/${f} 不可出現系統時間`);
      }
    }
  });

  it('固定種子亂數可完全重現', () => {
    const a = createRng(1948);
    const b = createRng(1948);
    for (let i = 0; i < 10; i++) assert.equal(a(), b());
  });

  it('單位換算與雙戰役核心骨架公式正確', () => {
    assert.ok(Math.abs(kgToShortTons(shortTonsToKg(4500)) - 4500) < 1e-6);
    assert.ok(Math.abs(statuteMilesToKm(500) - 804.672) < 1e-3);
    assert.equal(humpNetDeliveredKg(2700, 1100), 1600);
    assert.equal(berlinLandingsPerHour(3, 2), 40);
  });
});
