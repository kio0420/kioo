import '../ui/style.css';
import './beta.css';
import { h } from '../../../src/ui/dom';
import type { Child } from '../../../src/ui/dom';
import { downloadText } from '../../../src/ui/download';
import {
  applyModes, callElection, campSeats, CONFIG, countVotes, drawProposals, extraVotes, inheritLaws, isCampaign, isOpportunistic, LAW_LEVELS, monthModes, monthsUntilSnap, orderBlock, orderCost, orderLaw, restraint, settleMonth, startModes, STATS,
} from '../engine';
import type { GameState, Policy } from '../engine';
import { policyScene, statIcon } from '../ui/art';
import { award } from '../ui/awards';
import { changeText, isBlind, setBlind, statText } from '../ui/blind';
import { activeModes, cheatDialog, modeOn } from '../ui/cheats';
import { timeline } from '../ui/chronicle';
import { INCIDENTS, POLICIES, POLICY_BY_ID, POLICY_IDS, useCustom } from '../ui/content';
import { alerts, billsPanel, cabinetPanel, crisisBanner, eventPanel, newView, parliamentPanel, societyPanel } from '../ui/desk';
import type { Desk, DeskView } from '../ui/desk';
import { bankPanel, censusPanel, courtPanel, developPanel, energyPanel } from '../ui/dlc-panels';
import { economyPanel } from '../ui/economy';
import { campaignPanel, snapDialog } from '../ui/election';
import { sourceName } from '../ui/events-text';
import { keepLegacy } from '../ui/heritage';
import { monthText, REGIME_NAMES, setMinorName, signed, STAT_NAMES, SYSTEM_NAMES, TIER_NAMES } from '../ui/labels';
import { endView, monthTitle, reportView, statusBand } from '../ui/month';
import { LEVEL_NAMES } from '../ui/net';
import type { Focus } from '../ui/net';
import { regionPanel } from '../ui/regions';
import { loadSave, parseSave, serialize, storeSave } from '../ui/save';
import type { Save } from '../ui/save';
import { setupView } from '../ui/setup';
import { NEW_PARTY_NAMES } from '../ui/story-events';
import { worldPanel } from '../ui/world';
import { chartsBody, sparkline } from './charts';
import { inspector } from './inspector';
import { openKeys, openMenu, openPalette } from './palette';
import type { Command } from './palette';
import { createStage } from './stage';
import { voteShow } from './vote';
import { createWindows } from './windows';
import { useScenarioLabels } from '../ui/history-text';

/** 電腦專用的 Beta 版：規則、文字與各部會面板和正式版共用，只有畫面與操作不同。 */
const KEY = 'kioo.government-sim.beta.save';
const HAND_KEYS = 'QWERTYUIOP';
const app = document.querySelector<HTMLElement>('#app')!;
/** 目前畫面收到按鍵時要做的事；開局與總結畫面沒有。 */
let onKey: ((e: KeyboardEvent) => void) | null = null;
document.addEventListener('keydown', (e) => {
  const typing = (e.target as Element).closest?.('input:not([type="range"]), textarea, select');
  if (!typing && !e.isComposing && !document.querySelector('dialog[open], .context')) onKey?.(e);
});

function toast(text: string): void {
  document.querySelector('.toast')?.remove();
  const el = h('p', { class: 'toast', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 2200);
}

function importFile(): void {
  const input = h('input', { type: 'file', accept: '.json,application/json' }) as HTMLInputElement;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const save = parseSave(await file.text(), POLICY_IDS);
    if (save?.state.politics) open(save);
    else toast('這個檔案不是可用的存檔。');
  });
  input.click();
}

function showPage(...views: HTMLElement[]): void {
  onKey = null;
  document.body.classList.remove('in-game');
  app.replaceChildren(...views);
  scrollTo(0, 0);
}

function showSetup(): void {
  setBlind(false);
  useScenarioLabels(null);
  const usable = (save: Save | null) => (save && !save.state.outcome && save.state.politics ? save : null);
  const own = usable(loadSave(POLICY_IDS, KEY));
  // Beta 還沒有進度時，可以從正式版的進度開始；正式版的存檔不會被改動。
  const save = own ?? usable(loadSave(POLICY_IDS));
  showPage(setupView({
    resume: save && { label: `${own ? '繼續' : '接續正式版的進度'}，${monthText(save.phase === 'report' ? save.state.month - 1 : save.state.month)}`, go: () => open(save) },
    start: (state) => { useCustom(state.custom); open({ state: drawProposals(inheritLaws(startModes(state, activeModes()), POLICIES), POLICIES), report: null, phase: 'choose' }); },
    importFile,
  }));
}

function open(loaded: Save): void {
  let save = loaded;
  let view: DeskView = newView(loaded.state);
  let focus: Focus | null = null;
  /** 本月的上一步；處理突發事件或結算之後清空。 */
  let undo: GameState[] = [];
  let show: ReturnType<typeof voteShow> | null = null;
  let warned = false;

  const top = h('header', { class: 'top' });
  const dock = h('nav', { class: 'dock', 'aria-label': '部會視窗' });
  const side = h('aside', { class: 'side', 'aria-label': '內容' });
  const hand = h('section', { class: 'deck', 'aria-label': '本月提案' });
  const war = h('div', { class: 'war-room' });
  const modal = h('div', { class: 'modal' });
  const modes = h('div', { class: 'modes' });
  const stage = createStage({ select, menu: lawMenu });
  const area = h('div', { class: 'area-wins' });
  const hint = h('div', { class: 'zoomer' }, h('button', { type: 'button', 'aria-label': '縮小', onclick: () => stage.zoom(0.8) }, '－'), h('button', { type: 'button', onclick: () => stage.fit() }, '全景'), h('button', { type: 'button', 'aria-label': '放大', onclick: () => stage.zoom(1.25) }, '＋'), h('span', { class: 'key-note' }, '虛線是還沒生效，線越粗影響越大'));
  const field = h('div', { class: 'field-main' }, stage.el, war, modes, hint, modal);
  const shell = h('div', { class: 'shell' }, top, dock, field, side, hand, area);

  const desk = (): Desk => ({ state: save.state, view, update, submit: () => endMonth() });
  const panel = (el: HTMLElement | HTMLElement[]): Child[] => (Array.isArray(el) ? el : [el]);
  const redrawBills = () => { const bills = parliamentPanel(desk(), () => windows.refresh()); return [bills, ...(save.state.ext?.court ? [courtPanel(save.state, update)] : [])]; };
  const specs: { id: string; title: string; width: number; height: number; body: () => Child[] }[] = [
    { id: 'parliament', title: '國會', width: 620, height: 640, body: redrawBills },
    { id: 'economy', title: '財經', width: 560, height: 620, body: () => panel([economyPanel(save.state, update), ...(save.state.ext?.bank ? [bankPanel(save.state, update)] : []), ...(save.state.ext?.energy ? [energyPanel(save.state, update)] : []), ...(save.state.ext?.develop ? [developPanel(save.state, update)] : [])]) },
    { id: 'world', title: '外交', width: 560, height: 560, body: () => panel(worldPanel(save.state, update)) },
    { id: 'regions', title: '地方', width: 560, height: 640, body: () => panel(regionPanel(save.state, (next, district) => { view.district = district; update(next); }, view.district)) },
    { id: 'society', title: '社會', width: 860, height: 640, body: () => [...societyPanel(desk()), ...(save.state.ext?.census ? [censusPanel(save.state, update)] : [])] },
    { id: 'cabinet', title: '內閣', width: 640, height: 600, body: () => panel(cabinetPanel(desk())) },
    { id: 'charts', title: '數據', width: 760, height: 620, body: () => chartsBody(save.state) },
    { id: 'timeline', title: '時光軸', width: 620, height: 620, body: () => [timeline(save.state)] },
    { id: 'bills', title: '提案全文', width: 900, height: 660, body: () => panel(billsPanel(desk(), view.picked, toggle)) },
  ];
  const windows = createWindows(area, specs, () => drawDock());

  function play(next: Save): void {
    save = { ...next, state: applyModes(next.state, activeModes()) };
    const { state } = save;
    useCustom(state.custom);
    keepLegacy(state);
    setBlind(state.blind === true && !state.outcome);
    setMinorName(state.politics?.party ? NEW_PARTY_NAMES[state.politics.party.group] : null);
    useScenarioLabels(state);
    if (!storeSave(save, KEY) && !warned) {
      warned = true;
      toast('瀏覽器不允許儲存，關掉頁面就會失去進度。可以用選單匯出存檔。');
    }
    render();
  }

  /** 本月內的決定：換成新的狀態並重畫，可以復原。 */
  function update(next: GameState): void {
    const events = (s: GameState) => s.politics!.events.length;
    if (events(next) === events(save.state)) undo.push(save.state); else undo = [];
    play({ ...save, state: next.proposals.length > 0 ? next : drawProposals(next, POLICIES) });
  }
  function takeBack(): void {
    const last = undo.pop();
    if (last) { play({ ...save, state: last }); toast('已復原。'); } else toast('這個月沒有可以復原的決定。');
  }
  function begin(next: GameState): void {
    view = newView(next);
    focus = null;
    undo = [];
    play({ state: drawProposals(next, POLICIES), report: save.report, phase: 'choose' });
  }

  function select(next: Focus | null): void {
    focus = next;
    if (next && view.tab === 'war') { view.tab = 'net'; drawModes(); }
    drawStage();
    drawSide();
  }
  function toggle(id: string): boolean {
    if (view.picked.has(id)) view.picked.delete(id);
    else if (view.picked.size < CONFIG.picksPerMonth) view.picked.add(id);
    else { toast('已經選滿五項，先取消一項再換。'); return false; }
    if (view.picked.has(id) && POLICY_BY_ID.get(id)?.tier !== 'measure') view.bill = id;
    focus = view.picked.has(id) ? { kind: 'card', id } : focus?.kind === 'card' && focus.id === id ? null : focus;
    drawStage();
    drawSide();
    drawHand();
    windows.refresh();
    return view.picked.has(id);
  }

  function endMonth(): void {
    if (save.phase === 'report') { afterReport(); return; }
    if (save.state.politics!.events.length > 0) {
      toast('先處理突發事件，才能結束本月。');
      modal.querySelector<HTMLElement>('button')?.focus();
      return;
    }
    const before = save.state;
    const picks = before.proposals.flatMap((id) => (view.picked.has(id) ? POLICY_BY_ID.get(id) ?? [] : []));
    const result = monthModes(settleMonth(before, picks, INCIDENTS), activeModes());
    const finish = () => {
      show?.el.remove();
      show = null;
      focus = null;
      undo = [];
      view = newView(result.state);
      play({ ...result, phase: 'report' });
    };
    if (result.report.votes.length === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
    show = voteShow(before, result.report, finish);
    shell.append(show.el);
  }
  function afterReport(): void {
    if (save.state.outcome) showEnd(); else begin(save.state);
  }
  function showEnd(): void {
    showPage(statusBand(save.state, '執政總結', h('span', null)), endView(save.state, showSetup));
  }

  // ---- 選單與搜尋 ----

  function lawMenu(id: string, x: number, y: number): void {
    if (save.phase === 'report') return;
    const { state } = save;
    const law = state.politics!.laws[id];
    const order = state.politics!.orders[id];
    select({ kind: 'law', id });
    const why = { unavailable: '', campaign: '國會休會', waiting: '還沒生效', recent: '剛調整過', same: '目前力度', capital: '資本不足' };
    const item = (label: string, next: typeof LAW_LEVELS[number] | 'repeal') => {
      const block = orderBlock(state, id, next);
      return { label, note: block ? why[block] : `資本 −${orderCost(law, next)}`, off: block !== null || order === next, run: () => update(orderLaw(state, id, next)) };
    };
    openMenu(x, y, sourceName(id), [
      ...(order !== undefined ? [{ label: '取消這次調整', note: '退回資本', off: false, run: () => update(orderLaw(state, id, null)) }] : []),
      ...LAW_LEVELS.map((level) => item(LEVEL_NAMES[level], level)), item('廢止', 'repeal'),
      { label: '移到畫面中央', off: false, run: () => stage.center({ kind: 'law', id }) }]);
  }

  const menuItems = (): Command[] => {
    const { state } = save;
    return [
      { name: '復原', note: 'Ctrl+Z', run: takeBack },
      ...(state.outcome || isCampaign(state) || save.phase === 'report' ? [] : [{ name: '提前大選', note: '開始兩個月的競選', run: openSnap }]),
      ...(modeOn('menu') && !state.outcome && save.phase === 'choose' ? [{ name: '作弊菜單', note: '直接改數值', run: openCheats }] : []),
      { name: '排列視窗', note: 'G', run: windows.tile },
      { name: '快速鍵說明', note: '?', run: openKeys },
      { name: '匯出存檔', note: '存成檔案', run: () => downloadText(`政府模擬器-第${state.month}月.json`, serialize(save), 'application/json') },
      { name: '匯入存檔', note: '從檔案讀取', run: importFile },
      { name: '回到開局畫面', note: '進度會保留', run: showSetup },
    ];
  };
  function search(): void {
    const { state } = save;
    const go = (f: Focus) => () => { select(f); stage.center(f); };
    openPalette([
      ...specs.map((s, i) => ({ name: s.title, note: `視窗，按 ${(i + 1) % 10}`, run: () => windows.show(s.id) })),
      ...(save.phase === 'choose' ? state.proposals.flatMap((id) => { const p = POLICY_BY_ID.get(id); return p ? [{ name: p.title, note: `本月提案，${TIER_NAMES[p.tier]}`, run: () => select({ kind: 'card', id }) }] : []; }) : []),
      ...STATS.map((s) => ({ name: STAT_NAMES[s], note: '國家數值', run: go({ kind: 'stat', id: s }) })),
      ...Object.keys(state.politics!.laws).map((id) => ({ name: sourceName(id), note: '施行中的法律', run: go({ kind: 'law', id }) })),
      ...menuItems(),
    ]);
  }
  function openSnap(): void {
    const { state } = save;
    const dialog = snapDialog(state, monthsUntilSnap(state), isOpportunistic(state), () => begin(callElection(state)));
    document.body.append(dialog);
    dialog.showModal();
  }
  function openCheats(): void {
    const dialog = cheatDialog(save.state, (next) => { undo = []; play({ ...save, state: next }); });
    document.body.append(dialog);
    dialog.showModal();
  }

  // ---- 重畫 ----

  function render(): void {
    const { report, phase } = save;
    const reporting = phase === 'report' && report !== null;
    shell.classList.toggle('report', reporting);
    drawTop();
    drawDock();
    drawModes();
    drawStage();
    drawSide();
    drawHand();
    windows.refresh();
    const event = reporting ? null : eventPanel(desk());
    modal.replaceChildren(...(event ? [event] : []));
  }

  function drawTop(): void {
    const { state, report, phase } = save;
    const p = state.politics!;
    const delta = (s: (typeof STATS)[number]) => {
      const n = report?.changes.filter((c) => c.kind === 'stat' && c.key === s).reduce((sum, c) => sum + c.delta, 0) ?? 0;
      return Math.abs(n) >= 0.05 && h('small', { class: n > 0 ? 'up' : 'down' }, changeText(n));
    };
    const facts: [string, string | number][] = [['任期', `${state.month - state.lastElection} / ${CONFIG.termMonths}`], ['執政席次', campSeats(state.parties)], ['政治資本', p.capital]];
    top.replaceChildren(
      h('h1', { tabindex: -1 }, monthTitle(state, phase)),
      h('p', { class: 'regime' }, `${SYSTEM_NAMES[p.system]}${p.cohabiting ? '，共治中' : ''}`, h('br', null), REGIME_NAMES[p.regime]),
      h('ul', { class: 'gauges' }, STATS.map((s) => h('li', null, h('button', { type: 'button', id: `top-${s}`, class: state.stats[s] < (s === 'treasury' ? 0 : 35) ? 'low' : '', onclick: () => select({ kind: 'stat', id: s }), onmouseenter: () => stage.preview({ kind: 'stat', id: s }), onmouseleave: () => stage.preview(null) },
        h('span', null, statIcon(s), STAT_NAMES[s]), h('strong', null, statText(state.stats[s]), delta(s)), sparkline(state, s))))),
      h('dl', { class: 'top-facts' }, facts.map(([name, n]) => h('div', null, h('dt', null, name), h('dd', null, n)))),
      h('button', { type: 'button', class: 'top-button', id: 'open-search', onclick: search }, '搜尋', h('kbd', null, '/')),
      h('button', { type: 'button', class: 'top-button', id: 'open-menu', 'aria-haspopup': 'menu', onclick: (e: MouseEvent) => { const box = (e.currentTarget as Element).getBoundingClientRect(); openMenu(box.right - 220, box.bottom + 6, '選單', menuItems().map((c) => ({ label: c.name, note: c.note, off: false, run: c.run }))); } }, '選單'));
  }
  function drawDock(): void {
    dock.replaceChildren(...specs.map((s, i) => h('button', { type: 'button', id: `dock-${s.id}`, 'aria-pressed': String(windows?.isOpen(s.id) ?? false), onclick: () => windows.toggle(s.id) }, h('strong', null, s.title), h('kbd', null, (i + 1) % 10))));
  }
  function drawModes(): void {
    const { state } = save;
    const fighting = isCampaign(state) && save.phase === 'choose';
    const on = fighting && view.tab === 'war';
    shell.classList.toggle('at-war', on);
    modes.replaceChildren(...(fighting ? (['war', 'net'] as const).map((m) => h('button', { type: 'button', class: 'chip', id: `mode-${m}`, 'aria-pressed': String((view.tab === 'war') === (m === 'war')), onclick: () => { view.tab = m; drawModes(); } }, m === 'war' ? '選戰地圖' : '國政網')) : []));
    const scroll = war.scrollTop;
    war.replaceChildren(...(on ? [...alerts(state), campaignPanel(state, (next, district) => { view.district = district; update(next); }, view.district)] : []));
    war.scrollTop = scroll;
  }
  function drawStage(): void {
    const { state, report, phase } = save;
    stage.render(state, phase === 'choose' ? view.picked : new Set(), focus, phase === 'report' ? report?.changes ?? null : null);
  }
  function drawSide(): void {
    const { state, report, phase } = save;
    const focused = side.contains(document.activeElement) ? document.activeElement?.id : null;
    if (phase === 'report' && report) {
      if (side.dataset.report === String(report.month)) return;
      side.dataset.report = String(report.month);
      side.replaceChildren(reportView(state, report, { label: state.outcome ? '看執政總結' : isCampaign(state) ? '進入選戰' : `進入${monthText(state.month)}`, go: afterReport }, award(state)));
      side.scrollTop = 0;
      return;
    }
    delete side.dataset.report;
    const crisis = crisisBanner(state);
    side.replaceChildren(...(crisis ? [crisis] : []), ...alerts(state), ...inspector(state, focus, view.picked, { update, select, toggle, lobby: (id) => { view.bill = id; windows.show('parliament'); windows.refresh(); } }));
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  }

  function drawHand(): void {
    if (save.phase === 'report') { hand.replaceChildren(); return; }
    const { state } = save;
    const { picked } = view;
    const active = hand.contains(document.activeElement) ? document.activeElement?.id : null;
    const cards = state.proposals.flatMap((id) => POLICY_BY_ID.get(id) ?? []);
    const cost = cards.filter((p) => picked.has(p.id) && p.implementationMonths === 0).reduce((sum, p) => sum + (p.effects.treasury ?? 0), 0);
    const income = state.stats.economy / CONFIG.taxDivisor - (state.month >= CONFIG.decay.fromMonth ? CONFIG.upkeep : 0);
    const bonus = restraint(picked.size);
    const pending = state.politics!.events.length;
    hand.classList.toggle('full', picked.size === CONFIG.picksPerMonth);
    hand.replaceChildren(h('ul', { class: 'fan' }, cards.map((p, i) => h('li', null, handCard(state, p, i)))),
      h('div', { class: 'finish' },
        h('p', { class: 'slots', role: 'img', 'aria-label': `已選 ${picked.size} / ${CONFIG.picksPerMonth}` }, Array.from({ length: CONFIG.picksPerMonth }, (_, i) => h('span', { class: i < picked.size ? 'on' : '' }))),
        h('p', null, isBlind() ? `國庫${statText(state.stats.treasury)}` : `國庫本月 ${signed(cost + income)}`, bonus > 0 && h('span', null, `少選 ${CONFIG.picksPerMonth - picked.size} 項，資本 +${bonus}`)),
        h('button', { type: 'button', class: 'primary', id: 'end-month', onclick: endMonth }, pending > 0 ? '先處理突發事件' : isCampaign(state) ? '送出政策' : '結束本月', h('kbd', null, 'N'))));
    if (active) document.getElementById(active)?.focus({ preventScroll: true });
  }

  /** 手上的一張提案：點一下或拖到國政網上就選進本月。 */
  function handCard(state: GameState, p: Policy, i: number): HTMLElement {
    const need = p.tier === 'measure' ? null : CONFIG.threshold[p.tier];
    const votes = need === null ? 0 : Math.floor(countVotes(p, state.parties) + extraVotes(state, p));
    const money = p.effects.treasury ?? 0;
    let dragged = false;
    const card = h('button', {
      type: 'button', class: `play t-${p.crisis ? 'urgent' : p.tier}`, id: `hand-${p.id}`, 'data-id': p.id, 'aria-pressed': String(view.picked.has(p.id)),
      onclick: () => { if (!dragged) toggle(p.id); },
      oncontextmenu: (e: MouseEvent) => { e.preventDefault(); select({ kind: 'card', id: p.id }); },
      onmouseenter: () => { stage.preview({ kind: 'card', id: p.id }); preview(p.id); }, onmouseleave: () => { stage.preview(null); preview(null); },
      onfocus: () => stage.preview({ kind: 'card', id: p.id }), onblur: () => stage.preview(null),
    }, policyScene(p), HAND_KEYS[i] && h('kbd', null, HAND_KEYS[i]), h('strong', null, p.title),
      h('small', null, p.crisis ? '危機應變' : TIER_NAMES[p.tier], money !== 0 && h('b', { class: money > 0 ? 'up' : 'down' }, `國庫${isBlind() ? (money > 0 ? '＋' : '－') : ` ${signed(money)}`}`)),
      need !== null && h('small', { class: votes >= need ? 'ok' : 'no' }, isBlind() ? (votes >= need ? '可能會過' : '恐怕不過') : `${votes} / ${need} 票`));
    card.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragged = false;
      let ghost: HTMLElement | null = null;
      const move = (m: PointerEvent) => {
        if (!ghost && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 8) return;
        if (!ghost) {
          dragged = true;
          ghost = card.cloneNode(true) as HTMLElement;
          ghost.removeAttribute('id');
          ghost.classList.add('ghost');
          ghost.style.width = `${card.offsetWidth}px`;
          document.body.append(ghost);
          shell.classList.add('dropping');
        }
        ghost.style.transform = `translate(${m.clientX - card.offsetWidth / 2}px, ${m.clientY - 50}px) rotate(-3deg)`;
      };
      const stop = (m: PointerEvent) => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', stop);
        removeEventListener('pointercancel', stop);
        if (!ghost) return;
        ghost.remove();
        shell.classList.remove('dropping');
        if (m.type === 'pointerup' && m.clientY < hand.getBoundingClientRect().top && !view.picked.has(p.id)) toggle(p.id);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', stop);
      addEventListener('pointercancel', stop);
    });
    return card;
  }
  let wait = 0;
  /** 滑過手牌時，右邊先顯示這張卡的內容；離開後回到選定的項目。 */
  function preview(id: string | null): void {
    clearTimeout(wait);
    wait = window.setTimeout(() => {
      if (save.phase !== 'choose' || !shell.isConnected) return;
      const kept = focus;
      if (id) focus = { kind: 'card', id };
      drawSide();
      focus = kept;
    }, id ? 90 : 260);
  }

  function keys(e: KeyboardEvent): void {
    if (e.repeat) return;
    if (show) {
      if (e.code === 'KeyN' || e.code === 'Space') { e.preventDefault(); show.next(); }
      if (e.key === 'Escape') show.skip();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ' && save.phase === 'choose') { e.preventDefault(); takeBack(); }
      if (e.code === 'KeyK') { e.preventDefault(); search(); }
      return;
    }
    if (e.altKey) return;
    const letter = e.code.startsWith('Key') ? HAND_KEYS.indexOf(e.code[3]) : -1;
    const digit = /^Digit(\d)$/.exec(e.code);
    if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) { e.preventDefault(); openKeys(); }
    else if (e.code === 'Slash') { e.preventDefault(); search(); }
    else if (e.code === 'KeyN') endMonth();
    else if (e.code === 'KeyF') stage.fit();
    else if (e.code === 'KeyG') windows.tile();
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') stage.zoom(1.25);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') stage.zoom(0.8);
    else if (e.key === 'Escape') { if (!windows.closeTop()) select(null); }
    else if (digit) { const spec = specs[(Number(digit[1]) + 9) % 10]; if (spec) windows.toggle(spec.id); }
    else if (letter >= 0 && save.phase === 'choose' && save.state.proposals[letter]) toggle(save.state.proposals[letter]);
  }

  document.body.classList.add('in-game');
  app.replaceChildren(shell);
  onKey = keys;
  play(loaded);
  windows.restore();
  top.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
}

showSetup();
