import type { BattleDataset } from '../data/loadBattle';
import {
  EXAGGERATION_CAUSES,
  PATTERNS_V1_DISCLAIMER,
  buildPatternCategories,
} from '../domain/patterns';
import { escapeHtml } from './escape';

function formatRatioBand(min: number | null, max: number | null): string {
  if (min === null || max === null) return '不計算倍數（口徑／性質對照）';
  if (min === max) return `${min.toFixed(1)}x`;
  return `${min.toFixed(1)}x – ${max.toFixed(1)}x`;
}

export function renderPatternsView(datasets: BattleDataset[]): string {
  const categories = buildPatternCategories(datasets);

  return `
    <section class="patterns-view" aria-label="誇大原因與膨脹規律初版">
      <header class="patterns-banner">
        <div class="patterns-kicker mono">METHODOLOGY & PATTERNS ・ V1.0 INITIAL EDITION</div>
        <h2 class="patterns-heading">為什麼戰報會誇大？哪一類數字最容易膨脹？</h2>
        <p class="patterns-lead">
          戰報落差往往不是單純的「說謊」——空戰重複計算、煙霧與艦種誤認、統計口徑與時間窗差異，以及戰時保密考量，
          都會讓雙方的紀錄看起來像是兩場不同的戰爭。
        </p>
        <div class="patterns-disclaimer" role="note">
          <strong>範圍與限制說明：</strong>${escapeHtml(PATTERNS_V1_DISCLAIMER)}
        </div>
      </header>

      <section class="patterns-section" aria-label="膨脹規律初版（依指標類型）">
        <div class="patterns-section__head">
          <h3 class="patterns-section__title">一、膨脹規律初版（依事件與指標類型分組）</h3>
          <p class="patterns-section__sub">
            以下數據即時彙整自本專案三場戰役的結構化 JSON，僅依「指標類型」歸納，不區分也不比較國家。點擊任一案例可直接跳往該戰役落差表。
          </p>
        </div>

        <div class="patterns-cat-grid">
          ${categories
            .map(
              (cat) => `
              <article class="pattern-cat-card" data-pattern-cat="${escapeHtml(cat.key)}">
                <header class="pattern-cat-card__head">
                  <div>
                    <h4 class="pattern-cat-card__title">${escapeHtml(cat.title)}</h4>
                    <p class="pattern-cat-card__desc">${escapeHtml(cat.description)}</p>
                  </div>
                  <div class="pattern-cat-card__stats">
                    <span class="mono pattern-cat-card__count">${cat.caseCount} 筆案例</span>
                    <span class="mono pattern-cat-card__band">${escapeHtml(formatRatioBand(cat.ratioMin, cat.ratioMax))}</span>
                  </div>
                </header>

                <ul class="pattern-case-list">
                  ${cat.items
                    .map(
                      (item) => `
                      <li class="pattern-case-item">
                        <button
                          type="button"
                          class="pattern-case-btn"
                          data-action="jump-battle-discrepancy"
                          data-battle-id="${escapeHtml(item.battleId)}"
                        >
                          <span class="pattern-case-btn__top">
                            <span class="pattern-case-btn__battle">${escapeHtml(item.battleTitle)}</span>
                            <span class="mono pattern-case-btn__ratio">${escapeHtml(item.multiplierText)}</span>
                          </span>
                          <span class="pattern-case-btn__topic">${escapeHtml(item.topicLabel)}</span>
                          <span class="pattern-case-btn__note">${escapeHtml(item.note)}</span>
                        </button>
                      </li>
                    `,
                    )
                    .join('')}
                </ul>
              </article>
            `,
            )
            .join('')}
        </div>
      </section>

      <section class="patterns-section" aria-label="六大落差與誇大成因指南">
        <div class="patterns-section__head">
          <h3 class="patterns-section__title">二、六大常見落差成因（非惡意與結構性機制）</h3>
          <p class="patterns-section__sub">
            閱讀任何戰史數字時，可依下列六項檢核成因，先排除無惡意誤差與口徑差異，再評估文件目的與作者利害。
          </p>
        </div>

        <div class="causes-grid">
          ${EXAGGERATION_CAUSES.map(
            (cause, idx) => `
            <article class="cause-card" id="${escapeHtml(cause.id)}">
              <header class="cause-card__head">
                <span class="mono cause-card__no">0${idx + 1}</span>
                <div>
                  <h4 class="cause-card__title">${escapeHtml(cause.title)}</h4>
                  <p class="cause-card__subtitle">${escapeHtml(cause.subtitle)}</p>
                </div>
              </header>
              <p class="cause-card__mechanism">${escapeHtml(cause.mechanism)}</p>
              <div class="cause-card__clue">
                <strong>判讀線索：</strong>${escapeHtml(cause.clueToWatch)}
              </div>
              <div class="cause-card__examples">
                ${cause.examples
                  .map(
                    (ex) => `
                    <div class="cause-example">
                      <div class="cause-example__head">
                        <button
                          type="button"
                          class="cause-example__link"
                          data-action="jump-battle-discrepancy"
                          data-battle-id="${escapeHtml(ex.battleId)}"
                        >
                          ${escapeHtml(ex.battleLabel)} 落差表 ↗
                        </button>
                        <span class="mono cause-example__src">${escapeHtml(ex.sourceRef)}</span>
                      </div>
                      <p class="cause-example__text">${escapeHtml(ex.summary)}</p>
                    </div>
                  `,
                  )
                  .join('')}
              </div>
            </article>
          `,
          ).join('')}
        </div>
      </section>
    </section>
  `;
}
