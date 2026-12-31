import { AXES, HISTORY, calmFactions, CONFIG, createMarket, enactLaw, politicsExtras, MEDIA, POWERS, SECTORS, SYSTEMS, STORY_IDS, CRISIS_IDS, FACTION_IDS, ALL_GROUPS, BLOCS, ELECTORAL_IDS, DLC_IDS, LEADER_IDS, SCENARIO_IDS, RATE_STANCES, RATINGS, RESCUES, ISSUE_IDS, LOBBY_IDS, MINISTERS, PLATFORM_LIMIT, RIVAL_IDS, STATS, TACTIC_IDS, COLONY_IDS, COLONY_STATUSES } from '../engine';
import type { GameState, Law, MonthReport } from '../engine';
import { INCIDENT_BY_ID, POLICY_BY_ID } from './content';
import { isCustomCard } from './custom';
import { BULLETIN_TEXT } from './story-events';
import { isDlcEvent, isDlcNews } from './dlc-text';

export type Phase = 'report' | 'choose';
export interface Save { state: GameState; report: MonthReport | null; phase: Phase }

const APP = 'government-sim';
// kio0420.github.io 的所有網站共用 localStorage，key 要帶網站名稱。
const KEY = 'kioo.government-sim.save';

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isLevel = (v: unknown) => v === 0 || v === 1 || v === 2;
const isStr = (v: unknown): v is string => typeof v === 'string';
const listOf = (v: unknown, ok: (x: unknown) => boolean) => Array.isArray(v) && v.every(ok);
const isLean = (v: unknown) => isDict(v) && AXES.every((a) => isNum(v[a]));
const isNumbers = (v: unknown) => v === undefined || (isDict(v) && Object.values(v).every(isNum));
const isOutcome = (v: unknown) => isDict(v) && isNumbers(v.effects) && isNumbers(v.reactions) && isNumbers(v.eventWeight)
  && (v.forMonths === undefined || isNum(v.forMonths));

function isCampaign(v: unknown): boolean {
  if (!isDict(v)) return false;
  const { platform } = v;
  const isTactic = (id: unknown) => TACTIC_IDS.some((x) => x === id);
  return isNum(v.funds) && listOf(v.hand, isTactic) && listOf(v.rivals, (id) => RIVAL_IDS.some((x) => x === id))
    && listOf(v.played, (x) => isDict(x) && isTactic(x.id) && isNum(x.all) && (x.district === undefined || isStr(x.district)))
    && isDict(platform) && ISSUE_IDS.every((id) => Number.isInteger(platform[id]) && Math.abs(platform[id] as number) <= PLATFORM_LIMIT);
}

const isMarket = (v: unknown) => isDict(v) && isNum(v.inflation) && isNum(v.gap) && RATE_STANCES.some((r) => r === v.rate) && RATINGS.some((r) => r === v.rating);

/** 財政急救的使用紀錄：每一招用過的月份。 */
const isFiscal = (v: unknown) => isDict(v) && isDict(v.used) && Object.entries(v.used).every(([id, months]) => RESCUES.some((r) => r === id) && listOf(months, isNum));

const isIndustry = (v: unknown) => isDict(v) && isNum(v.months) && [v.mix, v.start].every((x) => isDict(x) && SECTORS.every((s) => isNum(x[s]))) && (v.focus === null || SECTORS.some((s) => s === v.focus));

function isPolitics(v: unknown): boolean {
  if (!isDict(v) || !isDict(v.cabinet) || !isDict(v.deals) || !isDict(v.dissent) || !isDict(v.shift) || !isDict(v.tally) || !isDict(v.quietUntil)) return false;
  const { cabinet, crisis } = v;
  const isMinister = (id: unknown) => MINISTERS.some((m) => m === id);
  const isFaction = (id: unknown) => FACTION_IDS.some((f) => f === id);
  const isGroup = (id: unknown) => ALL_GROUPS.some((g) => g === id);
  const isRegime = (x: unknown) => x === 'democracy' || x === 'flawed' || x === 'authoritarian';
  return isDict(v.laws) && Object.values(v.laws).every((x) => isDict(x) && isLevel(x.level) && isNum(x.since) && isNum(x.changed) && (x.tier === 'law' || x.tier === 'reform') && isDict(x.effects) && isNumbers(x.effects) && isDict(x.reactions) && isNumbers(x.reactions))
    && isDict(v.orders) && Object.entries(v.orders).every(([id, x]) => id in (v.laws as Dict) && (x === 'repeal' || isLevel(x)))
    && isNum(v.capital) && isNum(v.nextCrisis) && isRegime(v.regime) && isRegime(v.shift.to) && isNum(v.shift.months)
    && MINISTERS.every((id) => { const m = cabinet[id]; return isDict(m) && isStr(m.name) && [m.face, m.ability, m.integrity, m.settledFrom, m.fame].every(isNum); })
    && Object.values(v.deals).every((x) => listOf(x, (id) => LOBBY_IDS.some((l) => l === id)))
    && listOf(v.events, (x) => isDict(x) && ((x.kind === 'scandal' && isMinister(x.minister) && isStr(x.source) && typeof x.grave === 'boolean')
      || (x.kind === 'revolt' && isFaction(x.faction)) || (x.kind === 'protest' && isGroup(x.group)) || (x.kind === 'story' && STORY_IDS.some((s) => s === x.id) && (x.group === undefined || isGroup(x.group)) && (x.minister === undefined || isMinister(x.minister)) && (x.policy === undefined || isStr(x.policy)) && (x.place === undefined || isStr(x.place)))
      || (x.kind === 'dlc' && isStr(x.dlc) && isStr(x.id) && isDlcEvent(x.dlc, x.id) && (x.place === undefined || isStr(x.place)))
      || (x.kind === 'history' && isStr(x.id) && x.id in HISTORY)
      || (x.kind === 'incident' && INCIDENT_BY_ID.has(String(x.id)))))
    && isDict(v.press) && isDict(v.press.camps) && MEDIA.every((m) => isNum((v.press as { camps: Dict }).camps[m])) && listOf(v.press.worked, isStr) && isNum(v.press.trollHeat)
    && isDict(v.world) && isNum(v.world.meddle) && isDict(v.world.powers) && POWERS.every((id) => { const x = ((v.world as Dict).powers as Dict)[id]; return isDict(x) && isNum(x.relation); })
    && isDict(v.regions) && isDict(v.regions.mood) && isNumbers(v.regions.mood) && isNum(v.regions.lines) && listOf(v.regions.worked, isStr) && isDict(v.regions.mayors) && Object.values(v.regions.mayors).every((m) => m === 'camp' || m === 'rival')
    && SYSTEMS.some((s) => s === v.system) && isNum(v.systemUntil) && typeof v.cohabiting === 'boolean' && isIndustry(v.industry) && (v.boycott === null || isStr(v.boycott))
    && listOf(v.rejected, isStr) && listOf(v.overrides, isStr) && (v.suit === null || isStr(v.suit)) && isDict(v.grievance) && Object.entries(v.grievance).every(([g, n]) => isGroup(g) && isNum(n))
    && (v.charter === undefined || isCharter(v.charter)) && (v.fiscal === undefined || isFiscal(v.fiscal))
    && (v.party === null || (isDict(v.party) && isGroup(v.party.group))) && listOf(v.bulletins, isNews)
    && isMarket(v.market) && FACTION_IDS.every((id) => isDict(v.factions) && isNum(v.factions[id])) && listOf(v.soothed, isFaction)
    && Object.values(v.dissent).every((x) => isDict(x) && Object.values(x).every(isNum)) && listOf(v.decisions, isStr)
    && listOf(v.changes, isChange)
    && (crisis === null || (isDict(crisis) && CRISIS_IDS.some((c) => c === crisis.id) && isNum(crisis.until) && isNum(crisis.relief) && isNum(crisis.need)))
    && listOf(v.unrest, (x) => isDict(x) && isGroup(x.group) && isNum(x.until))
    && listOf(v.probes, (x) => isDict(x) && isMinister(x.minister) && isStr(x.source) && isNum(x.due))
    && listOf(v.seen, isStr) && Object.values(v.quietUntil).every(isNum) && Object.values(v.tally).every(isNum);
}

const isCharter = (v: unknown) => isDict(v) && (v.chambers === 1 || v.chambers === 2) && ELECTORAL_IDS.some((e) => e === v.electoral) && typeof v.direct === 'boolean';
const isColor = (v: unknown) => isStr(v) && /^#[0-9a-f]{6}$/i.test(v);
const isMember = (v: unknown) => isDict(v) && isStr(v.name) && v.name.length <= 40 && isColor(v.color) && isLean(v.lean) && Number.isInteger(v.seats) && (v.seats as number) >= 0
  && isNum(v.poll) && (v.founder === undefined || ALL_GROUPS.some((g) => g === v.founder));
/** 一局的群體：至少有五個基本群體，加上軍公教或拆開的軍人與公教，最多 12 個。 */
function isGroups(v: unknown): boolean {
  if (!isDict(v)) return false;
  const ids = Object.keys(v);
  const has = (g: string) => ids.includes(g);
  return ids.length <= 12 && ids.every((g) => ALL_GROUPS.some((x) => x === g)) && ['labor', 'middle', 'youth', 'rural', 'business'].every(has)
    && (has('public') || (has('military') && has('civil')))
    && Object.values(v).every((x) => isDict(x) && isNum(x.share) && isNum(x.support) && isLean(x.lean));
}

const isChange = (x: unknown) => isDict(x) && (x.kind === 'support' || x.kind === 'stat') && isStr(x.key) && isNum(x.delta) && isStr(x.source);

function isNews(x: unknown): boolean {
  if (!isDict(x)) return false;
  if (x.type === 'bungle' || x.type === 'cleared') return MINISTERS.some((m) => m === x.minister);
  if (x.type === 'regime') return x.to === 'democracy' || x.to === 'flawed' || x.to === 'authoritarian';
  if (x.type === 'law') return isStr(x.policy) && (x.order === 'repeal' || isLevel(x.order));
  if (x.type === 'goal') return typeof x.done === 'boolean';
  if (x.type === 'bulletin') return isStr(x.id) && x.id in BULLETIN_TEXT && (x.name === undefined || isStr(x.name));
  if (x.type === 'rating') return RATINGS.some((r) => r === x.to) && typeof x.up === 'boolean';
  if (x.type === 'dlc') return isStr(x.dlc) && isStr(x.id) && isDlcNews(x.dlc, x.id) && (x.name === undefined || isStr(x.name));
  return x.type === 'no-confidence' || (['crisis-start', 'crisis-solved', 'crisis-faded'].includes(String(x.type)) && CRISIS_IDS.some((c) => c === x.id));
}

const isScenario = (id: unknown) => SCENARIO_IDS.some((s) => s === id);

/** 把舊存檔逐版補到目前的格式。第 4 版沒有派系與新聞，第 5 版沒有財經數值，第 6 版以後新增的欄位缺了就補上預設值。 */
function upgrade(v: unknown): unknown {
  const old = upgradeTo5(v);
  if (!isDict(old) || ![5, 6, 7, CONFIG.saveVersion].some((n) => n === old.version)) return old;
  const state = { ...old, version: CONFIG.saveVersion } as unknown as GameState;
  if (isDict(old.politics) && isDict(old.stats) && isDict(old.politics.cabinet)) {
    const cabinet = Object.fromEntries(Object.entries(old.politics.cabinet).map(([id, m]) => [id, isDict(m) ? { fame: 20, ...m } : m]));
    const extras = Object.fromEntries(Object.entries(politicsExtras(state)).map(([key, value]) => {
      const saved = (old.politics as Dict)[key];
      return [key, isDict(value) && isDict(saved) ? { ...value, ...saved } : saved === undefined ? value : saved];
    }));
    if (!isDict(old.politics.laws)) extras.laws = lawsOf(state);
    state.politics = { market: createMarket(state), ...old.politics, ...extras, cabinet } as unknown as GameState['politics'];
  }
  return state;
}

/** 舊存檔只記了通過哪些法案：從題庫補出施行中的法律，已經通過的一律當成標準力度。 */
function lawsOf(state: GameState): Record<string, Law> {
  const cards = new Map([...POLICY_BY_ID, ...(state.custom ?? []).map((c) => [c.id, c] as const)]);
  return Object.fromEntries(state.passedLaws.flatMap((id) => {
    const policy = cards.get(id);
    const due = state.scheduled.find((s) => s.source === id && s.main)?.due;
    return policy ? [[id, { ...enactLaw(policy, 0), since: due ?? 0 }]] : [];
  }));
}

function upgradeTo5(v: unknown): unknown {
  if (!isDict(v) || v.version !== 4 || !Array.isArray(v.history)) return v;
  return {
    ...v, version: 5, history: v.history.map((x) => (isDict(x) ? { ...x, news: [] } : x)),
    politics: isDict(v.politics) ? { ...v.politics, factions: calmFactions(), dissent: {}, soothed: [], crisis: isDict(v.politics.crisis) ? { ...v.politics.crisis, need: CONFIG.crisis.reliefNeeded } : null } : v.politics,
  };
}

function isState(v: unknown, known: ReadonlySet<string>): v is GameState {
  if (!isDict(v)) return false;
  const { groups, parties, stats } = v;
  const knownIds = (x: unknown) => listOf(x, (id) => isStr(id) && known.has(id));
  return v.version === CONFIG.saveVersion && isNum(v.seed) && isNum(v.rng)
    && isNum(v.month) && Number.isInteger(v.month) && v.month >= 1
    && isGroups(groups)
    && isDict(parties) && BLOCS.every((p) => {
      const x = parties[p];
      return isDict(x) && isNum(x.seats) && isNum(x.approval) && isLean(x.lean)
        && (x.members === undefined || (listOf(x.members, isMember) && (x.members as { seats: number }[]).reduce((sum, m) => sum + m.seats, 0) === x.seats));
    })
    && isDict(stats) && STATS.every((s) => isNum(stats[s]))
    && listOf(v.scheduled, (x) => isDict(x) && isNum(x.due) && isStr(x.source) && isOutcome(x.then)
      && (x.else === undefined || isOutcome(x.else)) && (x.if === undefined || isDict(x.if)))
    && listOf(v.eventModifiers, (x) => isDict(x) && isStr(x.tag) && isNum(x.multiplier) && isNum(x.until))
    && knownIds(v.passedLaws) && knownIds(v.proposals) && isDict(v.cooldown) && Object.values(v.cooldown).every(isNum)
    && isNum(v.lastElection) && (v.electionMonth === null || isNum(v.electionMonth)) && isNum(v.electionPenalty)
    && (v.outcome === null || v.outcome === 'defeat' || v.outcome === 'bankrupt' || v.outcome === 'revolution' || v.outcome === 'coup' || v.outcome === 'complete' || v.outcome === 'ousted' || v.outcome === 'surrender' || v.outcome === 'breakup')
    && listOf(v.history, (x) => isDict(x) && isNum(x.month) && listOf(x.picks, isStr) && isNum(x.support)
      && isDict(x.stats) && Object.values(x.stats).every(isNum) && listOf(x.rejected, isStr) && listOf(x.decisions, isStr)
      && listOf(x.news, isNews) && (x.election === undefined || (isDict(x.election) && typeof x.election.won === 'boolean' && isNum(x.election.share))))
    && listOf(v.stops, isStr) && (v.electionMonth === null ? v.campaign === null : isCampaign(v.campaign))
    && (v.politics === null || isPolitics(v.politics))
    && (v.influence === undefined || (isDict(v.influence) && STATS.every((s) => isDict((v.influence as Dict)[s]) && isNumbers((v.influence as Dict)[s]))))
    && (v.leader === undefined || LEADER_IDS.some((id) => id === v.leader)) && (v.blind === undefined || typeof v.blind === 'boolean')
    && (v.scenario === undefined || (isDict(v.scenario) && isScenario(v.scenario.id) && (v.scenario.done === null || typeof v.scenario.done === 'boolean')
      && (v.scenario.fired === undefined || listOf(v.scenario.fired, isStr)) && (v.scenario.flags === undefined || listOf(v.scenario.flags, isStr))
      && (v.scenario.colonies === undefined || listOf(v.scenario.colonies, (c) => isDict(c) && COLONY_IDS.includes(c.id as string) && isNum(c.pressure)
        && COLONY_STATUSES.includes(c.status as never)))))
    && (v.legacy === undefined || (isDict(v.legacy) && isStr(v.legacy.outcome) && isNum(v.legacy.months))) && (v.custom === undefined || listOf(v.custom, isCustomCard))
    && (v.debtMonths === undefined || isNum(v.debtMonths)) && (v.dlc === undefined || listOf(v.dlc, (id) => DLC_IDS.some((d) => d === id))) && (v.cheated === undefined || typeof v.cheated === 'boolean')
    && (v.ext === undefined || isExt(v.ext));
}

/** DLC 的狀態：亂數與訊號都是數字；外交強化的主要欄位要在。 */
function isExt(v: unknown): boolean {
  if (!isDict(v) || !isDict(v.rng) || !isNumbers(v.rng) || !isDict(v.signals) || !isNumbers(v.signals)) return false;
  const { arms, office } = v;
  if (arms !== undefined && !(isDict(arms) && [arms.budget, arms.modern, arms.readiness, arms.loyalty, arms.guard, arms.industry, arms.rival, arms.lastForce, arms.scare].every(isNum)
    && isDict(arms.branches) && isNumbers(arms.branches) && isDict(arms.flags) && listOf(arms.kickbacks, isNum)
    && listOf(arms.projects, (p) => isDict(p) && isStr(p.id) && isNum(p.start) && isNum(p.due) && isNum(p.delays) && (p.supplier === null || POWERS.some((x) => x === p.supplier))))) return false;
  if (office !== undefined && !(isDict(office) && [office.size, office.cap, office.bypass, office.resentment, office.flattery, office.exposure, office.ledger].every(isNum)
    && typeof office.impeach === 'boolean' && isDict(office.flags) && listOf(office.used, isStr)
    && listOf(office.aides, (a) => isDict(a) && isStr(a.name) && isStr(a.role) && [a.loyalty, a.ambition, a.integrity].every(isNum)))) return false;
  const w = v.war;
  const KINDS = ['capital', 'industry', 'farm', 'campus', 'port', 'suburb'];
  if (w !== undefined && !(isDict(w) && [w.tension, w.weariness, w.casualties, w.revanch, w.refugees, w.demob, w.glow, w.truces, w.wars, w.ended].every(isNum)
    && isDict(w.flags) && listOf(w.lost, isStr) && (w.delay === null || (isDict(w.delay) && isNum(w.delay.term) && isNum(w.delay.months)))
    && listOf(w.gained, (t) => isDict(t) && isStr(t.id) && isStr(t.name) && KINDS.includes(t.kind as string) && [t.weight, t.bias, t.resistance, t.since].every(isNum))
    && (w.war === null || (isDict(w.war) && isStr(w.war.enemy) && ['status', 'claim', 'concede', 'regime'].includes(w.war.goal as string)
      && [w.war.rung, w.war.front, w.war.foe, w.war.pride, w.war.start, w.war.casualties, w.war.shrunk, w.war.talks, w.war.holding].every(isNum) && typeof w.war.moved === 'boolean')))) return false;
  const i = v.intel;
  if (i !== undefined && !(isDict(i) && [i.capacity, i.accuracy, i.exposure, i.autonomy, i.oversight, i.politicized, i.files, i.dirt, i.sight, i.watch, i.forecast, i.bugged, i.tuned].every(isNum)
    && isStr(i.regime) && isDict(i.flags) && listOf(i.used, isStr) && isDict(i.chief) && isStr(i.chief.name) && [i.chief.ability, i.chief.loyalty, i.chief.ambition, i.chief.since].every(isNum)
    && (i.brief === null || (isDict(i.brief) && [i.brief.month, i.brief.support, i.brief.coup, i.brief.threat].every(isNum))))) return false;
  const r = v.rivalry;
  const both = (x: unknown) => isDict(x) && isNum(x.ruling) && isNum(x.opposition);
  if (r !== undefined && !(isDict(r) && both(r.funds) && both(r.org) && isDict(r.own) && isNumbers(r.own) && (r.hot === null || isStr(r.hot))
    && isDict(r.chair) && isStr(r.chair.name) && isNum(r.chair.fame) && isNum(r.chair.since) && isStr(r.attack) && (r.target === null || isStr(r.target))
    && [r.strength, r.seenElection, r.donors, r.dossier, r.heat].every(isNum) && listOf(r.lastWin, isStr)
    && isDict(r.ally) && isNum(r.ally.mood) && isNum(r.ally.since) && (r.ally.demand === null || isStr(r.ally.demand))
    && typeof r.underground === 'boolean' && typeof r.funded === 'boolean' && isDict(r.flags) && listOf(r.used, isStr))) return false;
  const c = v.culture;
  if (c !== undefined && !(isDict(c) && [c.stance, c.salience, c.backlash, c.softPower, c.legacy].every(isNum) && isStr(c.regime) && typeof c.tuned === 'boolean'
    && isDict(c.groups) && Object.values(c.groups).every((x) => isDict(x) && isNum(x.old) && isNum(x.young)) && isDict(c.flags)
    && listOf(c.pushes, (p) => isDict(p) && isNum(p.month) && isNum(p.dir) && isNum(p.force))
    && listOf(c.works, (w) => isDict(w) && isStr(w.id) && isNum(w.start) && isNum(w.due)))) return false;
  const l = v.local;
  if (l !== undefined && !(isDict(l) && listOf(l.left, isStr) && isStr(l.party) && [l.unrest, l.seen, l.watched, l.since].every(isNum) && listOf(l.used, isStr) && isDict(l.flags)
    && listOf(l.regions, (r) => isDict(r) && isStr(r.id) && [r.identity, r.autonomy, r.share, r.demand, r.grievance, r.settled, r.refused, r.takeover, r.swing].every(isNum)
      && (r.vote === null || isNum(r.vote))))) return false;
  const k = v.bank;
  if (k !== undefined && !(isDict(k) && [k.independence, k.reserves, k.printed, k.pipeline, k.pressure, k.pressed, k.hike, k.changed, k.imf, k.hyper, k.hyperLine, k.seen, k.attacked, k.devalued].every(isNum)
    && ['float', 'peg', 'board', 'union'].includes(k.regime as string) && (k.anchor === null || POWERS.some((p) => p === k.anchor)) && typeof k.controls === 'boolean'
    && listOf(k.used, isStr) && isDict(k.flags) && (k.governor === null || (isDict(k.governor) && isNum(k.governor.stance) && isNum(k.governor.until))))) return false;
  const e = v.energy;
  const PLANT_IDS = ['coal', 'gas', 'nuclear', 'hydro', 'renew'];
  if (e !== undefined && !(isDict(e) && isDict(e.capacity) && PLANT_IDS.every((p) => isNum((e.capacity as Dict)[p]))
    && [e.demand, e.subsidy, e.fuel, e.standby, e.short, e.blackouts, e.jumped, e.accident, e.utility, e.low].every(isNum) && POWERS.some((p) => p === e.supplier)
    && (e.vote === null || e.vote === 'yes' || e.vote === 'no') && isDict(e.until) && isNumbers(e.until) && listOf(e.used, isStr) && isDict(e.flags)
    && (e.pledge === null || (isDict(e.pledge) && [e.pledge.target, e.pledge.by, e.pledge.from].every(isNum)))
    && listOf(e.builds, (b) => isDict(b) && PLANT_IDS.includes(b.type as string) && [b.size, b.start, b.due, b.monthly].every(isNum) && isStr(b.place) && typeof b.held === 'boolean'
      && ['player', 'card', 'utility', 'scenario'].includes(b.by as string)))) return false;
  const n = v.census;
  const QUOTA_IDS = ['work', 'skilled', 'guest', 'refugee'];
  const isCohorts = (x: unknown) => isDict(x) && [x.young, x.working, x.old].every(isNum);
  if (n !== undefined && !(isDict(n) && isCohorts(n.cohorts) && isDict(n.quotas) && QUOTA_IDS.every((q) => isNum((n.quotas as Dict)[q]))
    && [n.pop, n.base, n.fertility, n.natural, n.life, n.retire, n.rate, n.benefit, n.fund, n.broke, n.bonus, n.settled, n.guests, n.nativism, n.integration, n.boost, n.carried, n.years, n.seen].every(isNum)
    && isDict(n.start) && isNum(n.start.old) && isNum(n.start.foreign) && isDict(n.shifted) && isNum(n.shifted.elderly) && isNum(n.shifted.migrant)
    && (n.party === null || isStr(n.party)) && isDict(n.until) && isNumbers(n.until) && listOf(n.used, isStr) && isDict(n.flags))) return false;
  const jc = v.court;
  const BY = ['start', 'loyal', 'respected', 'consensus', 'packed'];
  const isJustice = (j: unknown) => isDict(j) && [j.seat, j.age, j.term, j.prestige, j.since].every(isNum) && (j.lean === null || isNum(j.lean)) && BY.includes(j.by as string);
  if (jc !== undefined && !(isDict(jc) && [jc.base, jc.legit, jc.retireAge, jc.defied, jc.packed, jc.struck, jc.upheld].every(isNum) && listOf(jc.bench, isJustice)
    && (jc.case === null || (isDict(jc.case) && isStr(jc.case.law) && isNum(jc.case.due) && typeof jc.case.landmark === 'boolean' && isNum(jc.case.severity) && isNum(jc.case.refund)))
    && (jc.ruling === null || (isDict(jc.ruling) && isStr(jc.ruling.law) && [jc.ruling.due, jc.ruling.votes, jc.ruling.of, jc.ruling.refund].every(isNum) && typeof jc.ruling.landmark === 'boolean'))
    && (jc.last === null || (isDict(jc.last) && isStr(jc.last.id) && isNum(jc.last.month))) && isDict(jc.until) && isNumbers(jc.until) && listOf(jc.used, isStr) && isDict(jc.flags))) return false;
  const rb = v.rebels;
  const isPeace = (p: unknown) => isDict(p) && [1, 2, 3, 4].includes(p.stage as number) && isNum(p.since) && isNum(p.due) && (p.vote === null || isNum(p.vote))
    && (p.route === null || p.route === 'referendum' || p.route === 'congress') && isNum(p.rejected);
  if (rb !== undefined && !(isDict(rb) && isStr(rb.name) && [rb.strength, rb.grievance, rb.harm, rb.foreign, rb.splinter, rb.casualties].every(isNum)
    && listOf(rb.fronts, (f) => isDict(f) && isStr(f.id) && isNum(f.control) && isNum(f.since)) && ['free', 'jailed', 'dead'].includes(rb.leader as string)
    && (rb.peace === null || isPeace(rb.peace)) && (rb.ended === null || isNum(rb.ended)) && (rb.last === null || (isDict(rb.last) && isStr(rb.last.id) && isNum(rb.last.month)))
    && isDict(rb.until) && isNumbers(rb.until) && listOf(rb.used, isStr) && isDict(rb.flags))) return false;
  const dv = v.develop;
  const PLAN_IDS = ['epz', 'park', 'heavy', 'tariff', 'transfer', 'defense'];
  const SECTOR_IDS = ['farm', 'factory', 'tech', 'service'];
  if (dv !== undefined && !(isDict(dv) && [dv.next, dv.exposure, dv.crashes, dv.crashed].every(isNum) && typeof dv.hazard === 'boolean' && listOf(dv.trail, isNum)
    && isDict(dv.done) && isNumbers(dv.done) && Object.keys(dv.done).every((k) => PLAN_IDS.includes(k))
    && listOf(dv.plans, (p) => isDict(p) && PLAN_IDS.includes(p.type as string) && [p.start, p.due, p.monthly].every(isNum) && SECTOR_IDS.includes(p.sector as string)
      && ['player', 'card', 'event'].includes(p.by as string) && (p.partner === undefined || POWERS.some((x) => x === p.partner)))
    && listOf(dv.champions, (c) => isDict(c) && isStr(c.name) && [c.id, c.size, c.debt, c.clout, c.since, c.gave].every(isNum) && SECTOR_IDS.includes(c.sector as string)
      && typeof c.soe === 'boolean' && typeof c.crony === 'boolean')
    && isDict(dv.until) && isNumbers(dv.until) && listOf(dv.used, isStr) && isDict(dv.flags))) return false;
  const cr = v.crime;
  const CRIME_ACTION_IDS = ['sweep', 'exception', 'lift', 'reform', 'prevent', 'broker', 'cut'];
  if (cr !== undefined && !(isDict(cr) && [cr.crime, cr.gangs, cr.capacity, cr.integrity, cr.detained, cr.cells, cr.ties, cr.harm].every(isNum)
    && isDict(cr.influence) && isNumbers(cr.influence) && listOf(cr.captured, isStr) && listOf(cr.brokered, isStr) && (cr.exception === null || isNum(cr.exception))
    && isDict(cr.until) && isNumbers(cr.until) && listOf(cr.used, (x) => CRIME_ACTION_IDS.includes(x as string)) && isDict(cr.flags))) return false;
  const d = v.diplomacy;
  if (d === undefined) return true;
  const isNeighbor = (x: unknown) => isDict(x) && ['relation', 'opposition', 'fear', 'stability', 'hatred', 'occupied', 'insurgency', 'vote'].every((k) => isNum(x[k]))
    && typeof x.puppet === 'boolean' && typeof x.recognizes === 'boolean' && (x.patron === null || POWERS.some((p) => p === x.patron));
  return isDict(d) && [d.prestige, d.embassies, d.bleed, d.lockedUntil, d.exposure, d.embargo].every(isNum) && isDict(d.minister) && isStr(d.minister.name)
    && [d.minister.ability, d.minister.integrity, d.minister.settledFrom].every(isNum) && isDict(d.leaders) && POWERS.every((p) => isDict((d.leaders as Dict)[p]))
    && isDict(d.ties) && isNumbers(d.ties) && isDict(d.flags) && listOf(d.sanctions, (p) => POWERS.some((x) => x === p)) && isDict(d.neighbors)
    && ['bay', 'ridge', 'isle'].every((id) => isNeighbor((d.neighbors as Dict)[id])) && listOf(d.ops, (o) => isDict(o) && isStr(o.op) && isStr(o.target) && isNum(o.due) && isNum(o.bonus))
    && (d.pact === null || (isDict(d.pact) && isNum(d.pact.level))) && listOf(d.bought, isNum);
}

function isElection(v: unknown): boolean {
  if (!isDict(v) || typeof v.won !== 'boolean') return false;
  const { seats } = v;
  return [v.support, v.swing, v.penalty, v.rally, v.tactics, v.platform, v.rival, v.share].every(isNum) && (v.local === undefined || isNum(v.local)) && isDict(seats) && BLOCS.every((p) => isNum(seats[p]))
    && isDict(v.districts) && Object.values(v.districts).every(isNum);
}

function isReport(v: unknown): v is MonthReport {
  return isDict(v) && isNum(v.month)
    && listOf(v.votes, (x) => isDict(x) && isStr(x.policyId) && isNum(x.votes) && isNum(x.threshold) && typeof x.passed === 'boolean')
    && listOf(v.changes, isChange) && (v.news === undefined || listOf(v.news, isNews))
    && (v.election === undefined || isElection(v.election));
}

export function serialize(save: Save): string {
  return JSON.stringify({ app: APP, ...save });
}

/** 讀不懂、版本不符或內容不完整的存檔一律回傳 null。knownIds 是目前題庫的政策 id。 */
export function parseSave(text: string, knownIds: ReadonlySet<string>): Save | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (!isDict(v) || v.app !== APP) return null;
  let state: unknown;
  // 內容缺漏的舊存檔在轉換時就可能出錯，一律當成讀不懂。
  try { state = upgrade(v.state); } catch { return null; }
  const custom = isDict(state) && Array.isArray(state.custom) ? state.custom.filter(isCustomCard).map((c) => c.id) : [];
  if (!isState(state, custom.length > 0 ? new Set([...knownIds, ...custom]) : knownIds)) return null;
  const { phase } = v;
  if (phase === 'choose' && state.proposals.length >= CONFIG.picksPerMonth) {
    return { state, report: isReport(v.report) ? v.report : null, phase };
  }
  return phase === 'report' && isReport(v.report) ? { state, report: v.report, phase } : null;
}

/** 瀏覽器不允許儲存時（例如無痕模式）回傳 false，遊戲仍可繼續。 */
export function storeSave(save: Save, key = KEY): boolean {
  try { localStorage.setItem(key, serialize(save)); return true; } catch { return false; }
}
export function loadSave(knownIds: ReadonlySet<string>, key = KEY): Save | null {
  try { return parseSave(localStorage.getItem(key) ?? '', knownIds); } catch { return null; }
}
