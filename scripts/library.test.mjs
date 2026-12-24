// 燃燒書庫：books.json 的數字、封面與每本設計書一致。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../public/library/', import.meta.url);
const books = JSON.parse(readFileSync(new URL('books.json', dir), 'utf8'));

test('every document is listed once', () => {
  assert.deepEqual(books.map((b) => b.id + '.md').sort(), readdirSync(new URL('books/', dir)).sort());
});

for (const b of books) {
  test(b.id, () => {
    assert.match(b.id, /^[a-z0-9-]+$/);
    assert.ok(['side', 'top'].includes(b.style));
    for (const k of ['title', 'genre', 'line', 'tone', 'on', 'text']) assert.ok(b[k], k);
    assert.equal(b.cover.join(''), b.title);
    assert.ok(existsSync(new URL(`covers/${b.id}.svg`, dir)));
    const text = readFileSync(new URL(`books/${b.id}.md`, dir), 'utf8');
    assert.equal(text.match(/^\| T\d+ \|/gm).length, b.tasks, '任務數');
    assert.equal(text.match(/^### M\d+/gm).length, b.milestones, '里程碑數');
    assert.match(text, /## [\d. ]*第一則指令\s+```/);
  });
}
