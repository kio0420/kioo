// T06 完成條件：兩岸名稱對照完整（research/names.json）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { MAP } from '../index.ts';

const dir = new URL('../../research/', import.meta.url);
const names = JSON.parse(readFileSync(new URL('names.json', dir), 'utf8'));
const claims = new Set<string>();
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'names.json')) {
  for (const c of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).claims) claims.add(c.claim_id);
}
const all = [...names.battles, ...names.places, ...names.terms];

test('每筆都有兩岸的稱呼，出處都存在', () => {
  for (const e of all) {
    assert.ok(Array.isArray(e.roc) && e.roc.length && Array.isArray(e.prc) && e.prc.length, e.id);
    if (e.sources !== null) for (const id of e.sources) assert.ok(claims.has(id), `${e.id} 的出處 ${id} 不存在`);
  }
});

test('地圖上的每個地點、每個戰場都在對照表裡', () => {
  for (const n of MAP.nodes) {
    const e = names.places.find((p: { id: string }) => p.id === n.id);
    assert.ok(e, `${n.name} 不在對照表`);
    assert.ok(e.roc.includes(n.name) || e.prc.includes(n.name), `${n.name} 的寫法對不上`);
  }
  for (const t of MAP.theatres) {
    const e = names.battles.find((b: { id: string }) => b.id === t.id);
    assert.ok(e, t.id);
    const [roc, prc] = t.names.split('／');
    assert.ok(e.roc.includes(roc) && e.prc.includes(prc), `${t.names} 要和對照表一致`);
  }
});

test('遊戲事件用到的說法都在對照表裡', () => {
  for (const w of ['起義', '投共', '倒戈', '北平和平解放', '局部和平', '北平易幟']) {
    assert.ok(all.some((e) => e.roc.includes(w) || e.prc.includes(w)), w);
  }
});
