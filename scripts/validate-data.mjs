#!/usr/bin/env node
// Validates data/axes.json, data/questions.json, data/ideologies.json against
// docs/data-contract.md. Exits non-zero on the first failing group of checks.
// Usage (from repo root): node scripts/validate-data.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));

const CANON = [
  'federal-unitary', 'democratic-autocratic', 'internationalist-nationalist', 'militarist-pacifist',
  'security-freedom', 'equality-markets', 'secular-religious', 'progressive-traditional',
  'assimilationist-multiculturalist', 'planned-laissezfaire', 'protectionist-globalist',
  'acceleration-bioconservative',
];
const COORD_AXES = ['equality-markets', 'security-freedom', 'internationalist-nationalist', 'progressive-traditional'];

const errors = [];
const expect = (cond, msg) => { if (!cond) errors.push(msg); };

// --- axes ---
const axes = load('axes.json');
expect(Array.isArray(axes) && axes.length === 12, `axes: expected 12, got ${axes.length}`);
axes.forEach((a, i) => {
  expect(a.id === CANON[i], `axes[${i}].id is "${a.id}", expected "${CANON[i]}"`);
  expect(a.index === i, `axes[${i}].index is ${a.index}`);
  expect(Array.isArray(a.labels_en) && a.labels_en.length === 7 && a.labels_en.every((s) => typeof s === 'string' && s.trim()),
    `axes[${i}].labels_en must be 7 non-empty strings`);
  for (const p of ['first', 'second']) {
    expect(a[p] && a[p].id && a[p].name_en, `axes[${i}].${p} missing id/name_en`);
  }
});
expect(new Set(axes.map((a) => a.id)).size === axes.length, 'axes: duplicate ids');

// --- questions ---
const questions = load('questions.json');
expect(questions.length === 288, `questions: expected 288, got ${questions.length}`);
expect(new Set(questions.map((q) => q.id)).size === questions.length, 'questions: duplicate ids');
const perAxis = new Map();
const perCell = new Map();
for (const q of questions) {
  const where = `question ${q.id}`;
  expect(CANON.includes(q.axis), `${where}: unknown axis "${q.axis}"`);
  expect(Number.isInteger(q.level) && q.level >= 1 && q.level <= 8, `${where}: level ${q.level} not in 1..8`);
  expect(q.pole === (q.level <= 4 ? 'first' : 'second'), `${where}: pole "${q.pole}" does not match level ${q.level}`);
  expect(typeof q.text_en === 'string' && q.text_en.trim().length > 0, `${where}: empty text_en`);
  expect(typeof q.text_zh === 'string', `${where}: text_zh must be a string`);
  perAxis.set(q.axis, (perAxis.get(q.axis) || 0) + 1);
  const key = `${q.axis}|${q.level}`;
  perCell.set(key, (perCell.get(key) || 0) + 1);
}
for (const id of CANON) {
  expect(perAxis.get(id) === 24, `questions: axis ${id} has ${perAxis.get(id) || 0}, expected 24`);
  for (let L = 1; L <= 8; L++) {
    expect(perCell.get(`${id}|${L}`) === 3, `questions: ${id} level ${L} has ${perCell.get(`${id}|${L}`) || 0}, expected 3`);
  }
}

// --- ideologies ---
const ideologies = load('ideologies.json');
expect(ideologies.length === 38, `ideologies: expected 38, got ${ideologies.length}`);
expect(new Set(ideologies.map((i) => i.id)).size === ideologies.length, 'ideologies: duplicate ids');
for (const it of ideologies) {
  const where = `ideology ${it.id}`;
  expect(typeof it.name_en === 'string' && it.name_en.trim(), `${where}: empty name_en`);
  expect(typeof it.desc_en === 'string' && it.desc_en.trim(), `${where}: empty desc_en`);
  const keys = Object.keys(it.coords || {}).sort();
  expect(JSON.stringify(keys) === JSON.stringify([...COORD_AXES].sort()), `${where}: coords keys ${keys.join(',')}`);
  for (const k of COORD_AXES) {
    const v = it.coords?.[k];
    expect(typeof v === 'number' && v >= 0 && v <= 100, `${where}: coords.${k} = ${v} not in [0,100]`);
  }
}

// --- project-owned data: 8-axis extension, extra ideologies, countries, parties ---
const NEW_AXES = CANON.filter((a) => !COORD_AXES.includes(a));
const numOk = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100);
const checkCoords = (list, name, keys, minNonNull) => {
  expect(new Set(list.map((x) => x.id)).size === list.length, `${name}: duplicate ids`);
  for (const x of list) {
    const where = `${name} ${x.id}`;
    expect(JSON.stringify(Object.keys(x.coords || {}).sort()) === JSON.stringify([...keys].sort()), `${where}: coords keys must be exactly ${keys.length} known axes`);
    let nn = 0;
    for (const k of keys) {
      const v = x.coords?.[k];
      expect(numOk(v), `${where}: coords.${k} = ${v} not null or in [0,100]`);
      if (typeof v === 'number') {
        nn++;
        expect(typeof x.sources?.[k] === 'string' && x.sources[k].trim(), `${where}: coords.${k} has no source`);
      }
    }
    for (const k of Object.keys(x.sources || {})) expect(x.coords?.[k] !== null && x.coords?.[k] !== undefined, `${where}: source for empty axis ${k}`);
    expect(nn >= minNonNull, `${where}: only ${nn} axes with a number, need ${minNonNull}`);
  }
};
const ext = load('ideology-coords-ext.json').ideologies;
const upIds = new Set(ideologies.map((i) => i.id));
checkCoords(ext, 'ideology-coords-ext', NEW_AXES, 0);
for (const e of ext) expect(upIds.has(e.id), `ideology-coords-ext ${e.id}: not in ideologies.json`);
expect(ext.length === ideologies.length, `ideology-coords-ext: expected ${ideologies.length} entries, got ${ext.length}`);
const extra = load('ideologies-extra.json').ideologies;
checkCoords(extra, 'ideologies-extra', CANON, 0);
for (const e of extra) {
  expect(!upIds.has(e.id), `ideologies-extra ${e.id}: clashes with an upstream id`);
  for (const f of ['name_zh', 'name_en', 'desc_zh', 'desc_en', 'link']) expect(typeof e[f] === 'string' && e[f].trim(), `ideologies-extra ${e.id}: empty ${f}`);
}
const countries = load('countries.json').countries;
const parties = load('parties.json').parties;
checkCoords(countries, 'country', CANON, 8);
checkCoords(parties, 'party', CANON, 8);
for (const c of countries) expect(['current', 'historical'].includes(c.era) && c.period, `country ${c.id}: needs era (current|historical) and period`);
for (const p of parties) expect(p.period && Number.isInteger(p.asof), `party ${p.id}: needs period and integer asof`);
// The English pages show country_en / period_en, so every entry with a Chinese one needs an English one too.
const hasEn = (x, f) => !x[f] || (typeof x[`${f}_en`] === 'string' && x[`${f}_en`].trim() && !/[\u3400-\u9fff]/.test(x[`${f}_en`]));
for (const [list, name] of [[countries, 'country'], [parties, 'party'], [load('figures.json').figures, 'figure']]) {
  for (const x of list) {
    expect(hasEn(x, 'country'), `${name} ${x.id}: needs an English country_en`);
    if (name !== 'figure') expect(hasEn(x, 'period'), `${name} ${x.id}: needs an English period_en`);
  }
}
// A figure's photo is a Wikimedia Commons file name, loaded on the result page.
for (const f of load('figures.json').figures) {
  if (f.photo === undefined) continue;
  expect(typeof f.photo === 'string' && /^[^/\\<>"#?|]+\.(jpe?g|png|gif|webp|svg|tiff?)$/i.test(f.photo), `figure ${f.id}: photo "${f.photo}" is not a Commons file name`);
}
const allIds = [...countries, ...parties, ...load('figures.json').figures].map((x) => x.id);
expect(new Set(allIds).size === allIds.length, 'countries/parties/figures: duplicate ids across files');

// --- no markup in data text ---
// Data strings are rendered as text, but some pages build HTML strings (method.ts); a "<" or
// ">" in a name, label or question would be markup waiting to happen, so none are allowed.
const noMarkup = (v, where) => {
  if (typeof v === 'string') expect(!/[<>]/.test(v), `${where}: contains "<" or ">"`);
  else if (Array.isArray(v)) v.forEach((x, i) => noMarkup(x, `${where}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) noMarkup(x, `${where}.${k}`);
};
for (const f of fs.readdirSync(path.join(ROOT, 'data')).filter((n) => n.endsWith('.json'))) noMarkup(load(f), f);

if (errors.length) {
  console.error(`FAIL (${errors.length} problems):`);
  for (const e of errors.slice(0, 50)) console.error('  - ' + e);
  process.exit(1);
}
console.log('axes: 12 in canonical order, 7 labels each');
console.log('questions: 288 total, 24 per axis, 3 per (axis, level), levels 1-8, pole/level consistent');
console.log('ideologies: 38, 4 coords each in [0,100]');
console.log(`ideology ext: ${ext.length}, extra ideologies: ${extra.length}, countries: ${countries.length}, parties: ${parties.length} (sources and >= 8 axes checked)`);
console.log('text: no "<" or ">" in any data string');
console.log('PASS');
