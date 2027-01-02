// T10、T11：滿洲劇本的資料與起始狀態。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Game } from '../core/game.ts';
import type { Faction } from '../core/types.ts';
import { aiGoals, scenario } from './helpers.ts';

const sc = scenario('manchuria');
const research = JSON.parse(readFileSync(new URL('../research/map-research.json', import.meta.url), 'utf8')) as {
  sources: { source_id: string }[];
  edges: { id: string; km: { value: number; source_id: string; locator: string }[] }[];
};

test('T10 地圖大小約 40 個節點、50 條以上路段', () => {
  assert.ok(sc.nodes.length >= 40 && sc.nodes.length <= 50, `節點 ${sc.nodes.length}`);
  assert.ok(sc.edges.length >= 50, `路段 ${sc.edges.length}`);
});

test('T10 每段里程有來源，或標明是估計', () => {
  const sources = new Set(research.sources.map((s) => s.source_id));
  for (const e of sc.edges) {
    assert.ok(e.kmBasis === 'sourced' || e.kmBasis === 'estimate' || e.kmBasis === 'game', `${e.id} 沒有標里程依據`);
    assert.ok(typeof e.km === 'number' && e.km > 0, `${e.id} 沒有里程`);
    if (e.kmBasis === 'sourced') {
      assert.ok(e.source_ids.length > 0 && e.source_ids.every((s) => sources.has(s)), `${e.id} 的來源不在 research/map-research.json`);
      const r = research.edges.find((x) => x.id === e.id);
      assert.ok(r !== undefined && r.km.some((k) => Math.round(k.value) === e.km && k.locator.length > 0), `${e.id} 的里程對不上研究檔`);
    } else assert.equal(e.source_ids.length, 0, `${e.id} 是估計，不該掛來源`);
  }
});

test('T10 長度級依里程：100 公里以下 1、200 公里以下 2、以上 3', () => {
  for (const e of sc.edges) {
    const want = (e.km as number) <= 100 ? 1 : (e.km as number) <= 200 ? 2 : 3;
    assert.equal(e.len, want, e.id);
  }
});

test('T10 每個節點有座標，可以畫地圖', () => {
  for (const n of sc.nodes) assert.ok(typeof n.lat === 'number' && typeof n.lon === 'number' && n.lat > 38 && n.lat < 51 && n.lon > 117 && n.lon < 133, n.id);
});

/** 路段串起來是不是一條連續的路線（不論方向）。 */
function chain(edges: string[]): string[] | null {
  const defs = Object.fromEntries(sc.edges.map((e) => [e.id, e]));
  const first = defs[edges[0]];
  for (const start of [first.a, first.b]) {
    const nodes = [start];
    let ok = true;
    for (const id of edges) {
      const e = defs[id];
      const at = nodes[nodes.length - 1];
      if (e.a === at) nodes.push(e.b); else if (e.b === at) nodes.push(e.a); else { ok = false; break; }
    }
    if (ok) return nodes;
  }
  return null;
}

test('T11 三方都有可行路線：每條目標路線是連續的，而且接得到自己的入口或已有路網', () => {
  const goals = aiGoals('manchuria');
  const reach: Record<Faction, string[]> = { russia: ['MZL', 'VLA', 'NKK', 'HRB', 'DSQ', 'NGL'], japan: ['ADG', 'DAL', 'YKO', 'PTA', 'MUK', 'SJT', 'DSQ'], qing: ['SHG', 'GBZ', 'XMN', 'MUK', 'CCH', 'AAX', 'SJT', 'HRB'] };
  for (const f of ['russia', 'japan', 'qing'] as Faction[]) {
    for (const goal of goals[f]) {
      const nodes = chain(goal.edges);
      assert.ok(nodes !== null, `${f} 的 ${goal.name} 不是連續路線`);
      assert.ok(nodes.some((n) => reach[f].includes(n)), `${f} 的 ${goal.name} 接不到入口或路網`);
    }
  }
  // 俄國：開局的中東鐵路路權加上俄國領土上的兩段，就是一條滿洲里到海參崴的完整路線。
  const g = new Game(sc, 1);
  const held = g.state.concessions.filter((c) => c.holder === 'russia').flatMap((c) => c.edges);
  const main = [...held, 'SFH-NKK', 'NKK-VLA'];
  const nodes = chain(main);
  assert.ok(nodes !== null && nodes[0] === 'MZL' && nodes[nodes.length - 1] === 'VLA', '中東鐵路幹線要從滿洲里連到海參崴');
  // 日本：計分的四條幹線都在清朝土地上，日本可以要求路權、也可以用借款的路線同意權拿一半分數。
  for (const c of sc.scoring?.japan.corridors ?? []) for (const e of c.edges) assert.equal(sc.edges.find((x) => x.id === e)?.sovereign, 'qing');
  // 清朝：京奉鐵路全在清朝土地上，可以自辦。
  for (const e of goals.qing[0].edges) assert.equal(sc.edges.find((x) => x.id === e)?.sovereign, 'qing');
});

test('T11 開局：1896 年中東鐵路合同與中俄密約已成立', () => {
  const g = new Game(sc, 1);
  const s = g.state;
  const cer = s.concessions.find((c) => c.holder === 'russia');
  assert.ok(cer !== undefined && cer.edges.length === 7 && cer.zone.includes('police') && cer.term === 'long');
  for (const e of cer.edges) assert.equal(s.segments[e].concession, cer.id);
  assert.ok(s.agreements.some((a) => a.kind === 'alliance' && a.secret && a.parties.includes('russia') && a.parties.includes('qing')));
  assert.equal(s.segments['NKK-VLA'].built, true);
  assert.equal(s.segments['NKK-VLA'].owner, 'russia');
  // 清朝不能自辦已授出路權的路段
  assert.throws(() => { g.beginTurn(); for (let f = g.whoseMove(); f !== 'qing'; f = g.whoseMove()) g.act(f as Faction, { kind: 'pass' }); g.act('qing', { kind: 'build', edge: 'MZL-HLR', gauge: 1435 }); });
});

test('T11 計分：俄國直通、日本按段、清朝主權與自辦路段', () => {
  const g = new Game(sc, 1);
  const s = g.state;
  assert.equal(g.mainScore('russia'), 0);
  for (const e of ['CCH-GZL', 'GZL-SPG']) Object.assign(s.segments[e], { built: true, owner: 'japan', gauge: 1435, cond: 80 });
  assert.equal(g.mainScore('japan'), 15); // 長春—奉天 4 段裡 2 段：30 × 2 ÷ 4 = 15
  Object.assign(s.segments['SHG-JZH'], { built: true, owner: 'qing', gauge: 1435, cond: 80 });
  assert.equal(g.mainScore('qing'), 35 + 3); // 主權 70 × 50% + 一段 3 分
});
