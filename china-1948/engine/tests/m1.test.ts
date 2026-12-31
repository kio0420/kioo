// M1：三個戰場、48 回合（RULES 第 17 到 20 節）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Referee, turnDates } from '../core/game.ts';
import { TUNING, arrivalTurn } from '../core/scenario.ts';
import { Game, MAP } from '../index.ts';

const run = (seed: number, f?: (r: Referee, t: number) => void): Referee => {
  const r = new Referee(seed, structuredClone(TUNING));
  for (let t = 1; t <= 48; t++) { f?.(r, t); r.endTurn(); }
  return r;
};

test('48 回合，第 48 回合是 1949 年 1 月 31 日到 2 月 2 日', () => {
  assert.equal(new Game(1).view().lastTurn, 48);
  assert.equal(turnDates(48), '1/31–2/2');
  assert.equal(turnDates(19), '11/5–11/7');
  assert.equal(MAP.theatres.length, 3);
  assert.ok(MAP.theatres.every((t) => t.names.includes('／')), '戰役稱呼兩岸並列');
});

test('第 20 回合運河防線部隊脫離國軍，稱呼並列；追查洩密也改變不了', () => {
  const r = run(5, (x, t) => { if (t === 18 || t === 19) x.hunt('徐州剿總參謀部門'); });
  assert.equal(r.s.units.X3.fate, 'defected');
  assert.equal(r.s.units.X3.lostTurn, 20);
  const e = r.s.events.find((x) => x.turn === 20)!;
  assert.match(e.text, /起義/); assert.match(e.text, /投共/);
});

test('撤出：港口部隊兩回合後離開地圖，算保存的兵力', () => {
  const r = run(8, (x, t) => { if (t === 2) x.order({ unit: 'HB', kind: 'evac', amount: 3 }); });
  const out = Object.values(r.s.units).filter((u) => u.fate === 'out');
  assert.ok(out.length === 1 && out[0].lostTurn >= 4 && out[0].lostTurn <= 5, '兩回合（部分執行時晚一回合）');
  assert.ok(r.ending().evacuated > 0);
});

test('東北撐得越久，平津越晚開打', () => {
  assert.equal(arrivalTurn(18), 25);
  assert.equal(arrivalTurn(10), 25);
  assert.equal(arrivalTurn(22), 29);
  assert.equal(arrivalTurn(40), 35);
});

test('天津失陷兩回合後，被圍的北平守軍接受改編；說法並列', () => {
  let checked = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const r = run(seed);
    if (!r.s.tjLostTurn || r.s.tjLostTurn + 2 > 48) continue;
    checked++;
    assert.equal(r.s.units.BP.fate, 'reorg', `種子 ${seed}`);
    assert.ok(r.s.units.BP.lostTurn >= r.s.tjLostTurn + 2);
    const e = r.s.events.find((x) => /北平/.test(x.text))!;
    assert.match(e.text, /和平解放/); assert.match(e.text, /易幟/);
  }
  assert.ok(checked >= 3, `至少要有幾局天津失陷（${checked}）`);
});

test('沒下令時，各戰場的走向大致照史實（第幾回合失陷）', () => {
  const lost = (r: Referee, id: string) => r.s.units[id].lostTurn || 99;
  const avg = (id: string) => { let s = 0; for (let seed = 1000; seed < 1012; seed++) s += lost(run(seed), id); return s / 12; };
  const near = (id: string, hist: number, tol: number) => { const a = avg(id); assert.ok(Math.abs(a - hist) <= tol, `${id} 平均第 ${a} 回合，史實約第 ${hist} 回合`); };
  near('X7', 24, 2); // 11/22（C-HH-015）
  near('X12', 32, 2); // 12/15（C-HH-025）
  near('X2', 41, 3); // 1/10（C-HH-035）
  near('ZJK', 35, 3); // 12/24（C-PJ-012）
});

test('被圍的部隊打不出去就留在原地（19.4 突圍）', () => {
  const r = new Referee(2, structuredClone(TUNING));
  for (let t = 1; t <= 26; t++) r.endTurn();
  assert.ok(r.s.besieged[26].includes(r.s.units.X12.node), '第 12 兵團被圍');
  const before = r.s.units.X12.node;
  r.order({ unit: 'X12', kind: 'move', to: 'BB', direct: true });
  r.endTurn(); r.endTurn();
  assert.equal(r.s.units.X12.node, before, '15 萬圍困 12 萬殘部，打不出去');
});
