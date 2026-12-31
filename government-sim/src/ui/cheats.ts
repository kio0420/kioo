import { h } from '../../../src/ui/dom';
import { applyCheat, averageSupport, campSeats, canCheat, CHEATS, CONFIG, MODE_KIND, MODES as MODE_IDS } from '../engine';
import type { CheatId, GameState, ModeId, ModeKind } from '../engine';

export type Mode = ModeId;

/**
 * 輸入碼 → 解鎖的模式。大小寫與前後空白都不影響，中文別名也可以。新增輸入碼只要加一行，
 * 再到 MODES 寫說明；會改規則的模式在 src/engine/cheats.ts。
 */
const CODES = new Map<string, Mode>([
  ['GOD', 'cheat'], ['上帝', 'cheat'], ['MENU', 'menu'], ['菜單', 'menu'],
  ['MONEY', 'money'], ['印鈔機', 'money'], ['LOYAL', 'loyal'], ['鐵票', 'loyal'], ['CLEAN', 'clean'], ['廉政', 'clean'],
  ['PEACE', 'calm'], ['天下太平', 'calm'], ['CAPITAL', 'capital'], ['政治資本', 'capital'],
  ['HARDCORE', 'hard'], ['地獄', 'hard'], ['MINORITY', 'minority'], ['少數政府', 'minority'], ['BROKE', 'broke'], ['破產', 'broke'],
  ['CHAOS', 'chaos'], ['亂世', 'chaos'], ['POPULISM', 'populism'], ['民粹', 'populism'],
  ['DEFAULT', 'repudiate'], ['賴帳', 'repudiate'], ['OIL', 'oil'], ['油田', 'oil'], ['MARSHALL', 'marshall'], ['馬歇爾計畫', 'marshall'], ['馬歇爾', 'marshall'],
  ['HELICOPTER', 'helicopter'], ['直升機撒錢', 'helicopter'], ['撒錢', 'helicopter'],
  ['RETRO', 'retro'], ['復古', 'retro'], ['SNOW', 'snow'], ['XMAS', 'snow'], ['下雪', 'snow'], ['SAKURA', 'sakura'], ['櫻花', 'sakura'],
  ['FIREWORKS', 'fireworks'], ['煙火', 'fireworks'], ['SEPIA', 'sepia'], ['老照片', 'sepia'],
  ['RAIN', 'rain'], ['下雨', 'rain'], ['NEON', 'neon'], ['霓虹', 'neon'], ['AUTUMN', 'leaves'], ['LEAVES', 'leaves'], ['落葉', 'leaves'],
  ['STARS', 'stars'], ['星空', 'stars'], ['VAPOR', 'vapor'], ['蒸氣波', 'vapor'],
]);

const { minSupport, minTreasury, supportStep, parliament, money, calm, clean, hard, minority, broke, populism, repudiate, oil, marshall, helicopter } = CONFIG.cheats;
const MODES: Record<Mode, { name: string; note: string }> = {
  cheat: { name: '作弊模式', note: `支持度每月至少回到 ${minSupport}，國庫至少回到 ${minTreasury}，所有政黨都願意投贊成票。` },
  menu: { name: '菜單模式', note: '遊戲右上角的選單會多出「作弊菜單」，可以隨時改數值。' },
  money: { name: '印鈔機', note: `每月月底國庫 +${money.treasury}，但物價年增率每月多 ${money.inflation}%。畫面下起金幣和鈔票雨。` },
  loyal: { name: '鐵票部隊', note: '執政黨和友黨的議員一律投贊成票，在野黨照舊。畫面不斷飄上蓋了贊成章的選票。' },
  clean: { name: '廉政之光', note: `部長的清廉一律至少 ${clean.minIntegrity}，幾乎不會爆出弊案。畫面四處閃著白光。` },
  calm: { name: '天下太平', note: `重大危機和街頭抗爭立刻結束，穩定至少 ${calm.minStability}。畫面染上晴空藍，白鴿飛過。` },
  capital: { name: '無限政治資本', note: '政治資本隨時補滿，遊說、安撫派系、調整法律都不用省。畫面四周泛著金光。' },
  hard: { name: '地獄難度', note: `每個群體的支持度最高只有 ${hard.maxSupport}，要靠各群體平均拉票才選得贏。畫面邊緣紅光脈動，火星往上竄。` },
  minority: { name: '少數政府', note: `開新局時執政陣營只有約 ${minority.ruling + minority.ally}% 席次，每一票都要談。畫面烏雲密布，偶爾打雷。` },
  broke: { name: '國庫見底', note: `開新局時國庫歸零、經濟少 ${-broke.economy}，信用評等降兩級。畫面褪成灰色，飄著撕碎的帳單。` },
  chaos: { name: '亂世', note: '每月月底隨機一個群體的支持度和一項國家數值大起大落。畫面不時像訊號干擾一樣跳動。' },
  populism: { name: '民粹時代', note: `每月月底各群體離中間越遠就被拉得更遠（差距的 ${Math.round(populism.pull * 100)}%），社會越來越兩極。畫面左紅右藍，兩邊互相推擠。` },
  repudiate: { name: '賴帳', note: `學 1918 年的蘇俄，宣布前朝的國債一概不還：每月月底負債一筆勾銷，但信用評等永遠是 D，經濟每月 ${repudiate.economy}、信任每月 ${repudiate.trust}。畫面飄著蓋了「作廢」紅章的公債。` },
  oil: { name: '挖到油田', note: `像 1969 年的挪威和 1959 年的荷蘭：每月國庫 +${oil.treasury}、經濟 +${oil.economy}。第 ${oil.curseFrom} 個月起染上荷蘭病，其他產業失去競爭力，經濟每月 ${oil.curse}，貧富差距越拉越大。畫面底下冒出黑色油泡。` },
  marshall: { name: '馬歇爾計畫', note: `像 1948 年起的西歐和 1951 年起的美援：前 ${marshall.months} 個月每月國庫 +${marshall.treasury}、經濟 +${marshall.economy}，之後援助結束。畫面降下掛著降落傘的援助物資。` },
  helicopter: { name: '直升機撒錢', note: `經濟學家傅利曼 1969 年的思想實驗，真的照做：每月全體支持度 +${helicopter.support}、國庫 ${helicopter.treasury}，物價年增率每月多 ${helicopter.inflation}%。畫面有直升機飛過，鈔票往下飄。` },
  retro: { name: '復古螢幕', note: '整個畫面變成綠色映像管螢幕，帶掃描線。' },
  snow: { name: '下雪', note: '畫面飄雪，首都過一個白色聖誕。' },
  sakura: { name: '櫻花季', note: '畫面飄落櫻花花瓣。' },
  fireworks: { name: '煙火', note: '每次看月報都放一輪彩帶和煙火。' },
  sepia: { name: '老照片', note: '畫面變成泛黃的老新聞照片。' },
  rain: { name: '下雨', note: '畫面下著斜斜的雨。' },
  neon: { name: '霓虹', note: '文字和邊框發出霓虹燈光。' },
  leaves: { name: '落葉', note: '畫面飄落楓葉和銀杏葉。' },
  stars: { name: '星空', note: '背景變成閃爍的星空，偶爾有流星劃過。' },
  vapor: { name: '蒸氣波', note: '粉紫色的復古未來風，地平線上有網格夕陽。' },
};
const KIND_NAMES: Record<ModeKind, string> = { cheat: '作弊', challenge: '挑戰', effect: '特效' };

const KEY = 'kioo.government-sim.modes';
/** 已解鎖的模式與開關狀態。瀏覽器不允許儲存時，只在這次開啟期間有效。 */
const modes = new Map<Mode, boolean>();
try {
  const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
  for (const mode of MODE_IDS) if (typeof stored[mode] === 'boolean') modes.set(mode, stored[mode]);
} catch { /* 沒有紀錄就當作還沒解鎖 */ }

export const modeOn = (mode: Mode) => modes.get(mode) === true;
/** 目前開著的模式，交給引擎的 applyModes、startModes 與 monthModes。 */
export const activeModes = (): Mode[] => MODE_IDS.filter(modeOn);

function setMode(mode: Mode, on: boolean): void {
  modes.set(mode, on);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(modes))); } catch { /* 只在這次有效 */ }
  drawEffects();
}

/** 每個模式在畫面上加的東西：飄落或飄起的小圖（bits）與蓋住整個畫面的一層色調（tint）。 */
const EFFECTS: Partial<Record<Mode, { bits?: number; tint?: boolean }>> = {
  money: { bits: 36 }, loyal: { bits: 18 }, clean: { bits: 26 }, calm: { bits: 6, tint: true }, capital: { tint: true },
  hard: { bits: 30, tint: true }, minority: { bits: 50, tint: true }, broke: { bits: 20, tint: true }, chaos: { tint: true }, populism: { tint: true },
  repudiate: { bits: 16, tint: true }, oil: { bits: 22, tint: true }, marshall: { bits: 10 }, helicopter: { bits: 30, tint: true },
  retro: { tint: true }, snow: { bits: 48 }, sakura: { bits: 30 }, fireworks: { bits: 60 }, sepia: { tint: true },
  rain: { bits: 70 }, leaves: { bits: 26 }, stars: { bits: 70, tint: true }, vapor: { tint: true },
};
/**
 * 特效畫在 <html> 的 class（fx-模式名，用來換配色）與一層蓋在最上面、不擋點擊的圖層。
 * 想減少動態效果的使用者看不到飄落與閃動，只保留色調。
 */
function drawEffects(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const mode of MODE_IDS) root.classList.toggle(`fx-${mode}`, modeOn(mode) && Boolean(EFFECTS[mode] ?? MODE_KIND[mode] === 'effect'));
  let layer = document.querySelector<HTMLElement>('.fx-layer');
  if (!layer) {
    layer = h('div', { class: 'fx-layer', 'aria-hidden': 'true' });
    document.body.append(layer);
  }
  const on = MODE_IDS.filter((mode) => modeOn(mode) && EFFECTS[mode]);
  layer.replaceChildren(...on.flatMap((mode) => {
    const { bits = 0, tint } = EFFECTS[mode]!;
    return [
      ...(tint ? [h('b', { class: `fx-tint fx-${mode}-tint` })] : []),
      ...Array.from({ length: bits }, (_, i) => {
        const r = (k: number) => ((Math.sin((i + 1) * k) + 1) / 2);
        const bit = h('i', { class: `fx-bit fx-${mode}-bit` });
        bit.style.cssText = `--x:${(r(12.9898) * 100).toFixed(1)}vw;--y:${(r(3.7) * 100).toFixed(1)}vh;--d:${(-r(78.233) * 12).toFixed(2)}s;--t:${(6 + r(37.719) * 8).toFixed(2)}s;--s:${(0.6 + r(4.1414) * 0.9).toFixed(2)};--h:${Math.floor(r(9.73) * 360)}`;
        return bit;
      }),
    ];
  }));
}
drawEffects();

/** 開局畫面最下面的輸入碼專區。 */
export function codeSection(): HTMLElement {
  const input = h('input', {
    id: 'code', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'done', maxlength: 20,
  }) as HTMLInputElement;
  const message = h('p', { class: 'finding', role: 'status' });
  const list = h('ul', { class: 'modes' });
  const order = (a: Mode, b: Mode) => MODE_IDS.indexOf(a) - MODE_IDS.indexOf(b);
  const draw = () => {
    list.hidden = modes.size === 0;
    list.replaceChildren(...[...modes].sort(([a], [b]) => order(a, b)).map(([mode, on]) => h('li', null,
      h('div', null, h('strong', null, h('em', { class: `kind kind-${MODE_KIND[mode]}` }, KIND_NAMES[MODE_KIND[mode]]), MODES[mode].name), h('span', null, MODES[mode].note)),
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
    message.textContent = mode ? `${MODES[mode].name}已解鎖並開啟。${['minority', 'broke'].includes(mode) ? '開新局時生效。' : ''}` : '沒有這組輸入碼，請檢查有沒有打錯。';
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
