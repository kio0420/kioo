import { h } from '../../../src/ui/dom';
import { averageSupport, CONFIG, friendlyMayors, monthsToMidterm, polls, REGION_ACTIONS, redrawBlock, redrawLines, redrawRisk, regionBlock, sharesByDistrict, workRegion } from '../engine';
import type { GameState, RegionAction } from '../engine';
import { isBlind } from './blind';
import { districtMap, legend } from './election';
import { outcomeParts } from './events-text';
import { signed } from './labels';

const ACTIONS: { id: RegionAction; name: string }[] = [{ id: 'build', name: '撥款建設' }, { id: 'recruit', name: '拉攏市長' }];
const moodWord = (n: number) => (n >= 4 ? '感謝政府' : n >= 0.5 ? '有好感' : n > -0.5 ? '普通' : n > -4 ? '有怨言' : '很憤怒');

/** 地方面板：選區地圖、市長、地方建設與選區重劃。 */
export function regionPanel(state: GameState, update: (next: GameState, district?: string) => void, initial?: string): HTMLElement {
  const { regions } = state.politics!;
  // 地圖用民調平均，和選戰畫面一致。
  const shares = sharesByDistrict(state, polls(state, averageSupport(state.groups)).average);
  const map = districtMap(state, pick);
  const detail = h('div', { class: 'district', role: 'status' });
  const wait = monthsToMidterm(state);
  const block = redrawBlock(state);
  const { capital, gain, outcome } = CONFIG.regions.redraw;
  const risk = redrawRisk(state);
  function pick(id: string) {
    const d = map.nation.find((x) => x.id === id)!;
    const mood = regions.mood[id] ?? 0;
    const camp = regions.mayors[id] === 'camp';
    map.paint(shares, id, !isBlind());
    detail.replaceChildren(
      h('div', null, h('strong', null, d.name), h('span', { class: camp ? 'ok' : 'no' }, camp ? '執政陣營市長' : '在野黨市長'), h('p', null, `民心：${moodWord(mood)}${isBlind() || Math.abs(mood) < 0.05 ? '' : `（${signed(mood)}）`}，占全國 ${Math.round(d.weight)}% 選票`)),
      h('div', { class: 'seg two' }, ACTIONS.map(({ id: action, name }) => {
        const b = regionBlock(state, id, action);
        return b !== 'unavailable' && h('button', { type: 'button', class: 'chip', id: `region-${action}`, disabled: b !== null, onclick: () => update(workRegion(state, id, action), id) },
          name, h('small', null, b === 'done' ? '本月已用完' : b === 'capital' ? '政治資本不足' : outcomeParts(REGION_ACTIONS[action].outcome, REGION_ACTIONS[action].capital).map((x) => x.text).join(' ')));
      })));
  }
  map.paint(shares, undefined, !isBlind());
  if (initial && initial in regions.mayors) pick(initial);
  else detail.append(h('p', null, '點一個選區，看市長與民心，並決定要不要撥款。'));
  const mayors = friendlyMayors(state);
  const seats = Object.keys(regions.mayors).length;
  const half = seats / 2;
  return h('section', { class: 'sheet' }, h('h2', null, '地方'),
    h('p', { class: 'finding' }, `${seats} 位市長中有 ${mayors} 位是自己人，${mayors > half ? '施政順利，經濟與穩定每月小幅上升。' : mayors < half ? '其他人常唱反調，經濟與穩定每月小幅下降。' : '雙方打平。'}${wait === null ? '這一屆的地方選舉已經結束。' : wait === 0 ? '這個月底舉行地方選舉。' : `${wait} 個月後舉行地方選舉。`}`),
    map.svg, legend(), detail,
    h('h3', null, '選區重劃'),
    h('p', { class: 'hint' }, regions.lines > 0 ? `新的選區界線已經生效，下次大選約多 ${gain} 個百分點。` : regions.lines < 0 ? '法院宣告新的選區界線無效，這一屆不能再試。'
      : `重新畫線，下次大選約多 ${gain} 個百分點。每屆一次，${isBlind() ? '監督越強越容易被法院推翻' : `被法院推翻的機率約 ${Math.round(risk * 100)}%`}，失敗也要付代價。`),
    regions.lines === 0 && h('button', { type: 'button', class: 'plain', id: 'redraw', disabled: block !== null, onclick: () => update(redrawLines(state)) },
      block === 'capital' ? '政治資本不足' : block ? '競選期不能重劃' : `重劃選區（${outcomeParts(outcome, capital).map((x) => x.text).join('，')}）`));
}
