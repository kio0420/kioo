import { describe, expect, it } from 'vitest';
import {
  benchLean, courtAct, courtBlock, courtOf, createGame, drawProposals, eventChoices, isDisputed, isTaking, overrideLine, severityOf, quorum, resolveEvent, settleMonth, signal, sitting, strikeLine, totalSeats, vacancies,
} from '../src/engine';
import type { DlcEvent, DlcId, GameState, Policy } from '../src/engine';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS } from '../src/ui/content';
import { dlcEventText, dlcNewsText, dlcSource, seatName } from '../src/ui/dlc-text';
import { parseSave, serialize } from '../src/ui/save';

const ALL: DlcId[] = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court'];
const game = (dlc: DlcId[] = ['court'], seed = 41, extra: Omit<Parameters<typeof createGame>[0], 'seed'> = {}) => createGame({ ...extra, seed, politics: true, dlc });
const card = (title: string) => POLICIES.find((p) => p.dlc === 'court' && p.title === title)!;
/** 一條有爭議的本體法律。 */
const DISPUTED = POLICIES.find((p) => !p.dlc && p.tier === 'law' && isDisputed(p) && p.requires.length === 0)!;
/** 跳過事件，結算一個月。 */
const pass = (state: GameState, picks: Policy[] = []) => {
  state.politics!.events = [];
  return settleMonth(drawProposals(state, POLICIES), picks, INCIDENTS).state;
};
const enactNow = (state: GameState, policy: Policy) => {
  state.politics!.events = [];
  const ready = drawProposals(state, POLICIES);
  ready.proposals = [...ready.proposals.filter((id) => id !== policy.id).slice(0, 9), policy.id];
  return settleMonth(ready, [policy], INCIDENTS).state;
};
const rich = (state: GameState) => { state.politics!.capital = 20; return state; };
/** 讓法院的組成全部一樣，並把人數補滿。 */
const benchOf = (state: GameState, lean: number) => {
  for (const j of courtOf(state).bench) Object.assign(j, { lean, age: 55, term: 999 });
  return state;
};
/** 把一條法律放進施行中，再排一個下個月宣判的案子。 */
const withCase = (state: GameState, severity = 0.1, landmark = false) => {
  state = enactNow(state, DISPUTED);
  expect(state.politics!.laws[DISPUTED.id]).toBeTruthy();
  courtOf(state).case = { law: DISPUTED.id, due: state.month, landmark, severity, refund: 0 };
  return state;
};
const courtEvent = (state: GameState) => state.politics!.events.find((e) => e.kind === 'dlc' && e.dlc === 'court') as DlcEvent | undefined;
/** 讓執政陣營拿到這個比例的席次。 */
const seats = (state: GameState, share: number) => {
  const total = totalSeats(state.parties);
  const ruling = Math.round(total * share);
  Object.assign(state.parties.ruling, { seats: ruling, members: undefined });
  Object.assign(state.parties.ally, { seats: 0, members: undefined });
  Object.assign(state.parties.opposition, { seats: total - ruling, members: undefined });
  Object.assign(state.parties.minor, { seats: 0, members: undefined });
  return state;
};

describe('司法與憲政', () => {
  it('開局：總統制九席、內閣制十五席；沒開時本體的釋憲不變，訊號用制衡代替', () => {
    const state = game();
    const c = courtOf(state);
    expect(c.bench.length).toBe(15);
    expect(sitting(c).length).toBe(15);
    expect(c.legit).toBeGreaterThan(35);
    expect(c.legit).toBeLessThan(80);
    expect(c.bench.every((j) => j.lean! >= -2 && j.lean! <= 2 && j.age < c.retireAge)).toBe(true);
    expect(courtOf(game(['court'], 41, { system: 'president' })).bench.length).toBe(9);
    expect(createGame({ seed: 41, politics: true }).ext).toBeUndefined();
    const other = game(['arms']);
    expect(signal(other, 'courtLegit')).toBe(other.stats.checks);
    expect(signal(pass(state), 'courtLegit')).toBeCloseTo(courtOf(pass(state)).legit, 5);
    expect(seatName(3)).toBe('第三席大法官');
    expect(seatName(21)).toBe('第二十一席大法官');
  });

  it('有爭議的法律改由法院審理：不友善的法院判違憲、跳出事件；友善的法院判合憲。本體的聲請不再出現', () => {
    let state = benchOf(withCase(game()), -2);
    expect(state.politics!.suit).toBeNull();
    state = pass(state);
    const c = courtOf(state);
    expect(c.ruling?.law).toBe(DISPUTED.id);
    expect(c.struck).toBe(1);
    expect(courtEvent(state)?.id).toBe('ruling');
    expect(state.politics!.events.some((e) => e.kind === 'story' && e.id === 'court')).toBe(false);

    let friendly = benchOf(withCase(game()), 2);
    friendly = pass(friendly);
    expect(courtOf(friendly).ruling).toBeNull();
    expect(courtOf(friendly).upheld).toBe(1);
    expect(friendly.politics!.laws[DISPUTED.id]).toBeTruthy();
  });

  it('回應判決：接受讓法律失效；推翻要夠多席次；抨擊讓法律留著、公信力大降；逾期自動失效', () => {
    const struck = () => {
      const s = rich(pass(benchOf(withCase(game()), -2)));
      s.politics!.events = [];
      return s;
    };
    let state = courtAct(struck(), 'accept');
    expect(state.politics!.laws[DISPUTED.id]).toBeUndefined();
    expect(courtOf(state).ruling).toBeNull();

    state = seats(struck(), 0.5);
    expect(courtBlock(state, 'override')).toBe('votes');
    state = seats(struck(), 0.7);
    expect(campSeatsOk(state)).toBe(true);
    state = courtAct(state, 'override');
    expect(state.politics!.laws[DISPUTED.id]).toBeTruthy();
    expect(courtOf(state).ruling).toBeNull();

    const before = struck();
    const legit = courtOf(before).legit;
    const checks = before.stats.checks;
    state = courtAct(before, 'attack');
    expect(state.politics!.laws[DISPUTED.id]).toBeTruthy();
    expect(courtOf(state).defied).toBe(1);
    expect(courtOf(state).legit).toBeLessThan(legit - 7);
    expect(state.stats.checks).toBeLessThan(checks - 2);

    state = struck();
    for (let i = 0; i < 3; i++) state = pass(state);
    expect(state.politics!.laws[DISPUTED.id]).toBeUndefined();
    expect(courtOf(state).ruling).toBeNull();
  });

  it('大筆增稅也會被告：判違憲時國庫要退回一部分；法院開著時，有爭議的法律一通過就可能被聲請', () => {
    const tax = POLICIES.find((p) => !p.dlc && p.tier === 'law' && isTaking(p) && !isDisputed(p) && p.requires.length === 0)!;
    expect(tax).toBeTruthy();
    let state = rich(seats(game(), 0.7));
    state = enactNow(state, tax);
    courtOf(state).case = { law: tax.id, due: state.month, landmark: false, severity: severityOf(courtOf(state), tax), refund: Math.round((tax.effects.treasury ?? 0) * 0.6 * 100) / 100 };
    state = rich(pass(benchOf(state, -2)));
    expect(courtOf(state).ruling?.refund).toBeGreaterThan(0);
    state.politics!.events = [];
    const treasury = state.stats.treasury;
    state = courtAct(state, 'accept');
    expect(state.stats.treasury).toBeCloseTo(treasury - (tax.effects.treasury ?? 0) * 0.6, 1);
    let filed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = enactNow(rich(seats(game(['court'], seed), 0.7)), DISPUTED);
      if (courtOf(s).case?.law === DISPUTED.id) filed += 1;
    }
    expect(filed).toBeGreaterThan(4);
  });

  it('事件裡回應：推翻失敗時法律照樣失效；揚言擴編時法律失效、公信力下降', () => {
    let state = rich(seats(pass(benchOf(withCase(game()), -2)), 0.5));
    const event = courtEvent(state)!;
    state = resolveEvent(state, state.politics!.events.indexOf(event), 'override', INCIDENTS);
    expect(state.politics!.laws[DISPUTED.id]).toBeUndefined();

    let flagship = rich(pass(benchOf(withCase(game(), 0.1, true), -2)));
    expect(courtEvent(flagship)?.id).toBe('landmark');
    const legit = courtOf(flagship).legit;
    flagship = resolveEvent(flagship, flagship.politics!.events.indexOf(courtEvent(flagship)!), 'threaten', INCIDENTS);
    expect(flagship.politics!.laws[DISPUTED.id]).toBeUndefined();
    expect(courtOf(flagship).legit).toBeLessThan(legit);
    expect(courtOf(flagship).until.assault).toBe(flagship.month);
  });

  it('面板：出缺才能提名；擴編與調低退休年齡要國會過半；每月兩件', () => {
    let state = rich(seats(game(), 0.6));
    expect(courtBlock(state, 'nominate', 'loyal')).toBe('vacancy');
    expect(courtBlock(state, 'accept')).toBe('ruling');
    const c = courtOf(state);
    Object.assign(c.bench[0], { age: 66 });
    Object.assign(c.bench[1], { age: 68 });
    state = courtAct(state, 'retire');
    expect(courtOf(state).retireAge).toBe(65);
    expect(vacancies(courtOf(state)).length).toBeGreaterThanOrEqual(2);
    expect(courtOf(state).legit).toBeLessThan(c.legit);
    const open = vacancies(courtOf(state)).length;
    state = courtAct(state, 'nominate', 'respected');
    expect(courtBlock(state, 'nominate', 'loyal')).toBe('done');
    expect(vacancies(courtOf(state)).length).toBe(open - 1);
    expect(courtOf(state).last?.id).toBe('confirmed-respected');

    state = rich(pass(state));
    const length = courtOf(state).bench.length;
    state = courtAct(state, 'pack');
    const packed = courtOf(state);
    expect(packed.last?.id === 'packed' ? packed.bench.length === length + 6 && packed.packed === 1 : packed.last?.id === 'packfail').toBe(true);
    expect(packed.until.packed).toBe(state.month);

    const minority = rich(seats(game(), 0.4));
    expect(courtBlock(minority, 'pack')).toBe('votes');
    expect(courtBlock(minority, 'retire')).toBe('votes');
    expect(courtBlock(minority, 'attack')).toBeNull();
  });

  it('擴編：新的席位全是忠誠的人，公信力與制衡大降，常引來黨內反彈', () => {
    let found = false;
    for (let seed = 1; seed <= 12 && !found; seed++) {
      let state = rich(seats(game(['court'], seed), 0.7));
      const checks = state.stats.checks;
      const lean = benchLean(courtOf(state));
      state = courtAct(state, 'pack');
      if (courtOf(state).last?.id !== 'packed') continue;
      found = true;
      expect(courtOf(state).bench.slice(15).every((j) => j.lean === 2 && j.by === 'packed')).toBe(true);
      expect(benchLean(courtOf(state))).toBeGreaterThan(lean);
      expect(state.stats.checks).toBeLessThan(checks - 4);
      const ruling = state.parties.ruling.seats;
      state.politics!.events = [];
      state = settleMonth(drawProposals(state, POLICIES), [], INCIDENTS).state;
      const event = courtEvent(state);
      if (event?.id === 'backlash') {
        state = resolveEvent(state, state.politics!.events.indexOf(event), 'concede', INCIDENTS);
        expect(state.parties.ruling.seats).toBeLessThan(ruling);
      }
    }
    expect(found).toBe(true);
  });

  it('提名：受敬重的人選公信力上升；出缺太久由國會協商補上；人數不到門檻時法院癱瘓', () => {
    let state = rich(seats(game(), 0.6));
    const c = courtOf(state);
    for (const j of c.bench.slice(0, 6)) Object.assign(j, { lean: null, since: state.month });
    expect(sitting(c).length).toBeLessThan(quorum(c));
    state = withCase(state);
    courtOf(state).case!.due = state.month;
    state = pass(state);
    expect(courtOf(state).ruling).toBeNull();
    expect(courtOf(state).case).not.toBeNull();
    for (let i = 0; i < 5; i++) state = pass(state);
    expect(vacancies(courtOf(state)).length).toBe(0);
    expect(courtOf(state).bench.slice(0, 6).every((j) => j.by === 'consensus')).toBe(true);
  });

  it('卡片：只在符合條件時出現；提高門檻讓判違憲要三分之二；廢除違憲審查以後不再審', () => {
    const state = game();
    const titles = () => new Set(POLICIES.filter((p) => p.dlc === 'court').map((p) => p.title));
    expect(titles().size).toBe(24);
    const offered = new Set<string>();
    let s = rich(game());
    for (let i = 0; i < 12; i++) {
      s = drawProposals(s, POLICIES);
      for (const id of s.proposals) { const p = POLICY_BY_ID.get(id)!; if (p.dlc === 'court') offered.add(p.act?.courtNeed ?? 'none'); }
      s = pass(s);
    }
    // 民主政體、沒有判決、沒有審理中的案子時，這些卡不會出現。
    for (const need of ['notDemocracy', 'ruling']) expect(offered.has(need)).toBe(false);
    expect(strikeLine(courtOf(state))).toBe(8);
    let t = enactNow(rich(seats(game(), 0.7)), card('提高違憲門檻修正案'));
    expect(strikeLine(courtOf(t))).toBe(10);
    t = seats(game(), 0.7);
    t.politics!.regime = 'flawed';
    t = enactNow(t, card('廢除違憲審查'));
    expect(courtOf(t).flags.abolish).toBeTruthy();
    t = withCase(t);
    t = pass(t);
    expect(courtOf(t).ruling).toBeNull();
    expect(courtOf(t).case).toBeNull();
  });

  it('憲政危機：公信力很低又一再抗命時發生；以命令統治讓制衡崩落', () => {
    let state = game();
    let fired: DlcEvent | undefined;
    for (let i = 0; i < 30 && !fired; i++) {
      const c = courtOf(state);
      c.legit = 10;
      c.defied = 3;
      state = pass(state);
      fired = courtEvent(state)?.id === 'crisis' ? courtEvent(state) : undefined;
    }
    expect(fired).toBeTruthy();
    const checks = state.stats.checks;
    const next = resolveEvent(state, state.politics!.events.indexOf(fired!), 'decree', INCIDENTS);
    expect(next.stats.checks).toBeLessThan(checks - 10);
    expect(sitting(courtOf(next)).every((j) => j.lean! >= 0)).toBe(true);
  });

  it('聯動：打擊法院後後備軍人拒絕服役、盟友凍結援助；秘書室繞道太多時命令被判違憲', () => {
    const counts: Record<string, number> = {};
    for (let seed = 1; seed <= 40; seed++) {
      let state = game(['court', 'arms', 'diplomacy', 'office'], seed);
      courtOf(state).until.assault = state.month;
      state.ext!.office!.bypass = 90;
      benchOf(state, -1);
      for (let i = 0; i < 4; i++) {
        state = pass(state);
        const e = courtEvent(state);
        if (e) counts[e.id] = (counts[e.id] ?? 0) + 1;
        courtOf(state).until.assault = state.month;
        state.ext!.office!.bypass = 90;
      }
    }
    expect(counts.reservists).toBeGreaterThan(0);
    expect(counts.aidfreeze).toBeGreaterThan(0);
    expect(counts.decrees).toBeGreaterThan(0);
  });

  it('每則事件都能處理，文字、選項與來源一致', () => {
    const ids = ['ruling', 'landmark', 'retire', 'backlash', 'voided', 'crisis', 'reservists', 'aidfreeze', 'decrees', 'warrant', 'curriculum'];
    for (const id of ids) {
      for (const place of id === 'ruling' || id === 'landmark' ? [DISPUTED.id] : id === 'retire' ? ['3'] : id === 'curriculum' ? ['curriculum', 'truth'] : [undefined]) {
        let state = rich(game(ALL));
        if (id === 'ruling' || id === 'landmark') state = rich(pass(benchOf(withCase(state, 0.1, id === 'landmark'), -2)));
        const event: DlcEvent = { kind: 'dlc', dlc: 'court', id, ...(place ? { place } : {}) };
        state.politics!.events = [event];
        if (id === 'retire') Object.assign(courtOf(state).bench[2], { lean: null });
        const choices = eventChoices(state, event, INCIDENTS);
        expect(choices.length).toBeGreaterThanOrEqual(3);
        const text = dlcEventText(state, event);
        expect(text.choices.length).toBe(choices.length);
        expect(text.title).not.toBe('司法憲政');
        for (const c of choices) {
          resolveEvent(rich(structuredClone(state)), 0, c.id, INCIDENTS);
          expect(dlcSource(`dlc-court-${id}-${c.id}`)).toBeTruthy();
        }
      }
    }
    for (const [id, name] of [['vacant', '2'], ['filled', '3'], ['paralyzed', ''], ['filed', DISPUTED.id], ['struck', `9|15|${DISPUTED.id}`], ['upheld', `4|15|${DISPUTED.id}`], ['lapsed', DISPUTED.id]]) {
      expect(dlcNewsText('court', id, name).title).not.toBe('司法憲政');
    }
    expect(dlcNewsText('court', 'struck', `9|15|${DISPUTED.id}`).text).toContain(DISPUTED.title);
    for (const id of ['paralyzed', 'lapsed', 'overridden', 'override-failed', 'nominate-loyal', 'pack', 'pack-failed', 'retire', 'accept', 'defy', 'attack']) expect(dlcSource(`dlc-court-${id}`)).toBeTruthy();
  });

  it('存檔讀得回來，新的法院狀態也通過檢查', () => {
    let state = rich(seats(game(), 0.6));
    state = courtAct(state, 'retire');
    state = pass(withCase(state));
    state = drawProposals(state, POLICIES);
    const back = parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state;
    expect(back).toEqual(JSON.parse(JSON.stringify(state)));
    const broken = JSON.parse(serialize({ state, report: null, phase: 'choose' }));
    broken.state.ext.court.bench[0].by = 'friend';
    expect(parseSave(JSON.stringify(broken), POLICY_IDS)).toBeNull();
  });

  it('十二個 DLC 全開，用面板玩滿八年都正常，存檔讀得回來', () => {
    for (const seed of [16, 17]) {
      let state = game(ALL, seed);
      for (let m = 0; m < 96 && !state.outcome; m++) {
        while (state.politics!.events.length > 0) {
          const choices = eventChoices(state, state.politics!.events[0], INCIDENTS);
          state = resolveEvent(state, 0, (choices[m % 3] ?? choices[0]).id, INCIDENTS);
        }
        const moves = [['nominate', m % 2 ? 'loyal' : 'respected'], ['accept', undefined], ['override', undefined], ['attack', undefined], ['retire', undefined], ['pack', undefined]] as const;
        for (const [action, option] of moves) if (!courtBlock(state, action, option) && (m + action.length) % 4 === 0) state = courtAct(state, action, option);
        state = drawProposals(state, POLICIES);
        const cards = state.proposals.map((id) => POLICY_BY_ID.get(id)!);
        state = settleMonth(state, cards.filter((p) => p.dlc).concat(cards.filter((p) => !p.dlc)).slice(0, 4), INCIDENTS).state;
        const c = courtOf(state);
        expect(Number.isFinite(c.legit)).toBe(true);
        expect(c.bench.every((j, i) => j.seat === i + 1)).toBe(true);
      }
      for (const s of Object.values(state.stats)) expect(Number.isFinite(s)).toBe(true);
      if (!state.outcome) {
        state = drawProposals(state, POLICIES);
        expect(parseSave(serialize({ state, report: null, phase: 'choose' }), POLICY_IDS)?.state).toEqual(JSON.parse(JSON.stringify(state)));
      }
    }
  });
});

/** 執政陣營的席次夠不夠推翻判決。 */
function campSeatsOk(state: GameState): boolean {
  return state.parties.ruling.seats + state.parties.ally.seats >= overrideLine(state);
}
