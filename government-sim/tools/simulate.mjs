#!/usr/bin/env node
// 自動玩很多局，看數值有沒有失衡。用法（在 repo 根目錄）：
//   node government-sim/tools/simulate.mjs [局數=2000] [月數=48]

import { createServer } from 'vite';

const games = Number(process.argv[2] ?? 2000);
const months = Number(process.argv[3] ?? 48);
const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true } });
try {
  const E = await server.ssrLoadModule('/government-sim/src/engine/index.ts');
  const { POLICIES, POLICY_BY_ID } = await server.ssrLoadModule('/government-sim/src/ui/content.ts');
  const appeal = (state, p) => E.GROUPS.reduce((sum, g) => sum + state.groups[g].share * E.policyReaction(p, g, state.groups[g]), 0);
  const passes = (state, p) => E.vote(p, state.parties)?.passed ?? true;
  const players = {
    隨機: (_state, cards, random) => cards.map((c) => [random(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]),
    只顧民意: (state, cards) => [...cards].sort((a, b) => (passes(state, b) ? appeal(state, b) : 0) - (passes(state, a) ? appeal(state, a) : 0)),
  };
  console.log(`題庫 ${POLICIES.length} 張，每種玩家 ${games} 局，每局 ${months} 個月`);
  for (const [name, choose] of Object.entries(players)) {
    const ends = [];
    for (let seed = 1; seed <= games; seed++) {
      let rng = seed ^ 0x5bd1e995;
      const random = () => { const r = E.nextRandom(rng); rng = r.state; return r.value; };
      let state = E.createGame({ seed });
      for (let m = 0; m < months; m++) {
        state = E.drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id));
        state = E.settleMonth(state, choose(state, cards, random).slice(0, E.CONFIG.picksPerMonth)).state;
      }
      ends.push({ 支持度: E.averageSupport(state.groups), ...Object.fromEntries(E.STATS.map((s) => [s, state.stats[s]])) });
    }
    const table = {};
    for (const key of Object.keys(ends[0])) {
      const sorted = ends.map((e) => e[key]).sort((a, b) => a - b);
      const at = (q) => Number(sorted[Math.floor(q * (sorted.length - 1))].toFixed(1));
      table[key] = { '最低 5%': at(0.05), 中位數: at(0.5), '最高 5%': at(0.95) };
    }
    console.log(`\n${name}玩家，期末支持度達 51 的比例：${((ends.filter((e) => e.支持度 >= 51).length / games) * 100).toFixed(1)}%`);
    console.table(table);
  }
} finally {
  await server.close();
}
