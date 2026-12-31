// M2 看版面：地名標籤不互相重疊，不壓到其他地點、圖示或路線，也不超出畫布（web/map.ts 的 LABEL_POS）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAP } from '../index.ts';
import { LABEL_POS, labelLayout, projector, VIEW } from '../../web/map.ts';

type Box = { x0: number; x1: number; y0: number; y1: number };
const p = projector(MAP.nodes);
const pts = Object.fromEntries(MAP.nodes.map((n) => [n.id, p(n)]));
// 估計字寬：全形字一個字寬等於字級，半形 0.6；字面從基線上 0.88 到下 0.12 字級（與 style.css 的 22px、16px 一致）
const width = (t: string, fs: number) => [...t].reduce((a, c) => a + (/[\x00-\x7f]/.test(c) ? 0.6 : 1) * fs, 0);
const labels = MAP.nodes.flatMap((n) => {
  const q = pts[n.id]; const l = labelLayout(LABEL_POS[n.id]);
  const lines: [string, number, number][] = [[n.name, l.y, 22], ...(n.alt ? [[`（${n.alt}）`, l.altY, 16] as [string, number, number]] : [])];
  return lines.map(([t, y, fs]) => {
    const w = width(t, fs); const x0 = q.x + l.x - (l.anchor === 'end' ? w : l.anchor === 'middle' ? w / 2 : 0);
    return { node: n.id, text: t, box: { x0, x1: x0 + w, y0: q.y + y - 0.88 * fs, y1: q.y + y + 0.12 * fs } };
  });
});
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const icons = MAP.nodes.flatMap((n) => {
  const q = pts[n.id];
  return [{ node: n.id, box: { x0: q.x - 9, x1: q.x + 9, y0: q.y - 9, y1: q.y + 9 } },
    ...(n.port ? [{ node: n.id, box: { x0: q.x - 16, x1: q.x - 8, y0: q.y - 16, y1: q.y - 8 } }] : []),
    ...(n.airfield ? [{ node: n.id, box: { x0: q.x + 7, x1: q.x + 19, y0: q.y - 23, y1: q.y - 11 } }] : [])];
});

test('地名標籤都在畫布內', () => {
  for (const l of labels) assert.ok(l.box.x0 >= 0 && l.box.x1 <= VIEW.w && l.box.y0 >= 0 && l.box.y1 <= VIEW.h, l.text);
});

test('地名標籤不互相重疊，也不壓到地點與港口、機場圖示', () => {
  for (const a of labels) {
    for (const b of labels) if (a.node !== b.node) assert.ok(!hit(a.box, b.box), `${a.text} 和 ${b.text} 重疊`);
    for (const i of icons) assert.ok(!hit(a.box, i.box), `${a.text} 壓到 ${i.node} 的圖示`);
  }
});

test('地名標籤不壓到路線', () => {
  for (const l of labels) for (const e of MAP.edges) {
    const a = pts[e.a]; const b = pts[e.b];
    for (let t = 0; t <= 1; t += 0.01) {
      const x = a.x + (b.x - a.x) * t; const y = a.y + (b.y - a.y) * t;
      assert.ok(!(x > l.box.x0 + 1 && x < l.box.x1 - 1 && y > l.box.y0 + 1 && y < l.box.y1 - 1), `${l.text} 壓到 ${e.a}—${e.b}`);
    }
  }
});
