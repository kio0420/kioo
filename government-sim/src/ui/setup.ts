import { h } from '../../../src/ui/dom';
import {
  allocate, averageSupport, AXES, createGame, DEFAULT_GROUPS, DEFAULT_PARTIES, GROUPS, LEADERS, PARTIES, POPULATION_PRESETS, LEADER_IDS, SCENARIO_IDS, SYSTEMS,
} from '../engine';
import type { GameState, GroupId, LeaderId, PartyId, ScenarioId, SystemId } from '../engine';
import { groupPortrait, nationScene, scenePicture } from './art';
import { awardList } from './awards';
import { codeSection } from './cheats';
import { compass } from './compass';
import { cabinetList } from './desk';
import { customCards, customSection } from './custom';
import { loadLegacy } from './heritage';
import { hemicycle } from './hemicycle';
import { GROUP_CARES, GROUP_NAMES, leanText, PARTY_NAMES, SYSTEM_NAMES } from './labels';
import { outcomeParts } from './events-text';
import { LEADER_TEXT, NEWCOMER, SCENARIO_TEXT, SYSTEM_TEXT } from './story-text';

/** 總和固定 100 的一組滑桿。拖動時就地更新，不重畫整頁。 */
function sliders<K extends string>(
  id: string, keys: readonly K[], names: Record<K, string>, unit: string, badge: (key: K) => Node, initial: Record<K, number>, onChange: (v: Record<K, number>) => void,
) {
  let values = initial;
  const locked = new Set<K>();
  const rows = keys.map((key) => {
    const range = h('input', { type: 'range', min: 0, max: 100, step: 1, id: `${id}-${key}` }) as HTMLInputElement;
    const output = h('output', { for: range.id });
    const step = (by: number, label: string) =>
      h('button', { type: 'button', class: 'step', 'aria-label': `${names[key]}${label}`, onclick: () => change(key, values[key] + by) }, by > 0 ? '＋' : '−');
    const lock = h('button', {
      type: 'button', class: 'lock', 'aria-pressed': 'false', 'aria-label': `鎖定${names[key]}`,
      onclick: () => {
        if (locked.has(key)) locked.delete(key); else locked.add(key);
        lock.setAttribute('aria-pressed', String(locked.has(key)));
        lock.textContent = locked.has(key) ? '已鎖' : '鎖定';
        draw();
      },
    }, '鎖定');
    range.addEventListener('input', () => change(key, Number(range.value)));
    const buttons = [step(-1, '減 1'), step(1, '加 1')];
    const row = h('div', { class: `slider s-${key}` },
      badge(key), h('label', { for: range.id }, names[key]), output, lock, buttons[0], range, buttons[1]);
    return { key, range, output, row, buttons };
  });
  function draw() {
    for (const r of rows) {
      r.range.value = String(values[r.key]);
      r.range.setAttribute('aria-valuetext', `${values[r.key]}${unit}`);
      r.output.textContent = `${values[r.key]}${unit}`;
      for (const control of [r.range, ...r.buttons]) control.toggleAttribute('disabled', locked.has(r.key));
    }
  }
  function change(key: K, value: number) {
    if (locked.has(key)) return;
    values = allocate(values, key, value, locked);
    draw();
    onChange(values);
  }
  function reset(next: Record<K, number>) {
    locked.clear();
    for (const r of rows) {
      const lock = r.row.querySelector('.lock');
      lock?.setAttribute('aria-pressed', 'false');
      if (lock) lock.textContent = '鎖定';
    }
    values = next;
    draw();
    onChange(values);
  }
  draw();
  return { el: h('div', { class: 'sliders' }, rows.map((r) => r.row)), reset };
}

function governmentType(seats: Record<PartyId, number>): string {
  if (seats.ruling >= 51) return '多數政府，執政黨自己就能通過法案';
  if (seats.ruling + seats.ally >= 51) return '聯合政府，法案要靠盟友支持';
  return '少數政府，法案要爭取在野黨的票';
}

export interface SetupOptions {
  resume: { label: string; go: () => void } | null;
  start: (state: GameState) => void;
  importFile: () => void;
}

export function setupView({ resume, start, importFile }: SetupOptions): HTMLElement {
  let shares = Object.fromEntries(GROUPS.map((g) => [g, DEFAULT_GROUPS[g].share])) as Record<GroupId, number>;
  let seats = Object.fromEntries(PARTIES.map((p) => [p, DEFAULT_PARTIES[p].seats])) as Record<PartyId, number>;
  const seatArt = h('div', { class: 'seat-art' });
  const parliament = h('p', { class: 'finding', role: 'status' });
  const map = h('div', { class: 'compass' });
  const nation = h('p', { class: 'finding', role: 'status' });

  const newSeed = () => Math.floor(Math.random() * 2 ** 31);
  /** 種子同時決定內閣人選、地圖與之後的運氣 */
  let seed = newSeed();
  const cabinet = h('div', null);
  let leader: LeaderId | undefined;
  let scenario: ScenarioId | undefined;
  let system: SystemId = 'cabinet';
  let blind = false;
  const past = loadLegacy();
  let inheriting = false;
  const options = () => ({ shares, seats, ...(leader ? { leader } : {}), ...(scenario ? { scenario } : {}), ...(blind ? { blind } : {}), ...(system !== 'cabinet' ? { system } : {}), ...(inheriting && past && !scenario ? { legacy: past } : {}), ...(customCards().length > 0 ? { custom: customCards() } : {}) });
  const drawCabinet = () => cabinet.replaceChildren(cabinetList(createGame({ seed, politics: true, ...options() })));
  drawCabinet();
  const drawSeats = () => {
    seatArt.replaceChildren(hemicycle(seats));
    parliament.textContent = `${governmentType(seats)}。`;
  };
  const drawNation = () => {
    const { groups } = createGame({ seed: 0, ...options() });
    const mean = AXES.map((axis) => GROUPS.reduce((sum, g) => sum + groups[g].share * groups[g].lean[axis], 0) / 100);
    map.replaceChildren(compass(groups, mean[0], mean[1]));
    nation.textContent = `開局支持度 ${Math.round(averageSupport(groups))}。經濟${leanText('economy', mean[0])}，權力${leanText('authority', mean[1])}。`;
  };
  const presetButtons = POPULATION_PRESETS.map((p) =>
    h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => people.reset({ ...p.shares }) }, p.name));
  const people = sliders('share', GROUPS, GROUP_NAMES, '%', (g) => h('span', { class: 'who-badge' }, groupPortrait(g, DEFAULT_GROUPS[g].support), h('small', null, GROUP_CARES[g])), shares, (v) => {
    shares = v;
    markPreset();
    drawNation();
  });
  const markPreset = () => POPULATION_PRESETS.forEach((p, i) =>
    presetButtons[i].setAttribute('aria-pressed', String(GROUPS.every((g) => p.shares[g] === shares[g]))));
  const parties = sliders('seat', PARTIES, PARTY_NAMES, ' 席', (p) => h('span', { class: `dot s-${p}` }), seats, (v) => { seats = v; drawSeats(); });
  drawSeats();
  drawNation();
  markPreset();

  /** 劇本固定人口與席次，所以整組滑桿鎖住。 */
  const peopleField = h('fieldset', null, h('div', { class: 'chips', role: 'group', 'aria-label': '人口預設' }, presetButtons), people.el);
  const seatField = h('fieldset', null, parties.el);
  const fixed = [h('p', { class: 'hint' }, '這個劇本的人口是固定的。'), h('p', { class: 'hint' }, '這個劇本的席次是固定的。')];
  const refresh = () => {
    if (scenario) {
      const game = createGame({ seed: 0, scenario });
      people.reset(Object.fromEntries(GROUPS.map((g) => [g, game.groups[g].share])) as Record<GroupId, number>);
      parties.reset(Object.fromEntries(PARTIES.map((p) => [p, game.parties[p].seats])) as Record<PartyId, number>);
    }
    for (const field of [peopleField, seatField]) field.toggleAttribute('disabled', scenario !== undefined);
    for (const el of fixed) el.hidden = scenario === undefined;
    drawNation();
    drawCabinet();
  };
  /** 一組單選的圖卡。 */
  const picker = <T,>(label: string, items: { id: T; name: string; scene: string; lines: (Node | string)[] }[], current: () => T, pick: (id: T) => void) => {
    const buttons = items.map((item) => h('button', { type: 'button', class: 'option', 'data-option': String(item.id ?? 'none'), onclick: () => { pick(item.id); mark(); refresh(); } },
      scenePicture(item.scene), h('span', null, h('strong', null, item.name), item.lines.map((l) => h('span', null, l)))));
    const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i].id === current())));
    mark();
    return h('div', { class: 'options', role: 'group', 'aria-label': label }, buttons);
  };
  const effects = (id: LeaderId) => h('span', { class: 'effects' }, outcomeParts(LEADERS[id].start, -LEADERS[id].capital).map((p) => h('span', { class: p.good || p.text.startsWith('政治資本 +') ? 'up' : 'down' }, p.text)));
  const leaders = picker<LeaderId | undefined>('領導人出身', [
    { id: undefined, name: NEWCOMER.name, scene: NEWCOMER.scene, lines: [NEWCOMER.story, NEWCOMER.perk] },
    ...LEADER_IDS.map((id) => ({ id, name: LEADER_TEXT[id].name, scene: LEADER_TEXT[id].scene, lines: [LEADER_TEXT[id].story, h('b', null, LEADER_TEXT[id].perk), effects(id)] })),
  ], () => leader, (id) => { leader = id; });
  const scenarios = picker<ScenarioId | undefined>('開局劇本', [
    { id: undefined, name: '自由開局', scene: 'institution', lines: ['人口與國會自己設定，沒有指定目標。'] },
    ...SCENARIO_IDS.map((id) => ({ id, name: SCENARIO_TEXT[id].name, scene: SCENARIO_TEXT[id].scene, lines: [SCENARIO_TEXT[id].story, h('b', null, `目標：${SCENARIO_TEXT[id].goal}`)] })),
  ], () => scenario, (id) => { scenario = id; });
  const systems = picker<SystemId>('政體', SYSTEMS.map((id) => ({ id, name: SYSTEM_NAMES[id], scene: SYSTEM_TEXT[id].scene, lines: [SYSTEM_TEXT[id].note] })), () => system, (id) => { system = id; });
  const blindSwitch = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: 'blind', 'aria-checked': 'false', 'aria-label': '盲測模式',
    onclick: () => { blind = !blind; blindSwitch.setAttribute('aria-checked', String(blind)); blindSwitch.textContent = blind ? '開啟' : '關閉'; },
  }, '關閉');

  const ENDS = { complete: '完成兩屆任期', defeat: '敗選下台', bankrupt: '讓國家破產', coup: '被政變推翻', revolution: '被革命推翻' };
  const heirSwitch = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: 'inherit', 'aria-checked': 'false', 'aria-label': '接手上一局的國家',
    onclick: () => { inheriting = !inheriting; heirSwitch.setAttribute('aria-checked', String(inheriting)); heirSwitch.textContent = inheriting ? '開啟' : '關閉'; drawNation(); drawCabinet(); },
  }, '關閉');

  const steps = [
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '你是誰'), leaders),
      h('section', { class: 'sheet' }, h('h2', null, '從哪裡開始'), scenarios),
      h('section', { class: 'sheet' },
        h('ul', { class: 'modes' }, h('li', null, h('div', null, h('strong', null, '盲測模式'), h('span', null, '不顯示精確數字，只能從民眾的語氣和新聞判斷。下台後才公布。')), blindSwitch),
          past && h('li', null, h('div', null, h('strong', null, '接手上一局的國家'), h('span', null, `前任執政 ${past.months} 個月後${ENDS[past.outcome]}。國家數值與人民立場會留下一半的影響；玩劇本時不適用。`)), heirSwitch)),
        awardList()),
      customSection()),
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '你的人民'), map, nation),
      h('section', { class: 'sheet' }, fixed[0], peopleField)),
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '政體'), systems, h('p', { class: 'hint' }, '執政期間也可以修憲改制。')),
      h('section', { class: 'sheet' }, h('h2', null, '國會 100 席'), seatArt, parliament, fixed[1], seatField),
      h('section', { class: 'sheet' },
        h('h2', null, '你的內閣'),
        h('p', { class: 'hint' }, '能力影響政策效果，清廉影響弊案機率。'),
        cabinet,
        h('button', { type: 'button', class: 'plain', id: 'reshuffle', onclick: () => { seed = newSeed(); drawCabinet(); } }, '換一批人選'))),
  ];
  const tabs = ['1. 總理', '2. 人民', '3. 國會'].map((label, i) => h('button', { type: 'button', class: 'tab', onclick: () => go(i) }, label));
  const bar = h('div', { class: 'bar' });
  const go = (step: number) => {
    steps.forEach((el, i) => { el.hidden = i !== step; });
    tabs.forEach((el, i) => { if (i === step) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current'); });
    bar.replaceChildren(step < 2
      ? h('button', { type: 'button', class: 'primary', onclick: () => { go(step + 1); tabs[0].scrollIntoView(); } }, step === 0 ? '下一步：你的人民' : '下一步：組成政府')
      : startButton());
  };

  const view = h('main', { class: 'setup' },
    h('section', { class: 'hero' },
      nationScene(createGame({ seed: 0 }), '首都全景，國會大廈前聚集著揮旗的群眾'),
      h('div', { class: 'hero-text' },
        h('h1', { tabindex: -1 }, '政府模擬器'),
        h('p', null, '你剛贏得大選。每個月最多批准五項政策，然後承擔後果。'),
        h('div', { class: 'actions' },
          resume && h('button', { type: 'button', class: 'primary', onclick: resume.go }, resume.label),
          h('button', { type: 'button', class: 'plain', onclick: importFile }, '匯入存檔')))),
    h('nav', { class: 'tabs', 'aria-label': '開局步驟' }, tabs),
    steps, codeSection(), bar);
  refresh();
  go(0);
  return view;

  /** 已有進度時要按兩次才會重新開局，避免誤觸蓋掉存檔。 */
  function startButton(): HTMLElement {
    let armed = !resume;
    const button = h('button', {
      type: 'button', class: 'primary',
      onclick: () => {
        if (armed) start(createGame({ seed, politics: true, ...options() }));
        else {
          armed = true;
          button.textContent = '再按一次，蓋掉目前進度';
        }
      },
    }, resume ? '重新開局' : '就任，開始執政');
    return button;
  }
}
