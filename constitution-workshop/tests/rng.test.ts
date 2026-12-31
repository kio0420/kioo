import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { die, sha256 } from '../core/rng.ts';

const hex = (text: string) => [...sha256(text)].map((w) => w.toString(16).padStart(8, '0')).join('');

test('SHA-256 已知答案', () => {
  assert.equal(hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});

test('SHA-256 與 node:crypto 相同（含中文與區塊邊界長度）', () => {
  const lengths = [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 1000];
  const inputs = [
    ...lengths.map((n) => 'a'.repeat(n)),
    ...lengths.map((n) => '憲'.repeat(n)),
    ...lengths.map((n) => 'x'.repeat(n % 3) + '法院判決'.repeat(n / 4)),
    '1|K1|1|判決amend', '7|K4|2|衝突executiveamend', '0|K3|1|先後majority0', '🎲'.repeat(20),
  ];
  for (const text of inputs) assert.equal(hex(text), createHash('sha256').update(text, 'utf8').digest('hex'), text);
});

test('骰子：取前 4 位元組（大端序）除以面數的餘數加 1', () => {
  for (const sides of [6, 10])
    for (let seed = 0; seed < 50; seed++) {
      const n = createHash('sha256').update(`${seed}|K2|3|誤判executive`).digest().readUInt32BE(0);
      assert.equal(die(seed, 'K2', 3, '誤判executive', sides), (n % sides) + 1);
    }
});
