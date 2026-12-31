import { INTERNAL_RECORD_CAVEAT } from '../domain/comparability';
import {
  listBattleSummaries,
  type BattleDataset,
  type BattleTabSummary,
} from '../data/loadBattle';
import type { AssessmentRecord, ClaimRecord, ExcerptRecord } from '../types/schema';
import { escapeHtml } from './escape';
import {
  buildClaimInspection,
  buildDiscrepancyRows,
  formatClaimStance,
  formatConsensusLabel,
  formatPurposeLabel,
  formatTopicLabel,
  formatUnitLabel,
  formatValueRange,
  getSideShortName,
  type AlignedEventRow,
  type BattleReadingModel,
} from './model';
import {
  loadHistorianCases,
  createInitialHistorianState,
  type HistorianCase,
  type HistorianSessionState,
} from '../domain/historianScoring';
import { loadAllBattles } from '../data/loadBattle';
import { renderDiscrepancyView } from './renderDiscrepancy';
import { renderInspectionDrawer } from './renderDrawer';
import { renderHistorianView } from './renderHistorian';
import { renderPatternsView } from './renderPatterns';

export type DisplayMode = 'bilingual' | 'zh_only';
export type ViewMode = 'reading' | 'discrepancy' | 'historian' | 'patterns';

export interface AppUiState {
  viewMode?: ViewMode;
  displayMode: DisplayMode;
  showAssessments: boolean;
  activeEventId: string | null;
  selectedClaimId: string | null;
  historianState?: HistorianSessionState;
  historianCases?: HistorianCase[];
}

function renderBattleTabs(
  battles: BattleTabSummary[],
  activeBattleId: string,
): string {
  return `
    <nav class="battle-tabs-bar" aria-label="戰役檔案夾切換">
      <div class="battle-tabs-bar__inner" role="tablist" aria-label="選擇戰役">
        ${battles
          .map((item) => {
            const isActive = item.id === activeBattleId;
            return `
              <button
                type="button"
                role="tab"
                class="battle-tab ${isActive ? 'is-active' : ''}"
                data-action="switch-battle"
                data-battle-id="${escapeHtml(item.id)}"
                aria-selected="${isActive ? 'true' : 'false'}"
              >
                <span class="battle-tab__top">
                  <span class="battle-tab__year mono">${escapeHtml(item.year)}</span>
                  <span class="battle-tab__codes mono">${escapeHtml(item.sidesCode)}</span>
                </span>
                <span class="battle-tab__title">${escapeHtml(item.shortTitle)}</span>
                <span class="battle-tab__sides">${escapeHtml(item.sidesLabel)}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    </nav>
  `;
}

function renderExcerptCard(
  excerpt: ExcerptRecord,
  dataset: BattleDataset,
  displayMode: DisplayMode,
): string {
  const source = dataset.sourceById.get(excerpt.source_id);
  const isSecondary = source?.source_tier === 'secondary_quoted';
  const sideShort = getSideShortName(dataset.battle, excerpt.side);
  const purposeLabel = formatPurposeLabel(excerpt.purpose);

  return `
    <article class="excerpt-sheet excerpt-sheet--${excerpt.side}" data-excerpt-id="${escapeHtml(excerpt.id)}">
      <header class="excerpt-sheet__header">
        <div class="excerpt-sheet__badges">
          <span class="side-tag side-tag--${excerpt.side}">${escapeHtml(sideShort)}</span>
          <span class="purpose-tag purpose-tag--${excerpt.purpose}">${escapeHtml(purposeLabel)}</span>
          ${isSecondary ? '<span class="badge-secondary-quoted">二手轉引</span>' : ''}
        </div>
        <div class="excerpt-sheet__meta-right">
          <span class="mono excerpt-sheet__date">${escapeHtml(excerpt.made_on)}</span>
          <span class="mono excerpt-sheet__id">${escapeHtml(excerpt.id)}</span>
        </div>
      </header>
      <div class="excerpt-sheet__doctype">${escapeHtml(excerpt.doc_type)}</div>
      <div class="excerpt-sheet__body">
        ${
          displayMode === 'bilingual'
            ? `<p class="excerpt-original" lang="${escapeHtml(excerpt.original_lang)}">${escapeHtml(excerpt.original_text)}</p>`
            : ''
        }
        <p class="excerpt-translation">${escapeHtml(excerpt.translation_zh)}</p>
      </div>
      <footer class="excerpt-sheet__footer">
        <span class="excerpt-translator">${escapeHtml(excerpt.translator_note)}</span>
        <span class="excerpt-citation">${escapeHtml(excerpt.citation_location)}</span>
      </footer>
    </article>
  `;
}

function renderMissingSideStamp(sideLabel: string): string {
  return `
    <div class="missing-record-stamp" role="note" aria-label="${escapeHtml(sideLabel)}對側無對應紀錄">
      <div class="missing-record-stamp__frame">
        <span class="missing-record-stamp__title">對側無對應紀錄</span>
        <span class="missing-record-stamp__sub">${escapeHtml(sideLabel)}檔案於此事件無直接對應短摘</span>
      </div>
    </div>
  `;
}

function renderClaimButton(
  claim: ClaimRecord,
  dataset: BattleDataset,
  selectedClaimId: string | null,
): string {
  const source = dataset.sourceById.get(claim.source_id);
  const isSecondary = source?.source_tier === 'secondary_quoted';
  const valueText = formatValueRange(claim.value);
  const unitText = formatUnitLabel(claim.unit);
  const stanceText = formatClaimStance(claim);
  const purposeText = formatPurposeLabel(claim.purpose);
  const topicText = formatTopicLabel(claim.topic);
  const isSelected = selectedClaimId === claim.id;

  return `
    <button
      type="button"
      class="claim-chip claim-chip--${claim.claimed_by} ${isSelected ? 'is-selected' : ''}"
      data-claim-id="${escapeHtml(claim.id)}"
      aria-pressed="${isSelected ? 'true' : 'false'}"
    >
      <span class="claim-chip__top">
        <span class="claim-chip__value mono">${escapeHtml(valueText)}</span>
        ${claim.value.min !== null || claim.value.max !== null ? `<span class="claim-chip__unit">${escapeHtml(unitText)}</span>` : ''}
        <span class="claim-chip__topic">${escapeHtml(topicText)}</span>
      </span>
      <span class="claim-chip__meta">
        <span class="claim-chip__pill">${escapeHtml(stanceText)}</span>
        <span class="claim-chip__pill claim-chip__pill--${claim.purpose}">${escapeHtml(purposeText)}</span>
        ${isSecondary ? '<span class="badge-secondary-quoted">二手轉引</span>' : ''}
        <span class="claim-chip__inspect">檢視史料 ↗</span>
      </span>
    </button>
  `;
}

function renderEventAssessments(
  assessments: AssessmentRecord[],
  dataset: BattleDataset,
): string {
  if (assessments.length === 0) return '';

  return `
    <div class="event-assessments" aria-label="後來研究對照">
      <div class="event-assessments__label">
        <span class="brass-dot" aria-hidden="true"></span>
        <span>後來研究對照（綜合雙邊檔案之現代史學結論）</span>
      </div>
      <div class="event-assessments__grid">
        ${assessments
          .map((asmt) => {
            const valText = formatValueRange(asmt.value);
            const unitText = formatUnitLabel(asmt.unit);
            const subjectLabel = getSideShortName(dataset.battle, asmt.subject);
            const sourceTitles = asmt.source_ids
              .map((sid) => dataset.sourceById.get(sid)?.title)
              .filter((t): t is string => Boolean(t));
            return `
              <article class="inline-assessment">
                <header class="inline-assessment__head">
                  <span class="inline-assessment__figure">
                    <span class="inline-assessment__subject">${escapeHtml(subjectLabel)}・${escapeHtml(formatTopicLabel(asmt.topic))}</span>
                    <strong class="mono inline-assessment__num">${escapeHtml(valText)}</strong>
                    <span class="inline-assessment__unit">${escapeHtml(unitText)}</span>
                  </span>
                  <span class="consensus-badge consensus-badge--${asmt.scholarly_consensus}">
                    ${escapeHtml(formatConsensusLabel(asmt.scholarly_consensus))}
                  </span>
                </header>
                <p class="inline-assessment__reasoning">${escapeHtml(asmt.reasoning)}</p>
                <footer class="inline-assessment__sources">
                  ${sourceTitles.map((t) => `<span>${escapeHtml(t)}</span>`).join(' ／ ')}
                </footer>
              </article>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderEventRow(
  row: AlignedEventRow,
  dataset: BattleDataset,
  state: AppUiState,
): string {
  const { event, sideAExcerpts, sideBExcerpts, hasSideA, hasSideB, hasConnection } = row;
  const isActive = state.activeEventId === event.id;
  const sideAShort = getSideShortName(dataset.battle, 'side_a');
  const sideBShort = getSideShortName(dataset.battle, 'side_b');

  const connectorSvg = hasConnection
    ? `
      <svg
        class="axis-connector-svg"
        viewBox="0 0 220 26"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <line class="connector-line" x1="8" y1="13" x2="212" y2="13" />
        <circle class="connector-dot connector-dot--a" cx="8" cy="13" r="4" />
        <circle class="connector-dot connector-dot--center" cx="110" cy="13" r="3" />
        <circle class="connector-dot connector-dot--b" cx="212" cy="13" r="4" />
      </svg>
    `
    : `<div class="axis-no-link" aria-hidden="true"><span class="mono">單側紀錄・無連線</span></div>`;

  const claimsSection =
    row.claims.length > 0
      ? `
        <div class="event-claims-strip">
          <div class="event-claims-col event-claims-col--side_a">
            ${
              row.sideAClaims.length > 0
                ? `<div class="claims-col-label">${escapeHtml(sideAShort)}數值說法（點擊檢視出處與可比性）</div>
                   <div class="claims-chip-list">
                     ${row.sideAClaims.map((c) => renderClaimButton(c, dataset, state.selectedClaimId)).join('')}
                   </div>`
                : '<div class="claims-col-empty">本事件無此側數值說法</div>'
            }
          </div>
          <div class="event-claims-col event-claims-col--side_b">
            ${
              row.sideBClaims.length > 0
                ? `<div class="claims-col-label">${escapeHtml(sideBShort)}數值說法（點擊檢視出處與可比性）</div>
                   <div class="claims-chip-list">
                     ${row.sideBClaims.map((c) => renderClaimButton(c, dataset, state.selectedClaimId)).join('')}
                   </div>`
                : '<div class="claims-col-empty">本事件無此側數值說法</div>'
            }
          </div>
        </div>
      `
      : '';

  return `
    <section
      id="${escapeHtml(event.id)}"
      class="event-row ${isActive ? 'is-active' : ''} ${hasConnection ? 'has-connection' : 'is-unmatched'}"
      data-event-row="${escapeHtml(event.id)}"
      aria-labelledby="heading-${escapeHtml(event.id)}"
    >
      <div class="event-grid">
        <div class="event-col event-col--side_a">
          <div class="mobile-side-banner mobile-side-banner--side_a">${escapeHtml(sideAShort)}戰報</div>
          ${
            hasSideA
              ? sideAExcerpts
                  .map((ex) => renderExcerptCard(ex, dataset, state.displayMode))
                  .join('')
              : renderMissingSideStamp(sideAShort)
          }
        </div>

        <div class="event-axis" data-action="focus-event" data-event-id="${escapeHtml(event.id)}">
          <div class="event-axis__badge mono">
            <span class="event-order">0${event.order}</span>
            <span>${escapeHtml(event.id)}</span>
          </div>
          <h2 id="heading-${escapeHtml(event.id)}" class="event-axis__title">${escapeHtml(event.title)}</h2>
          ${connectorSvg}
          <div class="event-axis__utc mono" title="統一 UTC 時間窗">${event.time_window_utc
            .split('/')
            .map((part) => escapeHtml(part))
            .join('<br />→ ')}</div>
          <p class="event-axis__local">${escapeHtml(event.local_time_note)}</p>
          <p class="event-axis__summary">${escapeHtml(event.summary)}</p>
        </div>

        <div class="event-col event-col--side_b">
          <div class="mobile-side-banner mobile-side-banner--side_b">${escapeHtml(sideBShort)}戰報</div>
          ${
            hasSideB
              ? sideBExcerpts
                  .map((ex) => renderExcerptCard(ex, dataset, state.displayMode))
                  .join('')
              : renderMissingSideStamp(sideBShort)
          }
        </div>
      </div>

      ${claimsSection}
      ${state.showAssessments ? renderEventAssessments(row.assessments, dataset) : ''}
    </section>
  `;
}

function renderOrphanSection(
  model: BattleReadingModel,
  dataset: BattleDataset,
  displayMode: DisplayMode,
): string {
  const { orphans } = model;
  if (orphans.sideA.length === 0 && orphans.sideB.length === 0) {
    return '';
  }

  const sideAShort = getSideShortName(dataset.battle, 'side_a');
  const sideBShort = getSideShortName(dataset.battle, 'side_b');

  return `
    <section id="orphans-section" class="orphan-section" aria-labelledby="orphan-heading">
      <header class="orphan-section__header">
        <div class="orphan-section__tag mono">UNALIGNED FRAGMENTS</div>
        <h2 id="orphan-heading" class="orphan-section__title">對不上的孤立片段（無對應事件錨點）</h2>
        <p class="orphan-section__desc">
          以下史料短摘在雙邊檔案中找不到共同事件錨點（<code>event_ids: []</code>），因此不建立對齊連線，孤立呈現於各自所屬欄側。
        </p>
      </header>

      <div class="orphan-grid">
        <div class="orphan-col orphan-col--side_a">
          <div class="orphan-col__label">${escapeHtml(sideAShort)}孤立片段</div>
          ${
            orphans.sideA.length > 0
              ? orphans.sideA.map((ex) => renderExcerptCard(ex, dataset, displayMode)).join('')
              : renderMissingSideStamp(sideAShort)
          }
        </div>
        <div class="orphan-gutter" aria-hidden="true">
          <span class="orphan-gutter__mark mono">無連線</span>
        </div>
        <div class="orphan-col orphan-col--side_b">
          <div class="orphan-col__label">${escapeHtml(sideBShort)}孤立片段</div>
          ${
            orphans.sideB.length > 0
              ? orphans.sideB.map((ex) => renderExcerptCard(ex, dataset, displayMode)).join('')
              : renderMissingSideStamp(sideBShort)
          }
        </div>
      </div>
    </section>
  `;
}

export function renderApp(
  model: BattleReadingModel,
  dataset: BattleDataset,
  state: AppUiState,
): string {
  const { battle, rows } = model;
  const viewMode: ViewMode = state.viewMode ?? 'reading';
  const sideA = battle.sides.side_a;
  const sideB = battle.sides.side_b;
  const battles = listBattleSummaries();
  const hasOrphans = model.orphans.sideA.length > 0 || model.orphans.sideB.length > 0;
  const inspection = state.selectedClaimId
    ? buildClaimInspection(dataset, state.selectedClaimId)
    : null;
  const discrepancyRows = viewMode === 'discrepancy' ? buildDiscrepancyRows(dataset) : [];

  const readingControlsHtml =
    viewMode === 'reading'
      ? `
        <div class="control-bar__reading-tools">
          <div class="segmented-control" role="group" aria-label="原文顯示模式">
            <button
              type="button"
              class="segmented-btn ${state.displayMode === 'bilingual' ? 'is-active' : ''}"
              data-action="set-display-mode"
              data-mode="bilingual"
              aria-pressed="${state.displayMode === 'bilingual' ? 'true' : 'false'}"
            >
              雙語並列
            </button>
            <button
              type="button"
              class="segmented-btn ${state.displayMode === 'zh_only' ? 'is-active' : ''}"
              data-action="set-display-mode"
              data-mode="zh_only"
              aria-pressed="${state.displayMode === 'zh_only' ? 'true' : 'false'}"
            >
              僅看譯文
            </button>
          </div>

          <button
            type="button"
            class="toggle-switch ${state.showAssessments ? 'is-on' : ''}"
            data-action="toggle-assessments"
            aria-pressed="${state.showAssessments ? 'true' : 'false'}"
          >
            <span class="toggle-switch__indicator" aria-hidden="true"></span>
            <span>顯示後來研究對照</span>
          </button>
        </div>

        <div class="event-jump-nav" role="navigation" aria-label="事件快速跳轉">
          ${rows
            .map(
              (r) => `
                <a
                  href="#${escapeHtml(r.event.id)}"
                  class="jump-pill ${state.activeEventId === r.event.id ? 'is-active' : ''}"
                  data-action="jump-event"
                  data-event-id="${escapeHtml(r.event.id)}"
                  title="${escapeHtml(r.event.title)}"
                >
                  <span class="mono">0${r.event.order}</span>
                </a>
              `,
            )
            .join('')}
          ${
            hasOrphans
              ? `<a href="#orphans-section" class="jump-pill jump-pill--orphan" title="跳至對不上的孤立片段">
                  孤立片段
                </a>`
              : ''
          }
        </div>
      `
      : viewMode === 'discrepancy'
        ? `
          <div class="control-bar__discrepancy-hint">
            <span class="mono">${escapeHtml(sideA.short_name ?? sideA.name)} vs ${escapeHtml(sideB.short_name ?? sideB.name)}</span>
            <span>・</span>
            <span>單一戰役共 ${discrepancyRows.length} 個對照群組（點擊任一數字可開史料抽屜）</span>
          </div>
        `
        : viewMode === 'historian'
          ? `
            <div class="control-bar__discrepancy-hint">
              <span class="mono">HISTORIAN MODE</span>
              <span>・</span>
              <span>循序翻開線索並校準你的區間估計</span>
            </div>
          `
          : `
            <div class="control-bar__discrepancy-hint">
              <span class="mono">PATTERNS V1.0</span>
              <span>・</span>
              <span>依事件與指標類型歸納（不做國家統計）</span>
            </div>
          `;

  const historianCases = state.historianCases ?? loadHistorianCases();
  const historianState =
    state.historianState ?? createInitialHistorianState(historianCases);

  const mainContentHtml =
    viewMode === 'reading'
      ? `
        <div class="column-ledger" aria-hidden="true">
          <div class="ledger-head ledger-head--side_a">
            <div class="ledger-head__code mono">${escapeHtml(sideA.code ?? 'SIDE A')}・${escapeHtml(sideA.short_name ?? '甲方')}檔案</div>
            <div class="ledger-head__name">${escapeHtml(sideA.name)}</div>
            <div class="ledger-head__tz mono">${escapeHtml(sideA.local_timezone ?? '')}</div>
          </div>
          <div class="ledger-head ledger-head--axis">
            <div class="ledger-head__code mono">UTC TIMELINE</div>
            <div class="ledger-head__name">共同事件錨點</div>
            <div class="ledger-head__tz">懸停或點擊聚焦連線</div>
          </div>
          <div class="ledger-head ledger-head--side_b">
            <div class="ledger-head__code mono">${escapeHtml(sideB.code ?? 'SIDE B')}・${escapeHtml(sideB.short_name ?? '乙方')}檔案</div>
            <div class="ledger-head__name">${escapeHtml(sideB.name)}</div>
            <div class="ledger-head__tz mono">${escapeHtml(sideB.local_timezone ?? '')}</div>
          </div>
        </div>

        <div class="timeline-stream">
          ${rows.map((row) => renderEventRow(row, dataset, state)).join('')}
        </div>

        ${renderOrphanSection(model, dataset, state.displayMode)}
      `
      : viewMode === 'discrepancy'
        ? renderDiscrepancyView(discrepancyRows, dataset, state.selectedClaimId)
        : viewMode === 'historian'
          ? renderHistorianView(historianState, historianCases)
          : renderPatternsView(loadAllBattles());

  return `
    <div class="archive-shell">
      ${renderBattleTabs(battles, battle.id)}

      <header class="archive-header">
        <div class="archive-header__inner">
          <div class="archive-kicker">
            <span class="archive-brand">戰史羅生門</span>
            <span class="archive-sep" aria-hidden="true">／</span>
            <span class="mono archive-dossier-no">DOSSIER ${escapeHtml(battle.id.toUpperCase())}</span>
            <span class="archive-sep" aria-hidden="true">／</span>
            <span class="archive-sides-badge">${escapeHtml(sideA.short_name ?? sideA.name)} vs ${escapeHtml(sideB.short_name ?? sideB.name)}</span>
          </div>
          <h1 class="archive-title">${escapeHtml(battle.title)}</h1>
          <p class="archive-summary">${escapeHtml(battle.summary)}</p>

          <div class="timezone-strip" role="note">
            <div class="timezone-strip__item">
              <span class="timezone-strip__label">統一 UTC 時間範圍</span>
              <span class="mono timezone-strip__val">${escapeHtml(battle.date_range_utc)}</span>
            </div>
            <div class="timezone-strip__item timezone-strip__item--highlight">
              <span class="timezone-strip__label">戰區時區與日期對照提示</span>
              <span class="timezone-strip__val">${escapeHtml(battle.theater_timezone)}</span>
            </div>
          </div>
        </div>
      </header>

      <nav class="control-bar" aria-label="主視圖切換與閱讀工具列">
        <div class="control-bar__inner">
          <div class="control-bar__toggles">
            <div class="segmented-control segmented-control--view" role="group" aria-label="主視圖切換">
              <button
                type="button"
                class="segmented-btn segmented-btn--view ${viewMode === 'reading' ? 'is-active' : ''}"
                data-action="set-view-mode"
                data-view="reading"
                aria-pressed="${viewMode === 'reading' ? 'true' : 'false'}"
              >
                並排對照閱讀
              </button>
              <button
                type="button"
                class="segmented-btn segmented-btn--view ${viewMode === 'discrepancy' ? 'is-active' : ''}"
                data-action="set-view-mode"
                data-view="discrepancy"
                aria-pressed="${viewMode === 'discrepancy' ? 'true' : 'false'}"
              >
                落差表與膨脹倍數
              </button>
              <button
                type="button"
                class="segmented-btn segmented-btn--view ${viewMode === 'historian' ? 'is-active' : ''}"
                data-action="set-view-mode"
                data-view="historian"
                aria-pressed="${viewMode === 'historian' ? 'true' : 'false'}"
              >
                史家模式
              </button>
              <button
                type="button"
                class="segmented-btn segmented-btn--view ${viewMode === 'patterns' ? 'is-active' : ''}"
                data-action="set-view-mode"
                data-view="patterns"
                aria-pressed="${viewMode === 'patterns' ? 'true' : 'false'}"
              >
                誇大原因與規律
              </button>
            </div>
          </div>

          ${readingControlsHtml}
        </div>
      </nav>

      <main class="reading-desk">
        ${mainContentHtml}
      </main>

      <footer class="archive-footer">
        <div class="archive-footer__inner">
          <p class="archive-footer__caveat">
            <strong>${escapeHtml(INTERNAL_RECORD_CAVEAT)}</strong>
            —— 本站僅並列原始檔案、二手權威轉引與現代雙邊研究，不自動裁定誰說謊，不作國家誠實度排名。
          </p>
          <p class="archive-footer__meta mono">
            BATTLE RASHOMON ・ STATIC ARCHIVE READER ・ ${rows.length} EVENTS / ${dataset.excerpts.length} EXCERPTS / ${dataset.claims.length} CLAIMS
          </p>
        </div>
      </footer>
    </div>

    ${renderInspectionDrawer(inspection, dataset)}
  `;
}
