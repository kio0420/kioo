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

// ---- UI 範例包 (public/ui-reference/kit/)
const kit = (f) => readFileSync(new URL('../public/ui-reference/kit/' + f, import.meta.url), 'utf8');

test('kit: every icon the page and examples use is in the sprite', () => {
  const sprite = kit('icons.svg');
  const ids = new Set([...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
  const js = kit('kit.js');
  const used = new Set([...js.matchAll(/\['([a-z0-9-]+)', '[^']+'\]/g)].map((m) => m[1]).filter((n) => !/^(sand|tomato|amber|blue|grass|plum)$/.test(n)));
  const exCtx = { window: {} };
  vm.runInNewContext(kit('examples-data.js'), exCtx);
  for (const ex of exCtx.window.KIT_EXAMPLES) for (const m of ex.html.matchAll(/icons\.svg#([a-z0-9-]+)/g)) used.add(m[1]);
  used.add('copy');
  assert.ok(used.size > 10);
  for (const n of used) assert.ok(ids.has(n), `icon ${n} missing from icons.svg`);
});

test('kit: colour scales and tokens the page shows exist in both modes', () => {
  const colors = kit('colors.css');
  const [light, dark] = [colors.split('@media')[0], colors.split('@media')[1]];
  for (const s of ['sand', 'tomato', 'amber', 'blue', 'grass', 'plum']) {
    for (let i = 1; i <= 12; i++) {
      assert.match(light, new RegExp(`--${s}-${i}: #[0-9a-f]{6};`), `${s}-${i} light`);
      assert.match(dark, new RegExp(`--${s}-${i}: #[0-9a-f]{6};`), `${s}-${i} dark`);
    }
  }
  const tokens = kit('tokens.css');
  for (let i = 1; i <= 10; i++) assert.match(tokens, new RegExp(`--size-${i}:`));
  for (let i = 1; i <= 6; i++) assert.match(tokens, new RegExp(`--radius-${i}:`));
  for (const v of tokens.matchAll(/var\((--[a-z0-9-]+)\)/g)) assert.match(tokens, new RegExp(`${v[1]}:`), `${v[1]} used but not defined`);
});

test('kit: examples have their CSS section and every variable they use is defined', () => {
  const css = kit('examples.css');
  const defined = kit('colors.css') + kit('tokens.css');
  const exCtx = { window: {} };
  vm.runInNewContext(kit('examples-data.js'), exCtx);
  for (const ex of exCtx.window.KIT_EXAMPLES) {
    assert.ok(css.includes(ex.cssMarker), `${ex.id}: ${ex.cssMarker} not in examples.css`);
    assert.ok(!/<script|on[a-z]+=|javascript:/i.test(ex.html), `${ex.id}: html must stay static`);
  }
  for (const v of css.matchAll(/var\((--[a-z0-9-]+)\)/g)) assert.match(defined, new RegExp(`${v[1]}:`), `${v[1]} not defined`);
});

test('kit: licences ship with the files', () => {
  const lic = kit('LICENSE.txt');
  for (const name of ['Radix Colors', 'Open Props', 'Tabler Icons']) assert.ok(lic.includes(name), name);
  assert.equal((lic.match(/MIT License/g) || []).length, 3);
  for (const f of ['colors.css', 'tokens.css', 'icons.svg']) assert.match(kit(f), /MIT License/, `${f} keeps its licence notice`);
});
