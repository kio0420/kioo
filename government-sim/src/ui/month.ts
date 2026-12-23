import { h } from '../../../src/ui/dom';
import { CONFIG, countVotes, GROUPS, monthVoices, policyReaction, STATS } from '../engine';
import type { Change, GameState, GroupId, MonthReport, Policy, StatId, Tier } from '../engine';
import { POLICIES, POLICY_BY_ID, VOICE_LINES } from './content';
import {
  directionText, GROUP_NAMES, monthText, signed, SOURCE_NAMES, STAT_NAMES, TIER_NAMES, TONE_NAMES,
} from './labels';

const round = (n: number) => Math.round(n);
const sourceName = (id: string) => SOURCE_NAMES[id] ?? POLICY_BY_ID.get(id)?.title ?? id;

/** 每月固定在最上面的國家現況。 */
export function statusBand(state: GameState, title: string, menu: HTMLElement): HTMLElement {
  return h('header', { class: 'status' },
    h('div', { class: 'status-top' }, h('h1', { tabindex: -1 }, title), menu),
    h('dl', { class: 'stats' }, STATS.map((s) =>
      h('div', { class: s === 'treasury' && state.stats[s] < 0 ? 'low' : '' }, h('dt', null, STAT_NAMES[s]), h('dd', null, round(state.stats[s]))))));
}

/** 一項數值的本月變化，點開可以看每個來源。 */
function changeRow(name: string, value: number, changes: Change[], bar: boolean): HTMLElement {
  const total = changes.reduce((sum, c) => sum + c.delta, 0);
  const shown = Math.round(total * 10) / 10;
  return h('details', { class: 'change' },
    h('summary', null,
      h('span', { class: 'name' }, name),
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
  return h('main', null,
    h('section', { class: 'sheet' },
      h('h2', null, '人民怎麼說'),
      h('ul', { class: 'voices' }, monthVoices(state, report, POLICIES, VOICE_LINES).map((v) =>
        h('li', { class: `tone-${v.tone}` },
          h('p', null, `「${v.text}」`),
          h('span', null, `${GROUP_NAMES[v.group]}，支持度 ${round(v.support)}，${TONE_NAMES[v.tone]}`))))),
    h('section', { class: 'sheet' },
      h('h2', null, '你批准的政策'),
      h('ul', { class: 'results' }, picks.map((id) => {
        const vote = report.votes.find((v) => v.policyId === id);
        const passed = vote?.passed ?? true;
        const policy = POLICY_BY_ID.get(id);
        const wait = passed && policy && policy.implementationMonths > 0 ? `，${policy.implementationMonths} 個月後生效` : '';
        return h('li', null, h('span', null, sourceName(id)),
          h('span', { class: passed ? 'ok' : 'no' }, vote
            ? `${passed ? '通過' : '否決'}，${Math.floor(vote.votes)} 票（門檻 ${vote.threshold}）${wait}` : '已執行'));
      }))),
    h('section', { class: 'sheet' },
      h('h2', null, '各群體支持度'), h('p', { class: 'hint' }, '點一下看變化來自哪裡。'),
      GROUPS.map((g) => changeRow(GROUP_NAMES[g], state.groups[g].support, changesOf('support', g), true))),
    h('section', { class: 'sheet' },
      h('h2', null, '國家數值'),
      STATS.map((s) => changeRow(STAT_NAMES[s], state.stats[s], changesOf('stat', s), false))),
    h('div', { class: 'bar' }, h('button', { type: 'button', class: 'primary', onclick: next.go }, next.label)));
}

function policyCard(state: GameState, policy: Policy, toggle: (id: string) => boolean): HTMLElement {
  const treasury = policy.effects.treasury ?? 0;
  const likes = GROUPS.filter((g) => policyReaction(policy, g, state.groups[g]) > 0);
  const dislikes = GROUPS.filter((g) => policyReaction(policy, g, state.groups[g]) < 0);
  const names = (list: GroupId[]) => list.map((g) => GROUP_NAMES[g]).join('、');
  const votes = policy.tier === 'measure' ? null : { n: Math.floor(countVotes(policy, state.parties)), need: CONFIG.threshold[policy.tier] };
  const card = h('button', {
    type: 'button', class: `card t-${policy.tier}`, 'aria-pressed': 'false', 'data-id': policy.id,
    onclick: () => card.setAttribute('aria-pressed', String(toggle(policy.id))),
  },
    h('span', { class: 'title' }, policy.title),
    h('span', { class: 'desc' }, policy.description),
    h('span', { class: 'facts' },
      h('span', null, treasury === 0 ? '不影響國庫' : `國庫 ${signed(treasury)}${policy.implementationMonths > 0 ? `（${policy.implementationMonths} 個月後）` : ''}`),
      h('span', null, directionText(policy.lean)),
      votes && h('span', { class: votes.n >= votes.need ? 'ok' : 'no' }, `預估 ${votes.n} 票，需要 ${votes.need}`)),
    likes.length > 0 && h('span', { class: 'who up' }, `▲ ${names(likes)}`),
    dislikes.length > 0 && h('span', { class: 'who down' }, `▼ ${names(dislikes)}`),
    h('span', { class: 'stamp', 'aria-hidden': 'true' }, '准'));
  return card;
}

export function chooseView(state: GameState, submit: (picks: Policy[]) => void): HTMLElement {
  const picked = new Set<string>();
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
  const main = h('main', { class: 'choose' });
  const toggle = (id: string) => {
    if (picked.has(id)) picked.delete(id);
    else if (picked.size < CONFIG.picksPerMonth) picked.add(id);
    else {
      count.textContent = '已經選滿五項，先取消一項再換。';
      return false;
    }
    main.classList.toggle('full', picked.size === CONFIG.picksPerMonth);
    draw();
    return picked.has(id);
  };
  const notes: Record<Tier, string> = {
    measure: '不需表決，當月生效。', law: `需要國會 ${CONFIG.threshold.law} 票，通過後幾個月才生效。`,
    reform: `需要國會 ${CONFIG.threshold.reform} 票，被否決仍占一個名額。`,
  };
  for (const tier of ['measure', 'law', 'reform'] as const) {
    const cards = proposals.filter((p) => p.tier === tier);
    if (cards.length === 0) continue;
    main.append(h('section', null, h('h2', null, TIER_NAMES[tier]), h('p', { class: 'hint' }, notes[tier]),
      h('div', { class: 'cards' }, cards.map((p) => policyCard(state, p, toggle)))));
  }
  main.append(h('div', { class: 'bar' }, count, send));
  draw();
  return main;
}

export function endView(state: GameState, restart: () => void): HTMLElement {
  return h('main', null, h('section', { class: 'sheet' },
    h('h2', null, '第一屆任期結束'),
    h('p', null, `你執政滿 ${CONFIG.termMonths} 個月，最後的政府信任是 ${round(state.stats.trust)}。選舉與結局還在製作中，這一局先到這裡。`),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: restart }, '回到開局設定'))));
}

export const monthTitle = (state: GameState, phase: 'report' | 'choose') =>
  phase === 'report' ? `${monthText(state.month - 1)}月報` : `${monthText(state.month)}提案`;
