// 介面層（web/）的純函數：存檔重播、紙質、地圖座標。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAP } from '../index.ts';
import { ownByNode, projector, theatreBox, VIEW } from '../../web/map.ts';
import { paperOf, parseSave, replay, Session, type Action } from '../../web/session.ts';

/** 玩一段：查證、空投、下令、擺標記、刪標記、結束回合 */
function play(): Session {
  const s = new Session(1948);
  const script: Action[] = [
    { t: 'end' },
    { t: 'recon', node: 'JZ' }, { t: 'airdrop', node: 'CC', points: 4, what: 'food' }, { t: 'mark', node: 'JZ', label: '敵約 12 萬' },
    { t: 'end' },
    { t: 'order', o: { unit: 'SY', kind: 'move', to: 'HS', amount: 8 } }, { t: 'ledger', hq: 'JZ' }, { t: 'mark', node: 'CC', label: '可能失守' },
    { t: 'unmark', index: 0 }, { t: 'letCiviliansOut' },
    { t: 'end' }, { t: 'end' },
  ];
  for (const a of script) s.do(a);
  return s;
}

test('同樣的紀錄重播兩次，畫面與歷史都相同，也和原本那一局相同', () => {
  const live = play();
  const a = replay(live.seed, live.log);
  const b = replay(live.seed, JSON.parse(JSON.stringify(live.log)));
  assert.deepEqual(a.game.view(), b.game.view());
  assert.deepEqual(a.game.view(), live.game.view());
  assert.deepEqual(a.inboxByTurn, live.inboxByTurn);
  assert.deepEqual(a.markersByTurn, live.markersByTurn);
  assert.deepEqual(a.game.view().markers, [{ node: 'CC', label: '可能失守' }]);
  assert.deepEqual(live.markersByTurn[2], [{ node: 'JZ', label: '敵約 12 萬' }]);
});

test('引擎丟錯的動作不記進紀錄；壞掉的存檔重播到壞掉之前', () => {
  const s = new Session(7);
  s.do({ t: 'end' });
  s.do({ t: 'inspect', hq: 'JZ' });
  assert.throws(() => s.do({ t: 'inspect', hq: 'CC' }), /查證點不夠/);
  assert.equal(s.log.length, 2);
  const bad = replay(7, [{ t: 'end' }, { t: 'recon', node: 'NOWHERE' }, { t: 'end' }]);
  assert.equal(bad.log.length, 1);
  assert.equal(bad.game.view().turn, 2);
  assert.equal(replay(7, [{ t: 'unmark', index: 'x' as unknown as number }]).log.length, 0);
});

test('存檔格式不對就當作沒有存檔', () => {
  for (const raw of [null, '', '{', '[]', '{"v":2,"seed":1,"log":[]}', '{"v":1,"seed":1.5,"log":[]}', '{"v":1,"seed":1,"log":[1]}']) {
    assert.equal(parseSave(raw), null, String(raw));
  }
  assert.deepEqual(parseSave('{"v":1,"seed":3,"log":[{"t":"end"}],"read":["R-1",2]}'), { v: 1, seed: 3, log: [{ t: 'end' }], read: [], filed: [] });
});

test('紙質看延遲：1 回合電報、2 回合轉報、3 回合以上信筒或專人', () => {
  assert.equal(paperOf({ sent_turn: 4, arrives_turn: 5 }).label, '電報紙');
  assert.equal(paperOf({ sent_turn: 4, arrives_turn: 6 }).label, '轉報抄件');
  assert.equal(paperOf({ sent_turn: 4, arrives_turn: 7 }).label, '信筒或專人');
  assert.equal(paperOf({ sent_turn: 4, arrives_turn: 9 }).cls, 'courier');
});

test('地圖座標：所有節點都在畫布裡，最外圍貼齊留白，方位不變', () => {
  const p = projector(MAP.nodes);
  const pts = MAP.nodes.map((n) => ({ n, ...p(n) }));
  assert.ok(MAP.nodes.length >= 30);
  for (const q of pts) {
    assert.ok(q.x >= VIEW.pad && q.x <= VIEW.w - VIEW.pad && q.y >= VIEW.pad && q.y <= VIEW.h - VIEW.pad, q.n.id);
  }
  assert.equal(Math.min(...pts.map((q) => q.x)), VIEW.pad);
  assert.equal(Math.max(...pts.map((q) => q.y)), VIEW.h - VIEW.pad);
  const byId = Object.fromEntries(pts.map((q) => [q.n.id, q]));
  assert.ok(byId.SY.x > byId.BP.x && byId.CC.y < byId.XZ.y, '瀋陽在北平東邊，長春在徐州北邊');
  const box = theatreBox([{ x: 10, y: 20 }, { x: 30, y: 5 }], 4);
  assert.deepEqual(box, { x: 6, y: 1, w: 28, h: 23 });
});

test('真實檔案疊圖：每個節點的我軍實際兵力合計，失陷的不算', () => {
  assert.deepEqual(ownByNode([
    { node: 'XZ', actual: 12.004, lost: false }, { node: 'XZ', actual: 8, lost: false }, { node: 'JZ', actual: 9, lost: true }, { node: 'BP', actual: 0, lost: false },
  ]), { XZ: 20 });
});
