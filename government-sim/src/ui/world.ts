import { h } from '../../../src/ui/dom';
import { canTarget, chooseTarget, CONFIG, DIPLOMACY, diplomacyBlock, envoyBlock, NEIGHBORS, negotiate, opOdds, POWERS, REPLACE_ENVOY, replaceEnvoy, RIVAL_OF, sendEnvoy, TIES } from '../engine';
import type { DiplomacyFlag, DiplomacyId, GameState, PowerId } from '../engine';
import { armsPanel, rebelsPanel, warPanel } from './dlc-panels';
import { FLAG_NAMES, FOCUS_NAMES, FOREIGN_REGIME_NAMES, NEIGHBOR_NAMES, OP_NAMES, PACT_NAMES } from './dlc-text';
import { isBlind } from './blind';
import { meter } from './desk';
import { POWER_NAMES } from './labels';

const NOTES: Record<PowerId, string> = { north: '欣賞秩序，討厭自由派的說教。', ocean: '看重自由與制衡，每年發表人權報告。', east: '只在乎市場開不開放。' };
const word = (n: number) => (n >= CONFIG.world.allyAt ? '盟友' : n >= CONFIG.world.dealAt ? '友好' : n >= 45 ? '普通' : n >= CONFIG.world.hostileAt ? '冷淡' : '敵視');
const ACTIONS: { id: DiplomacyId; name: string }[] = [
  { id: 'visit', name: '出訪' }, { id: 'deal', name: '簽貿易協定' }, { id: 'endDeal', name: '退出協定' }, { id: 'tariff', name: '加徵關稅' }, { id: 'endTariff', name: '取消關稅' },
];

/** 外交面板：與三大強權的關係、貿易協定與關稅。開了外交強化、軍備、戰爭或內戰時，下面多幾張 DLC 面板。 */
export function worldPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const base = basePanel(state, update);
  const extra = [state.ext?.diplomacy && diplomacyPanel(state, update), state.ext?.arms && armsPanel(state, update), state.ext?.war && warPanel(state, update), state.ext?.rebels && rebelsPanel(state, update)].filter((x): x is HTMLElement => Boolean(x));
  return extra.length > 0 ? h('div', null, base, extra) : base;
}

const num = (n: number) => (isBlind() ? '' : ` ${Math.round(n)}`);
const level = (n: number) => (n >= 70 ? '很高' : n >= 50 ? '中等' : n >= 30 ? '偏低' : '很低');

/** 外交強化 DLC：聲望、邦交、盟約、外交部長、強權政局，以及干涉鄰國。 */
function diplomacyPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const d = state.ext!.diplomacy!;
  const capital = state.politics!.capital;
  const flags = (Object.keys(d.flags) as DiplomacyFlag[]).map((f) => FLAG_NAMES[f]);
  const rookie = state.month < d.minister.settledFrom;
  const envoyDone = envoyBlock(state) !== null;
  return h('section', { class: 'sheet dlc-panel', id: 'diplomacy-panel' }, h('h2', null, '外交強化'),
    h('ul', { class: 'media' },
      h('li', null, h('div', { class: 'now-line' }, h('strong', null, '國際聲望'), h('span', null, `${level(d.prestige)}${num(d.prestige)}`)), meter(d.prestige, d.prestige < 35 ? 'bad' : d.prestige < 50 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '聲望高，危機時比較容易拿到援助，國際組織也比較願意授權；聲望低，邦交國比較容易被挖走。')),
      h('li', null, h('div', { class: 'now-line' }, h('strong', null, '邦交國'), h('span', { class: d.bleed > 0.05 ? 'no' : '' }, `${d.embassies} 國`)),
        h('p', { class: 'hint' }, d.bleed > 0.05 ? '剛有國家斷交，同陣營的小國正在觀望。' : d.lockedUntil >= state.month ? `援助鎖住邦交到第 ${d.lockedUntil} 個月。` : '一國斷交後，其他邦交國會更容易跟著走。')),
      h('li', null, h('div', { class: 'now-line' }, h('strong', null, '盟約'), h('span', null, d.pact ? `${PACT_NAMES[d.pact.level]}（${POWER_NAMES[d.pact.power]}）` : PACT_NAMES[0])),
        h('p', { class: 'hint' }, '盟約越緊，盟友打仗時你越可能被拖下水；越鬆，你出事時越可能被拋棄。')),
      flags.length > 0 && h('li', null, h('div', { class: 'now-line' }, h('strong', null, '施行中的外交原則'), h('span', null, flags.join('、')))),
      d.sanctions.length > 0 && h('li', null, h('div', { class: 'now-line' }, h('strong', null, '制裁我國'), h('span', { class: 'no' }, d.sanctions.map((p) => POWER_NAMES[p]).join('、')))),
      d.embargo >= state.month && h('li', null, h('div', { class: 'now-line' }, h('strong', null, '資源斷供'), h('span', { class: 'no' }, `到第 ${d.embargo} 個月`)))),

    h('h3', null, `外交部長${d.minister.name}`),
    h('p', { class: 'hint' }, `${isBlind() ? '' : `能力 ${d.minister.ability}、清廉 ${d.minister.integrity}。`}${rookie ? '剛上任，還在摸索。' : ''}每月可以另外出訪一次，效果看能力；清廉度低時，用錢買邦交容易爆出醜聞。`),
    h('div', { class: 'seg' }, POWERS.map((id) => h('button', { type: 'button', class: 'chip', id: `envoy-${id}`, disabled: envoyDone, onclick: () => update(sendEnvoy(state, id)) }, `出訪${POWER_NAMES[id]}`, h('small', null, envoyDone ? '這個月已經出訪' : '不花資本'))),
      h('button', { type: 'button', class: 'chip', id: 'envoy-replace', disabled: capital < REPLACE_ENVOY.capital, onclick: () => update(replaceEnvoy(state)) }, '撤換外交部長', h('small', null, `資本 −${REPLACE_ENVOY.capital}`))),

    h('h3', null, '強權的政局'),
    h('ul', { class: 'media' }, POWERS.map((id) => {
      const leader = d.leaders[id];
      return h('li', null, h('div', { class: 'now-line' }, h('strong', null, `${POWER_NAMES[id]}：${leader.name}`), h('span', null, `看重${FOCUS_NAMES[leader.focus]}`)),
        h('p', { class: 'hint' }, `任期到第 ${leader.until} 個月左右。`));
    })),
    h('p', { class: 'hint' }, `強權之間：${TIES.map((key) => { const [a, b] = key.split('-') as PowerId[]; const t = d.ties[key]; return `${POWER_NAMES[a]}與${POWER_NAMES[b]}${t >= 65 ? '走近' : t <= 35 ? '對立' : '普通'}${num(t)}`; }).join('，')}。兩強和解時，原本依附一方的小國可能被拿來交易。`),

    h('h3', null, '鄰國與干涉'),
    h('p', { class: 'hint' }, '干涉卡（資助政黨、心理戰、政變、出兵）都作用在選定的鄰國。隱蔽行動約四成成功、會累積曝光；公開行動成功率較高，但聲望大跌。成功扶植的政權會累積仇恨。'),
    h('ul', { class: 'media' }, NEIGHBORS.map((id) => {
      const n = d.neighbors[id];
      const chosen = d.target === id;
      const status = [n.puppet && '我國扶植的政府', n.occupied > 0 && `佔領第 ${n.occupied} 個月，叛亂${level(n.insurgency)}`, n.puppet && n.hatred > 30 && `仇恨${level(n.hatred)}`].filter(Boolean).join('，');
      const ops = d.ops.filter((o) => o.target === id);
      return h('li', { class: chosen ? 'chosen' : '' },
        h('div', { class: 'now-line' }, h('strong', null, NEIGHBOR_NAMES[id]), h('span', null, `${FOREIGN_REGIME_NAMES[n.regime]}${n.patron ? `，依附${POWER_NAMES[n.patron]}` : ''}`)),
        meter(n.relation, n.relation < 30 ? 'bad' : n.relation < 50 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `關係${level(n.relation)}${num(n.relation)}，親我反對派${level(n.opposition)}${num(n.opposition)}，軍隊畏懼${level(n.fear)}${num(n.fear)}，穩定${level(n.stability)}${num(n.stability)}。`),
        status && h('p', { class: 'no' }, status),
        ops.map((o) => h('p', { class: 'ok' }, `${OP_NAMES[o.op]}將在第 ${o.due} 個月發動${isBlind() ? '' : `，成功率約 ${Math.round(opOdds(state, o.op, o.target, o.bonus) * 100)}%`}`)),
        chosen ? h('p', { class: 'ok' }, '目前的干涉對象') : h('button', { type: 'button', class: 'chip', id: `target-${id}`, disabled: !canTarget(d, id), onclick: () => update(chooseTarget(state, id)) }, '設為干涉對象'));
    })),
    h('div', { class: 'now-line' }, h('strong', null, '曝光風險'), h('span', { class: d.exposure >= 60 ? 'no' : '' }, `${level(d.exposure)}${num(d.exposure)}`)), meter(d.exposure, d.exposure >= 60 ? 'bad' : d.exposure >= 35 ? 'warn' : 'good'),
    h('p', { class: 'hint' }, '每次隱蔽行動都會累積曝光，每月慢慢消退。太高時，外交部長得在國際組織上回應，事情也可能見報。'));
}

function basePanel(state: GameState, update: (next: GameState) => void): HTMLElement {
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
