// T10：戰報文字 120 則，語氣符合偏差但不是一對一，全部標明虛構（RULES 5.4）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TEMPLATES, toneOf } from '../core/texts.ts';
import { HQS, FIELD_HQ } from '../core/scenario.ts';
import { scriptedGame } from './helpers.ts';

const file = JSON.parse(readFileSync(new URL('../../content/report-texts.json', import.meta.url), 'utf8'));

test('120 則，每種局勢與語氣各 10 則，整份標明虛構', () => {
  assert.equal(file.fictional, true);
  assert.equal(TEMPLATES.length, 120);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, 120);
  for (const s of ['穩定', '吃緊', '危急', '失守']) for (const tone of ['平實', '振作', '急切']) {
    assert.equal(TEMPLATES.filter((t) => t.situation === s && t.tone === tone).length, 10, `${s} ${tone}`);
  }
});

test('只用規定的佔位符，數字一律由引擎帶入', () => {
  for (const t of TEMPLATES) {
    assert.ok(t.text.includes('{own}') && t.text.includes('{enemy}'), t.id);
    for (const [, k] of t.text.matchAll(/\{(\w+)\}/g)) assert.ok(['date', 'from', 'own', 'losses', 'enemy', 'ammo'].includes(k), `${t.id} {${k}}`);
    assert.doesNotMatch(t.text.replace(/\{\w+\}/g, ''), /\d/, t.id);
    assert.ok(t.text.length <= 120, t.id);
  }
});

test('不寫真實人名，不用帶立場的稱呼，不指控任何人', () => {
  const names = [...HQS, FIELD_HQ].flatMap((h) => (h.commander ? [h.commander.name] : []));
  const more = ['蔣', '毛澤東', '林彪', '杜聿明', '邱清泉', '李彌', '孫元良', '郭汝瑰', '何基灃', '張克俠', '傅冬菊', '閻又文', '侯鏡如', '郭景雲'];
  for (const t of TEMPLATES) {
    for (const n of [...names, ...more]) assert.ok(!t.text.includes(n), `${t.id} 寫了 ${n}`);
    assert.doesNotMatch(t.text, /匪|反動|間諜|內奸|通共/, t.id);
  }
});

test('語氣暗示偏差，但粉飾與恐慌的報告有時也讀起來很平實', () => {
  const tones = (b: 'honest' | 'optimistic' | 'alarmist', dire: boolean) => new Set(Array.from({ length: 20 }, (_, i) => toneOf(b, i + 1, dire)));
  assert.deepEqual([...tones('optimistic', false)].sort(), ['平實', '振作'].sort());
  assert.deepEqual([...tones('alarmist', false)].sort(), ['平實', '急切'].sort());
  assert.deepEqual([...tones('honest', false)], ['平實']);
  assert.ok(tones('honest', true).has('急切'), '真的危急時，誠實的報告也會急');
});

test('每份戰報都有套好的文字：沒有剩下的大括號，寫了發報單位', () => {
  const { game } = scriptedGame(1948);
  for (const r of game.archive().reports) {
    assert.doesNotMatch(r.text, /[{}]/, r.id);
    assert.ok(r.text.includes(r.from), r.id);
  }
});
