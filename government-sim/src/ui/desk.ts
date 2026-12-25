import { h } from '../../../src/ui/dom';
import {
  AXES, changeSystem, isCohabiting, reformVotes, systemBlock, systemOf, SYSTEMS, canSoothe, collapseOdds, collapseRisk, CONFIG, countVotes, createGame, dealVotes, effectiveAbility, eventChoices, extraVotes, FACTION_IDS, FACTIONS, groupEntries, groupsIn, billLine, changeVotes, peopleOptions, totalSeats, BLOCS, isCampaign, LOBBY, LOBBY_IDS, lobbyBlock, lobbyFor,
  forecasting, lobbyVotes, MINISTER_OF, MINISTERS, monthlyAdvice, overrideBill, overrideBlock, unblock, unblockBlock, polarization, policyReaction, resolveEvent, restraint, scandalRisk, SCENARIOS, soothe, sootheBlock,
} from '../engine';
import type { GameState, GroupId, MinisterId, Policy, Tier } from '../engine';
import { groupPortrait, ministerPortrait, policyScene, scenePicture } from './art';
import { barValue, isBlind, statText, supportText } from './blind';
import { economyPanel } from './economy';
import { compass } from './compass';
import { INCIDENTS, POLICY_BY_ID } from './content';
import { campaignPanel, trend } from './election';
import { CRISIS_TEXT, eventText, LOBBY_TEXT, outcomeParts } from './events-text';
import { hemicycle } from './hemicycle';
import { blocName, directionText, DLC_NAMES, GROUP_NAMES, leanText, MINISTER_NAMES, monthText, SHORT_NAMES, signed, STAT_NAMES, SYSTEM_NAMES, TIER_NAMES } from './labels';
import { pressPanel } from './press';
import { polarizationRadar } from './radar';
import { regionPanel } from './regions';
import { worldPanel } from './world';
import { netPanel } from './net';
import type { NetView } from './net';
import { STORY_TEXT } from './story-events';
import { COLONY_NAMES, COLONY_STATUS_NAMES, historyKicker } from './history-text';
import { dlcKicker } from './dlc-text';
import { bankPanel, censusPanel, courtPanel, crimePanel, culturePanel, developPanel, energyPanel, intelPanel, localPanel, officePanel, rivalryPanel } from './dlc-panels';
import { FACTION_TEXT, SCENARIO_TEXT, SYSTEM_TEXT } from './story-text';

export type Tab = 'net' | 'war' | 'bills' | 'parliament' | 'economy' | 'world' | 'regions' | 'society' | 'cabinet';
/** 選卡畫面的暫時狀態。重畫時傳回同一份，選好的政策、分頁與捲動位置都不會丟失。 */
export interface DeskView extends NetView { picked: Set<string>; tab: Tab; bill?: string; district?: string }
export const newView = (state: GameState): DeskView => ({ picked: new Set(), tab: isCampaign(state) ? 'war' : state.politics ? 'net' : 'bills' });

export interface Desk { state: GameState; view: DeskView; update: (next: GameState) => void; submit: (picks: Policy[]) => void }

export function meter(value: number, tone = ''): HTMLElement {
  const fill = h('span', { class: `fill ${tone}` });
  fill.style.width = `${Math.min(100, Math.max(0, barValue(value)))}%`;
  return h('span', { class: 'meter', 'aria-hidden': 'true' }, fill);
}

const effectList = (parts: { text: string; good: boolean }[]) =>
  h('span', { class: 'effects' }, parts.map((p) => h('span', { class: p.good ? 'up' : 'down' }, p.text)));

// ---- 突發事件 ----

export function eventPanel({ state, update }: Desk): HTMLElement | null {
  const events = state.politics?.events ?? [];
  if (events.length === 0) return null;
  const event = events[0];
  const { title, text, scene, choices } = eventText(state, event);
  const options = eventChoices(state, event, INCIDENTS);
  const capital = state.politics!.capital;
  return h('section', { class: `sheet event e-${event.kind}`, id: 'event', tabindex: -1 },
    scenePicture(scene),
    h('p', { class: 'kicker' }, `${event.kind === 'story' ? STORY_TEXT[event.id].kicker : event.kind === 'dlc' ? dlcKicker(event) : event.kind === 'history' ? historyKicker(state) : { scandal: '內閣弊案', protest: '社會抗爭', revolt: '黨內逼宮', incident: '突發事件' }[event.kind]}${events.length > 1 ? `，還有 ${events.length - 1} 件` : ''}`),
    h('h2', null, title), h('p', null, text),
    h('ul', { class: 'choices' }, options.map((o, i) => h('li', null,
      h('button', { type: 'button', id: `choice-${o.id}`, onclick: () => update(resolveEvent(state, 0, o.id, INCIDENTS)) },
        h('strong', null, choices[i].label), choices[i].note && h('span', { class: 'note' }, choices[i].note),
        effectList(outcomeParts(o.outcome, o.capital)),
        (o.capital ?? 0) > capital && h('span', { class: 'no' }, `政治資本不夠，改扣信任 ${(o.capital ?? 0) - capital}`))))));
}

export function crisisBanner(state: GameState): HTMLElement | null {
  const crisis = state.politics?.crisis;
  if (!crisis) return null;
  const { name, scene } = CRISIS_TEXT[crisis.id];
  const left = crisis.until - state.month + 1;
  const { need } = crisis;
  return h('section', { class: 'crisis' }, scenePicture(scene),
    h('div', null, h('h2', null, name),
      h('p', null, `還會持續 ${left} 個月。推動應變措施，累積 ${need} 點就能提早結束。`),
      h('p', { class: 'pips', role: 'img', 'aria-label': `應變進度 ${crisis.relief} / ${need}` },
        Array.from({ length: need }, (_, i) => h('span', { class: i < crisis.relief ? 'on' : '' })))));
}

// ---- 提案 ----

/** 喜歡或反對這張卡的群體，用臉表示；報讀軟體讀文字。 */
function faces(groups: GroupId[], like: boolean): HTMLElement | false {
  return groups.length > 0 && h('span', { class: `faces ${like ? 'up' : 'down'}` },
    h('span', { class: 'mark' }, like ? '喜歡' : '反對'),
    groups.map((g) => h('span', { class: 'face' }, groupPortrait(g, like ? 100 : 0), h('small', null, SHORT_NAMES[g]))));
}

/** 情報局的政策預估：準確度高時給數字，低時只說方向；盲選模式只說方向。 */
function forecastText(state: GameState, policy: Policy): string {
  const exact = !isBlind() && (state.ext?.intel?.accuracy ?? 0) >= 50;
  const parts = (['economy', 'stability', 'trust', 'liberty', 'checks'] as const).filter((k) => policy.effects[k])
    .map((k) => `${STAT_NAMES[k]}${exact ? ` ${signed(policy.effects[k]!)}` : policy.effects[k]! > 0 ? '上升' : '下降'}`);
  const later = policy.delayed.length > 0 ? `，之後還有 ${policy.delayed.length} 項後續影響` : '';
  return `情報預估：${parts.length > 0 ? parts.join('、') : '沒有明顯影響'}${later}`;
}

export function policyCard(state: GameState, policy: Policy, chosen: boolean, toggle: (id: string) => boolean): HTMLElement {
  const treasury = policy.effects.treasury ?? 0;
  const likes = groupEntries(state.groups).filter(([g, x]) => policyReaction(policy, g, x) > 0).map(([g]) => g);
  const dislikes = groupEntries(state.groups).filter(([g, x]) => policyReaction(policy, g, x) < 0).map(([g]) => g);
  const office = MINISTER_OF[policy.category] ?? 'justice';
  // 外交卡由外交強化 DLC 的外交部長提案。
  const envoy = policy.category === 'foreign' ? state.ext?.diplomacy?.minister : undefined;
  const minister = envoy ?? state.politics?.cabinet[office];
  const risky = scandalRisk(state, policy) >= 0.06;
  const votes = policy.tier === 'measure' ? null : { n: Math.floor(countVotes(policy, state.parties) + extraVotes(state, policy)), need: billLine(state.parties, policy.tier) };
  const card = h('button', {
    type: 'button', class: `card t-${policy.crisis ? 'urgent' : policy.tier}`, 'aria-pressed': String(chosen), 'data-id': policy.id,
    onclick: () => toggle(policy.id),
  },
    h('span', { class: 'picture' }, policyScene(policy), h('span', { class: 'stamp', 'aria-hidden': 'true' }, '准')),
    h('span', { class: 'by' }, ministerPortrait(office, minister?.face), `${envoy ? '外交部長' : MINISTER_NAMES[office]}${minister ? minister.name : '提案'}`),
    policy.dlc && h('span', { class: 'dlc-tag' }, DLC_NAMES[policy.dlc]),
    h('span', { class: 'title' }, policy.title),
    h('span', { class: 'desc' }, policy.description),
    h('span', { class: 'facts' },
      policy.crisis && h('span', { class: 'ok' }, `應變進度 +${policy.relief}`),
      h('span', null, treasury === 0 ? '不影響國庫' : `國庫 ${signed(treasury)}${policy.implementationMonths > 0 ? `（${policy.implementationMonths} 個月後）` : ''}`),
      h('span', null, directionText(policy.lean)),
      votes && h('span', { class: votes.n >= votes.need ? 'ok' : 'no' }, isBlind() ? guess(votes.n - votes.need) : `預估 ${votes.n} 票，需要 ${votes.need}`),
      risky && h('span', { class: 'no' }, '弊案風險高'),
      forecasting(state) && h('span', { class: 'intel-note' }, forecastText(state, policy))),
    h('span', { class: 'crowd' }, faces(likes, true), faces(dislikes, false)));
  return card;
}

export function billsPanel({ state }: Desk, picked: Set<string>, toggle: (id: string) => boolean): HTMLElement {
  const proposals = state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []);
  const notes: Record<Tier, string> = {
    measure: isCampaign(state) ? '競選期間只能推行政措施。' : '不需表決，當月生效。', law: `需要國會 ${CONFIG.threshold.law} 票，通過後幾個月才生效。`,
    reform: `需要國會 ${CONFIG.threshold.reform} 票，被否決仍占一個名額。`,
  };
  const section = (title: string, note: string, cards: Policy[]) => cards.length > 0
    && h('section', null, h('h2', null, title), h('p', { class: 'hint' }, note), h('div', { class: 'cards' }, cards.map((p) => policyCard(state, p, picked.has(p.id), toggle))));
  return h('div', { class: 'bills' }, crisisBanner(state),
    section('危機應變', '只在危機期間出現，會占用這個月的名額。', proposals.filter((p) => p.crisis)),
    (['measure', 'law', 'reform'] as const).map((tier) => section(TIER_NAMES[tier], notes[tier], proposals.filter((p) => p.tier === tier && !p.crisis))));
}

// ---- 國會 ----

const LOBBY_BLOCKS = { done: '已經用過', capital: '政治資本不足', regime: '', unavailable: '' };

/** 盲測時對票數的說法。 */
const guess = (lead: number) => (lead >= 5 ? '看來會過' : lead >= -4 ? '票數很接近' : '恐怕過不了');

const angerWord = (n: number) => (n >= 75 ? '快要逼宮' : n >= 55 ? '很不滿' : n >= 40 ? '有怨言' : '安分');

/** 四個派系的不滿，以及他們對這張法案的態度。 */
function factionList({ state, update }: Desk, bill: Policy): HTMLElement {
  const politics = state.politics!;
  const { capital, crossCapital, crossVotes } = CONFIG.factions.soothe;
  return h('div', null, h('h3', null, '黨內派系'), h('ul', { class: 'factions' }, FACTION_IDS.map((id) => {
    const anger = politics.factions[id];
    const votes = politics.dissent[bill.id]?.[id] ?? 0;
    const block = sootheBlock(state, id);
    const attitude = votes === 0 ? '' : isBlind() ? (votes < 0 ? '打算跑票' : '願意支持') : votes < 0 ? `跑票 ${-votes} 票` : `倒戈支持 ${votes} 票`;
    return h('li', { class: `s-${FACTIONS[id].party}` },
      h('div', null, h('strong', null, FACTION_TEXT[id].name), h('span', { class: anger >= 55 ? 'no' : '' }, angerWord(anger)),
        attitude && h('span', { class: votes < 0 ? 'no' : 'ok' }, `這張法案${attitude}`)),
      meter(anger, anger >= 75 ? 'bad' : anger >= 55 ? 'warn' : 'good'),
      h('p', { class: 'hint' }, FACTION_TEXT[id].note),
      canSoothe(id) && h('button', { type: 'button', class: 'plain', id: `soothe-${id}`, disabled: block !== null, onclick: () => update(soothe(state, id)) },
        block === 'done' ? '本月已談過' : block === 'capital' ? '政治資本不足' : id === 'moderate' ? `每張法案換 ${crossVotes} 票（資本 −${crossCapital}）` : `安撫（資本 −${capital}）`));
  })));
}

/** 這張法案被卡在委員會時的說明與解法。 */
function boycottNote({ state, update }: Desk, bill: Policy): HTMLElement | false {
  if (state.politics?.boycott !== bill.id) return false;
  const { votes, bargain, force } = CONFIG.committee;
  return h('div', { class: 'boycott' }, h('p', { class: 'warning' }, `在野黨把這張法案卡在委員會${isBlind() ? '' : `，票數 ${signed(votes)}`}。`), h('div', { class: 'seg two' },
    h('button', { type: 'button', class: 'chip', id: 'unblock-bargain', disabled: unblockBlock(state, 'bargain') !== null, onclick: () => update(unblock(state, 'bargain')) }, '朝野協商', h('small', null, `資本 −${bargain}`)),
    h('button', { type: 'button', class: 'chip', id: 'unblock-force', onclick: () => update(unblock(state, 'force')) }, '強行表決', h('small', null, outcomeParts(force).map((x) => x.text).join(' ')))));
}

/** 上個月被否決的法案，可以挑一張送回覆議。 */
function overrideList({ state, update }: Desk): HTMLElement | null {
  const bills = (state.politics?.rejected ?? []).filter((id) => ['done', 'capital', null].includes(overrideBlock(state, id) as 'done' | null)).flatMap((id) => POLICY_BY_ID.get(id) ?? []);
  if (bills.length === 0) return null;
  const { overrideCapital, overrideVotes, overrideFail } = CONFIG.court;
  return h('div', null, h('h3', null, '覆議'), h('p', { class: 'hint' }, `上個月被否決的法案，每月可以送回一張，固票 +${overrideVotes}。再輸一次，信任 ${signed(overrideFail.trust)}。`),
    bills.map((p) => {
      const block = overrideBlock(state, p.id);
      return h('button', { type: 'button', class: 'plain', id: `override-${p.id}`, disabled: block !== null, onclick: () => update(overrideBill(state, p)) },
        state.politics!.overrides.includes(p.id) ? `「${p.title}」已送回提案` : block === 'capital' ? `「${p.title}」政治資本不足` : `「${p.title}」送回國會（資本 −${overrideCapital}）`);
    }));
}

/** 修憲：三種政體的差別與改制條件。 */
function systemPart({ state, update }: Desk): HTMLElement | null {
  if (!state.politics) return null;
  const votes = reformVotes(state);
  const { systemUntil } = state.politics;
  return h('details', { class: 'more systems' }, h('summary', null, `政體：${SYSTEM_NAMES[systemOf(state)]}${isCohabiting(state) ? '（共治中）' : ''}，看修憲條件`),
    h('p', { class: 'hint' }, `${isBlind() ? '' : `現在大約有 ${votes} 席願意支持修憲。`}信任越高，願意倒戈的在野黨議員越多。改制花政治資本 ${CONFIG.systems.capital}，信任 ${signed(CONFIG.systems.shock.effects.trust)}，兩年內不能再改。`),
    h('ul', { class: 'choices' }, SYSTEMS.map((id) => {
      const block = systemBlock(state, id);
      const why = block && { same: '目前的政體', wait: `${monthText(systemUntil)}以後才能再改`, capital: '政治資本不足', votes: '票數不夠', unavailable: '現在不能修憲' }[block];
      return h('li', null, h('button', { type: 'button', id: `system-${id}`, disabled: block !== null, onclick: () => update(changeSystem(state, id)) },
        h('strong', null, SYSTEM_NAMES[id], h('span', { class: 'gain' }, `要 ${changeVotes(state, id)} 席`)), h('span', { class: 'note' }, SYSTEM_TEXT[id].note), why && h('span', { class: block === 'same' ? 'ok' : 'no' }, why)));
    })));
}

export function parliamentPanel(desk: Desk, redraw: () => void): HTMLElement {
  const { state, view, update } = desk;
  const bills = state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []).filter((p) => p.tier !== 'measure');
  const seats = state.parties;
  const head = h('h2', null, '國會表決與遊說');
  if (bills.length === 0) return h('section', { class: 'sheet' }, head, hemicycle(seats), overrideList(desk), systemPart(desk), h('p', { class: 'finding' }, isCampaign(state) ? '競選期間國會休會。' : '這個月沒有需要表決的法案。'));
  const seatTotal = totalSeats(state.parties);
  /** 票數換成國會寬度的百分比 */
  const pct = (n: number) => `${(n / seatTotal) * 100}%`;
  const bill = bills.find((p) => p.id === view.bill) ?? bills.find((p) => view.picked.has(p.id)) ?? bills[0];
  const need = billLine(state.parties, bill.tier as 'law' | 'reform');
  const decree = state.politics?.deals[bill.id]?.includes('decree');
  const total = (p: Policy) => Math.min(seatTotal, Math.max(0, countVotes(p, state.parties) + extraVotes(state, p)));
  const votes = total(bill);
  const passes = decree || votes >= need;
  const extra = extraVotes(state, bill);
  const dealt = dealVotes(state, bill);
  const forecast = decree ? '以命令通過' : isBlind() ? guess(Math.floor(votes) - need) : passes ? `預估 ${Math.floor(votes)} 票，會通過` : `預估 ${Math.floor(votes)} 票，還差 ${Math.ceil(need - votes)} 票`;
  const bar = h('div', { class: 'vote-bar', role: 'img', 'aria-label': `預估 ${Math.floor(votes)} 票，門檻 ${need} 票` });
  for (const p of BLOCS) {
    const part = h('span', { class: `s-${p}` });
    part.style.width = pct(countVotes(bill, state.parties, [p]));
    bar.append(part);
  }
  if (extra > 0) {
    const part = h('span', { class: 'lobbied' });
    part.style.width = pct(extra);
    bar.append(part);
  } else if (extra < 0) {
    const part = h('span', { class: 'lost' });
    part.style.left = pct(votes);
    part.style.width = pct(-extra);
    bar.append(part);
  }
  const line = h('i', null);
  line.style.left = pct(need);
  bar.append(line);
  const lobbies = LOBBY_IDS.filter((id) => !['regime', 'unavailable'].includes(lobbyBlock(state, bill, id) ?? ''));
  return h('section', { class: 'sheet parliament' }, head,
    h('div', { class: 'bill-tabs', role: 'group', 'aria-label': '選擇要遊說的法案' }, bills.map((p) => {
      const n = Math.floor(total(p));
      const ok = n >= billLine(state.parties, p.tier as 'law' | 'reform');
      return h('button', { type: 'button', class: 'chip', id: `bill-${p.id}`, 'aria-pressed': String(p === bill), onclick: () => { view.bill = p.id; redraw(); } },
        p.title, h('small', { class: ok ? 'ok' : 'no' }, isBlind() ? guess(n - billLine(state.parties, p.tier as 'law' | 'reform')) : `${n} 票`), view.picked.has(p.id) && h('small', null, '已選'));
    })),
    h('div', { class: 'tally' }, h('span', null, `門檻 ${need} 票`), h('strong', { class: passes ? 'ok' : 'no' }, forecast)),
    !isBlind() && bar,
    !isBlind() && h('ul', { class: 'party-votes' }, BLOCS.filter((p) => state.parties[p].seats > 0).map((p) => h('li', { class: `s-${p}` }, h('span', null, blocName(state.parties, p)),
      h('strong', null, `${Math.round(countVotes(bill, state.parties, [p]))} / ${state.parties[p].seats}`)))),
    boycottNote(desk, bill),
    state.politics && factionList(desk, bill),
    state.politics && [
      h('p', { class: 'now-line' }, h('span', null, dealt !== 0 ? `遊說 ${signed(dealt)} 票` : '還沒遊說'), h('span', null, '政治資本 ', h('strong', null, state.politics.capital))),
      h('ul', { class: 'choices lobby' }, lobbies.map((id) => {
        const block = lobbyBlock(state, bill, id);
        const { capital, now, onPass } = LOBBY[id];
        return h('li', null, h('button', { type: 'button', id: `lobby-${id}`, disabled: block !== null, onclick: () => update(lobbyFor(state, bill, id)) },
          h('strong', null, LOBBY_TEXT[id].name, h('span', { class: 'gain' }, id === 'decree' ? '必過' : `${signed(lobbyVotes(state, bill, id))} 票`)),
          h('span', { class: 'note' }, block ? LOBBY_BLOCKS[block] : LOBBY_TEXT[id].note),
          effectList(outcomeParts(now ?? {}, capital)), onPass && h('span', { class: 'effects' }, '通過後：', effectList(outcomeParts(onPass)))));
      })),
      h('p', { class: 'hint' }, '遊說的代價立刻付出。記得回提案把這張法案選起來，才會送進表決。'),
      overrideList(desk), systemPart(desk),
    ]);
}

// ---- 社會 ----

/** 已通過政策的倒數。後果的內容不透露。 */
function upcoming(state: GameState): HTMLElement {
  const items = state.scheduled.filter((s) => s.due >= state.month && POLICY_BY_ID.has(s.source));
  const first = new Map<string, (typeof items)[number]>();
  for (const s of [...items].sort((a, b) => a.due - b.due)) {
    const key = `${s.source}-${s.main ? 'main' : 'later'}`;
    if (!first.has(key) && (s.main || !s.then.eventWeight)) first.set(key, s);
  }
  const rows = [...first.values()].sort((a, b) => a.due - b.due).slice(0, 7);
  if (rows.length === 0) return h('p', { class: 'finding' }, '目前沒有等待生效的政策。');
  return h('ul', { class: 'upcoming' }, rows.map((s) => {
    const wait = s.due - state.month;
    const effects = Object.entries(s.then.effects ?? {}).map(([k, n]) => `${STAT_NAMES[k as keyof typeof STAT_NAMES]} ${signed(n)}`).join('，');
    return h('li', null, h('strong', null, wait === 0 ? '本月底' : `${wait} 個月後`),
      h('span', null, `${POLICY_BY_ID.get(s.source)!.title}${s.main ? `生效${effects ? `：${effects}` : ''}` : '的後續影響'}`));
  }));
}

export function societyPanel({ state, update }: Desk): HTMLElement[] {
  const start = createGame({ seed: 0, ...peopleOptions(state.groups) });
  const [now, then] = [polarization(state), polarization(start)];
  const [x, y] = AXES.map((axis) => groupEntries(state.groups).reduce((sum, [, g]) => sum + g.share * g.lean[axis], 0) / 100);
  const angry = groupsIn(state.groups).filter((g) => state.groups[g]!.support < CONFIG.protest.riskBelow);
  const unrest = state.politics?.unrest ?? [];
  const line = trend(state);
  return [
    h('section', { class: 'sheet' }, h('h2', null, '社會動態'),
      unrest.map((u) => h('p', { class: 'warning' }, `${GROUP_NAMES[u.group]}還在街頭，信任與穩定每月各 −1，到${monthText(u.until)}為止。`)),
      h('p', { class: angry.length > 0 ? 'no' : 'finding' }, angry.length > 0
        ? `${angry.map((g) => GROUP_NAMES[g]).join('、')}的支持度太低，隨時可能上街。` : '目前沒有群體瀕臨抗爭。'),
      h('ul', { class: 'thermo' }, groupEntries(state.groups).map(([g, { support }]) => {
        return h('li', null, groupPortrait(g, support), h('span', { class: 'name' }, GROUP_NAMES[g]), h('strong', null, supportText(support)),
          meter(support, support < CONFIG.protest.certainBelow ? 'bad' : support < 45 ? 'warn' : 'good'));
      })),
      !isBlind() && line && [h('h3', null, '支持度走勢'), line]),
    h('section', { class: 'sheet' }, h('h2', null, '社會撕裂程度'),
      h('p', { class: 'finding' }, `${isBlind() ? `比開局時${now > then + 3 ? '更撕裂' : now < then - 3 ? '緩和' : '差不多'}。` : `極化指數 ${Math.round(now)}，開局時 ${Math.round(then)}。`}${now > CONFIG.protest.calmPolarization ? '立場越極端，抗爭越容易爆發。' : '各群體還能坐下來談。'}`),
      polarizationRadar(state, start, !isBlind()),
      h('p', { class: 'hint' }, '離中心越遠，和全國平均立場差越多。虛線是開局的樣子。'),
      h('details', { class: 'more' }, h('summary', null, `看政治座標（經濟${leanText('economy', x)}，權力${leanText('authority', y)}）`), h('div', { class: 'compass' }, compass(state.groups, x, y)))),
    ...(state.politics ? [pressPanel(state, update)] : []),
    h('section', { class: 'sheet' }, h('h2', null, '進行中的政策'), upcoming(state)),
  ];
}

// ---- 內閣 ----

export function cabinetList(state: GameState): HTMLElement {
  const { cabinet, probes } = state.politics!;
  const tone = (n: number) => (n < 50 ? 'bad' : n < 65 ? 'warn' : 'good');
  return h('ul', { class: 'ministers' }, MINISTERS.map((id) => {
    const m = cabinet[id];
    const ability = effectiveAbility(m, state.month);
    const flags = [state.month < m.settledFrom && '剛上任，能力打折', probes.some((p) => p.minister === id) && '調查中', m.fame >= CONFIG.ambition.fame && '聲望很高，可能挑戰你'].filter(Boolean).join('，');
    return h('li', null, ministerPortrait(id, m.face),
      h('div', null, h('strong', null, MINISTER_NAMES[id]), h('span', null, m.name),
        h('div', { class: 'score' }, h('span', null, '能力'), h('b', null, statText(ability)), meter(ability, tone(ability))),
        h('div', { class: 'score' }, h('span', null, '清廉'), h('b', null, statText(m.integrity)), meter(m.integrity, tone(m.integrity))),
        flags && h('small', { class: 'no' }, flags)));
  }));
}

const ADVICE_LINES: Record<MinisterId, [plea: string, warn: string]> = {
  finance: ['帳面撐不了多久，先做', '這種花法我簽不下去：'], interior: ['街上不能再亂了，推', '這會讓治安更難看：'],
  defense: ['部隊在看你怎麼做，支持', '官兵不會諒解'], welfare: ['底下的人快撐不住了，拜託先過', '這是在挖弱勢的牆角：'],
  education: ['年輕人只剩一點耐心，做', '校園一定反彈'], justice: ['法治要有人守，請推', '這條線不能跨：'],
};

/** 部長會議：最急的三位部長各自推銷，意見常常互相衝突。 */
function adviceList(state: GameState): HTMLElement | null {
  const advice = monthlyAdvice(state, [...POLICY_BY_ID.values()]);
  if (advice.length === 0) return null;
  const name = (id: string) => `「${POLICY_BY_ID.get(id)!.title}」`;
  return h('div', null, h('h3', null, '部長會議'), h('ul', { class: 'voices small' }, advice.map((a) => {
    const [plea, warn] = ADVICE_LINES[a.minister];
    return h('li', null, ministerPortrait(a.minister, state.politics!.cabinet[a.minister].face),
      h('div', null, h('p', null, [a.for && `${plea}${name(a.for)}。`, a.against && `${warn}${name(a.against)}。`].filter(Boolean).join('')), h('span', null, `${MINISTER_NAMES[a.minister]}${state.politics!.cabinet[a.minister].name}`)));
  })));
}

export const cabinetPanel = ({ state, update }: Desk): HTMLElement => {
  const base = h('section', { class: 'sheet' }, h('h2', null, '內閣六部'), cabinetList(state),
    adviceList(state),
    h('p', { class: 'hint' }, `能力高，政策的好處變大；低於 ${CONFIG.cabinet.bungleBelow} 可能執行不力。清廉低，推政策時容易爆發弊案。${isCohabiting(state) ? `共治期間，所有部長的能力少 ${CONFIG.systems.cohabitPenalty}。` : ''}`));
  // 開了秘書室、情報局、治安與黑金時，內閣分頁下面多一張那個 DLC 的面板。
  const extra = [state.ext?.office && officePanel(state, update), state.ext?.intel && intelPanel(state, update), state.ext?.crime && crimePanel(state, update)].filter((x): x is HTMLElement => Boolean(x));
  return extra.length > 0 ? h('div', null, base, ...extra) : base;
};

// ---- 整個畫面 ----

/** 劇本目標、政變或革命的前兆、破產倒數。 */
export function alerts(state: GameState): HTMLElement[] {
  const risk = collapseRisk(state);
  const odds = collapseOdds(state);
  const chance = (n: number) => (n >= 0.005 ? `，這個月約有 ${Math.max(1, Math.round(n * 100))}% 機率出事` : '');
  const alarm = risk && h('p', { class: 'warning alarm', role: 'status' }, risk === 'coup'
    ? `軍中傳出不滿${chance(odds.coup)}。社會失序、軍公教離心、經濟崩潰都會讓軍方想出手；社會穩定低於 ${CONFIG.collapse.coup.stability}、軍公教支持度低於 ${CONFIG.collapse.coup.army} 時一定發生政變。`
    : `街頭隨時會失控${chance(odds.revolution)}。長期失去信任、社會動盪、物價與貧富差距都會火上加油；政府信任低於 ${CONFIG.collapse.revolution.trust}、社會穩定低於 ${CONFIG.collapse.revolution.stability} 時一定爆發革命。`);
  const debt = (state.debtMonths ?? 0) > 0
    && h('p', { class: 'warning alarm', role: 'status' }, `國庫已經連續 ${state.debtMonths} 個月低於 ${CONFIG.bankruptcy.limit}，滿 ${CONFIG.bankruptcy.months} 個月就會破產。`);
  const goal = state.scenario?.done === null
    && h('p', { class: 'goal' }, h('strong', null, `${SCENARIO_TEXT[state.scenario.id].name}　`), `${SCENARIO_TEXT[state.scenario.id].goal}（還有 ${SCENARIOS[state.scenario.id].goal.by - state.month + 1} 個月）`);
  // 1945 英國與 1958 法國：海外屬地的狀態與獨立壓力。
  const colonies = state.scenario?.colonies?.length
    && h('p', { class: 'goal colonies' }, h('strong', null, '海外屬地　'), state.scenario.colonies.map((c, i) => `${i > 0 ? '、' : ''}${COLONY_NAMES[c.id] ?? c.id}（${COLONY_STATUS_NAMES[c.status]}${c.status === 'free' ? '' : `，獨立壓力 ${statText(c.pressure)}`}）`).join(''));
  return [goal, colonies, alarm, debt].filter((x): x is HTMLElement => !!x);
}

export function deskView(desk: Desk): HTMLElement {
  const { state, view, submit } = desk;
  const { picked } = view;
  const proposals = state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []);
  const pending = state.politics?.events.length ?? 0;
  const count = h('p', { role: 'status' });
  const send = h('button', {
    type: 'button', class: 'primary',
    onclick: () => {
      if (pending > 0) {
        const event = document.getElementById('event');
        event?.scrollIntoView({ block: 'start' });
        event?.focus({ preventScroll: true });
      } else submit(proposals.filter((p) => picked.has(p.id)));
    },
  }, '送出');
  const main = h('main', { class: `desk${isCampaign(state) ? ' in-campaign' : ''}` });
  const draw = () => {
    const missing = CONFIG.picksPerMonth - picked.size;
    const cost = proposals.filter((p) => picked.has(p.id) && p.implementationMonths === 0).reduce((sum, p) => sum + (p.effects.treasury ?? 0), 0);
    const income = state.stats.economy / CONFIG.taxDivisor - (state.month >= CONFIG.decay.fromMonth ? CONFIG.upkeep : 0);
    count.replaceChildren(h('span', null, `已選 ${picked.size} / ${CONFIG.picksPerMonth}`), h('span', null, isBlind() ? `國庫${statText(state.stats.treasury)}` : `國庫 ${Math.round(state.stats.treasury)}，本月 ${signed(cost + income)}`),
      ...(state.politics && restraint(picked.size) > 0 ? [h('span', null, `少選 ${missing} 項，政治資本 +${restraint(picked.size)}`)] : []));
    main.classList.toggle('full', missing === 0);
    send.textContent = pending > 0 ? '先處理突發事件' : isCampaign(state) ? '送出本月政策' : '結束本月';
  };
  const toggle = (id: string) => {
    if (picked.has(id)) picked.delete(id);
    else if (picked.size < CONFIG.picksPerMonth) picked.add(id);
    else {
      count.textContent = '已經選滿五項，先取消一項再換。';
      return false;
    }
    // 國政網與提案分頁各有一份同一張卡，一起更新。
    for (const el of main.querySelectorAll<HTMLElement>('[data-id]')) if (el.dataset.id === id) el.setAttribute('aria-pressed', String(picked.has(id)));
    draw();
    // 國會分頁跟著切到剛選的法案。
    if (picked.has(id) && POLICY_BY_ID.get(id)?.tier !== 'measure') { view.bill = id; drawParliament(); }
    return picked.has(id);
  };
  const parliament = h('div', null);
  const drawParliament = () => {
    const focused = parliament.contains(document.activeElement) ? document.activeElement?.id : null;
    parliament.replaceChildren(parliamentPanel(desk, drawParliament), ...(state.ext?.rivalry ? [rivalryPanel(state, desk.update)] : []), ...(state.ext?.court ? [courtPanel(state, desk.update)] : []));
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  };
  drawParliament();

  const names: Record<Tab, string> = { net: '國政網', war: '選戰', bills: '提案', parliament: '國會', economy: '財經', world: '外交', regions: '地方', society: '社會', cabinet: '內閣' };
  const panels: Partial<Record<Tab, HTMLElement>> = {
    ...(isCampaign(state) ? { war: h('div', null, campaignPanel(state, (next, district) => { view.district = district; desk.update(next); }, view.district), state.ext?.local && localPanel(state, desk.update)) } : {}),
    ...(state.politics ? { net: h('div', null, netPanel(state, view, picked, desk.update, toggle)) } : {}),
    bills: billsPanel(desk, picked, toggle),
    parliament, ...(state.politics ? { economy: h('div', null, economyPanel(state, desk.update), state.ext?.bank && bankPanel(state, desk.update), state.ext?.energy && energyPanel(state, desk.update), state.ext?.develop && developPanel(state, desk.update)), world: h('div', null, worldPanel(state, desk.update)),
      // 競選期已經有選戰地圖，不再放第二張。
      ...(isCampaign(state) ? {} : { regions: h('div', null, regionPanel(state, (next, district) => { view.district = district; desk.update(next); }, view.district), state.ext?.local && localPanel(state, desk.update)) }) } : {}), society: h('div', null, societyPanel(desk), state.ext?.culture && culturePanel(state, desk.update), state.ext?.census && censusPanel(state, desk.update)),
    ...(state.politics ? { cabinet: h('div', null, cabinetPanel(desk)) } : {}),
  };
  const keys = Object.keys(panels) as Tab[];
  if (!keys.includes(view.tab)) view.tab = keys[0];
  const tabs = keys.map((key) => h('button', { type: 'button', class: 'tab', id: `tab-${key}`, onclick: () => { go(key); nav.scrollIntoView({ block: 'nearest' }); } }, names[key]));
  const nav = h('nav', { class: 'tabs desk-tabs', 'aria-label': '本月事務' }, tabs);
  const go = (tab: Tab) => {
    view.tab = tab;
    main.classList.toggle('on-net', tab === 'net');
    keys.forEach((key, i) => {
      panels[key]!.classList.toggle('off', key !== tab);
      if (key === tab) tabs[i].setAttribute('aria-current', 'true'); else tabs[i].removeAttribute('aria-current');
    });
  };
  for (const key of keys) panels[key]!.classList.add('panel', `p-${key}`);
  go(view.tab);
  const event = eventPanel(desk);
  main.append(...alerts(state), ...[nav, event].filter((x) => x !== null), ...keys.map((key) => panels[key]!), h('div', { class: 'bar' }, count, send));
  draw();
  return main;
}
