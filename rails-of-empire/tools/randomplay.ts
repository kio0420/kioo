// 隨機合法行動的對局：給測試檢查「帳目平衡、數值不越界、同局重播相同、戰爭會結束」。
// 不是電腦對手（那是 M2 的 T12、T13）。
import { Game } from '../core/game.ts';
import { nextRng } from '../core/math.ts';
import type { Action, Faction, Gauge, Npc, Response, Scenario } from '../core/types.ts';

export interface RandomOptions {
  warBias?: number; // 0–100，每次輪到時嘗試宣戰的機率
}

export function randomGame(sc: Scenario, seed: number, opts: RandomOptions = {}): Game {
  const g = new Game(sc, seed);
  let r = (seed * 2654435761) >>> 0;
  const rand = (n: number): number => { const x = nextRng(r); r = x.seed; return x.value % n; };
  const shuffle = <T>(xs: T[]): T[] => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const edges = sc.edges.map((e) => e.id);
  const nodes = sc.nodes.map((n) => n.id);
  const lenders: Npc[] = ['britain', 'france', 'germany', 'usa'];

  const candidates = (f: Faction): Action[] => {
    const s = g.state;
    const out: Action[] = [];
    const gauge: Gauge = f === 'russia' ? 1524 : f === 'japan' ? (rand(2) === 0 ? 1067 : 1435) : 1435;
    for (const e of edges) {
      out.push({ kind: 'build', edge: e, gauge });
      if (f === 'qing') {
        out.push({ kind: 'queue', edge: e, gauge });
        for (const l of s.loans) if (l.debtor === 'qing' && l.procurementFree) out.push({ kind: 'build', edge: e, gauge, procurement: l.id });
      }
      out.push({ kind: 'maintain', edge: e }, { kind: 'dual', edge: e }, { kind: 'regauge', edge: e, gauge: f === 'russia' ? 1435 : 1524 }, { kind: 'restore', edge: e });
    }
    for (const n of nodes) out.push({ kind: 'station', node: n }, { kind: 'port', node: n });
    if (f !== 'qing') {
      const pick = shuffle(edges).slice(0, 1 + rand(3));
      out.push({ kind: 'concession', to: 'qing', edges: pick, zone: shuffle(['police', 'tax', 'mine'] as const).slice(0, rand(4)), term: (['short', 'long', 'lease'] as const)[rand(3)], redeemFrom: rand(2) === 0 ? null : s.turn + 12 + rand(60), cash: rand(4) * 10 });
      out.push({ kind: 'ultimatum' }, { kind: 'navy' }, { kind: 'expand' });
      for (const n of nodes) out.push({ kind: 'lease', node: n, cash: 20 }, { kind: 'move', from: 'reserve', to: n, n: 1 + rand(3) });
      out.push({ kind: 'lend', to: 'qing', terms: { P: 20 + rand(6) * 10, d: 100, r: 1 + rand(3), n: 10, collateral: null, rights: rand(2) === 0 ? ['route'] : [], routeEdges: rand(2) === 0 ? [edges[rand(edges.length)]] : [] } });
      if (f === 'russia') {
        out.push({ kind: 'siberia' });
        out.push({ kind: 'lend', to: 'qing', terms: { P: 60, d: 95, r: 2, n: 12, collateral: null, rights: [], routeEdges: [] }, npcPartner: { npc: 'france', share: 50 } });
      }
      if (f === 'japan') out.push({ kind: 'korea' }, { kind: 'ship' }, { kind: 'lobby' }, { kind: 'openDoor' });
      if (rand(100) < (opts.warBias ?? 2)) for (const d of ['russia', 'japan', 'qing'] as Faction[]) if (d !== f) out.unshift({ kind: 'declareWar', defender: d, target: nodes[rand(nodes.length)] });
    } else {
      out.push({ kind: 'taxUp' }, { kind: 'taxDown' }, { kind: 'internalDebt' }, { kind: 'expand' }, { kind: 'openDoor' });
      for (const c of s.concessions) out.push({ kind: 'redeem', concession: c.id }, { kind: 'reclaim', concession: c.id });
      for (const npc of lenders) out.push({ kind: 'inviteNpc', npc });
      for (const w of s.works) out.push({ kind: 'obstruct', work: w.id });
      s.offers.forEach((_, i) => out.push({ kind: 'acceptOffer', index: i }));
    }
    for (const npc of lenders) out.push({ kind: 'borrowNpc', lender: npc, P: 20 + rand(8) * 10, n: 10 + rand(20), collateral: (['customs', 'salt', null] as const)[rand(3)], rights: rand(2) === 0 ? ['procurement'] : ['route', 'priority'] });
    for (const l of s.loans) if (l.debtor === f) out.push({ kind: 'prepay', loan: l.id });
    const fs = s.factions[f];
    for (const [n, k] of Object.entries(fs.troops)) if (k > 0) for (const to of nodes) out.push({ kind: 'move', from: n, to, n: 1 });
    for (const a of s.actions.slice(-6)) out.push({ kind: 'protest', target: a.id });
    for (const o of ['russia', 'japan', 'qing'] as Faction[]) if (o !== f) out.push({ kind: 'sphere', to: o, mine: [nodes[rand(nodes.length)]], theirs: [nodes[rand(nodes.length)]], secret: rand(2) === 0 });
    for (const e of edges) for (const o of ['russia', 'japan', 'qing'] as Faction[]) if (o !== f && s.segments[e].owner === o) out.push({ kind: 'gaugeDeal', to: o, edge: e, work: 'dual', pay: 30 });
    for (const a of s.agreements) if (a.parties.includes(f)) out.push({ kind: 'denounce', agreement: a.id });
    return [...shuffle(out).slice(0, 40), { kind: 'pass' }];
  };

  const responses = (): Response[] => shuffle<Response>([{ kind: 'accept' }, { kind: 'reject' }, { kind: 'counter', change: { cash: 50 } }, { kind: 'war' }, { kind: 'backDown' }]);

  let guard = 0;
  while (g.state.phase !== 'ended') {
    if (++guard > 20000) throw new Error('隨機對局沒有結束');
    if (g.state.phase === 'start') { g.beginTurn(); if (g.state.flags.reformChoice && rand(2) === 0) g.reform(rand(2) === 0); continue; }
    const p = g.pendingFor();
    if (p !== null) {
      let ok = false;
      for (const resp of responses()) { try { g.respond(p, resp); ok = true; break; } catch { /* 試下一個 */ } }
      if (!ok) throw new Error('沒有任何合法回應');
      continue;
    }
    const f = g.whoseMove();
    if (f === null) {
      const w = g.state.war;
      if (w !== null && w.active && rand(3) === 0) { try { g.setSabotage(w.defender, rand(2) === 0); } catch { /* 略 */ } }
      g.endTurn();
      continue;
    }
    for (const a of candidates(f)) { try { g.act(f, a); break; } catch { /* 試下一個 */ } }
  }
  return g;
}
