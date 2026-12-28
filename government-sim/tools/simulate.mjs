#!/usr/bin/env node
// 自動玩很多局，看數值有沒有失衡。用法（在 repo 根目錄）：
//   node government-sim/tools/simulate.mjs [局數=300] [玩家名稱的開頭] [開局設定]
// 開局設定可以是領導人或劇本的 id，也可以用逗號串起下列項目，例如 semi,parallel,seats-113,polarized,people-6,split,two-chambers,direct：
//   政體 id（cabinet、semi、presparl…）、選舉制度 id（fptp、pr、parallel、mmp、sntv）、seats-席次、
//   政黨體系 id（two、moderate、polarized、dominant）、people-加選幾種人群、split（拆分軍公教）、two-chambers、direct（公投與罷免）、
//   dlc-DLC id（例如 dlc-diplomacy，可以重複）、領導人或劇本的 id。只給 DLC 時，其餘用預設開局。
// 只給一種玩家時可以同時開好幾個程式，比較快。
// 會管國庫的玩家（兼顧兩者、用心治理）欠債時會用財政急救；加 --no-fiscal 就不用。環境變數 FISCAL_ONLY=imf 之類可以只開一招，看哪一招影響最大。
// 加 --smart-events 時事件不隨機，挑對穩定、信任、自由與人民最有利的選項，用來量歷史劇本的難度；--prefer=shock,imf 指定一定要選的選項。

import { createServer } from 'vite';

/** 加上 --no-fiscal 時，模擬玩家不用財政急救，用來比較加入前後的數字。 */
const fiscal = !process.argv.includes('--no-fiscal');
/** 加上 --smart-events 時，事件挑對穩定、信任、自由與人民最有利的選項，用來量歷史劇本的難度；不加就隨機選。 */
const smartEvents = process.argv.includes('--smart-events');
/** --prefer=shock,imf：遇到這些 id 的選項一定選，例如比較波蘭的休克療法與保住工資。 */
const prefer = (process.argv.find((a) => a.startsWith('--prefer=')) ?? '--prefer=').slice(9).split(',').filter(Boolean);
const args = process.argv.slice(2).filter((a) => a !== '--no-fiscal' && a !== '--smart-events' && !a.startsWith('--prefer='));
const games = Number(args[0] ?? 300);
const only = args[1] ?? '';
const setup = args[2];
const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true } });
try {
  const E = await server.ssrLoadModule('/government-sim/src/engine/index.ts');
  const { INCIDENTS, POLICIES, POLICY_BY_ID } = await server.ssrLoadModule('/government-sim/src/ui/content.ts');
  const appeal = (state, p) => E.groupEntries(state.groups).reduce((sum, [g, x]) => sum + x.share * E.policyReaction(p, g, x), 0);
  const passes = (state, p) => E.vote(p, state.parties, E.extraVotes(state, p))?.passed ?? true;
  const total = (effects) => Object.values(effects).reduce((a, b) => a + b, 0);
  /** 國庫吃緊時廢止最燒錢的法律；不缺錢而資本充足時，廢止每月害處最大的。 */
  const tidy = (state) => {
    const { laws, capital } = state.politics;
    const broke = state.stats.treasury < 25;
    if (!broke && capital < 10) return state;
    const cost = (law) => (broke ? law.effects.treasury ?? 0 : total(law.effects));
    const [id, law] = Object.entries(laws).filter(([x]) => !E.orderBlock(state, x, 'repeal')).sort((a, b) => cost(a[1]) - cost(b[1]))[0] ?? [];
    return id && cost(law) < -2 ? E.orderLaw(state, id, 'repeal') : state;
  };
  const popular = (state, cards) => [...cards].sort((a, b) => (passes(state, b) ? appeal(state, b) : 0) - (passes(state, a) ? appeal(state, a) : 0));
  const thrifty = (state, cards) => {
    const { treasury } = state.stats;
    const care = treasury < 30 ? 25 : treasury < 60 ? 10 : 2;
    // 玩家看不到卡片對穩定與經濟的影響，只能從立場猜：不穩時偏向秩序，蕭條時偏向市場。
    const order = state.stats.stability < 40 ? 60 : 0;
    const growth = state.stats.economy < 35 ? 30 : 0;
    const value = (p) => (passes(state, p) ? appeal(state, p) + (p.effects.treasury ?? 0) * care + p.lean.authority * order + p.lean.economy * growth : 0);
    return cards.filter((p) => value(p) > 0).sort((a, b) => value(b) - value(a));
  };
  /**
   * 用心治理：除了民意與國庫，也顧經濟與穩定。卡片上看不到這兩項，但影響圖與月報會顯示每張卡造成的變化，
   * 玩過幾局的人大致知道哪些卡傷經濟、哪些卡傷穩定。數值越差越重視。
   */
  const careful = (state, cards) => {
    const { treasury, economy, stability } = state.stats;
    const care = treasury < 30 ? 25 : treasury < 60 ? 10 : 2;
    const growth = economy < 40 ? 12 : economy < 55 ? 6 : 2;
    const calm = stability < 40 ? 12 : stability < 55 ? 6 : 2;
    const value = (p) => (passes(state, p)
      ? appeal(state, p) + (p.effects.treasury ?? 0) * care + (p.effects.economy ?? 0) * growth * 10 + (p.effects.stability ?? 0) * calm * 10
      : 0);
    return cards.filter((p) => value(p) > 0).sort((a, b) => value(b) - value(a));
  };
  /** 刻意亂政：專挑傷害穩定、經濟與信任的卡，用來確認政變與革命真的會發生。這是測試用的玩家，真人看不到卡片數值。 */
  const reckless = (state, cards) => {
    const harm = (p) => (passes(state, p) ? -((p.effects.stability ?? 0) * 3 + (p.effects.economy ?? 0) * 2 + (p.effects.trust ?? 0) * 2) : -Infinity);
    return [...cards].sort((a, b) => harm(b) - harm(a));
  };
  /** 選戰一律亂打：隨機定政見，再隨機打牌與拜票到資金用完。 */
  const fight = (state, random) => {
    for (const id of E.ISSUE_IDS) state = E.setPlatform(state, id, Math.floor(random() * 5) - 2);
    for (;;) {
      const nation = E.nationOf(state);
      const district = nation[Math.floor(random() * nation.length)].id;
      const moves = state.campaign.hand.filter((id) => !E.tacticBlock(state, id, district)).map((id) => () => E.playTactic(state, id, district));
      if (E.stopsLeft(state) > 0 && E.canAffordStop(state)) moves.push(() => E.campaignIn(state, district));
      if (moves.length === 0) return state;
      state = moves[Math.floor(random() * moves.length)]();
    }
  };
  /** 突發事件一律隨機選。 */
  const react = (state, random) => {
    while (state.politics.events.length > 0) {
      const choices = E.eventChoices(state, state.politics.events[0], INCIDENTS);
      const score = (c) => {
        const e = c.outcome.effects ?? {};
        const r = c.outcome.reactions ?? {};
        return (e.stability ?? 0) * 2 + (e.trust ?? 0) * 2 + (e.economy ?? 0) + (e.treasury ?? 0) * 0.4 + (e.liberty ?? 0) * 2 + (e.checks ?? 0) * 1.5
          + E.groupEntries(state.groups).reduce((sum, [g, x]) => sum + (r[g] ?? 0) * x.share / 100, 0) * 2 - (c.capital ?? 0) * 1.5;
      };
      const pick = choices.find((c) => prefer.includes(c.id)) ?? (smartEvents ? [...choices].sort((a, b) => score(b) - score(a))[0] : choices[Math.floor(random() * choices.length)]);
      state = E.resolveEvent(state, 0, pick.id, INCIDENTS);
    }
    return state;
  };
  /** 財政急救：欠債時依序用債務重整、國際貨幣基金、出售國營事業與租稅特赦；物價高或景氣差時簽社會協議。 */
  const rescue = (state) => {
    const { treasury, economy } = state.stats;
    const can = (id) => (!process.env.FISCAL_ONLY || process.env.FISCAL_ONLY === id) && !E.rescueBlock(state, id);
    if (treasury < -45 && can('restructure')) state = E.useRescue(state, 'restructure');
    if (can('imf')) state = E.useRescue(state, 'imf');
    if (state.stats.treasury < 0 && can('privatize')) state = E.useRescue(state, 'privatize');
    if (state.stats.treasury < 10 && can('amnesty')) state = E.useRescue(state, 'amnesty');
    if ((state.politics.market.inflation > 3 || economy < 45) && can('pact')) state = E.useRescue(state, 'pact');
    return state;
  };
  /** 先安撫最不滿的派系，再替最受歡迎、但票數不夠的法案遊說。 */
  const persuade = (state) => {
    const angriest = ['reform', 'pragmatic'].sort((a, b) => state.politics.factions[b] - state.politics.factions[a])[0];
    if (state.politics.factions[angriest] > 55 && !E.sootheBlock(state, angriest)) state = E.soothe(state, angriest);
    const bill = state.proposals.map((id) => POLICY_BY_ID.get(id)).filter((p) => !passes(state, p) && appeal(state, p) > 0).sort((a, b) => appeal(state, b) - appeal(state, a))[0];
    for (const id of ['caucus', 'rider', 'freeze', 'rally']) if (bill && !passes(state, bill) && !E.lobbyBlock(state, bill, id)) state = E.lobbyFor(state, bill, id);
    return state;
  };
  /** 把開局設定的字串換成 createGame 的選項。 */
  const parse = (text) => {
    if (!text) return {};
    if (E.LEADER_IDS.includes(text)) return { leader: text };
    if (E.SCENARIO_IDS.includes(text)) return { scenario: text };
    const tokens = text.split(',');
    const dlc = tokens.filter((t) => t.startsWith('dlc-')).map((t) => t.slice(4));
    const leader = tokens.find((t) => E.LEADER_IDS.includes(t));
    const scenario = tokens.find((t) => E.SCENARIO_IDS.includes(t));
    const extras = { ...(dlc.length ? { dlc } : {}), ...(leader ? { leader } : {}), ...(scenario ? { scenario } : {}) };
    if (tokens.every((t) => t.startsWith('dlc-') || t === leader || t === scenario)) return extras;
    const seats = Number(tokens.find((t) => t.startsWith('seats-'))?.slice(6) ?? 100);
    const parties = tokens.find((t) => t in E.PARTY_SYSTEMS) ?? 'moderate';
    const extra = Number(tokens.find((t) => t.startsWith('people-'))?.slice(7) ?? 0);
    return {
      parties: E.scaledSystem(parties, seats),
      people: E.OPTIONAL_GROUPS.slice(0, extra), split: tokens.includes('split'),
      charter: { chambers: tokens.includes('two-chambers') ? 2 : 1, electoral: tokens.find((t) => E.ELECTORAL_IDS.includes(t)) ?? 'pr', direct: tokens.includes('direct') },
      ...(tokens.find((t) => E.SYSTEMS.includes(t)) ? { system: tokens.find((t) => E.SYSTEMS.includes(t)) } : {}),
      ...extras,
    };
  };
  const options = parse(setup);
  const never = () => false;
  const players = {
    隨機: { choose: (_state, cards, random) => cards.map((c) => [random(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), snap: never },
    只顧民意: { choose: popular, snap: never },
    兼顧民意與國庫: { choose: thrifty, snap: never, tidy },
    '兼顧兩者，民調過 53 就提前大選': { choose: thrifty, tidy, snap: (state) => E.averageSupport(state.groups) >= 53 },
    用心治理: { choose: careful, snap: never, tidy },
    刻意亂政: { choose: reckless, snap: never },
  };
  console.log(`政策卡 ${POLICIES.length} 張、突發事件 ${INCIDENTS.length} 則，每種玩家 ${games} 局，每局最多 ${E.CONFIG.goalMonths} 個月`);
  for (const [name, { choose, snap, tidy: clear }] of Object.entries(players).filter(([n]) => n.startsWith(only))) {
    const ends = [];
    let survived = 0;
    let goals = 0;
    const outcomes = { complete: 0, defeat: 0, bankrupt: 0, coup: 0, revolution: 0, ousted: 0, surrender: 0, breakup: 0 };
    for (let seed = 1; seed <= games; seed++) {
      let rng = seed ^ 0x5bd1e995;
      const random = () => { const r = E.nextRandom(rng); rng = r.state; return r.value; };
      let state = E.inheritLaws(E.createGame({ seed, politics: true, ...options }), POLICIES);
      let first = null;
      while (!state.outcome) {
        state = react(state, random);
        if (E.monthsUntilSnap(state) === 0 && snap(state)) state = E.callElection(state);
        if (state.campaign) state = fight(state, random);
        state = E.drawProposals(state, POLICIES);
        if (choose !== players.隨機.choose) state = persuade(state);
        if (clear) state = clear(state);
        if (clear && fiscal) state = rescue(state);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id));
        const result = E.settleMonth(state, choose(state, cards, random).slice(0, E.CONFIG.picksPerMonth), INCIDENTS);
        state = result.state;
        first ??= result.report.election ?? null;
      }
      if (first?.won) survived += 1;
      outcomes[state.outcome] += 1;
      if (state.scenario?.done) goals += 1;
      ends.push({ 執政月數: state.month - 1, 施行中的法律: state.passedLaws.length, 支持度: E.averageSupport(state.groups), ...Object.fromEntries(E.STATS.map((s) => [s, state.stats[s]])) });
    }
    const table = {};
    for (const key of Object.keys(ends[0])) {
      const sorted = ends.map((e) => e[key]).sort((a, b) => a - b);
      const at = (q) => Number(sorted[Math.floor(q * (sorted.length - 1))].toFixed(1));
      table[key] = { '最低 5%': at(0.05), 中位數: at(0.5), '最高 5%': at(0.95) };
    }
    const percent = (n) => `${((n / games) * 100).toFixed(1)}%`;
    console.log(`\n${name}：贏得第一次選舉 ${percent(survived)}，結局：圓滿 ${percent(outcomes.complete)}、敗選 ${percent(outcomes.defeat)}、破產 ${percent(outcomes.bankrupt)}、政變 ${percent(outcomes.coup)}、革命 ${percent(outcomes.revolution)}${outcomes.ousted ? `、被迫下台 ${percent(outcomes.ousted)}` : ''}${outcomes.surrender ? `、戰敗投降 ${percent(outcomes.surrender)}` : ''}${outcomes.breakup ? `、國家分裂 ${percent(outcomes.breakup)}` : ''}${options.scenario ? `、達成劇本目標 ${percent(goals)}` : ''}。結束時的數值：`);
    console.table(table);
  }
} finally {
  await server.close();
}
