import { h } from '../../../src/ui/dom';
import { CONFIG, MEDIA, PRESS_ACTION_IDS, PRESS_ACTIONS, pressBlock, pressMood, runTrolls, trollBlock, workPress } from '../engine';
import type { GameState, MediaId, PressAction } from '../engine';
import { isBlind } from './blind';
import { meter } from './desk';
import { outcomeParts } from './events-text';

export const MEDIA_TEXT: Record<MediaId, { name: string; note: string }> = {
  public: { name: '公共電視', note: '看重自由與制衡。' }, tycoon: { name: '財團電視台', note: '老闆喜歡自由市場。' }, web: { name: '網路媒體', note: '風向跟著青年走。' },
};
const ACTION_TEXT: Record<PressAction, string> = { interview: '獨家專訪', adverts: '置入預算', pressure: '約談高層' };
const stance = (n: number) => (n >= 65 ? '友善' : n >= 45 ? '中立' : n >= 30 ? '批評' : '敵對');

/** 媒體與輿論：三個陣營的態度、經營手段與網軍。 */
export function pressPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const { press } = state.politics!;
  const mood = pressMood(state);
  const block = trollBlock(state);
  const risk = press.trollHeat >= 60 ? '很容易曝光' : press.trollHeat >= 25 ? '有人開始懷疑' : press.trollHeat > 0 ? '痕跡不多' : '沒有痕跡';
  return h('section', { class: 'sheet' }, h('h2', null, '媒體與網路'),
    h('p', { class: mood < -0.15 ? 'no' : 'finding' }, mood > 0.15 ? '輿論站在你這邊，每個月信任小幅上升。' : mood < -0.15 ? '輿論一面倒批評，每個月信任都在流失。' : '輿論大致持平。'),
    h('ul', { class: 'media' }, MEDIA.map((m) => {
      const n = press.camps[m];
      const done = press.worked.includes(m);
      return h('li', null, h('div', { class: 'now-line' }, h('strong', null, MEDIA_TEXT[m].name), h('span', { class: n < 45 ? 'no' : n >= 65 ? 'ok' : '' }, `${stance(n)}${isBlind() ? '' : ` ${Math.round(n)}`}`)),
        meter(n, n < 30 ? 'bad' : n < 45 ? 'warn' : 'good'), h('p', { class: 'hint' }, done ? '本月已經經營過。' : MEDIA_TEXT[m].note),
        !done && h('div', { class: 'seg' }, PRESS_ACTION_IDS.map((a) => h('button', { type: 'button', class: 'chip', id: `press-${m}-${a}`, disabled: pressBlock(state, m, a) !== null, onclick: () => update(workPress(state, m, a)) },
          ACTION_TEXT[a], h('small', null, outcomeParts(PRESS_ACTIONS[a].outcome, PRESS_ACTIONS[a].capital).map((x) => x.text.replace('政治資本', '資本').replace('公民自由', '自由').replace('權力制衡', '制衡')).join(' '))))));
    })),
    h('h3', null, '網軍'), h('p', { class: 'hint' }, `所有群體支持度 +${CONFIG.press.trollGain}，但社會更極化。目前${risk}。`),
    h('button', { type: 'button', class: 'plain', id: 'trolls', disabled: block !== null, onclick: () => update(runTrolls(state)) },
      block === 'done' ? '本月已經動員' : block === 'capital' ? '政治資本或國庫不足' : `動員網軍（資本 −${CONFIG.press.trollCapital}，國庫 −${CONFIG.press.trollCost}）`));
}
