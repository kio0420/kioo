import { h } from '../../../src/ui/dom';
import {
  armsAct, armsBlock, BRANCHES, deterrence, GUARD_CAPITAL, OFFICE_ACTIONS, officeAct, officeBlock, officeMoves, PROJECTS, RESIZE, resizeOffice, setModern, totalForce,
} from '../engine';
import type { ArmsAction, ArmsFlag, GameState, OfficeFlag } from '../engine';
import { isBlind } from './blind';
import { POLICY_BY_ID } from './content';
import { meter } from './desk';
import { ARMS_FLAG_NAMES, BRANCH_NAMES, GUARD_NAMES, OFFICE_ACTION_TEXT, OFFICE_FLAG_NAMES, PROJECT_NAMES } from './dlc-text';
import { POWER_NAMES } from './labels';

const num = (n: number) => (isBlind() ? '' : ` ${Math.round(n)}`);
const level = (n: number) => (n >= 70 ? '很高' : n >= 50 ? '中等' : n >= 30 ? '偏低' : '很低');
const tone = (n: number, bad = 35, warn = 50) => (n < bad ? 'bad' : n < warn ? 'warn' : 'good');
const line = (name: string, value: string, cls = '') => h('div', { class: 'now-line' }, h('strong', null, name), h('span', { class: cls }, value));

/** 軍備擴張：預算、兵種、整備、軍購專案、軍方忠誠與政變防範。放在外交分頁。 */
export function armsPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const a = state.ext!.arms!;
  const force = totalForce(a);
  const flags = (Object.keys(a.flags) as ArmsFlag[]).map((f) => ARMS_FLAG_NAMES[f]);
  const draft = a.flags.volunteer ? '募兵制' : a.flags.selective ? '選擇性徵兵' : '徵兵制';
  const button = (action: ArmsAction, label: string, note: string) => {
    const block = armsBlock(state, action);
    return h('button', { type: 'button', class: 'chip', id: `arms-${action}`, disabled: block !== null, onclick: () => update(armsAct(state, action)) },
      label, h('small', null, block === 'done' ? '這個月調過了' : block === 'limit' ? '已到上下限' : block === 'capital' ? '政治資本不足' : note));
  };
  const active = a.projects.filter((p) => !p.done);
  return h('section', { class: 'sheet dlc-panel', id: 'arms-panel' }, h('h2', null, '軍備擴張'),
    h('ul', { class: 'media' },
      h('li', null, line('總戰力', `${level(force)}${num(force)}`), meter(force, tone(force)),
        h('p', { class: 'hint' }, `鄰國戰力${level(a.rival)}${num(a.rival)}。你加多少，它也跟著加。`)),
      h('li', null, line('嚇阻', `${level(deterrence(a))}${num(deterrence(a))}`), meter(deterrence(a), tone(deterrence(a), 30, 50)),
        h('p', { class: 'hint' }, '嚇阻高，敵視的強權比較不會製造軍事威脅，威脅來了也比較快化解。卡在中間最危險。')),
      h('li', null, line('整備度', `${level(a.readiness)}${num(a.readiness)}`), meter(a.readiness, tone(a.readiness)),
        h('p', { class: 'hint' }, '只買不練，帳面戰力很高，實戰打很大的折。')),
      h('li', null, line('軍方忠誠', `${level(a.loyalty)}${num(a.loyalty)}`, a.loyalty < 40 ? 'no' : ''), meter(a.loyalty, tone(a.loyalty, 40, 55)),
        h('p', { class: 'hint' }, `政變防範：${GUARD_NAMES[a.guard]}。防範越嚴越不會政變，但戰力打折。`)),
      h('li', null, line('軍工複合體', `${level(a.industry)}${num(a.industry)}`), h('p', { class: 'hint' }, '越大，砍軍費時企業主與勞工越不滿。')),
      h('li', null, line('兵役', draft), flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`))),

    h('h3', null, '兵種'),
    h('ul', { class: 'media' }, BRANCHES.map((b) => h('li', null, line(BRANCH_NAMES[b], `${level(a.branches[b])}${num(a.branches[b])}`), meter(a.branches[b], tone(a.branches[b]))))),

    h('h3', null, `國防預算第 ${a.budget} 級`),
    h('p', { class: 'hint' }, `每級每月花一點國庫，3 級和現在差不多。預算的 ${a.modern}% 拿去買新裝備，其餘拿去訓練與維修。`),
    h('div', { class: 'seg' }, button('budget-up', '加國防預算', '每月調一次'), button('budget-down', '減國防預算', '每月調一次'),
      ...[[30, '整備優先'], [50, '各半'], [70, '現代化優先']].map(([n, name]) => h('button', {
        type: 'button', class: 'chip', id: `arms-modern-${n}`, 'aria-pressed': String(a.modern === n), onclick: () => update(setModern(state, n as number)),
      }, name, h('small', null, `新裝備 ${n}%`)))),
    h('div', { class: 'seg' }, button('guard-up', '加強政變防範', `資本 −${GUARD_CAPITAL.up}`), button('guard-down', '放寬政變防範', `資本 −${GUARD_CAPITAL.down}`)),

    h('h3', null, '軍購專案'),
    active.length === 0 ? h('p', { class: 'hint' }, '沒有進行中的專案。軍購卡會出現在提案裡。')
      : h('ul', { class: 'media' }, active.map((p) => h('li', null, line(PROJECT_NAMES[p.id], `第 ${p.due} 個月完成${p.delays ? `，延宕 ${p.delays} 次` : ''}`, p.delays ? 'no' : ''),
        h('p', { class: 'hint' }, `${PROJECTS[p.id].domestic ? '國造' : `向${POWER_NAMES[p.supplier!]}外購`}，每月國庫 −${PROJECTS[p.id].monthly}。`)))));
}

/** 總統／總理府秘書室：規模、繞道、怨氣、揣摩、曝險、幕僚與每月行動。放在內閣分頁。 */
export function officePanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const o = state.ext!.office!;
  const moves = officeMoves(o);
  const left = Math.max(0, moves - o.used.length);
  const flags = (Object.keys(o.flags) as OfficeFlag[]).map((f) => OFFICE_FLAG_NAMES[f]);
  const bills = state.proposals.map((id) => POLICY_BY_ID.get(id)).filter((p) => p && p.tier !== 'measure');
  const action = (id: (typeof OFFICE_ACTIONS)[number], target?: string, label?: string) => {
    const block = officeBlock(state, id, target);
    return h('button', { type: 'button', class: 'chip', id: `office-${id}${target ? `-${target}` : ''}`, disabled: block !== null, onclick: () => update(officeAct(state, id, target)) },
      label ?? OFFICE_ACTION_TEXT[id].name, h('small', null, block === 'used' ? '這個月用過了' : block === 'moves' ? '行動用完了' : block === 'target' ? '現在用不到' : '用掉一次行動'));
  };
  return h('section', { class: 'sheet dlc-panel', id: 'office-panel' }, h('h2', null, '總統／總理府秘書室'),
    h('p', { class: 'hint' }, `規模第 ${o.size} 級（上限 ${o.cap}），本月還有 ${left} 次行動。繞過內閣和國會很有效率，但怨氣、醜聞與幕僚的野心都會累積；醜聞走到底，國會可能彈劾你。`),
    h('ul', { class: 'media' },
      h('li', null, line('繞道程度', `${level(o.bypass)}${num(o.bypass)}`, o.bypass > 50 ? 'no' : ''), meter(o.bypass, o.bypass > 50 ? 'bad' : o.bypass > 30 ? 'warn' : 'good')),
      h('li', null, line('官僚怨氣', `${level(o.resentment)}${num(o.resentment)}`, o.resentment > 70 ? 'no' : ''), meter(o.resentment, o.resentment > 70 ? 'bad' : o.resentment > 45 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '怨氣讓部長的效果打折，太高時部會會洩密。')),
      h('li', null, line('揣摩度', `${level(o.flattery)}${num(o.flattery)}`), meter(o.flattery, o.flattery > 70 ? 'bad' : o.flattery > 45 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '官僚主動迎合，法案比較好過；太高時會有人改寫公文。')),
      h('li', null, line('醜聞曝險', `${level(o.exposure)}${num(o.exposure)}`, o.exposure > 60 ? 'no' : ''), meter(o.exposure, o.exposure > 60 ? 'bad' : o.exposure > 35 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '自由越高、國會越強，越容易被揭露。')),
      flags.length > 0 && h('li', null, line('施行中', flags.join('、')))),

    h('h3', null, '核心幕僚'),
    h('ul', { class: 'media' }, o.aides.map((aide) => h('li', null,
      line(`${{ chief: '幕僚長', secretary: '秘書長', adviser: '國安顧問' }[aide.role]}${aide.name}`, isBlind() ? '' : `忠誠 ${aide.loyalty}、野心 ${aide.ambition}`, aide.ambition > aide.loyalty ? 'no' : '')))),

    h('h3', null, '本月行動'),
    h('ul', { class: 'media' }, OFFICE_ACTIONS.filter((id) => id !== 'direct').map((id) => h('li', null, h('p', { class: 'hint' }, OFFICE_ACTION_TEXT[id].note), action(id)))),
    h('h3', null, OFFICE_ACTION_TEXT.direct.name),
    h('p', { class: 'hint' }, OFFICE_ACTION_TEXT.direct.note),
    bills.length === 0 ? h('p', { class: 'hint' }, '這個月沒有可以直達的法案。') : h('div', { class: 'seg' }, bills.map((p) => action('direct', p!.id, p!.title))),
    h('div', { class: 'seg' },
      h('button', { type: 'button', class: 'chip', id: 'office-grow', disabled: o.size >= o.cap || state.politics!.capital < RESIZE.capital, onclick: () => update(resizeOffice(state, 1)) }, '擴編秘書室', h('small', null, `資本 −${RESIZE.capital}，每級每月國庫 −0.5`)),
      h('button', { type: 'button', class: 'chip', id: 'office-shrink', disabled: o.size <= 1 || state.politics!.capital < RESIZE.capital, onclick: () => update(resizeOffice(state, -1)) }, '縮編秘書室', h('small', null, `資本 −${RESIZE.capital}`))));
}
