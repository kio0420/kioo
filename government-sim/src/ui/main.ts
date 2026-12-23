import './style.css';
import { h } from '../../../src/ui/dom';
import { downloadText } from '../../../src/ui/download';
import { CONFIG, drawProposals, settleMonth } from '../engine';
import type { Policy } from '../engine';
import { POLICIES, POLICY_IDS } from './content';
import { monthText } from './labels';
import { chooseView, endView, monthTitle, reportView, statusBand } from './month';
import { loadSave, parseSave, serialize, storeSave } from './save';
import type { Save } from './save';
import { setupView } from './setup';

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
  const save = loadSave(POLICY_IDS);
  show(setupView({
    resume: save && { label: `繼續，${monthText(save.phase === 'report' ? save.state.month - 1 : save.state.month)}`, go: () => play(save) },
    start: (state) => play({ state: drawProposals(state, POLICIES), report: null, phase: 'choose' }),
    importFile,
  }));
}

function play(save: Save): void {
  const { state, report, phase } = save;
  const stored = storeSave(save);
  const menu = h('details', { class: 'menu' }, h('summary', null, '選單'),
    h('div', null,
      h('button', { type: 'button', onclick: () => downloadText(`政府模擬器-第${state.month}月.json`, serialize(save), 'application/json') }, '匯出存檔'),
      h('button', { type: 'button', onclick: importFile }, '匯入存檔'),
      h('button', { type: 'button', onclick: showSetup }, '回到開局畫面')));
  const finished = state.month > CONFIG.termMonths;
  const next = finished
    ? { label: '結束任期', go: () => show(statusBand(state, '任期結束', menu), endView(state, showSetup)) }
    : { label: `看${monthText(state.month)}提案`, go: () => play({ state: drawProposals(state, POLICIES), report, phase: 'choose' }) };
  const view = phase === 'report' && report ? reportView(state, report, next) : chooseView(state, submit);
  show(statusBand(state, monthTitle(state, phase), menu), view);
  if (!stored && !warned) {
    warned = true;
    notify('瀏覽器不允許儲存，關掉頁面就會失去進度。可以用選單匯出存檔。');
  }

  function submit(picks: Policy[]): void {
    play({ ...settleMonth(state, picks), phase: 'report' });
  }
}

showSetup();
