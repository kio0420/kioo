// T07：將領執行模型不使用帶貶義的個人數值（RULES 第 18 節）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Referee } from '../core/game.ts';
import { CONCERNS, FIELD_HQ, HQS, TUNING } from '../core/scenario.ts';
import { MAP } from '../index.ts';

const research = new URL('../../research/', import.meta.url);
const claims = new Map<string, string>();
for (const f of readdirSync(research).filter((x) => x.endsWith('.json') && x !== 'names.json')) {
  for (const c of JSON.parse(readFileSync(new URL(f, research), 'utf8')).claims) claims.set(c.claim_id, c.statement);
}

test('指揮部只有結構欄位，沒有描述人的分數', () => {
  const allowed = ['commander', 'delay', 'id', 'name', 'offmap', 'parent', 'reports', 'system', 'theatre'];
  for (const h of [...HQS, FIELD_HQ]) for (const k of Object.keys(h)) assert.ok(allowed.includes(k), `${h.id} 有欄位 ${k}`);
  for (const c of [...HQS, FIELD_HQ].map((h) => h.commander).filter(Boolean)) assert.deepEqual(Object.keys(c!).sort(), ['name', 'sources']);
});

test('情境與規則裡沒有帶貶義的個人評價詞', () => {
  const words = /能力|勇氣|忠誠|忠心|怯|懦|貪|腐敗|無能|庸|奸|ability|courage|loyal|competen|skill|cowar/i;
  for (const f of ['../core/scenario.ts', '../core/game.ts', '../core/enemy.ts']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), words, f);
  }
  for (const c of CONCERNS) assert.doesNotMatch(`${c.text}${c.conflict}${c.standing ?? ''}`, words, c.id);
});

test('指揮官姓名都有出處，而且那筆說法裡真的有這個名字', () => {
  for (const h of [...HQS, FIELD_HQ]) {
    if (!h.commander) continue;
    assert.ok(h.commander.sources.length > 0, h.id);
    assert.ok(h.commander.sources.some((id) => claims.get(id)?.includes(h.commander!.name)), `${h.id} ${h.commander.name}`);
    for (const id of h.commander.sources) assert.ok(claims.has(id), `${h.id} 的出處 ${id} 不存在`);
  }
});

test('每條職責考量都有出處，而且出處都存在', () => {
  for (const c of CONCERNS) {
    assert.ok(c.sources.length > 0, c.id);
    for (const id of c.sources) assert.ok(claims.has(id), `${c.id} 的出處 ${id} 不存在`);
    assert.ok(HQS.some((h) => h.id === c.hq) || c.hq === FIELD_HQ.id, c.id);
  }
  assert.equal(MAP.concerns.length, CONCERNS.length, '介面看得到全部的職責考量');
});

test('命令和職責考量衝突時摩擦 +0.15；沒衝突的命令不加', () => {
  const r = new Referee(11, structuredClone(TUNING));
  r.order({ unit: 'SY', kind: 'move', to: 'HS', amount: 5 });
  r.order({ unit: 'SY', kind: 'hold' });
  const [move, hold] = r.s.orders;
  assert.deepEqual(move.concerns, ['SY-hold']);
  assert.deepEqual(hold.concerns, []);
  assert.equal(Math.round((move.friction - hold.friction) * 100) / 100, 0.15);
});

test('沒有命令時照職責考量自主行動：張家口被圍，華北剿總派第 35 軍西援', () => {
  let sent = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const r = new Referee(seed, structuredClone(TUNING));
    for (let t = 1; t <= 29; t++) r.endTurn();
    if (r.s.orders.some((o) => o.standing === 'HB-west' && o.unit === 'B35')) sent++;
  }
  assert.ok(sent >= 6, `${sent}/8`);
});

test('開局的指揮關係是按位置給的，同一層級的值一樣', () => {
  const subs = HQS.filter((h) => h.parent && h.id !== 'CC' && h.id !== 'X12').map((h) => TUNING.trust[h.id]);
  assert.equal(new Set(subs).size, 1, '轄下指揮部（長春、第 12 兵團另有處境）開局值相同');
});
