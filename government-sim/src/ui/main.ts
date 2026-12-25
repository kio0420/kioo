import './style.css';
import { h } from '../../../src/ui/dom';
import { downloadText } from '../../../src/ui/download';
import { applyModes, callElection, drawProposals, inheritLaws, isCampaign, isOpportunistic, monthModes, monthsUntilSnap, settleMonth, startModes } from '../engine';
import { award } from './awards';
import { setBlind } from './blind';
import { activeModes, cheatDialog, modeOn } from './cheats';
import { timelineDialog } from './chronicle';
import { INCIDENTS, POLICIES, POLICY_IDS, useCustom } from './content';
import { deskView, newView } from './desk';
import type { DeskView } from './desk';
import { keepLegacy } from './heritage';
import { snapDialog } from './election';
import { monthText, setMinorName } from './labels';
import { endView, monthTitle, reportView, statusBand } from './month';
import { loadSave, parseSave, serialize, storeSave } from './save';
import type { Save } from './save';
import { setupView } from './setup';
import { NEW_PARTY_NAMES } from './story-events';
import { useScenarioLabels } from './history-text';

const app = document.querySelector<HTMLElement>('#app')!;
let warned = false;

function show(...views: HTMLElement[]): void {
  app.replaceChildren(...views);
  scrollTo(0, 0);
  app.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
}

function importFile(): void {
  const input = h('input', { type: 'file', accept: '.json,application/json' }) as HTMLInputElement;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const save = parseSave(await file.text(), POLICY_IDS);
    if (save) play(save);
    else notify('這個檔案不是可用的存檔。');
  });
  input.click();
}

function notify(text: string): void {
  app.querySelector('.notice')?.remove();
  app.prepend(h('p', { class: 'notice', role: 'alert' }, text));
  scrollTo(0, 0);
}

function showSetup(): void {
  setBlind(false);
  useScenarioLabels(null);
  const stored = loadSave(POLICY_IDS);
  const save = stored?.state.outcome ? null : stored;
  show(setupView({
    resume: save && { label: `繼續，${monthText(save.phase === 'report' ? save.state.month - 1 : save.state.month)}`, go: () => play(save) },
    start: (state) => { useCustom(state.custom); play({ state: drawProposals(inheritLaws(startModes(state, activeModes()), POLICIES), POLICIES), report: null, phase: 'choose' }); },
    importFile,
  }));
}

/** view 只在同一個月重畫選卡畫面時傳入，保留選好的政策與分頁。 */
function play(loaded: Save, view?: DeskView): void {
  const save = { ...loaded, state: applyModes(loaded.state, activeModes()) };
  const { state, report, phase } = save;
  useCustom(state.custom);
  keepLegacy(state);
  setBlind(state.blind === true && !state.outcome);
  setMinorName(state.politics?.party ? NEW_PARTY_NAMES[state.politics.party.group] : null);
  useScenarioLabels(state);
  const stored = storeSave(save);
  const choose = (next: typeof state) => play({ state: drawProposals(next, POLICIES), report, phase: 'choose' });
  /** 本月內的決定（事件、遊說、拜票）：重畫但留在原地。 */
  const update = (next: typeof state) => {
    const [top, focused] = [scrollY, document.activeElement?.id];
    const events = state.politics?.events.length ?? 0;
    play({ ...save, state: next.proposals.length > 0 ? next : drawProposals(next, POLICIES) }, desk);
    if ((next.politics?.events.length ?? 0) === events) {
      scrollTo(0, top);
      if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    }
  };
  const desk = view ?? newView(state);
  const menu = h('details', { class: 'menu' }, h('summary', null, '選單'),
    h('div', null,
      h('button', { type: 'button', class: 'open-timeline', onclick: openTimeline }, '時光軸'),
      !state.outcome && h('button', { type: 'button', class: 'snap', onclick: openSnap }, '提前大選'),
      !state.outcome && modeOn('menu') && h('button', { type: 'button', class: 'open-cheats', onclick: openCheats }, '作弊菜單'),
      h('button', { type: 'button', onclick: () => downloadText(`政府模擬器-第${state.month}月.json`, serialize(save), 'application/json') }, '匯出存檔'),
      h('button', { type: 'button', onclick: importFile }, '匯入存檔'),
      h('button', { type: 'button', onclick: showSetup }, '回到開局畫面')));

  if (phase === 'report' && report) {
    show(statusBand(state, monthTitle(state, phase), menu, report), reportView(state, report, state.outcome
      ? { label: '看執政總結', go: () => show(statusBand(state, '執政總結', menu), endView(state, showSetup)) }
      : { label: isCampaign(state) ? '進入選戰' : `看${monthText(state.month)}提案`, go: () => choose(state) }, award(state)));
  } else {
    show(statusBand(state, monthTitle(state, phase), menu, report),
      deskView({ state, view: desk, update, submit: (picks) => play({ ...monthModes(settleMonth(state, picks, INCIDENTS), activeModes()), phase: 'report' }) }));
  }
  if (!stored && !warned) {
    warned = true;
    notify('瀏覽器不允許儲存，關掉頁面就會失去進度。可以用選單匯出存檔。');
  }

  function openTimeline(): void {
    menu.removeAttribute('open');
    const dialog = timelineDialog(state);
    document.body.append(dialog);
    dialog.showModal();
  }

  function openCheats(): void {
    menu.removeAttribute('open');
    const dialog = cheatDialog(state, (next) => play({ ...save, state: next }, desk));
    document.body.append(dialog);
    dialog.showModal();
  }

  function openSnap(): void {
    menu.removeAttribute('open');
    const dialog = snapDialog(state, monthsUntilSnap(state), isOpportunistic(state), () => choose(callElection(state)));
    document.body.append(dialog);
    dialog.showModal();
  }
}

showSetup();
