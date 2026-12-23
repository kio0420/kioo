import { h } from '../../../src/ui/dom';
import { CONFIG, DIPLOMACY, diplomacyBlock, negotiate, POWERS, RIVAL_OF } from '../engine';
import type { DiplomacyId, GameState, PowerId } from '../engine';
import { isBlind } from './blind';
import { meter } from './desk';
import { POWER_NAMES } from './labels';

const NOTES: Record<PowerId, string> = { north: '欣賞秩序，討厭自由派的說教。', ocean: '看重自由與制衡，每年發表人權報告。', east: '只在乎市場開不開放。' };
const word = (n: number) => (n >= CONFIG.world.allyAt ? '盟友' : n >= CONFIG.world.dealAt ? '友好' : n >= 45 ? '普通' : n >= CONFIG.world.hostileAt ? '冷淡' : '敵視');
const ACTIONS: { id: DiplomacyId; name: string }[] = [
  { id: 'visit', name: '出訪' }, { id: 'deal', name: '簽貿易協定' }, { id: 'endDeal', name: '退出協定' }, { id: 'tariff', name: '加徵關稅' }, { id: 'endTariff', name: '取消關稅' },
];

/** 外交面板：與三大強權的關係、貿易協定與關稅。 */
export function worldPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const { powers, met } = state.politics!.world;
  return h('section', { class: 'sheet' }, h('h2', null, '外交'),
    h('p', { class: 'finding' }, met ? '這個月的外交行程已經用掉。' : '每個月可以安排一項外交行程。'),
    h('ul', { class: 'media' }, POWERS.map((id) => {
      const { relation, deal, tariff } = powers[id];
      const status = [deal && '貿易協定生效中', tariff && '正在加徵關稅'].filter(Boolean).join('，');
      return h('li', null, h('div', { class: 'now-line' }, h('strong', null, POWER_NAMES[id]), h('span', { class: relation < CONFIG.world.hostileAt ? 'no' : relation >= CONFIG.world.dealAt ? 'ok' : '' }, `${word(relation)}${isBlind() ? '' : ` ${Math.round(relation)}`}`)),
        meter(relation, relation < CONFIG.world.hostileAt ? 'bad' : relation < 45 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `${NOTES[id]}和它走近，${POWER_NAMES[RIVAL_OF[id]]}會不高興。`), status && h('p', { class: deal ? 'ok' : 'no' }, status),
        h('div', { class: 'seg' }, ACTIONS.map(({ id: action, name }) => {
          const block = diplomacyBlock(state, id, action);
          if (block === 'unavailable') return null;
          const { capital } = DIPLOMACY[action];
          return h('button', { type: 'button', class: 'chip', id: `power-${id}-${action}`, disabled: block !== null, onclick: () => update(negotiate(state, id, action)) },
            name, h('small', null, block === 'relation' ? '要先友好' : capital ? `資本 −${capital}` : '不花資本'));
        })));
    })),
    h('p', { class: 'hint' }, '協定帶動經濟與國庫，但農村受衝擊。關稅保護勞工，但物價上漲，對方可能報復。盟友會在危機時幫忙；敵視的國家可能製造軍事威脅，也可能介入選舉。'));
}
