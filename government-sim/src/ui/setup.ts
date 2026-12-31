import { h } from '../../../src/ui/dom';
import {
  allocate, assignBlocs, averageSupport, AXES, buildParties, createGame, DEFAULT_CHARTER, DEFAULT_GROUPS, DLC_IDS, DLC_PAIRS, DLC_PRESETS, ELECTORAL_IDS, fitHundred,
  groupEntries, LEADERS, majorityOf, MAX_GROUPS, OPTIONAL_GROUPS, PARTY_RANGE, PARTY_SYSTEMS, peopleOf, POPULATION_PRESETS, LEADER_IDS, SCENARIO_IDS,
  PLAYABLE_DLC, scaledSystem, SCENARIOS, SEAT_RANGE, startingGroup, SYSTEMS,
} from '../engine';
import type { Charter, DlcId, GameState, GroupId, LeaderId, PartyDraft, PartyId, PartySystemId, ScenarioId, SystemId } from '../engine';
import { groupPortrait, nationScene, scenePicture } from './art';
import { awardList } from './awards';
import { codeSection } from './cheats';
import { compass } from './compass';
import { cabinetList } from './desk';
import { customCards, customSection } from './custom';
import { loadLegacy } from './heritage';
import { hemicycle } from './hemicycle';
import { DLC_NAMES, ELECTORAL_NAMES, ELECTORAL_NOTES, GROUP_CARES, GROUP_NAMES, leanText, SYSTEM_NAMES } from './labels';
import { outcomeParts } from './events-text';
import { LEADER_TEXT, NEWCOMER, SCENARIO_TEXT, SYSTEM_TEXT } from './story-text';
import { HISTORY_META } from './history-text';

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

function governmentType(seats: Record<PartyId, number>, total: number): string {
  const line = majorityOf(total);
  if (seats.ruling >= line) return `多數政府，執政黨自己就能通過法案（過半要 ${line} 席）`;
  if (seats.ruling + seats.ally >= line) return `聯合政府，法案要靠友黨支持（過半要 ${line} 席）`;
  return `少數政府，法案要爭取在野黨的票（過半要 ${line} 席）`;
}

const BLOC_LABELS: Record<PartyId, string> = { ruling: '你的政黨', ally: '友黨', opposition: '最大在野黨', minor: '觀望的在野黨' };
const SYSTEM_PRESET_NAMES: Record<PartySystemId, string> = { two: '兩黨制', moderate: '溫和多黨制', polarized: '極化多黨制', dominant: '一黨優勢制' };
const DLC_LINES: Record<DlcId, string> = {
  diplomacy: '強權會換領導人、互相交易、記仇，還能干涉他國內政。',
  war: '戰爭會拖、會升級，打下或丟掉的領土會改變選區。',
  arms: '買新裝備還是練兵、國造還是外購、防政變還是保戰力。',
  culture: '文化政策要十年才見效，推太快反而加深對立。',
  rivalry: '最大在野黨整個任期都在跟你鬥，而且會學你的打法。',
  intel: '看得更清楚，但報告不一定對，局長也不一定忠誠。',
  office: '繞過內閣和國會直接辦事，效率高，但制衡和怨氣都在累積。',
  local: '讓步太快，其他地方跟著要；壓得太久，怨氣會變成武裝。',
  bank: '印鈔能救國庫，但物價之後會飛；釘住匯率能穩物價，但外匯存底會被投機客盯上。',
  energy: '電廠要蓋好幾年，這一屆的決定落在下一屆；備用電力不夠，就會大停電。',
  census: '年金頭兩屆還撐得住，第三屆起才真的吃緊；開放移民補得了人力，排外情緒也跟著來。',
  court: '大法官一席一席換，判決就跟著變；把法院打得太狠，憲政危機會反過來吞掉你。',
  develop: '前幾年一路成長，財閥越養越大；負債堆得太高，景氣一轉就是一場連鎖倒閉。',
  crime: '例外狀態讓街頭馬上安靜，羈押的人卻越關越多；收了樁腳選票就來，黑道也從此吃定你。',
  rebels: '清剿很快，但每一顆打偏的砲彈都會替叛軍招到新兵；和談要走四步，每一步都有人想搞砸。',
};
/** DLC 的個數寫成中文數字，加了新的 DLC 不用改說明文字。 */
const COUNT = ['零', '一', '兩', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五'];
/** 新增政黨時依序挑還沒用過的顏色 */
const PALETTE = ['#3c6cc0', '#c07f25', '#2f927c', '#d9534f', '#6d778c', '#8e3a9a', '#d6a52c', '#4a3b2f'];
const isSplitGroup = (g: GroupId) => g === 'military' || g === 'civil';

export interface SetupOptions {
  resume: { label: string; go: () => void } | null;
  start: (state: GameState) => void;
  importFile: () => void;
}

/** 歷史劇本分組的年代。 */
const ERAS: [number, number][] = [[1930, 1959], [1960, 1979], [1980, 2000]];

export function setupView({ resume, start, importFile }: SetupOptions): HTMLElement {
  // ---- 開局選項 ----
  let extras: GroupId[] = [];
  let split = false;
  const roster = () => peopleOf(extras, split);
  /** 加選的群體用建議占比，其餘依預設比例分配，合計 100。 */
  const defaultShares = (ids: GroupId[]) => {
    const fitted = fitHundred(ids.map((g) => (isSplitGroup(g) ? DEFAULT_GROUPS.public.share / 2 : startingGroup(g).share)));
    return Object.fromEntries(ids.map((g, i) => [g, fitted[i]])) as Record<GroupId, number>;
  };
  let shares = defaultShares(roster());
  let total: number = SEAT_RANGE.preset;
  let drafts: PartyDraft[] = scaledSystem('moderate', total);
  let ruling = 0;
  let charter: Charter = { ...DEFAULT_CHARTER };
  let dlc: DlcId[] = [];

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
  const seatsOk = () => drafts.reduce((sum, d) => sum + d.seats, 0) === total && drafts.every((d) => d.name.trim() !== '');
  /** 人民與領導人的選項；國會還沒填好時也能用來預覽。 */
  const peopleOptions = () => ({ people: extras, split, shares, ...(leader ? { leader } : {}), ...(scenario ? { scenario } : {}), ...(inheriting && past && !scenario ? { legacy: past } : {}) });
  const options = () => ({
    ...peopleOptions(), parties: drafts.map((d) => ({ ...d, name: d.name.trim() })), ruling, charter, ...(dlc.length > 0 ? { dlc } : {}),
    ...(blind ? { blind } : {}), ...(system !== 'cabinet' ? { system } : {}), ...(customCards().length > 0 ? { custom: customCards() } : {}),
  });
  const drawCabinet = () => cabinet.replaceChildren(cabinetList(createGame({ seed, politics: true, ...peopleOptions() })));
  const drawNation = () => {
    const { groups } = createGame({ seed: 0, ...peopleOptions() });
    const mean = AXES.map((axis) => groupEntries(groups).reduce((sum, [, g]) => sum + g.share * g.lean[axis], 0) / 100);
    map.replaceChildren(compass(groups, mean[0], mean[1]));
    nation.textContent = `開局支持度 ${Math.round(averageSupport(groups))}。經濟${leanText('economy', mean[0])}，權力${leanText('authority', mean[1])}。`;
  };

  // ---- 第二步：人群與人口比例 ----
  const peopleBox = h('div', { class: 'people-box' });
  const groupHint = h('p', { class: 'hint', role: 'status' });
  const presetButtons = POPULATION_PRESETS.map((p) => h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => applyPreset(p.shares) }, p.name));
  function applyPreset(base: Record<string, number>) {
    // 預設只寫了六個基本群體；加選的群體維持建議占比，基本群體依預設的比例分剩下的部分。
    const ids = roster();
    const extraShare = ids.filter((g) => !(g in base) && !isSplitGroup(g)).reduce((sum, g) => sum + startingGroup(g).share, 0);
    const weights = ids.map((g) => (isSplitGroup(g) ? base.public / 2 : base[g] ?? 0));
    const baseTotal = weights.reduce((a, b) => a + b, 0);
    const fitted = fitHundred(ids.map((g, i) => (weights[i] > 0 ? (weights[i] / baseTotal) * (100 - extraShare) : startingGroup(g).share)));
    people.reset(Object.fromEntries(ids.map((g, i) => [g, fitted[i]])) as Record<GroupId, number>);
  }
  function markPreset() {
    POPULATION_PRESETS.forEach((p, i) => presetButtons[i].setAttribute('aria-pressed', String(extras.length === 0 && !split
      && (Object.keys(p.shares) as (keyof typeof p.shares)[]).every((g) => p.shares[g] === shares[g]))));
  }
  function buildPeople() {
    const ids = roster();
    const built = sliders('share', ids, GROUP_NAMES, '%', (g) => h('span', { class: 'who-badge' }, groupPortrait(g, startingGroup(g).support), h('small', null, GROUP_CARES[g])),
      Object.fromEntries(ids.map((g) => [g, shares[g] ?? 0])) as Record<GroupId, number>, (v) => {
        shares = v;
        markPreset();
        drawNation();
      });
    peopleBox.replaceChildren(built.el);
    groupHint.textContent = `目前 ${ids.length} 種人群，最多 ${MAX_GROUPS} 種。新人群對政策的反應，由最接近的基本人群推算。`;
    return built;
  }
  let people = buildPeople();
  const extraButtons = OPTIONAL_GROUPS.map((id) => ({
    id,
    el: h('button', {
      type: 'button', class: 'chip who-chip', 'aria-pressed': 'false', id: `group-${id}`,
      onclick: () => { extras = extras.includes(id) ? extras.filter((g) => g !== id) : [...extras, id]; regroup(); },
    }, groupPortrait(id, 60), h('span', null, h('strong', null, GROUP_NAMES[id]), h('small', null, GROUP_CARES[id]))),
  }));
  const splitSwitch = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: 'split-public', 'aria-checked': 'false', 'aria-label': '把軍公教拆成軍人、教師與公務員',
    onclick: () => { if (split || roster().length < MAX_GROUPS) { split = !split; regroup(); } },
  }, '關閉');
  function regroup() {
    shares = defaultShares(roster());
    people = buildPeople();
    const full = roster().length >= MAX_GROUPS;
    for (const b of extraButtons) {
      b.el.setAttribute('aria-pressed', String(extras.includes(b.id)));
      b.el.toggleAttribute('disabled', !extras.includes(b.id) && full);
    }
    splitSwitch.setAttribute('aria-checked', String(split));
    splitSwitch.textContent = split ? '開啟' : '關閉';
    markPreset();
    drawNation();
  }

  // ---- 第三步：席次與政黨 ----
  const seatInput = h('input', { type: 'number', id: 'seat-total', min: SEAT_RANGE.min, max: SEAT_RANGE.max, step: 1, value: total, inputmode: 'numeric' }) as HTMLInputElement;
  const seatChips = SEAT_RANGE.quick.map((n) => h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => setTotal(n) }, `${n} 席`));
  const systemChips = (Object.keys(PARTY_SYSTEMS) as PartySystemId[]).map((id) => h('button', {
    type: 'button', class: 'chip', id: `parties-${id}`, onclick: () => { drafts = scaledSystem(id, total); ruling = 0; drawParties(); },
  }, SYSTEM_PRESET_NAMES[id]));
  const partyList = h('ol', { class: 'party-editor' });
  const seatSum = h('p', { role: 'status' });
  const addButton = h('button', { type: 'button', class: 'plain', id: 'add-party', onclick: () => addParty() }, '新增政黨');
  const fitButton = h('button', { type: 'button', class: 'plain', id: 'fit-seats', onclick: () => { scaleSeats(); drawParties(); } }, '依比例補齊席次');

  function setTotal(n: number) {
    total = Math.min(SEAT_RANGE.max, Math.max(SEAT_RANGE.min, Math.round(Number.isFinite(n) ? n : SEAT_RANGE.preset)));
    seatInput.value = String(total);
    scaleSeats();
    drawParties();
  }
  seatInput.addEventListener('change', () => setTotal(Number(seatInput.value)));
  function scaleSeats() {
    const seats = fitHundred(drafts.map((d) => d.seats), total);
    drafts = drafts.map((d, i) => ({ ...d, seats: seats[i] }));
  }
  function addParty() {
    if (drafts.length >= PARTY_RANGE.max) return;
    const used = new Set(drafts.map((d) => d.color));
    // 新政黨先從最大黨分到一成席次，合計不變。
    const big = drafts.reduce((best, d, i) => (d.seats > drafts[best].seats ? i : best), 0);
    const give = Math.min(drafts[big].seats, Math.max(1, Math.round(total * 0.1)));
    drafts = drafts.map((d, i) => (i === big ? { ...d, seats: d.seats - give } : d));
    drafts.push({ name: `新政黨 ${drafts.length + 1}`, color: PALETTE.find((c) => !used.has(c)) ?? '#8a93a6', lean: { economy: 0, authority: 0 }, seats: give });
    drawParties();
  }
  function removeParty(i: number) {
    if (drafts.length <= PARTY_RANGE.min) return;
    const gone = drafts[i];
    drafts = drafts.filter((_, k) => k !== i);
    // 被刪掉的政黨的席次給最大黨。
    const big = drafts.reduce((best, d, k) => (d.seats > drafts[best].seats ? k : best), 0);
    drafts[big] = { ...drafts[big], seats: drafts[big].seats + gone.seats };
    if (ruling === i) ruling = 0;
    else if (ruling > i) ruling -= 1;
    drawParties();
  }
  /** 改一個政黨的欄位，只更新需要的地方，不重畫正在輸入的欄位。 */
  function edit(i: number, patch: Partial<PartyDraft>) {
    drafts[i] = { ...drafts[i], ...patch, lean: { ...drafts[i].lean, ...patch.lean } };
    refreshParliament();
  }
  const leanInput = (i: number, axis: 'economy' | 'authority') => {
    const ends = axis === 'economy' ? ['重分配', '自由市場'] : ['自由', '威權'];
    const id = `party-${i}-${axis}`;
    const out = h('output', { for: id });
    const input = h('input', { type: 'range', id, min: -100, max: 100, step: 5, value: drafts[i].lean[axis] }) as HTMLInputElement;
    const say = () => { out.textContent = leanText(axis, Number(input.value)); input.setAttribute('aria-valuetext', `${ends[0]}到${ends[1]}，${leanText(axis, Number(input.value))}`); };
    say();
    input.addEventListener('input', () => { say(); edit(i, { lean: { ...drafts[i].lean, [axis]: Number(input.value) } }); });
    return h('div', { class: 'lean-row' }, h('label', { for: id }, axis === 'economy' ? '經濟' : '權力'), input, out);
  };
  const blocTags: HTMLElement[] = [];
  function drawParties() {
    blocTags.length = 0;
    partyList.replaceChildren(...drafts.map((d, i) => {
      const tag = h('span', { class: 'bloc-tag' });
      blocTags.push(tag);
      const name = h('input', { type: 'text', id: `party-${i}-name`, value: d.name, maxlength: 20, 'aria-label': `第 ${i + 1} 個政黨的名稱` }) as HTMLInputElement;
      name.addEventListener('input', () => edit(i, { name: name.value }));
      const color = h('input', { type: 'color', id: `party-${i}-color`, value: d.color, 'aria-label': `第 ${i + 1} 個政黨的顏色` }) as HTMLInputElement;
      color.addEventListener('input', () => edit(i, { color: color.value }));
      const seats = h('input', { type: 'number', id: `party-${i}-seats`, min: 0, max: total, step: 1, value: d.seats, inputmode: 'numeric' }) as HTMLInputElement;
      seats.addEventListener('input', () => edit(i, { seats: Math.max(0, Math.min(total, Math.round(Number(seats.value) || 0))) }));
      const mine = h('input', { type: 'radio', name: 'my-party', id: `party-${i}-mine` }) as HTMLInputElement;
      mine.checked = i === ruling;
      mine.addEventListener('change', () => { ruling = i; refreshParliament(); });
      return h('li', { class: 'party-row' },
        h('div', { class: 'party-head' }, color, name,
          h('button', { type: 'button', class: 'plain small', 'aria-label': `刪除第 ${i + 1} 個政黨`, disabled: drafts.length <= PARTY_RANGE.min, onclick: () => removeParty(i) }, '刪除')),
        h('div', { class: 'party-meta' },
          h('label', { class: 'mine', for: mine.id }, mine, '我的政黨'), tag,
          h('label', { for: seats.id }, '開局席次'), seats),
        leanInput(i, 'economy'), leanInput(i, 'authority'));
    }));
    addButton.toggleAttribute('disabled', drafts.length >= PARTY_RANGE.max);
    refreshParliament();
  }
  /** 依目前的政黨重算陣營、半圓圖與開始按鈕。 */
  function refreshParliament() {
    const sum = drafts.reduce((s, d) => s + d.seats, 0);
    seatSum.textContent = sum === total ? `合計 ${sum} 席，等於國會總席次。` : `合計 ${sum} 席，國會是 ${total} 席，差 ${Math.abs(total - sum)} 席。`;
    seatSum.className = sum === total ? 'finding' : 'no';
    fitButton.hidden = sum === total;
    seatChips.forEach((c, i) => c.setAttribute('aria-pressed', String(SEAT_RANGE.quick[i] === total)));
    const blocs = assignBlocs(drafts, ruling);
    blocTags.forEach((t, i) => { t.textContent = BLOC_LABELS[blocs[i]]; t.className = `bloc-tag s-${blocs[i]}`; });
    if (sum === total && seatsOk()) {
      const parties = buildParties(drafts, ruling);
      seatArt.replaceChildren(hemicycle(parties));
      parliament.textContent = `${governmentType(Object.fromEntries((['ruling', 'ally', 'opposition', 'minor'] as const).map((p) => [p, parties[p].seats])) as Record<PartyId, number>, total)}。`;
    } else parliament.textContent = '席次合計要等於國會總席次，每個政黨也要有名字，才能開始。';
    startGuard();
  }

  // ---- 第三步：制度開關 ----
  const chamberChips = ([1, 2] as const).map((n) => h('button', {
    type: 'button', class: 'chip', id: `chambers-${n}`, onclick: () => { charter = { ...charter, chambers: n }; drawCharter(); },
  }, n === 1 ? '一院制' : '兩院制'));
  const electoralChips = ELECTORAL_IDS.map((id) => h('button', {
    type: 'button', class: 'chip', id: `electoral-${id}`, onclick: () => { charter = { ...charter, electoral: id }; drawCharter(); },
  }, ELECTORAL_NAMES[id]));
  const electoralNote = h('p', { class: 'hint', role: 'status' });
  const directSwitch = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: 'direct', 'aria-checked': 'false', 'aria-label': '公投與罷免',
    onclick: () => { charter = { ...charter, direct: !charter.direct }; drawCharter(); },
  }, '關閉');
  function drawCharter() {
    chamberChips.forEach((c, i) => c.setAttribute('aria-pressed', String(charter.chambers === i + 1)));
    electoralChips.forEach((c, i) => c.setAttribute('aria-pressed', String(charter.electoral === ELECTORAL_IDS[i])));
    electoralNote.textContent = `${ELECTORAL_NOTES[charter.electoral]}${charter.chambers === 2 ? '兩院制：險過的法案會被上院擱置兩個月。' : ''}`;
    directSwitch.setAttribute('aria-checked', String(charter.direct));
    directSwitch.textContent = charter.direct ? '開啟' : '關閉';
  }

  // ---- 第四步：DLC ----
  const hero = h('div', { class: 'hero-art' });
  const cover = h('div', { class: 'cover-box' });
  const dlcHint = h('p', { class: 'finding', role: 'status' });
  const dlcButtons = DLC_IDS.map((id, i) => h('button', {
    type: 'button', class: 'option dlc-card', 'aria-pressed': 'false', id: `dlc-${id}`,
    onclick: () => { dlc = DLC_IDS.filter((x) => (x === id ? !dlc.includes(id) : dlc.includes(x))); drawDlc(); },
  }, h('span', { class: 'dlc-no', 'aria-hidden': 'true' }, String(i + 1)),
  h('span', null, h('strong', null, DLC_NAMES[id], h('small', { class: PLAYABLE_DLC.includes(id) ? 'ready' : 'soon' }, PLAYABLE_DLC.includes(id) ? '可以玩' : '製作中')),
    h('span', null, DLC_LINES[id]), h('span', { class: 'pair' }, `建議搭配：${DLC_PAIRS[id].map((x) => DLC_NAMES[x]).join('、')}`))));
  const dlcPresets: [string, DlcId[]][] = [['全部開啟', DLC_PRESETS.all], ['只開國際', DLC_PRESETS.world], ['只開國內', DLC_PRESETS.home], ['全部關閉', []]];
  const dlcPresetButtons = dlcPresets.map(([name, ids]) => h('button', { type: 'button', class: 'chip', onclick: () => { dlc = [...ids]; drawDlc(); } }, name));
  function drawDlc() {
    dlcButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(dlc.includes(DLC_IDS[i]))));
    dlcPresetButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(dlcPresets[i][1].length === dlc.length && dlcPresets[i][1].every((x) => dlc.includes(x)))));
    const n = dlc.length;
    dlcHint.textContent = n === 0 ? '沒有勾選 DLC，就是原本的遊戲。'
      : `開了 ${n} 個，${n <= 2 ? '每月多一兩件事要處理' : n <= 4 ? '每月要處理的事明顯變多' : '每月事情很多，適合熟悉遊戲的玩家'}。封面多了 ${n} 樣東西。`;
    const label = n > 0 ? `首都全景，國會大廈前聚集著揮旗的群眾，還有${dlc.map((id) => DLC_NAMES[id]).join('、')}帶來的景物` : '首都全景，國會大廈前聚集著揮旗的群眾';
    const scene = createGame({ seed: 0 });
    cover.replaceChildren(nationScene(scene, label, dlc));
    hero.replaceChildren(nationScene(scene, label, dlc));
  }

  // ---- 劇本鎖定 ----
  const peopleField = h('fieldset', null, h('div', { class: 'chips', role: 'group', 'aria-label': '人口預設' }, presetButtons), peopleBox);
  const groupField = h('fieldset', null,
    h('div', { class: 'who-chips', role: 'group', 'aria-label': '加選的人群' }, extraButtons.map((b) => b.el)),
    h('ul', { class: 'modes' }, h('li', null, h('div', null, h('strong', null, '拆分軍公教'), h('span', null, '分成「軍人」和「教師與公務員」，政變只看軍人的支持度。')), splitSwitch)),
    groupHint);
  const seatField = h('fieldset', null,
    h('div', { class: 'seat-total' }, h('label', { for: seatInput.id }, `國會總席次（${SEAT_RANGE.min} 到 ${SEAT_RANGE.max}）`), seatInput),
    h('div', { class: 'chips five', role: 'group', 'aria-label': '常見國會規模' }, seatChips),
    h('p', { class: 'hint' }, '法案要過半（一半加一），重大改革要 57%，修憲改制要 57% 或 67%。100 席時是 51 席與 57 席。'));
  const partyField = h('fieldset', null,
    h('div', { class: 'chips', role: 'group', 'aria-label': '預設政黨體系' }, systemChips),
    h('p', { class: 'hint' }, `可以有 ${PARTY_RANGE.min} 到 ${PARTY_RANGE.max} 個政黨。電腦依立場遠近決定其他政黨是友黨、最大在野黨還是觀望。`),
    partyList, seatSum, h('div', { class: 'actions' }, addButton, fitButton));
  const charterField = h('fieldset', null,
    h('h3', null, '國會'), h('div', { class: 'chips', role: 'group', 'aria-label': '國會院數' }, chamberChips),
    h('h3', null, '選舉制度'), h('div', { class: 'chips five', role: 'group', 'aria-label': '選舉制度' }, electoralChips), electoralNote,
    h('ul', { class: 'modes' }, h('li', null, h('div', null, h('strong', null, '公投與罷免'), h('span', null, '重大改革要交付公投；信任太低時，執政黨議員可能被罷免。')), directSwitch)));
  const fixed = ['這個劇本的人口是固定的。', '這個劇本的國會是固定的：100 席、四個政黨、一院制、比例代表。'].map((t) => h('p', { class: 'hint' }, t));
  const systemNote = h('p', { class: 'hint' });
  const refresh = () => {
    const rule = scenario ? SCENARIOS[scenario] : null;
    if (scenario) {
      extras = [];
      split = rule?.split ?? false;
      regroup();
      const game = createGame({ seed: 0, scenario });
      people.reset(Object.fromEntries(groupEntries(game.groups).map(([g, x]) => [g, x.share])) as Record<GroupId, number>);
    }
    // 歷史劇本照當時的國會與政體開局，畫面上直接換成那個國會。
    if (rule?.parties) {
      drafts = rule.parties.map((d) => ({ ...d, lean: { ...d.lean } }));
      total = drafts.reduce((sum, d) => sum + d.seats, 0);
      seatInput.value = String(total);
      ruling = rule.ruling ?? 0;
      if (rule.charter) charter = { ...rule.charter };
      drawParties();
      drawCharter();
      fixed[1].textContent = `這個劇本的國會照當時的席次：${total} 席、${drafts.length} 個政黨、${charter.chambers === 1 ? '一院制' : '兩院制'}、${ELECTORAL_NAMES[charter.electoral]}。`;
    } else fixed[1].textContent = '這個劇本的國會是固定的：100 席、四個政黨、一院制、比例代表。';
    if (rule?.system) system = rule.system;
    systemNote.textContent = rule?.system ? `這個劇本的政體是${SYSTEM_NAMES[rule.system]}，執政期間可以修憲改制。` : '執政期間也可以修憲改制。';
    systemsBox.toggleAttribute('disabled', Boolean(rule?.system));
    remark();
    for (const field of [peopleField, groupField, seatField, partyField, charterField]) field.toggleAttribute('disabled', scenario !== undefined);
    for (const el of fixed) el.hidden = scenario === undefined;
    drawNation();
    drawCabinet();
    startGuard();
  };
  /** 每組圖卡的標示；兩組劇本共用一個選擇，所以選一張要重新標示全部。 */
  const marks: (() => void)[] = [];
  const remark = () => marks.forEach((m) => m());
  /** 一組單選的圖卡。 */
  const picker = <T,>(label: string, items: { id: T; name: string; scene: string; lines: (Node | string)[] }[], current: () => T, pick: (id: T) => void) => {
    const buttons = items.map((item) => h('button', { type: 'button', class: 'option', 'data-option': String(item.id ?? 'none'), onclick: () => { pick(item.id); remark(); refresh(); } },
      scenePicture(item.scene), h('span', null, h('strong', null, item.name), item.lines.map((l) => h('span', null, l)))));
    const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i].id === current())));
    marks.push(mark);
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
    ...SCENARIO_IDS.filter((id) => !SCENARIOS[id].date).map((id) => ({ id, name: SCENARIO_TEXT[id].name, scene: SCENARIO_TEXT[id].scene, lines: [SCENARIO_TEXT[id].story, h('b', null, `目標：${SCENARIO_TEXT[id].goal}`)] })),
  ], () => scenario, (id) => { scenario = id; });
  // 歷史劇本照年代排，分成三個時期，每個時期前面有一個小標題。
  const year = (id: ScenarioId) => SCENARIOS[id].date!.year * 12 + SCENARIOS[id].date!.month;
  const historyIds = SCENARIO_IDS.filter((id) => SCENARIOS[id].date).sort((a, b) => year(a) - year(b));
  const histories = picker<ScenarioId | undefined>('歷史劇本', historyIds.map((id) => ({
    id, name: SCENARIO_TEXT[id].name, scene: SCENARIO_TEXT[id].scene,
    lines: [h('small', { class: 'era' }, HISTORY_META[id]?.era ?? ''), SCENARIO_TEXT[id].story, h('b', null, `目標：${SCENARIO_TEXT[id].goal}`),
      ...(SCENARIOS[id].dlc?.length ? [h('span', null, `建議搭配：${SCENARIOS[id].dlc!.map((x) => DLC_NAMES[x]).join('、')}`)] : [])],
  })), () => scenario, (id) => { scenario = id; });
  for (const [from, to] of ERAS) {
    const first = historyIds.find((id) => SCENARIOS[id].date!.year >= from && SCENARIOS[id].date!.year <= to);
    const button = first && histories.querySelector(`[data-option="${first}"]`);
    if (button) histories.insertBefore(h('h3', { class: 'era-head' }, `${from}–${to}`), button);
  }
  const systems = picker<SystemId>('政體', SYSTEMS.map((id) => ({ id, name: SYSTEM_NAMES[id], scene: SYSTEM_TEXT[id].scene, lines: [SYSTEM_TEXT[id].note] })), () => system, (id) => { system = id; });
  const systemsBox = h('fieldset', null, systems);
  const blindSwitch = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: 'blind', 'aria-checked': 'false', 'aria-label': '盲測模式',
    onclick: () => { blind = !blind; blindSwitch.setAttribute('aria-checked', String(blind)); blindSwitch.textContent = blind ? '開啟' : '關閉'; },
  }, '關閉');

  const ENDS = { complete: '完成兩屆任期', defeat: '敗選下台', bankrupt: '讓國家破產', coup: '被政變推翻', revolution: '被革命推翻', ousted: '因醜聞被迫下台', surrender: '戰敗投降', breakup: '讓國家分裂' };
  const heirSwitch = h('button', {
    type: 'button', class: 'switch', role: 'switch', id: 'inherit', 'aria-checked': 'false', 'aria-label': '接手上一局的國家',
    onclick: () => { inheriting = !inheriting; heirSwitch.setAttribute('aria-checked', String(inheriting)); heirSwitch.textContent = inheriting ? '開啟' : '關閉'; drawNation(); drawCabinet(); },
  }, '關閉');

  const steps = [
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '你是誰'), leaders),
      h('section', { class: 'sheet' }, h('h2', null, '從哪裡開始'), scenarios),
      h('section', { class: 'sheet' }, h('h2', null, '歷史劇本'),
        h('p', { class: 'hint' }, '照真實的年代、國會與政體開局，史實事件會在當年的月份發生，但你的選擇可以讓歷史改道。結束時會對照真實的結果。'), histories),
      h('section', { class: 'sheet' },
        h('ul', { class: 'modes' }, h('li', null, h('div', null, h('strong', null, '盲測模式'), h('span', null, '不顯示精確數字，只能從民眾的語氣和新聞判斷。下台後才公布。')), blindSwitch),
          past && h('li', null, h('div', null, h('strong', null, '接手上一局的國家'), h('span', null, `前任執政 ${past.months} 個月後${ENDS[past.outcome]}。國家數值與人民立場會留下一半的影響；玩劇本時不適用。`)), heirSwitch)),
        awardList()),
      customSection()),
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '你的人民'), map, nation),
      h('section', { class: 'sheet' }, h('h2', null, '有哪些人群'), h('p', { class: 'hint' }, '六種基本人群一定有，還可以再加選。'), fixed[0], groupField),
      h('section', { class: 'sheet' }, h('h2', null, '人口比例'), peopleField)),
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '政體'), systemsBox, systemNote),
      h('section', { class: 'sheet' }, h('h2', null, '制度'), fixed[1], charterField),
      h('section', { class: 'sheet' }, h('h2', null, '國會'), seatArt, parliament, seatField, partyField),
      h('section', { class: 'sheet' },
        h('h2', null, '你的內閣'),
        h('p', { class: 'hint' }, '能力影響政策效果，清廉影響弊案機率。'),
        cabinet,
        h('button', { type: 'button', class: 'plain', id: 'reshuffle', onclick: () => { seed = newSeed(); drawCabinet(); } }, '換一批人選'))),
    h('div', { class: 'step-page' },
      h('section', { class: 'sheet' }, h('h2', null, '選 DLC'),
        h('p', { class: 'hint' }, PLAYABLE_DLC.length === DLC_IDS.length
          ? `${COUNT[DLC_IDS.length] ?? DLC_IDS.length}個 DLC 都可以玩了。每個都能單獨開關，開得越多，DLC 之間的聯動事件越多；每多選一個，封面就多一樣東西。`
          : `每個 DLC 都能單獨開關，每多選一個，封面就多一樣東西。現在可以玩的是${PLAYABLE_DLC.map((x) => `「${DLC_NAMES[x]}」`).join('、')}，其他的還在製作：勾選會記進存檔、改變封面，遊戲內容還不會變。`),
        cover, h('div', { class: 'chips', role: 'group', 'aria-label': 'DLC 組合' }, dlcPresetButtons), dlcHint,
        h('div', { class: 'options dlc-list', role: 'group', 'aria-label': 'DLC' }, dlcButtons))),
  ];
  const tabs = ['1. 總理', '2. 人民', '3. 國會', '4. DLC'].map((label, i) => h('button', { type: 'button', class: 'tab', onclick: () => go(i) }, label));
  const NEXT = ['下一步：你的人民', '下一步：組成政府', '下一步：選 DLC'];
  const bar = h('div', { class: 'bar' });
  let startEl: HTMLButtonElement | null = null;
  /** 國會還沒填好時不能開始；劇本有自己的國會。 */
  function startGuard() {
    if (startEl) startEl.disabled = !scenario && !seatsOk();
  }
  const go = (step: number) => {
    steps.forEach((el, i) => { el.hidden = i !== step; });
    tabs.forEach((el, i) => { if (i === step) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current'); });
    startEl = step < steps.length - 1 ? null : startButton();
    bar.replaceChildren(startEl ?? h('button', { type: 'button', class: 'primary', onclick: () => { go(step + 1); tabs[0].scrollIntoView(); } }, NEXT[step]));
    startGuard();
  };

  const view = h('main', { class: 'setup' },
    h('section', { class: 'hero' },
      hero,
      h('div', { class: 'hero-text' },
        h('h1', { tabindex: -1 }, '政府模擬器'),
        h('p', null, '你剛贏得大選。每個月最多批准五項政策，然後承擔後果。'),
        h('div', { class: 'actions' },
          resume && h('button', { type: 'button', class: 'primary', onclick: resume.go }, resume.label),
          h('button', { type: 'button', class: 'plain', onclick: importFile }, '匯入存檔')))),
    h('nav', { class: 'tabs', 'aria-label': '開局步驟' }, tabs),
    steps, codeSection(), bar);
  regroup();
  drawCharter();
  drawParties();
  drawDlc();
  refresh();
  go(0);
  return view;

  /** 已有進度時要按兩次才會重新開局，避免誤觸蓋掉存檔。 */
  function startButton(): HTMLButtonElement {
    let armed = !resume;
    const button = h('button', {
      type: 'button', class: 'primary', id: 'start-game',
      onclick: () => {
        if (!scenario && !seatsOk()) return;
        if (armed) start(createGame({ seed, politics: true, ...options() }));
        else {
          armed = true;
          button.textContent = '再按一次，蓋掉目前進度';
        }
      },
    }, resume ? '重新開局' : '就任，開始執政') as HTMLButtonElement;
    return button;
  }
}
