import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evaluate, pieces } from '../core/index.ts';
import type { Assignment, Snapshot, Source } from '../core/types.ts';
import { COLORS, inOrder, layout } from './hemicycle.ts';
import {
  LATER_ROUND, SECRET_BALLOT, crack, gapText, governmentKey, groupCracks, resultView, sharedNotes, setLevel, sourceLinks, toggle, type Mode,
} from './model.ts';

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const snap: Snapshot = read('../content/snapshots/de-2025.json');
const sources: Source[] = read('../content/sources.json');
const parts = pieces(snap);

const view = (a: Assignment, mode: Mode = 'politics') => resultView(parts, a, evaluate(snap, a), mode);
const cracks = (a: Assignment, s = snap) => {
  const r = evaluate(s, a);
  return [...r.blocking.map((c) => crack(s, sources, c, false)), ...r.soft.map((c) => crack(s, sources, c, true))];
};
const cab = (...ids: string[]): Assignment => Object.fromEntries(ids.map((id) => [id, 'cabinet' as const]));

test('按鈕狀態：點一下入閣，再點退出；任何程度點一下都退出', () => {
  const a = toggle({}, 'spd');
  assert.deepEqual(a, { spd: 'cabinet' });
  assert.deepEqual(toggle(a, 'spd'), {});
  assert.deepEqual(toggle(setLevel(a, 'spd', 'tolerate'), 'spd'), {});
  assert.deepEqual(a, { spd: 'cabinet' }, '不改原物件');
});

test('席次差距文字：不足、剛好一半、剛好過半、超過', () => {
  const r = evaluate(snap, {});
  assert.equal(gapText({ ...r, short: 23, margin: -23 }), '還差 23 席');
  assert.equal(gapText({ ...r, half: true, short: 1, margin: -1 }), '剛好一半，還差 1 席');
  assert.equal(gapText({ ...r, short: 0, margin: 0 }), '剛好過半，多 0 席');
  assert.equal(gapText(evaluate(snap, cab('union', 'spd'))), '多 12 席');
});

test('結果狀態：沒選', () => {
  assert.equal(view({}).kind, 'empty');
  assert.match(view({}).lines[0]!, /316/);
});

test('結果狀態：沒有政黨入閣', () => {
  assert.equal(view({ union: 'supply', spd: 'supply' }).kind, 'no-cabinet');
});

test('結果狀態：算術不過，兩種模式都寫後續輪次', () => {
  for (const mode of ['math', 'politics'] as const) {
    const v = view(cab('union', 'gruene'), mode);
    assert.equal(v.kind, 'short');
    assert.equal(v.title, '還差 23 席');
    assert.deepEqual(v.lines, [LATER_ROUND]);
  }
});

test('結果狀態：只看算術的過關，引導切換，不透露政治結果', () => {
  const ok = view(cab('union', 'spd'), 'math');
  const blocked = view(cab('union', 'afd'), 'math');
  assert.deepEqual(ok, blocked);
  assert.equal(ok.title, '算術可行');
  assert.match(ok.lines[0]!, /加上政治/);
});

test('結果狀態：算術可行、政治不可行', () => {
  const v = view(cab('union', 'afd'));
  assert.equal(v.kind, 'blocked');
  assert.equal(v.title, '算術可行，政治不可行');
  assert.equal(v.lines[0], `被 ${evaluate(snap, cab('union', 'afd')).blocking.length} 條拒絕擋住。`);
  assert.match(v.lines.join(), /違反該黨當時公開的立場/);
});

test('結果狀態：過關，列出穩定度與原因', () => {
  const v = view(cab('union', 'spd'));
  assert.equal(v.kind, 'win');
  const text = v.lines.join('\n');
  assert.match(text, /穩定度：緊繃/);
  assert.match(text, /剩餘空間 12 席，佔 1\.9%/);
  assert.match(text, /關鍵成員（2）：CDU\/CSU、SPD/);
  assert.match(text, /政策距離：未評/);
  assert.match(text, /是最小獲勝/);
  assert.equal(v.lines.at(-1), SECRET_BALLOT);
  assert.match(view(cab('union', 'spd', 'ssw')).lines.join(), /不是最小獲勝/);
});

test('找到的政府：只在加上政治且過關時記錄，容忍不影響', () => {
  const key = (a: Assignment, mode: Mode = 'politics') => governmentKey(a, evaluate(snap, a), mode);
  assert.equal(key(cab('union', 'spd'), 'math'), null);
  assert.equal(key(cab('union', 'afd')), null);
  assert.equal(key(cab('union', 'spd')), key({ spd: 'cabinet', union: 'cabinet', ssw: 'tolerate' }));
  assert.notEqual(key(cab('union', 'spd')), key({ union: 'cabinet', spd: 'supply' }));
});

test('裂縫方向：CSU 拒絕綠黨', () => {
  const [c, ...rest] = cracks(cab('union', 'gruene', 'ssw', 'spd')).filter((x) => x.key === 'R005');
  assert.equal(rest.length, 0);
  assert.equal(c!.headline, 'CSU 拒絕綠黨');
  assert.deepEqual(c!.notes, ['沒有查到綠黨拒絕 CSU', '沒有查到 CDU 的公開拒絕', '不入閣，沒有排除信任供給。']);
  assert.equal(c!.soft, false);
  const facts = Object.fromEntries(c!.facts);
  assert.equal(facts['種類'], '領導人聲明');
  assert.equal(facts['發表者'], '黨主席');
  assert.equal(facts['起始日期'], '2024-09-23');
  assert.equal(facts['適用範圍'], '全國');
});

test('裂縫：兩個成員黨都有拒絕時，不寫沒有查到', () => {
  const list = cracks(cab('union', 'afd'));
  assert.equal(list.length, 3);
  for (const c of list) assert.deepEqual(c.notes, [`沒有查到 AfD 拒絕 ${c.from}`]);
});

test('裂縫：對方有反向拒絕時，不寫沒有查到', () => {
  const s = structuredClone(snap);
  s.refusals.push({ ...s.refusals.find((r) => r.id === 'R005')!, id: 'X1', from: 'gruene', to: 'union' });
  const c = cracks(cab('union', 'gruene', 'spd'), s).find((x) => x.key === 'R005')!;
  assert.ok(!c.notes.includes('沒有查到綠黨拒絕 CSU'));
});

test('裂縫：地方層級與附帶條件是意願低（虛線），不擋', () => {
  const s = structuredClone(snap);
  Object.assign(s.refusals.find((r) => r.id === 'R005')!, { scope: 'state', condition: '除非改變某政策' });
  const c = cracks(cab('union', 'gruene', 'spd'), s).find((x) => x.key === 'R005')!;
  assert.equal(c.soft, true);
  assert.equal(Object.fromEntries(c.facts)['附帶條件'], '除非改變某政策');
  assert.ok(c.notes.includes('意願低：只顯示，不擋組合。'));
});

test('改成信任供給後，never_coalition 不再擋', () => {
  assert.equal(cracks({ union: 'cabinet', gruene: 'supply' }).length, 0);
});

test('來源只有發布者與日期，不含標題', () => {
  const [link] = sourceLinks(sources, ['S002']);
  assert.equal(link!.text, 'Stuttgarter Zeitung (dpa)，2025-02-03');
  assert.match(sourceLinks(sources, ['S013'])[0]!.text, /查閱 /);
});

test('所有產生的文字不含原文、locator、來源標題、「目前」「現在」、事後發展', () => {
  const out: string[] = [LATER_ROUND, SECRET_BALLOT, snap.title];
  const levels = ['cabinet', 'supply', 'tolerate', 'out'] as const;
  for (let n = 0; n < 4 ** parts.length; n++) {
    let a: Assignment = {};
    parts.forEach((p, i) => { a = setLevel(a, p.id, levels[Math.floor(n / 4 ** i) % 4]!); });
    const r = evaluate(snap, a);
    out.push(gapText(r), JSON.stringify(view(a, 'math')), JSON.stringify(view(a)));
  }
  // 全部入閣與全部信任供給會觸發每一條拒絕
  for (const c of [...cracks(cab(...parts.map((p) => p.id)))]) out.push(JSON.stringify({ ...c, sources: c.sources.map((x) => x.text) }));
  assert.equal(cracks(cab(...parts.map((p) => p.id))).length, snap.refusals.length);
  out.push(...snap.rules.not_modelled, ...snap.rules.articles.map((a) => a.summary));
  const text = out.join('\n');
  const banned = [
    '目前', '現在',
    ...snap.refusals.flatMap((r) => [r.excerpt, r.locator]),
    ...sources.map((s) => s.title),
    ...snap.aftermath.map((x) => x.summary),
  ];
  for (const b of banned) assert.ok(!text.includes(b), b);
});

test('畫面原始碼沒有寫死的禁用字，也不讀 excerpt、locator、localStorage', () => {
  for (const f of ['./main.ts', './model.ts']) {
    const code = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /目前|現在|\.excerpt|\.locator|localStorage/);
  }
});

test('半圓：630 個座位，由左至右，不重疊', () => {
  const seats = layout(630);
  assert.equal(seats.length, 630);
  assert.ok(seats.every((s, i) => i === 0 || s.angle <= seats[i - 1]!.angle));
  let min = Infinity;
  for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) {
    min = Math.min(min, Math.hypot(seats[i]!.x - seats[j]!.x, seats[i]!.y - seats[j]!.y));
  }
  assert.ok(min >= 6.4, `最近距離 ${min}`);
  assert.equal(layout(1).length, 1);
});

test('每塊拼圖都有座位順序與顏色，顏色對白底至少 3:1', () => {
  assert.deepEqual(inOrder(parts).map((p) => p.id), ['linke', 'spd', 'gruene', 'ssw', 'union', 'afd']);
  for (const [id, hex] of Object.entries(COLORS)) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const ratio = 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05);
    assert.ok(ratio >= 3, `${id} ${ratio.toFixed(2)}`);
  }
});

test('同一方向的多條拒絕併成一張卡，說明只留共同成立的', () => {
  const groups = groupCracks(cracks(cab('union', 'afd')));
  assert.deepEqual(groups.map((g) => [g[0].headline, g.map((c) => c.key)]), [['CDU 拒絕 AfD', ['R002', 'R003']], ['CSU 拒絕 AfD', ['R004']]]);
  const [a] = groups[1];
  const only = { ...a, notes: [...a.notes, '不入閣，沒有排除信任供給。'] };
  assert.deepEqual(sharedNotes([a, only]), a.notes, '另一條更嚴時，不可說沒有排除信任供給');
});

test('M1：馬來西亞在任人數門檻（RULES.md 6.4）與 T12 揭曉時間軸', async () => {
  const my2026 = JSON.parse(readFileSync(new URL('../content/snapshots/my-2026.json', import.meta.url), 'utf8')) as Snapshot;
  const { sittingThresholdInfo, revealEntries } = await import('./model.ts');
  const { evaluate } = await import('../core/index.ts');
  // 218 人在任過半 110，法定 222 席過半 112；110 或 111 席時須標「依算法而定」
  const r110 = { ...evaluate(my2026, {}), support: 110 };
  const info110 = sittingThresholdInfo(my2026, r110);
  assert.ok(info110 !== null);
  assert.equal(info110.sittingThreshold, 110);
  assert.equal(info110.dependsOnMethod, true);
  assert.match(info110.label, /依算法而定/);

  const entries = revealEntries(my2026, sources);
  assert.ok(entries.length >= 2);
  assert.ok(entries.every((e) => e.date > my2026.as_of && e.sources.length > 0));
});

