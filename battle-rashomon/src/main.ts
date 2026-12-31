import './styles/main.css';
import './styles/historian.css';
import './styles/patterns.css';
import {
  DEFAULT_BATTLE_ID,
  isSupportedBattleId,
  loadBattleById,
  type BattleDataset,
  type BattleId,
} from './data/loadBattle';
import {
  createInitialHistorianState,
  loadHistorianCases,
  resetHistorianCase,
  revealHistorianAnswer,
  revealNextClue,
  selectHistorianCase,
  updateHistorianEstimate,
} from './domain/historianScoring';
import { buildBattleReadingModel, type BattleReadingModel } from './ui/model';
import {
  renderApp,
  type AppUiState,
  type DisplayMode,
  type ViewMode,
} from './ui/renderApp';

const app = document.querySelector<HTMLDivElement>('#app');

function readBattleIdFromUrl(): BattleId {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('battle');
  if (raw && isSupportedBattleId(raw)) {
    return raw;
  }
  return DEFAULT_BATTLE_ID;
}

function readViewModeFromUrl(): ViewMode {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'discrepancy' || view === 'historian' || view === 'patterns') {
    return view;
  }
  return 'reading';
}

function syncUrlQuery(battleId: BattleId, viewMode: ViewMode, mode: 'push' | 'replace'): void {
  const url = new URL(window.location.href);
  url.searchParams.set('battle', battleId);
  if (viewMode === 'reading') {
    url.searchParams.delete('view');
  } else {
    url.searchParams.set('view', viewMode);
  }
  if (mode === 'push') {
    window.history.pushState({ battleId, viewMode }, '', url.toString());
  } else {
    window.history.replaceState({ battleId, viewMode }, '', url.toString());
  }
}

if (app) {
  let currentBattleId: BattleId = readBattleIdFromUrl();
  let dataset: BattleDataset = loadBattleById(currentBattleId);
  let model: BattleReadingModel = buildBattleReadingModel(dataset);
  const historianCases = loadHistorianCases();

  const state: AppUiState = {
    viewMode: readViewModeFromUrl(),
    displayMode: 'bilingual',
    showAssessments: false,
    activeEventId: model.rows[0]?.event.id ?? null,
    selectedClaimId: null,
    historianCases,
    historianState: createInitialHistorianState(historianCases),
  };

  function syncDocumentTitle(): void {
    const suffixMap: Record<ViewMode, string> = {
      reading: '雙邊檔案並排對照',
      discrepancy: '落差表與膨脹倍數',
      historian: '史家模式',
      patterns: '誇大原因與膨脹規律',
    };
    const suffix = suffixMap[state.viewMode ?? 'reading'];
    document.title = `戰史羅生門｜${dataset.battle.title}${suffix}`;
  }

  function syncBodyScrollLock(): void {
    if (state.selectedClaimId) {
      document.body.classList.add('drawer-open');
    } else {
      document.body.classList.remove('drawer-open');
    }
  }

  function render(): void {
    if (!app) return;
    app.innerHTML = renderApp(model, dataset, state);
    syncDocumentTitle();
    syncBodyScrollLock();
  }

  function switchBattle(nextBattleId: BattleId, updateHistory: boolean): void {
    if (nextBattleId === currentBattleId) return;
    currentBattleId = nextBattleId;
    dataset = loadBattleById(currentBattleId);
    model = buildBattleReadingModel(dataset);
    state.selectedClaimId = null;
    state.activeEventId = model.rows[0]?.event.id ?? null;
    if (updateHistory) {
      syncUrlQuery(currentBattleId, state.viewMode ?? 'reading', 'push');
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setActiveEvent(eventId: string): void {
    if (state.activeEventId === eventId) return;
    state.activeEventId = eventId;
    app?.querySelectorAll<HTMLElement>('[data-event-row]').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.eventRow === eventId);
    });
    app?.querySelectorAll<HTMLElement>('[data-action="jump-event"]').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.eventId === eventId);
    });
  }

  app.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement | null;
    if (!target || !target.dataset.historianInput || !state.historianState) return;

    const minInput = app.querySelector<HTMLInputElement>('[data-historian-input="min"]');
    const maxInput = app.querySelector<HTMLInputElement>('[data-historian-input="max"]');
    const minVal = Number(minInput?.value ?? state.historianState.estimate.min);
    const maxVal = Number(maxInput?.value ?? state.historianState.estimate.max);
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return;

    state.historianState = updateHistorianEstimate(state.historianState, minVal, maxVal);
    const activeCase = historianCases.find((c) => c.id === state.historianState?.activeCaseId);
    if (!activeCase) return;

    const est = state.historianState.estimate;
    const readout = app.querySelector<HTMLElement>('.historian-current-readout');
    if (readout) {
      readout.textContent =
        est.min === est.max
          ? `${est.min.toLocaleString('en-US')} ${activeCase.unit_label}`
          : `${est.min.toLocaleString('en-US')} – ${est.max.toLocaleString('en-US')} ${activeCase.unit_label}`;
    }
    const bar = app.querySelector<HTMLElement>('.historian-scale-user');
    const bounds = activeCase.slider_bounds;
    if (bar && bounds.max > bounds.min) {
      const clampPct = (v: number) =>
        Number(
          (((Math.max(bounds.min, Math.min(bounds.max, v)) - bounds.min) / (bounds.max - bounds.min)) * 100).toFixed(2),
        );
      const left = clampPct(est.min);
      const right = clampPct(est.max);
      bar.style.left = `${left}%`;
      bar.style.width = `${Math.max(1.5, right - left)}%`;
    }
  });

  app.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const claimBtn = target.closest<HTMLElement>('[data-claim-id]');
    if (claimBtn && claimBtn.dataset.claimId) {
      const claimId = claimBtn.dataset.claimId;
      state.selectedClaimId = state.selectedClaimId === claimId ? null : claimId;
      render();
      if (state.selectedClaimId) {
        const drawer = app.querySelector<HTMLElement>('.inspection-drawer');
        drawer?.scrollTo({ top: 0 });
      }
      return;
    }

    const actionEl = target.closest<HTMLElement>('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'switch-battle') {
      const battleId = actionEl.dataset.battleId;
      if (battleId && isSupportedBattleId(battleId)) {
        switchBattle(battleId, true);
      }
      return;
    }

    if (action === 'set-view-mode') {
      const view = actionEl.dataset.view as ViewMode | undefined;
      if (view && view !== state.viewMode) {
        state.viewMode = view;
        syncUrlQuery(currentBattleId, view, 'push');
        render();
      }
      return;
    }

    if (action === 'jump-battle-discrepancy') {
      const battleId = actionEl.dataset.battleId;
      if (battleId && isSupportedBattleId(battleId)) {
        currentBattleId = battleId;
        dataset = loadBattleById(currentBattleId);
        model = buildBattleReadingModel(dataset);
        state.selectedClaimId = null;
        state.activeEventId = model.rows[0]?.event.id ?? null;
        state.viewMode = 'discrepancy';
        syncUrlQuery(currentBattleId, 'discrepancy', 'push');
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (action === 'historian-select-case' && state.historianState) {
      const caseId = actionEl.dataset.caseId;
      if (caseId) {
        state.historianState = selectHistorianCase(state.historianState, caseId, historianCases);
        render();
      }
      return;
    }

    if (action === 'historian-next-clue' && state.historianState) {
      state.historianState = revealNextClue(state.historianState, historianCases);
      render();
      return;
    }

    if (action === 'historian-reveal' && state.historianState) {
      state.historianState = revealHistorianAnswer(state.historianState, historianCases);
      render();
      return;
    }

    if (action === 'historian-reset' && state.historianState) {
      state.historianState = resetHistorianCase(state.historianState, historianCases);
      render();
      return;
    }

    if (action === 'close-drawer') {
      if (state.selectedClaimId !== null) {
        state.selectedClaimId = null;
        render();
      }
      return;
    }

    if (action === 'set-display-mode') {
      const mode = actionEl.dataset.mode as DisplayMode | undefined;
      if (mode && mode !== state.displayMode) {
        state.displayMode = mode;
        render();
      }
      return;
    }

    if (action === 'toggle-assessments') {
      state.showAssessments = !state.showAssessments;
      render();
      return;
    }

    if (action === 'focus-event' || action === 'jump-event') {
      const eventId = actionEl.dataset.eventId;
      if (eventId) {
        setActiveEvent(eventId);
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.selectedClaimId !== null) {
      state.selectedClaimId = null;
      render();
    }
  });

  window.addEventListener('popstate', () => {
    const nextBattleId = readBattleIdFromUrl();
    const nextView = readViewModeFromUrl();
    const battleChanged = nextBattleId !== currentBattleId;
    const viewChanged = nextView !== state.viewMode;
    if (!battleChanged && !viewChanged) return;

    if (battleChanged) {
      currentBattleId = nextBattleId;
      dataset = loadBattleById(currentBattleId);
      model = buildBattleReadingModel(dataset);
      state.selectedClaimId = null;
      state.activeEventId = model.rows[0]?.event.id ?? null;
    }
    state.viewMode = nextView;
    render();
  });

  syncUrlQuery(currentBattleId, state.viewMode ?? 'reading', 'replace');
  render();
}
