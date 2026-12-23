import { h } from '../../../src/ui/dom';
import { CONFIG, countVotes, GROUPS, isCampaign, monthVoices, policyReaction, STATS } from '../engine';
import type { Change, GameState, GroupId, MonthReport, Policy, StatId, Tier } from '../engine';
import { groupPortrait, ministerPortrait, nationScene, policyScene, statIcon } from './art';
import { POLICIES, POLICY_BY_ID, VOICE_LINES } from './content';
import { electionNight } from './election';
import {
  directionText, GROUP_NAMES, MINISTER_NAMES, MINISTER_OF, monthText, SHORT_NAMES, signed, SOURCE_NAMES, STAT_NAMES, TIER_NAMES, TONE_NAMES,
} from './labels';

const round = (n: number) => Math.round(n);
const sourceName = (id: string) => SOURCE_NAMES[id] ?? POLICY_BY_ID.get(id)?.title ?? id;

/** 每月固定在最上面的國家現況。 */
export function statusBand(state: GameState, title: string, menu: HTMLElement): HTMLElement {
  const { trust, economy, stability } = state.stats;
  const mood = trust >= 55 ? '天氣晴朗，群眾揮旗' : trust >= 40 ? '天色多雲，群眾觀望' : '下著雨，群眾舉牌抗議';
  const scene = `首都全景：${mood}，${economy >= 50 ? '市區燈火通明' : '市區燈光稀疏'}${stability < 40 ? '，街上冒出濃煙' : ''}`;
  return h('header', { class: 'status' },
    h('div', { class: 'view' }, nationScene(state, scene), h('div', { class: 'status-top' }, h('h1', { tabindex: -1 }, title), menu)),
    h('dl', { class: 'stats' }, STATS.map((s) =>
      h('div', { class: state.stats[s] < (s === 'treasury' ? 0 : 35) ? 'low' : '' },
        h('dt', null, statIcon(s), STAT_NAMES[s]), h('dd', null, round(state.stats[s]), meter(state.stats[s]))))));
}

/** 一項數值的本月變化，點開可以看每個來源。 */
function changeRow(name: string, picture: Node, value: number, changes: Change[], bar: boolean): HTMLElement {
  const total = changes.reduce((sum, c) => sum + c.delta, 0);
  const shown = Math.round(total * 10) / 10;
  return h('details', { class: 'change' },
    h('summary', null,
      picture, h('span', { class: 'name' }, name),
      h('span', { class: 'value' }, round(value)),
      h('span', { class: `delta ${shown > 0 ? 'up' : shown < 0 ? 'down' : ''}` }, signed(total)),
      bar && meter(value)),
    changes.length > 0
      ? h('ul', null, changes.map((c) => h('li', null, h('span', null, sourceName(c.source)), h('span', null, signed(c.delta)))))
      : h('p', null, '本月沒有變化。'));
}

function meter(value: number): HTMLElement {
  const fill = h('span', { class: 'fill' });
  fill.style.width = `${Math.min(100, Math.max(0, value))}%`;
  return h('span', { class: 'meter', 'aria-hidden': 'true' }, fill);
}

export function reportView(state: GameState, report: MonthReport, next: { label: string; go: () => void }): HTMLElement {
  const picks = state.history.find((x) => x.month === report.month)?.picks ?? [];
  const changesOf = (kind: Change['kind'], key: GroupId | StatId) => report.changes.filter((c) => c.kind === kind && c.key === key);
  const debt = state.debtMonths ?? 0;
  return h('main', null,
    !state.outcome && debt > 0 && h('p', { class: 'warning', role: 'alert' },
      `國庫已經連續 ${debt} 個月低於 ${CONFIG.bankruptcy.limit}，滿 ${CONFIG.bankruptcy.months} 個月國家就會破產。`),
    report.election && electionNight(state, report.election),
    h('section', { class: 'sheet' },
      h('h2', null, '人民怎麼說'),
      h('ul', { class: 'voices' }, monthVoices(state, report, POLICIES, VOICE_LINES).map((v) =>
        h('li', { class: `tone-${v.tone}` },
          groupPortrait(v.group, v.support),
          h('div', null, h('p', null, `「${v.text}」`),
            h('span', null, `${GROUP_NAMES[v.group]}，支持度 ${round(v.support)}，${TONE_NAMES[v.tone]}`)))))),
    h('section', { class: 'sheet' },
      h('h2', null, '你批准的政策'),
      h('ul', { class: 'results' }, picks.map((id) => {
        const vote = report.votes.find((v) => v.policyId === id);
        const passed = vote?.passed ?? true;
        const policy = POLICY_BY_ID.get(id);
        const wait = passed && policy && policy.implementationMonths > 0 ? `，${policy.implementationMonths} 個月後生效` : '';
        return h('li', null, policy && policyScene(policy), h('span', null, sourceName(id)),
          h('span', { class: passed ? 'ok' : 'no' }, vote
            ? `${passed ? '通過' : '否決'}，${Math.floor(vote.votes)} 票（門檻 ${vote.threshold}）${wait}` : '已執行'));
      }))),
    h('section', { class: 'sheet' },
      h('h2', null, '各群體支持度'), h('p', { class: 'hint' }, '點一下看變化來自哪裡。'),
      GROUPS.map((g) => changeRow(GROUP_NAMES[g], groupPortrait(g, state.groups[g].support), state.groups[g].support, changesOf('support', g), true))),
    h('section', { class: 'sheet' },
      h('h2', null, '國家數值'),
      STATS.map((s) => changeRow(STAT_NAMES[s], statIcon(s), state.stats[s], changesOf('stat', s), false))),
    h('div', { class: 'bar' }, h('button', { type: 'button', class: 'primary', onclick: next.go }, next.label)));
}

/** 喜歡或反對這張卡的群體，用臉表示；報讀軟體讀文字。 */
function faces(groups: GroupId[], like: boolean): HTMLElement | false {
  return groups.length > 0 && h('span', { class: `faces ${like ? 'up' : 'down'}` },
    h('span', { class: 'mark' }, like ? '喜歡' : '反對'),
    groups.map((g) => h('span', { class: 'face' }, groupPortrait(g, like ? 100 : 0), h('small', null, SHORT_NAMES[g]))));
}

function policyCard(state: GameState, policy: Policy, chosen: boolean, toggle: (id: string) => boolean): HTMLElement {
  const treasury = policy.effects.treasury ?? 0;
  const likes = GROUPS.filter((g) => policyReaction(policy, g, state.groups[g]) > 0);
  const dislikes = GROUPS.filter((g) => policyReaction(policy, g, state.groups[g]) < 0);
  const minister = MINISTER_OF[policy.category] ?? 'justice';
  const votes = policy.tier === 'measure' ? null : { n: Math.floor(countVotes(policy, state.parties)), need: CONFIG.threshold[policy.tier] };
  const card = h('button', {
    type: 'button', class: `card t-${policy.tier}`, 'aria-pressed': String(chosen), 'data-id': policy.id,
    onclick: () => card.setAttribute('aria-pressed', String(toggle(policy.id))),
  },
    h('span', { class: 'picture' }, policyScene(policy), h('span', { class: 'stamp', 'aria-hidden': 'true' }, '准')),
    h('span', { class: 'by' }, ministerPortrait(minister), `${MINISTER_NAMES[minister]}提案`),
    h('span', { class: 'title' }, policy.title),
    h('span', { class: 'desc' }, policy.description),
    h('span', { class: 'facts' },
      h('span', null, treasury === 0 ? '不影響國庫' : `國庫 ${signed(treasury)}${policy.implementationMonths > 0 ? `（${policy.implementationMonths} 個月後）` : ''}`),
      h('span', null, directionText(policy.lean)),
      votes && h('span', { class: votes.n >= votes.need ? 'ok' : 'no' }, `預估 ${votes.n} 票，需要 ${votes.need}`)),
    h('span', { class: 'crowd' }, faces(likes, true), faces(dislikes, false)));
  return card;
}

/** picked 是已批准的政策 id，會就地更新；畫面重畫時傳回同一份就不會丟失選擇。 */
export function chooseView(state: GameState, campaign: HTMLElement | null, picked: Set<string>, submit: (picks: Policy[]) => void): HTMLElement {
  const proposals = state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []);
  const count = h('p', { role: 'status' });
  const send = h('button', {
    type: 'button', class: 'primary',
    onclick: () => submit(proposals.filter((p) => picked.has(p.id))),
  }, '送出');
  const draw = () => {
    const missing = CONFIG.picksPerMonth - picked.size;
    const cost = proposals.filter((p) => picked.has(p.id) && p.implementationMonths === 0)
      .reduce((sum, p) => sum + (p.effects.treasury ?? 0), 0);
    count.textContent = `已批准 ${picked.size} / ${CONFIG.picksPerMonth}，本月國庫 ${signed(cost)}`;
    send.toggleAttribute('disabled', missing > 0);
    send.textContent = missing > 0 ? `還差 ${missing} 項` : '送出本月政策';
  };
  const main = h('main', { class: 'choose' }, campaign);
  const markFull = () => main.classList.toggle('full', picked.size === CONFIG.picksPerMonth);
  const toggle = (id: string) => {
    if (picked.has(id)) picked.delete(id);
    else if (picked.size < CONFIG.picksPerMonth) picked.add(id);
    else {
      count.textContent = '已經選滿五項，先取消一項再換。';
      return false;
    }
    markFull();
    draw();
    return picked.has(id);
  };
  const notes: Record<Tier, string> = {
    measure: campaign ? '競選期間只能推行政措施。' : '不需表決，當月生效。', law: `需要國會 ${CONFIG.threshold.law} 票，通過後幾個月才生效。`,
    reform: `需要國會 ${CONFIG.threshold.reform} 票，被否決仍占一個名額。`,
  };
  for (const tier of ['measure', 'law', 'reform'] as const) {
    const cards = proposals.filter((p) => p.tier === tier);
    if (cards.length === 0) continue;
    main.append(h('section', null, h('h2', null, TIER_NAMES[tier]), h('p', { class: 'hint' }, notes[tier]),
      h('div', { class: 'cards' }, cards.map((p) => policyCard(state, p, picked.has(p.id), toggle)))));
  }
  main.append(h('div', { class: 'bar' }, count, send));
  markFull();
  draw();
  return main;
}

export function endView(state: GameState, restart: () => void): HTMLElement {
  const months = state.month - 1;
  const passed = state.passedLaws.map((id) => POLICY_BY_ID.get(id)?.title).filter(Boolean).join('、');
  const [title, story] = {
    complete: ['執政圓滿', '你完成了兩屆任期'], defeat: ['敗選下台', '選民選擇了別人'], bankrupt: ['國家破產', '國庫付不出薪水，政府停擺'],
  }[state.outcome ?? 'complete'];
  return h('main', null, h('section', { class: 'sheet' },
    h('h2', null, title),
    h('p', null, `${story}，總共執政 ${months} 個月。最後的政府信任是 ${round(state.stats.trust)}。`),
    h('p', null, passed ? `留下的法案：${passed}。` : '沒有任何法案通過。'),
    state.cheated && h('p', { class: 'hint' }, '這一局用過作弊。'),
    h('ul', { class: 'cabinet' }, GROUPS.map((g) => h('li', null, groupPortrait(g, state.groups[g].support),
      h('span', null, `${GROUP_NAMES[g]} ${round(state.groups[g].support)}`)))),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: restart }, '回到開局設定'))));
}

export const monthTitle = (state: GameState, phase: 'report' | 'choose') =>
  phase === 'report' ? `${monthText(state.month - 1)}月報` : `${monthText(state.month)}${isCampaign(state) ? '競選' : '提案'}`;
