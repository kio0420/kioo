import './style.css';
import { h } from '../../../src/ui/dom';
import { downloadText } from '../../../src/ui/download';
import { callElection, campaignIn, drawProposals, isCampaign, isOpportunistic, monthsUntilSnap, settleMonth } from '../engine';
import type { Policy } from '../engine';
import { POLICIES, POLICY_IDS } from './content';
import { campaignPanel, snapDialog } from './election';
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
  const stored = loadSave(POLICY_IDS);
  const save = stored?.state.outcome ? null : stored;
  show(setupView({
    resume: save && { label: `繼續，${monthText(save.phase === 'report' ? save.state.month - 1 : save.state.month)}`, go: () => play(save) },
    start: (state) => play({ state: drawProposals(state, POLICIES), report: null, phase: 'choose' }),
    importFile,
  }));
}

function play(save: Save): void {
  const { state, report, phase } = save;
  /** 競選期會隨著拜票更新，匯出時要用最新的狀態 */
  let current = state;
  const stored = storeSave(save);
  const choose = (next: typeof state) => play({ state: drawProposals(next, POLICIES), report, phase: 'choose' });
  const menu = h('details', { class: 'menu' }, h('summary', null, '選單'),
    h('div', null,
      !state.outcome && h('button', { type: 'button', class: 'snap', onclick: openSnap }, '提前大選'),
      h('button', { type: 'button', onclick: () => downloadText(`政府模擬器-第${state.month}月.json`, serialize({ ...save, state: current }), 'application/json') }, '匯出存檔'),
      h('button', { type: 'button', onclick: importFile }, '匯入存檔'),
      h('button', { type: 'button', onclick: showSetup }, '回到開局畫面')));

  if (phase === 'report' && report) {
    show(statusBand(state, monthTitle(state, phase), menu), reportView(state, report, state.outcome
      ? { label: '看執政總結', go: () => show(statusBand(state, '執政總結', menu), endView(state, showSetup)) }
      : { label: isCampaign(state) ? '進入選戰' : `看${monthText(state.month)}提案`, go: () => choose(state) }));
  } else {
    // 拜票只更新選戰面板，已經選的政策和捲動位置都留著。
    const slot = h('div', { class: 'slot' });
    const drawCampaign = (district?: string) => slot.replaceChildren(campaignPanel(current, (id) => {
      current = campaignIn(current, id);
      storeSave({ ...save, state: current });
      drawCampaign(id);
    }, district));
    if (isCampaign(state)) drawCampaign();
    show(statusBand(state, monthTitle(state, phase), menu),
      chooseView(state, isCampaign(state) ? slot : null, (picks: Policy[]) => play({ ...settleMonth(current, picks), phase: 'report' })));
  }
  if (!stored && !warned) {
    warned = true;
    notify('瀏覽器不允許儲存，關掉頁面就會失去進度。可以用選單匯出存檔。');
  }

  function openSnap(): void {
    menu.removeAttribute('open');
    const dialog = snapDialog(state, monthsUntilSnap(state), isOpportunistic(state), () => choose(callElection(current)));
    document.body.append(dialog);
    dialog.showModal();
  }
}

showSetup();
