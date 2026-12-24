import { h } from '../../../src/ui/dom';
import { applyCheat, averageSupport, campSeats, canCheat, CHEATS, CONFIG } from '../engine';
import type { CheatId, GameState } from '../engine';

export type Mode = 'cheat' | 'menu';

/** 輸入碼 → 解鎖的模式。大小寫與前後空白都不影響。新增輸入碼只要加一行。 */
const CODES = new Map<string, Mode>([['GOD', 'cheat'], ['MENU', 'menu']]);

const { minSupport, minTreasury, supportStep, parliament } = CONFIG.cheats;
const MODES: Record<Mode, { name: string; note: string }> = {
  cheat: { name: '作弊模式', note: `支持度每月至少回到 ${minSupport}，國庫至少回到 ${minTreasury}，所有政黨都願意投贊成票。` },
  menu: { name: '菜單模式', note: '遊戲右上角的選單會多出「作弊菜單」，可以隨時改數值。' },
};

const KEY = 'kioo.government-sim.modes';
/** 已解鎖的模式與開關狀態。瀏覽器不允許儲存時，只在這次開啟期間有效。 */
const modes = new Map<Mode, boolean>();
try {
  const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
  for (const mode of Object.keys(MODES) as Mode[]) if (typeof stored[mode] === 'boolean') modes.set(mode, stored[mode]);
} catch { /* 沒有紀錄就當作還沒解鎖 */ }

export const modeOn = (mode: Mode) => modes.get(mode) === true;

function setMode(mode: Mode, on: boolean): void {
  modes.set(mode, on);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(modes))); } catch { /* 只在這次有效 */ }
}

/** 開局畫面最下面的輸入碼專區。 */
export function codeSection(): HTMLElement {
  const input = h('input', {
    id: 'code', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'done', maxlength: 20,
  }) as HTMLInputElement;
  const message = h('p', { class: 'finding', role: 'status' });
  const list = h('ul', { class: 'modes' });
  const draw = () => {
    list.hidden = modes.size === 0;
    list.replaceChildren(...[...modes].map(([mode, on]) => h('li', null,
      h('div', null, h('strong', null, MODES[mode].name), h('span', null, MODES[mode].note)),
      h('button', {
        type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': MODES[mode].name, 'data-mode': mode,
        onclick: () => {
          setMode(mode, !on);
          draw();
          list.querySelector<HTMLElement>(`[data-mode="${mode}"]`)?.focus();
        },
      }, on ? '開啟' : '關閉'))));
  };
  const enter = () => {
    const code = input.value.trim().toUpperCase();
    if (!code) return;
    const mode = CODES.get(code);
    message.textContent = mode ? `${MODES[mode].name}已解鎖並開啟。` : '沒有這組輸入碼，請檢查有沒有打錯。';
    if (!mode) return;
    input.value = '';
    setMode(mode, true);
    draw();
  };
  // 不用 <form>：試玩頁的沙箱會擋掉表單送出。
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) enter(); });
  draw();
  return h('section', { class: 'sheet codes' },
    h('h2', null, h('label', { for: 'code' }, '輸入碼')),
    h('div', { class: 'code-row' }, input, h('button', { type: 'button', class: 'plain', onclick: enter }, '解鎖')),
    message, list);
}

const LABELS: Record<CheatId, string> = {
  treasury: '國庫加滿',
  stats: '其他數值全滿',
  'support-up': `全體支持度 +${supportStep}`,
  'support-down': `全體支持度 −${supportStep}`,
  parliament: `執政陣營拿下 ${parliament.ruling + parliament.ally}% 席次`,
  snap: '解鎖提前大選',
  capital: '政治資本加滿',
  ministers: '部長全部換成優等生',
  crisis: '危機立刻結束',
  funds: `競選資金 +${CONFIG.cheats.campaignFunds}`,
};

/** 遊戲中的作弊菜單。可以連按，關閉時才把結果交回去。 */
export function cheatDialog(initial: GameState, done: (state: GameState) => void): HTMLDialogElement {
  let state = initial;
  const now = h('p', { class: 'finding', role: 'status' });
  const buttons = CHEATS.map((id) => h('button', {
    type: 'button', class: 'plain', 'data-cheat': id, onclick: () => { state = applyCheat(state, id); draw(); },
  }, LABELS[id]));
  const draw = () => {
    now.textContent = `支持度 ${Math.round(averageSupport(state.groups))}，信任 ${Math.round(state.stats.trust)}，國庫 ${Math.round(state.stats.treasury)}，執政陣營 ${campSeats(state.parties)} 席${state.campaign ? `，競選資金 ${state.campaign.funds}` : ''}。`;
    CHEATS.forEach((id, i) => buttons[i].toggleAttribute('disabled', !canCheat(state, id)));
  };
  const dialog = h('dialog', { class: 'cheats', 'aria-labelledby': 'cheat-title' },
    h('h2', { id: 'cheat-title' }, '作弊菜單'), now, h('div', { class: 'cheat-grid' }, buttons),
    h('button', { type: 'button', class: 'primary', onclick: () => dialog.close() }, '完成')) as HTMLDialogElement;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (state !== initial) done(state);
  });
  draw();
  return dialog;
}
