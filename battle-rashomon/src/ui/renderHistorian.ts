import {
  type HistorianCase,
  type HistorianSessionState,
} from '../domain/historianScoring';
import { escapeHtml } from './escape';

const BATTLE_SHORT_TITLES: Record<string, string> = {
  'midway-1942': '中途島 1942',
  'nomonhan-1939': '諾門罕 1939',
  'guningtou-1949': '古寧頭 1949',
};

function formatNum(value: number): string {
  return value.toLocaleString('en-US');
}

function formatRangeText(min: number, max: number, unitLabel: string): string {
  if (min === max) {
    return `${formatNum(min)} ${unitLabel}`;
  }
  return `${formatNum(min)} – ${formatNum(max)} ${unitLabel}`;
}

function pctOnScale(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  const clamped = Math.max(min, Math.min(max, value));
  return Number((((clamped - min) / (max - min)) * 100).toFixed(2));
}

export function renderHistorianView(
  state: HistorianSessionState,
  cases: HistorianCase[],
): string {
  const activeCase = cases.find((c) => c.id === state.activeCaseId) ?? cases[0];
  if (!activeCase) {
    return '<section class="historian-view"><p>尚無史家模式題組。</p></section>';
  }

  const bounds = activeCase.slider_bounds;
  const est = state.estimate;
  const totalClues = activeCase.clues.length;
  const remainingClues = Math.max(0, totalClues - state.revealedClues);
  const completedCount = Object.keys(state.completedScores).length;

  const estLeft = pctOnScale(est.min, bounds.min, bounds.max);
  const estRight = pctOnScale(est.max, bounds.min, bounds.max);
  const estWidth = Math.max(1.5, estRight - estLeft);

  const ansLeft = pctOnScale(activeCase.answer.min, bounds.min, bounds.max);
  const ansRight = pctOnScale(activeCase.answer.max, bounds.min, bounds.max);
  const ansWidth = Math.max(2, ansRight - ansLeft);

  const currentIndex = cases.findIndex((c) => c.id === activeCase.id);
  const nextCase = cases[(currentIndex + 1) % cases.length];

  return `
    <section class="historian-view" aria-label="史家模式互動推論">
      <header class="historian-banner">
        <div class="historian-banner__top">
          <div>
            <div class="historian-kicker mono">HISTORIAN MODE ・ 對數尺度區間校準</div>
            <h2 class="historian-heading">先看矛盾戰報，逐張翻開線索，估出你的歷史區間</h2>
            <p class="historian-intro">
              不要猜單一數字——史學判斷看的是<strong>區間校準</strong>：範圍太窄容易偏離，太寬則缺乏資訊價值。
              系統採對數尺度評分，讓個位數戰機與數萬人兵力站在同一把尺上。
            </p>
          </div>
          <div class="historian-progress-box">
            <span class="historian-progress-box__label">已完成題組</span>
            <strong class="mono historian-progress-box__val">${completedCount} / ${cases.length}</strong>
          </div>
        </div>

        <nav class="historian-case-tabs" aria-label="史家模式題組選擇">
          ${cases
            .map((item, idx) => {
              const isActive = item.id === activeCase.id;
              const done = state.completedScores[item.id];
              const battleTag = BATTLE_SHORT_TITLES[item.battle_id] ?? item.battle_id;
              return `
                <button
                  type="button"
                  class="historian-case-btn ${isActive ? 'is-active' : ''} ${done ? 'is-done' : ''}"
                  data-action="historian-select-case"
                  data-case-id="${escapeHtml(item.id)}"
                  aria-pressed="${isActive ? 'true' : 'false'}"
                >
                  <span class="historian-case-btn__meta mono">
                    <span>Q0${idx + 1}・${escapeHtml(battleTag)}</span>
                    ${done ? `<span class="historian-case-btn__score">${done.score} 分</span>` : ''}
                  </span>
                  <span class="historian-case-btn__title">${escapeHtml(item.title)}</span>
                </button>
              `;
            })
            .join('')}
        </nav>
      </header>

      <article class="historian-dossier">
        <div class="historian-question-head">
          <span class="mono historian-question-id">${escapeHtml(activeCase.id)} ・ ${escapeHtml(BATTLE_SHORT_TITLES[activeCase.battle_id] ?? activeCase.battle_id)}</span>
          <h3 class="historian-question-title">${escapeHtml(activeCase.title)}</h3>
          <p class="historian-question-body">${escapeHtml(activeCase.question)}</p>
        </div>

        <div class="historian-excerpts" aria-label="初始矛盾戰報片段">
          ${activeCase.initial_excerpts
            .map(
              (ex, i) => `
              <div class="historian-excerpt-card historian-excerpt-card--${i === 0 ? 'a' : 'b'}">
                <div class="historian-excerpt-card__head">
                  <span class="historian-excerpt-card__side">${escapeHtml(ex.side_label)}</span>
                  <span class="mono historian-excerpt-card__src">${escapeHtml(ex.source_id)}</span>
                </div>
                <p class="historian-excerpt-card__text">${escapeHtml(ex.text)}</p>
              </div>
            `,
            )
            .join('')}
        </div>

        <section class="historian-estimate-panel" aria-label="你的區間估計">
          <div class="historian-estimate-panel__head">
            <div>
              <h4 class="historian-section-title">你的估計區間（${escapeHtml(activeCase.unit_label)}）</h4>
              <p class="historian-section-sub">每翻開一張線索後皆可調整上下界；系統將記錄你每一步的區間收斂歷程。</p>
            </div>
            <div class="historian-current-readout mono">
              ${escapeHtml(formatRangeText(est.min, est.max, activeCase.unit_label))}
            </div>
          </div>

          <div class="historian-inputs-row">
            <label class="historian-field">
              <span>下界（最少）</span>
              <input
                type="number"
                class="historian-num-input mono"
                data-historian-input="min"
                min="${bounds.min}"
                max="${bounds.max}"
                step="${bounds.step}"
                value="${est.min}"
                ${state.revealed ? 'disabled' : ''}
              />
            </label>
            <label class="historian-field">
              <span>上界（最多）</span>
              <input
                type="number"
                class="historian-num-input mono"
                data-historian-input="max"
                min="${bounds.min}"
                max="${bounds.max}"
                step="${bounds.step}"
                value="${est.max}"
                ${state.revealed ? 'disabled' : ''}
              />
            </label>
            <div class="historian-actions">
              <button
                type="button"
                class="historian-btn historian-btn--secondary"
                data-action="historian-next-clue"
                ${state.revealed || remainingClues === 0 ? 'disabled' : ''}
              >
                ${remainingClues > 0 ? `翻開第 ${state.revealedClues + 1} 張線索（餘 ${remainingClues}）` : '線索已全部翻開'}
              </button>
              <button
                type="button"
                class="historian-btn historian-btn--primary"
                data-action="historian-reveal"
                ${state.revealed ? 'disabled' : ''}
              >
                揭曉研究結論與評分
              </button>
            </div>
          </div>

          <div class="historian-scale-track" aria-label="估計區間尺度示意">
            <div class="historian-scale-bar">
              <div
                class="historian-scale-user"
                style="left:${estLeft}%;width:${estWidth}%"
                title="你的估計區間"
              ></div>
              ${
                state.revealed
                  ? `<div
                      class="historian-scale-answer"
                      style="left:${ansLeft}%;width:${ansWidth}%"
                      title="後來研究區間"
                    ></div>`
                  : ''
              }
            </div>
            <div class="historian-scale-ticks mono">
              <span>${formatNum(bounds.min)}</span>
              <span>${formatNum(Math.round((bounds.min + bounds.max) / 2))}</span>
              <span>${formatNum(bounds.max)} ${escapeHtml(activeCase.unit_label)}</span>
            </div>
          </div>
        </section>

        <section class="historian-clues-section" aria-label="循序線索牌組">
          <div class="historian-clues-header">
            <h4 class="historian-section-title">檔案線索（已翻開 ${state.revealedClues} / ${totalClues}）</h4>
          </div>
          <div class="historian-clues-grid">
            ${activeCase.clues
              .map((clue) => {
                const isOpen = clue.order <= state.revealedClues || state.revealed;
                if (isOpen) {
                  return `
                    <article class="clue-card clue-card--open">
                      <header class="clue-card__head">
                        <span class="mono clue-card__no">CLUE 0${clue.order}</span>
                        <span class="clue-card__tag">${escapeHtml(clue.hint_tag)}</span>
                      </header>
                      <h5 class="clue-card__title">${escapeHtml(clue.title)}</h5>
                      <p class="clue-card__body">${escapeHtml(clue.body)}</p>
                    </article>
                  `;
                }
                return `
                  <article class="clue-card clue-card--sealed" aria-label="尚未翻開的線索 ${clue.order}">
                    <span class="mono clue-card__no">CLUE 0${clue.order}</span>
                    <div class="clue-card__seal">檔案彌封中</div>
                    <p class="clue-card__sealed-hint">翻開後可查看「${escapeHtml(clue.hint_tag)}」線索</p>
                  </article>
                `;
              })
              .join('')}
          </div>
        </section>

        ${
          state.history.length > 0
            ? `
            <section class="historian-history" aria-label="估計區間演變紀錄">
              <h4 class="historian-section-title">你的推論軌跡</h4>
              <ol class="historian-history-list">
                ${state.history
                  .map(
                    (h) => `
                    <li class="historian-history-item">
                      <span class="historian-history-item__label">${escapeHtml(h.label)}</span>
                      <span class="mono historian-history-item__range">${escapeHtml(formatRangeText(h.estimate.min, h.estimate.max, activeCase.unit_label))}</span>
                    </li>
                  `,
                  )
                  .join('')}
              </ol>
            </section>
          `
            : ''
        }

        ${
          state.revealed && state.scoreResult
            ? `
            <section class="historian-result historian-result--${state.scoreResult.calibration}" aria-label="研究結論與評分結果">
              <div class="historian-result__top">
                <div class="historian-score-badge">
                  <span class="historian-score-badge__num mono">${state.scoreResult.score}</span>
                  <span class="historian-score-badge__unit">/ 100</span>
                </div>
                <div class="historian-result__summary">
                  <div class="historian-result__label-row">
                    <span class="calibration-pill calibration-pill--${state.scoreResult.calibration}">${escapeHtml(state.scoreResult.calibrationLabel)}</span>
                    <span class="mono historian-result__asmt">${escapeHtml(activeCase.answer.assessment_id)}</span>
                  </div>
                  <p class="historian-result__diagnosis">${escapeHtml(state.scoreResult.diagnosis)}</p>
                </div>
              </div>

              <div class="historian-result__compare">
                <div class="historian-compare-box">
                  <span class="historian-compare-box__label">你的最終估計</span>
                  <strong class="mono">${escapeHtml(formatRangeText(state.scoreResult.normalizedEstimate.min, state.scoreResult.normalizedEstimate.max, activeCase.unit_label))}</strong>
                </div>
                <div class="historian-compare-box historian-compare-box--answer">
                  <span class="historian-compare-box__label">後來綜合雙邊研究結論</span>
                  <strong class="mono">${escapeHtml(formatRangeText(activeCase.answer.min, activeCase.answer.max, activeCase.unit_label))}</strong>
                </div>
              </div>

              <div class="historian-result__reasoning">
                <h5>研究考證依據</h5>
                <p>${escapeHtml(activeCase.answer.reasoning)}</p>
              </div>

              <div class="historian-result__actions">
                <button type="button" class="historian-btn historian-btn--secondary" data-action="historian-reset">
                  重玩此題
                </button>
                ${
                  nextCase && nextCase.id !== activeCase.id
                    ? `<button type="button" class="historian-btn historian-btn--primary" data-action="historian-select-case" data-case-id="${escapeHtml(nextCase.id)}">下一題：${escapeHtml(BATTLE_SHORT_TITLES[nextCase.battle_id] ?? nextCase.battle_id)} →</button>`
                    : ''
                }
              </div>
            </section>
          `
            : ''
        }
      </article>
    </section>
  `;
}
