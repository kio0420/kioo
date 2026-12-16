// Data checks for the UI reference page (public/ui-reference/data.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../public/ui-reference/data.js', import.meta.url), 'utf8');
const ctx = { window: {} };
vm.runInNewContext(src, ctx);
const { UI_REF_CATS: cats, UI_REF_ITEMS: items, UI_REF_CHECKED: checked } = ctx.window;

test('categories and check date', () => {
  assert.ok(cats.length > 0);
  assert.equal(new Set(cats.map((c) => c.id)).size, cats.length);
  assert.match(checked, /^\d{4}-\d{2}-\d{2}$/);
});

test('every item is complete, https and unique', () => {
  const ids = new Set(cats.map((c) => c.id));
  const urls = new Set();
  for (const it of items) {
    assert.ok(ids.has(it.cat), `${it.name}: unknown category ${it.cat}`);
    for (const k of ['name', 'src', 'note']) assert.ok(typeof it[k] === 'string' && it[k].trim(), `${it.name}: missing ${k}`);
    const u = new URL(it.url);
    assert.equal(u.protocol, 'https:', `${it.name}: not https`);
    assert.ok(!u.username && !u.password, `${it.name}: credentials in URL`);
    assert.ok(!urls.has(it.url), `${it.name}: duplicate URL`);
    urls.add(it.url);
    assert.ok(Array.isArray(it.tags), `${it.name}: tags must be a list`);
  }
});

test('every category has items', () => {
  for (const c of cats) assert.ok(items.some((it) => it.cat === c.id), `${c.id} is empty`);
});
