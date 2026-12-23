import { h } from '../../../src/ui/dom';
import {
  allocate, AXES, createGame, DEFAULT_GROUPS, DEFAULT_PARTIES, GROUPS, PARTIES, POPULATION_PRESETS, averageSupport,
} from '../engine';
import type { GameState, GroupId, PartyId } from '../engine';
import { hemicycle } from './hemicycle';
import { GROUP_NAMES, leanText, PARTY_NAMES } from './labels';

/** 總和固定 100 的一組滑桿。拖動時就地更新，不重畫整頁。 */
function sliders<K extends string>(
  id: string, keys: readonly K[], names: Record<K, string>, unit: string, initial: Record<K, number>, onChange: (v: Record<K, number>) => void,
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
      h('label', { for: range.id }, names[key]), output, lock, buttons[0], range, buttons[1]);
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
  const nation = h('p', { class: 'finding', role: 'status' });

  const drawSeats = () => {
    seatArt.replaceChildren(hemicycle(seats));
    parliament.textContent = `${governmentType(seats)}。`;
  };
  const drawNation = () => {
    const { groups } = createGame({ seed: 0, shares });
    const lean = AXES.map((axis) => leanText(axis, GROUPS.reduce((sum, g) => sum + groups[g].share * groups[g].lean[axis], 0) / 100));
    nation.textContent = `開局支持度 ${Math.round(averageSupport(groups))}。經濟${lean[0]}，權力${lean[1]}。`;
  };
  const people = sliders('share', GROUPS, GROUP_NAMES, '%', shares, (v) => { shares = v; drawNation(); });
  const parties = sliders('seat', PARTIES, PARTY_NAMES, ' 席', seats, (v) => { seats = v; drawSeats(); });
  drawSeats();
  drawNation();

  return h('main', { class: 'setup' },
    h('section', { class: 'hero' },
      h('h1', { tabindex: -1 }, '政府模擬器'),
      h('p', null, '你剛贏得大選。每個月批准五項政策，然後承擔後果。'),
      seatArt,
      h('div', { class: 'actions' },
        resume && h('button', { type: 'button', class: 'primary', onclick: resume.go }, resume.label),
        startButton(resume ? 'plain' : 'primary', '用以下設定就任'))),
    h('section', { class: 'sheet' },
      h('h2', null, '國會 100 席'), parliament, parties.el),
    h('section', { class: 'sheet' },
      h('h2', null, '人民組成'), nation,
      h('div', { class: 'presets', role: 'group', 'aria-label': '人口預設' }, POPULATION_PRESETS.map((p) =>
        h('button', { type: 'button', class: 'plain', onclick: () => people.reset({ ...p.shares }) }, p.name))),
      people.el),
    h('section', { class: 'sheet actions' },
      startButton('primary', '就任'),
      h('button', { type: 'button', class: 'plain', onclick: importFile }, '匯入存檔')));

  /** 已有進度時要按兩次才會重新開局，避免誤觸蓋掉存檔。 */
  function startButton(kind: string, label: string): HTMLElement {
    let armed = !resume;
    const button = h('button', {
      type: 'button', class: kind,
      onclick: () => {
        if (armed) start(createGame({ seed: Math.floor(Math.random() * 2 ** 31), shares, seats }));
        else {
          armed = true;
          button.textContent = '再按一次，蓋掉目前進度';
        }
      },
    }, resume ? '重新開局' : label);
    return button;
  }
}
