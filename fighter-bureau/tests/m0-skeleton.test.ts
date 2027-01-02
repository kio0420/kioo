import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from '../core/rng.ts';
import { airDensityAtAltitudeKgM3, ftToM, lbToKg, mphToKmh } from '../core/units.ts';
import { loadResearch, validate } from '../tools/validate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('fighter-bureau M0 T02–T03 骨架與史料檢查', () => {
  it('research/*.json 通過 schema、來源與對稱矛盾檢查', () => {
    const files = loadResearch();
    assert.ok(files.length >= 1, '應至少有一個史料檔');
    const errs = validate(files);
    assert.deepEqual(errs, []);
  });

  it('包含六種真實機型，分為 4 種校準與 2 種檢驗', () => {
    const files = loadResearch();
    const all = files.flatMap((f) => f.data.aircraft);
    assert.equal(all.length, 6);
    assert.equal(all.filter((a) => a.role_split === 'calibration').length, 4);
    assert.equal(all.filter((a) => a.role_split === 'validation').length, 2);
  });

  it('core/ 禁止使用 Math.random 與系統時間', () => {
    const coreDir = join(ROOT, 'core');
    const files = readdirSync(coreDir).filter((f) => f.endsWith('.ts'));
    for (const f of files) {
      const text = readFileSync(join(coreDir, f), 'utf8');
      assert.equal(/\bMath\.random\b/.test(text), false, `${f} 不可出現 Math.random`);
      assert.equal(/\bDate\.now\b|\bnew Date\b/.test(text), false, `${f} 不可出現系統時間`);
    }
  });

  it('固定種子亂數可完全重現', () => {
    const a = createRng(1936);
    const b = createRng(1936);
    for (let i = 0; i < 10; i++) {
      assert.equal(a(), b());
    }
  });

  it('單位換算與標準大氣密度合理', () => {
    assert.ok(Math.abs(mphToKmh(100) - 160.9344) < 1e-6);
    assert.ok(Math.abs(lbToKg(1000) - 453.59237) < 1e-5);
    assert.ok(Math.abs(ftToM(10000) - 3048) < 1e-6);
    assert.ok(Math.abs(airDensityAtAltitudeKgM3(0) - 1.225) < 1e-6);
    assert.ok(airDensityAtAltitudeKgM3(6000) < 0.7 && airDensityAtAltitudeKgM3(6000) > 0.6);
  });
});
