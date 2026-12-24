import { describe, expect, it } from 'vitest';
import {
  afterEnacted, bungleRisk, cancelElection, collapseRisk, CONFIG, countVotes, createGame, CRISIS_IDS, dealVotes, dissentOf, drawProposals, efficiency, eventChoices, extraVotes,
  GROUPS, LOBBY_IDS, lobbyBlock, lobbyFor, losesConfidence, MINISTERS, nextRandom, polarization, resolveEvent, scandalRisk, settleMonth, withMinister, PRESS_ACTION_IDS, pressBlock, runTrolls, trollBlock, workPress, diplomacyBlock, negotiate, POWERS, redrawBlock, redrawLines, regionBlock, SECTORS, setFocus, unblock, unblockBlock, workRegion,
} from '../src/engine';
import type { GameState, News, PendingEvent, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { eventSource, eventText, newsText, outcomeParts } from '../src/ui/events-text';
import { SOURCE_NAMES } from '../src/ui/labels';
import { parseSave, serialize } from '../src/ui/save';

const game = (seed = 1) => createGame({ seed, politics: true });
const card = (title: string) => POLICIES.find((p) => p.title === title)!;
const blanks = Array.from({ length: 5 }, (_, i): Policy => ({
  ...card('公開政府支出'), id: `blank-${i}`, effects: {}, lean: { economy: 0, authority: 0 }, mainAxis: null, reactions: {}, delayed: [],
}));
/** 沒有任何隨機事件會發生的局，方便單獨觀察一件事。 */
function calm(seed = 1): GameState {
  const state = game(seed);
  for (const m of Object.values(state.politics!.cabinet)) Object.assign(m, { ability: 70, integrity: 100 });
  state.politics!.nextCrisis = 999;
  Object.assign(state.politics!.quietUntil, { disaster: 999, mayor: 999 });
  return state;
}
const withEvent = (event: PendingEvent, seed = 1) => { const state = calm(seed); state.politics!.events = [event]; return state; };
const scandal: PendingEvent = { kind: 'scandal', minister: 'interior', source: 'security-measure-001', grave: false };

describe('內閣', () => {
  it('同一個種子得到同一批部長；簡化模式沒有內閣', () => {
    expect(game(3).politics).toEqual(game(3).politics);
    expect(game(3).politics!.cabinet).not.toEqual(game(4).politics!.cabinet);
    expect(createGame({ seed: 3 }).politics).toBeNull();
  });

  it('能力放大好處，不改變代價與國庫', () => {
    const state = calm();
    const policy = card('企業減稅');
    state.politics!.cabinet.finance.ability = 100;
    expect(withMinister(state, policy).effects).toEqual({ treasury: -4, economy: 2 * 1.4 });
    state.politics!.cabinet.finance.ability = 50;
    expect(efficiency(state, policy)).toBe(1);
    state.politics!.cabinet.finance.settledFrom = 99;
    expect(efficiency(state, policy)).toBeLessThan(1);
  });

  it('清廉越低、監督越強，弊案機率越高；能力夠就不會執行不力', () => {
    const state = calm();
    const policy = card('加強街頭巡邏');
    expect(scandalRisk(state, policy)).toBe(0);
    state.politics!.cabinet.interior.integrity = 40;
    const base = scandalRisk(state, policy);
    state.stats.checks = 100;
    expect(scandalRisk(state, policy)).toBeGreaterThan(base);
    expect(bungleRisk(state, policy)).toBe(0);
    state.politics!.cabinet.interior.ability = 40;
    expect(bungleRisk(state, policy)).toBeGreaterThan(0);
  });
});

describe('弊案抉擇', () => {
  it('沒處理完不能結算', () => {
    expect(() => settleMonth(withEvent(scandal), blanks)).toThrow('突發事件沒有處理');
  });

  it('力挺：扣信任，得罪中產與青年，部長留任', () => {
    const state = withEvent(scandal);
    const next = resolveEvent(state, 0, 'back');
    expect(next.stats.trust).toBe(state.stats.trust - 3);
    expect(next.groups.middle!.support).toBe(state.groups.middle!.support - 3);
    expect(next.politics!.cabinet).toEqual(state.politics!.cabinet);
    expect(next.politics!.events).toEqual([]);
  });

  it('撤換：花國庫與政治資本，修補信任，新部長要適應', () => {
    const state = withEvent(scandal);
    const next = resolveEvent(state, 0, 'sack');
    expect(next.politics!.capital).toBe(state.politics!.capital - 2);
    expect(next.stats.treasury).toBeLessThan(state.stats.treasury);
    expect(next.stats.trust).toBe(state.stats.trust + 2);
    expect(next.politics!.cabinet.interior.settledFrom).toBe(1 + CONFIG.cabinet.rookieMonths);
    expect(next.politics!.tally.sacked).toBe(1);
  });

  it('移交調查：三個月後不是還他清白，就是爆出更大的弊案', () => {
    const outcomes = [30, 100].map((integrity) => {
      const results = new Set<string>();
      for (let seed = 1; seed <= 12; seed++) {
        let state = resolveEvent(withEvent(scandal, seed), 0, 'probe');
        state.politics!.cabinet.interior.integrity = integrity;
        const news: News[] = [];
        while (state.politics!.probes.length > 0) {
          const result = settleMonth(state, blanks);
          state = result.state;
          news.push(...result.report.news!);
        }
        expect(state.month).toBe(1 + CONFIG.cabinet.probeMonths);
        results.add(state.politics!.events.some((e) => e.kind === 'scandal' && e.grave) ? 'grave' : news.some((n) => n.type === 'cleared') ? 'cleared' : 'nothing');
      }
      return results;
    });
    expect(outcomes[0]).toEqual(new Set(['grave']));
    expect(outcomes[1].has('cleared')).toBe(true);
    expect(outcomes[1].has('nothing')).toBe(false);
  });

  it('政治資本不夠時由信任承擔，抉擇會記進月報', () => {
    const state = withEvent(scandal);
    state.politics!.capital = 0;
    const next = resolveEvent(state, 0, 'sack');
    expect(next.politics!.capital).toBe(0);
    expect(next.stats.trust).toBe(state.stats.trust);
    const { report } = settleMonth(next, blanks);
    expect(report.changes.filter((c) => c.source === 'scandal-sack').length).toBeGreaterThan(0);
    expect(report.changes.find((c) => c.source === 'overdrawn')?.delta).toBe(-2);
  });
});

describe('國會遊說', () => {
  const bill = card('國會議事加速法');
  const debating = () => { const state = calm(); state.proposals = [bill.id, ...blanks.map((p) => p.id)]; return state; };

  it('票數加進表決，代價立刻付出，附帶條款通過才兌現', () => {
    const start = debating();
    start.parties.ruling.approval = 70;
    const before = countVotes(bill, start.parties);
    expect(before).toBeLessThan(51);
    let state = start;
    for (const id of ['caucus', 'rider', 'freeze'] as const) state = lobbyFor(state, bill, id);
    expect(state.politics!.capital).toBe(CONFIG.capital.start - 4);
    expect(dealVotes(state, bill)).toBe(14);
    expect(state.stats).toEqual(start.stats);
    const { report } = settleMonth(state, [bill, ...blanks.slice(1)]);
    expect(report.votes[0].votes).toBeCloseTo(before + 14, 8);
    expect(report.votes[0].passed).toBe(true);
    expect(report.changes.find((c) => c.source === 'lobby-rider' && c.key === 'treasury')?.delta).toBe(-4);
    expect(settleMonth(state, blanks).report.changes.some((c) => c.source.startsWith('lobby-'))).toBe(false);
  });

  it('同一招只能用一次，資本不足不能用，措施不能遊說，下個月歸零', () => {
    const state = lobbyFor(debating(), bill, 'pork');
    expect(state.stats.treasury).toBe(55);
    expect(lobbyBlock(state, bill, 'pork')).toBe('done');
    expect(lobbyBlock(state, card('農業補貼'), 'caucus')).toBe('unavailable');
    expect(lobbyBlock(state, bill, 'decree')).toBe('regime');
    expect(settleMonth(state, blanks).state.politics!.deals).toEqual({});
    state.politics!.capital = 0;
    expect(() => lobbyFor(state, bill, 'caucus')).toThrow('capital');
  });

  it('多數人反對時，動員民意會倒扣', () => {
    const state = debating();
    state.proposals.push('labor-law-001', 'economy-law-001');
    expect(dealVotes(lobbyFor(state, card('調高基本工資'), 'rally'), card('調高基本工資'))).toBe(3);
    expect(dealVotes(lobbyFor(state, bill, 'rally'), bill)).toBe(-3);
  });

  it('威權政體可以用命令通過，並取消選舉', () => {
    const state = debating();
    state.politics!.regime = 'authoritarian';
    state.parties.ruling.approval = 0;
    const next = lobbyFor(state, bill, 'decree');
    expect(next.stats.checks).toBe(state.stats.checks - 3);
    expect(settleMonth(next, [bill, ...blanks.slice(1)]).report.votes[0].passed).toBe(true);
    state.month = 47;
    state.electionMonth = 48;
    const cancelled = cancelElection(state);
    expect(cancelled).toMatchObject({ electionMonth: null, campaign: null, lastElection: 47 });
    expect(() => cancelElection(calm())).toThrow('威權');
  });
});

describe('抗爭與極化', () => {
  it('支持度低於 30 一定上街，處理後有冷卻期', () => {
    const state = calm();
    state.groups.labor!.support = 20;
    const { state: next } = settleMonth(state, blanks);
    expect(next.politics!.events).toContainEqual({ kind: 'protest', group: 'labor' });
    const calmer = settleMonth(resolveEvent(next, 0, 'ignore'), blanks).state;
    expect(calmer.politics!.events.some((e) => e.kind === 'protest' && e.group === 'labor')).toBe(false);
  });

  it('冷處理會連續流失信任與穩定；驅散短期安穩、長期反撲並加深極化', () => {
    const start = withEvent({ kind: 'protest', group: 'labor' });
    const ignored = resolveEvent(start, 0, 'ignore');
    expect(ignored.politics!.unrest).toEqual([{ group: 'labor', until: 1 + CONFIG.protest.unrestMonths }]);
    expect(settleMonth(ignored, blanks).report.changes.filter((c) => c.source === 'unrest-labor')).toHaveLength(2);
    const crushed = resolveEvent(start, 0, 'crackdown');
    expect(crushed.stats.stability).toBe(start.stats.stability + 4);
    expect(crushed.stats.liberty).toBe(start.stats.liberty - 5);
    expect(polarization(crushed)).toBeGreaterThan(polarization(start));
    expect(crushed.scheduled).toContainEqual({ due: 1 + CONFIG.protest.backlashAfter, source: 'protest-crackdown', then: { effects: { stability: -7 } } });
    expect(resolveEvent(start, 0, 'talk').groups.labor!.support).toBe(start.groups.labor!.support + 7);
  });
});

describe('重大危機', () => {
  it('每種危機都有三張應變卡，危機期間強制換進提案，總數不變', () => {
    for (const id of CRISIS_IDS) {
      const state = calm();
      state.politics!.crisis = { id, until: 4, relief: 0, need: 4 };
      const drawn = drawProposals(state, POLICIES);
      expect(drawn.proposals.filter((p) => POLICY_BY_ID.get(p)!.crisis === id)).toHaveLength(3);
      expect(drawn.proposals).toHaveLength(10);
    }
    expect(drawProposals(calm(), POLICIES).proposals.some((p) => p.startsWith('crisis-'))).toBe(false);
  });

  it('累積足夠應變就提早結束，否則每月受害到期滿', () => {
    const state = calm();
    state.politics!.crisis = { id: 'finance', until: 4, relief: 0, need: 4 };
    const responses = [card('紓困中小企業'), card('緊縮預算')];
    const solved = settleMonth(state, [...responses, ...blanks.slice(2)]);
    expect(solved.state.politics!.crisis).toBeNull();
    expect(solved.report.news).toContainEqual({ type: 'crisis-solved', id: 'finance' });
    let suffering = state;
    for (let m = 1; m <= 4; m++) {
      const result = settleMonth(suffering, blanks);
      expect(result.report.changes.some((c) => c.source === 'crisis-finance')).toBe(true);
      suffering = result.state;
    }
    expect(suffering.politics!.crisis).toBeNull();
    expect(suffering.politics!.tally.crisesSolved).toBe(0);
  });
});

describe('政體與結局', () => {
  const extreme = (stats: Partial<GameState['stats']>) => { const state = calm(); Object.assign(state.stats, stats); return state; };

  it('條件連續三個月才會改變政體', () => {
    let state = calm();
    for (let m = 1; m <= 3; m++) {
      expect(state.politics!.regime).toBe('democracy');
      Object.assign(state.stats, { liberty: 20, checks: 10, stability: 70 });
      state = settleMonth({ ...state, politics: { ...state.politics!, events: [] } }, blanks).state;
    }
    expect(state.politics!.regime).toBe('authoritarian');
  });

  it('軍事政變與人民革命', () => {
    const coup = extreme({ stability: 5 });
    coup.groups.public!.support = 10;
    expect(settleMonth(coup, blanks).state.outcome).toBe('coup');
    const revolution = extreme({ stability: 5, trust: 2 });
    for (const g of GROUPS) revolution.groups[g]!.support = g === 'public' ? 60 : 5;
    expect(settleMonth(revolution, blanks).state.outcome).toBe('revolution');
  });

  it('信任太低又沒有國會多數會被倒閣，兩個月後改選', () => {
    const state = extreme({ trust: 15 });
    for (const g of GROUPS) state.groups[g]!.support = 31;
    Object.assign(state.parties.ruling, { seats: 35 });
    Object.assign(state.parties.opposition, { seats: 45 });
    expect(losesConfidence(state)).toBe(true);
    const { state: next, report } = settleMonth(state, blanks);
    expect(report.news).toContainEqual({ type: 'no-confidence' });
    expect(next.electionMonth).toBe(3);
    expect(next.campaign).not.toBeNull();
  });
});

it('隨機玩完整局：每個事件、新聞與來源都有文字，每個月的存檔都能讀回來', () => {
  const sources = new Set<string>();
  const kinds = new Set<string>();
  for (let seed = 1; seed <= 25; seed++) {
    let rng = seed;
    const random = () => { const r = nextRandom(rng); rng = r.state; return r.value; };
    let state = game(seed);
    while (!state.outcome) {
      while (state.politics!.events.length > 0) {
        const event = state.politics!.events[0];
        const choices = eventChoices(state, event, INCIDENTS);
        const text = eventText(state, event);
        expect(text.choices).toHaveLength(choices.length);
        for (const c of choices) if (c.id !== 'duel') expect(outcomeParts(c.outcome, c.capital).length).toBeGreaterThan(0);
        kinds.add(event.kind);
        state = resolveEvent(state, 0, choices[Math.floor(random() * choices.length)].id, INCIDENTS);
      }
      state = drawProposals(state, POLICIES);
      const picks = state.proposals.map((id) => ({ id, order: random() })).sort((a, b) => a.order - b.order).slice(0, 5).map((x) => POLICY_BY_ID.get(x.id)!);
      const law = picks.find((p) => p.tier !== 'measure');
      const lobby = LOBBY_IDS[Math.floor(random() * LOBBY_IDS.length)];
      if (law && !lobbyBlock(state, law, lobby)) state = lobbyFor(state, law, lobby);
      const power = POWERS[Math.floor(random() * 3)];
      const deal = (['visit', 'deal', 'tariff', 'endTariff'] as const)[Math.floor(random() * 4)];
      if (!diplomacyBlock(state, power, deal)) state = negotiate(state, power, deal);
      const place = `d${Math.floor(random() * 12)}`;
      if (random() < 0.2 && !regionBlock(state, place, 'build')) state = workRegion(state, place, 'build');
      if (random() < 0.05 && !redrawBlock(state)) state = redrawLines(state);
      if (random() < 0.05 && state.politics!.capital > 3) state = setFocus(state, SECTORS[Math.floor(random() * 4)]);
      if (random() < 0.5 && !unblockBlock(state, 'force')) state = unblock(state, 'force');
      if (random() < 0.2 && !trollBlock(state)) state = runTrolls(state);
      const action = PRESS_ACTION_IDS[Math.floor(random() * 3)];
      if (random() < 0.3 && !pressBlock(state, 'web', action)) state = workPress(state, 'web', action);
      const { state: next, report } = settleMonth(state, picks, INCIDENTS);
      for (const c of report.changes) sources.add(c.source);
      for (const n of report.news!) expect(newsText(n, next).text).not.toContain('undefined');
      const save = { state: next, report, phase: 'report' as const };
      expect(parseSave(serialize(save), POLICY_IDS)).toEqual(JSON.parse(JSON.stringify(save)));
      state = next;
    }
  }
  expect(kinds).toEqual(new Set(['scandal', 'protest', 'revolt', 'incident', 'story']));
  for (const s of sources) expect(s in SOURCE_NAMES || POLICY_BY_ID.has(s) || eventSource(s) !== null, s).toBe(true);
}, 30_000); // 25 局完整模擬在 CI 上常超過預設的 5 秒，放寬時限；測試內容不變

it('部長職位齊全，afterEnacted 不會動到沒有政策的月份', () => {
  const state = calm();
  expect(Object.keys(state.politics!.cabinet)).toEqual(MINISTERS);
  afterEnacted(state, [], []);
  expect(new Set(state.politics!.changes.map((c) => c.source))).toEqual(new Set(['press', 'mayors']));
});

describe('派系跑票', () => {
  const bills = (state: GameState) => state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.tier !== 'measure');

  it('預設國會的一般法案有時過不了，遊說補得回來', () => {
    let short = 0;
    let saved = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const state = drawProposals(game(seed), POLICIES);
      for (const law of bills(state).filter((p) => p.tier === 'law')) {
        if (countVotes(law, state.parties) + extraVotes(state, law) >= 51) continue;
        short += 1;
        const lobbied = lobbyFor(lobbyFor(state, law, 'rider'), law, 'freeze');
        if (countVotes(law, state.parties) + extraVotes(lobbied, law) >= 51) saved += 1;
      }
    }
    expect(short).toBeGreaterThan(30);
    expect(short).toBeLessThan(120);
    expect(saved / short).toBeGreaterThan(0.8);
  });

  it('預估票數就是表決結果；信任越低，跑票越多', () => {
    const state = drawProposals(game(9), POLICIES);
    const law = bills(state)[0];
    const picks = [law, ...state.proposals.map((id) => POLICY_BY_ID.get(id)!).filter((p) => p.tier === 'measure').slice(0, 4)];
    expect(settleMonth(state, picks).report.votes[0].votes).toBeCloseTo(countVotes(law, state.parties) + extraVotes(state, law), 8);
    const total = (trust: number) => {
      let sum = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const s = game(seed);
        s.stats.trust = trust;
        const drawn = drawProposals(s, POLICIES);
        sum -= bills(drawn).reduce((a, p) => a + dissentOf(drawn, p), 0);
      }
      return sum;
    };
    expect(total(20)).toBeGreaterThan(total(60));
  });
});

it('每月紀錄留下數值、被否決的法案與事件選擇', () => {
  const state = withEvent(scandal);
  state.parties.ruling.approval = 0;
  const bill = card('國會議事加速法');
  const next = settleMonth(resolveEvent(state, 0, 'back'), [bill, ...blanks.slice(1)]).state;
  expect(next.history[0]).toMatchObject({ month: 1, stats: next.stats, rejected: [bill.id], decisions: ['scandal-back'] });
  expect(next.politics!.decisions).toEqual([]);
});

it('接近政變或革命時先警告', () => {
  const state = calm();
  expect(collapseRisk(state)).toBeNull();
  Object.assign(state.stats, { stability: 25, trust: 25 });
  expect(collapseRisk(state)).toBe('revolution');
  state.groups.public!.support = 40;
  expect(collapseRisk(state)).toBe('coup');
});
