// T13：百科只根據 research/ 的史料說法；爭議並列，不下定論（SPEC M2、research/SCHEMA.md 守則）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { NODES } from '../core/scenario.ts';

type Pos = { stance: string; text: string; claims: string[] };
type Entry = { id: string; kind: string; title: string; names: { roc: string; prc: string } | null; nodes: string[];
  summary: { text: string; claims: string[] }[]; views: { question: string; one_sided?: boolean; positions: Pos[] }[]; related: string[] };
const enc = JSON.parse(readFileSync(new URL('../../content/encyclopedia.json', import.meta.url), 'utf8')) as { entries: Entry[] };
const dir = new URL('../../research/', import.meta.url);
const claims = new Map<string, { source_id: string; excerpt: string | null; statement: string }>();
const stance = new Map<string, string>();
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'names.json')) {
  const d = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  for (const s of d.sources) stance.set(s.source_id, s.stance);
  for (const c of d.claims) claims.set(c.claim_id, c);
}
const stanceOf = (id: string) => stance.get(claims.get(id)!.source_id);
const ids = new Set(enc.entries.map((e) => e.id));

test('每一句都引了存在的史料說法', () => {
  for (const e of enc.entries) {
    for (const s of e.summary) { assert.ok(s.claims.length, `${e.id} 摘要沒有出處`); for (const c of s.claims) assert.ok(claims.has(c), `${e.id}：${c}`); }
    for (const v of e.views) for (const p of v.positions) { assert.ok(p.claims.length, `${e.id} 說法沒有出處`); for (const c of p.claims) assert.ok(claims.has(c), `${e.id}：${c}`); }
  }
});

test('每個說法的立場和它引用的來源一致', () => {
  for (const e of enc.entries) for (const v of e.views) for (const p of v.positions) for (const c of p.claims) assert.equal(stanceOf(c), p.stance, `${e.id}「${v.question}」${c}`);
});

test('爭議並列：每個問題至少兩種說法；只有一方來源的要標明', () => {
  for (const e of enc.entries) for (const v of e.views) {
    assert.ok(v.positions.length >= 2, `${e.id}「${v.question}」`);
    const sides = new Set(v.positions.map((p) => p.stance));
    assert.equal(!!v.one_sided, sides.size === 1, `${e.id}「${v.question}」one_sided 標示不符`);
  }
});

test('不下定論：沒有裁定對錯的字眼', () => {
  const bad = /事實上|其實|真相|顯然|錯誤地|正確的是|毫無疑問|無庸置疑/;
  for (const e of enc.entries) for (const t of [...e.summary.map((s) => s.text), ...e.views.flatMap((v) => [v.question, ...v.positions.map((p) => p.text)])]) assert.ok(!bad.test(t), `${e.id}：${t}`);
});

test('間諜、地下黨員等說法一律寫成某來源主張，不放進摘要', () => {
  const spy = /間諜|共諜|中共人員|地下黨員|秘密黨員|臥底/;
  const attributed = /主張|懷疑|推斷|認為|指責|歸咎|自述|彙整|無一是/;
  for (const e of enc.entries) {
    for (const s of e.summary) assert.ok(!spy.test(s.text), `${e.id} 摘要：${s.text}`);
    for (const v of e.views) for (const p of v.positions) if (spy.test(p.text)) assert.ok(attributed.test(p.text), `${e.id}：${p.text}`);
  }
});

test('戰役兩岸名稱並列；節點與相關條目都存在', () => {
  for (const e of enc.entries) {
    if (e.kind === 'battle') { assert.ok(e.names && e.title.includes(e.names.roc.split('（')[0]) && e.title.includes(e.names.prc.split('（')[0]), e.id); }
    for (const n of e.nodes) assert.ok(n in NODES, `${e.id}：${n}`);
    for (const r of e.related) assert.ok(ids.has(r), `${e.id}：${r}`);
  }
});
