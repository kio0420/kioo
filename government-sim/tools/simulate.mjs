#!/usr/bin/env node
// 自動玩很多局，看數值有沒有失衡。用法（在 repo 根目錄）：
//   node government-sim/tools/simulate.mjs [局數=1000]

import { createServer } from 'vite';

const games = Number(process.argv[2] ?? 1000);
const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true } });
try {
  const E = await server.ssrLoadModule('/government-sim/src/engine/index.ts');
  const { POLICIES, POLICY_BY_ID } = await server.ssrLoadModule('/government-sim/src/ui/content.ts');
  const appeal = (state, p) => E.GROUPS.reduce((sum, g) => sum + state.groups[g].share * E.policyReaction(p, g, state.groups[g]), 0);
  const passes = (state, p) => E.vote(p, state.parties)?.passed ?? true;
  const popular = (state, cards) => [...cards].sort((a, b) => (passes(state, b) ? appeal(state, b) : 0) - (passes(state, a) ? appeal(state, a) : 0));
  const never = () => false;
  const players = {
    隨機: { choose: (_state, cards, random) => cards.map((c) => [random(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), snap: never },
    只顧民意: { choose: popular, snap: never },
    '只顧民意，民調過 53 就提前大選': { choose: popular, snap: (state) => E.averageSupport(state.groups) >= 53 },
  };
  console.log(`題庫 ${POLICIES.length} 張，每種玩家 ${games} 局，每局最多 ${E.CONFIG.goalMonths} 個月`);
  for (const [name, { choose, snap }] of Object.entries(players)) {
    const ends = [];
    let survived = 0;
    let complete = 0;
    for (let seed = 1; seed <= games; seed++) {
      let rng = seed ^ 0x5bd1e995;
      const random = () => { const r = E.nextRandom(rng); rng = r.state; return r.value; };
      let state = E.createGame({ seed });
      let first = null;
      while (!state.outcome) {
        if (E.monthsUntilSnap(state) === 0 && snap(state)) state = E.callElection(state);
        state = E.drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id));
        const result = E.settleMonth(state, choose(state, cards, random).slice(0, E.CONFIG.picksPerMonth));
        state = result.state;
        first ??= result.report.election ?? null;
      }
      if (first?.won) survived += 1;
      if (state.outcome === 'complete') complete += 1;
      ends.push({ 執政月數: state.month - 1, 支持度: E.averageSupport(state.groups), ...Object.fromEntries(E.STATS.map((s) => [s, state.stats[s]])) });
    }
    const table = {};
    for (const key of Object.keys(ends[0])) {
      const sorted = ends.map((e) => e[key]).sort((a, b) => a - b);
      const at = (q) => Number(sorted[Math.floor(q * (sorted.length - 1))].toFixed(1));
      table[key] = { '最低 5%': at(0.05), 中位數: at(0.5), '最高 5%': at(0.95) };
    }
    const percent = (n) => `${((n / games) * 100).toFixed(1)}%`;
    console.log(`\n${name}：贏得第一次選舉 ${percent(survived)}，執政滿 ${E.CONFIG.goalMonths} 個月 ${percent(complete)}。結束時的數值：`);
    console.table(table);
  }
} finally {
  await server.close();
}
