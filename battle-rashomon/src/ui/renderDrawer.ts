import type { BattleDataset } from '../data/loadBattle';
import { escapeHtml } from './escape';
import {
  formatClaimStance,
  formatConsensusLabel,
  formatPurposeLabel,
  formatQualifierLabel,
  formatSourceTierLabel,
  formatTopicLabel,
  formatUnitLabel,
  formatValueRange,
  getSideShortName,
  type ClaimComparisonEntry,
  type ClaimInspectionSummary,
} from './model';

function renderScopeList(items: string[]): string {
  if (items.length === 0) {
    return '<span class="scope-empty">無</span>';
  }
  return items
    .map((item) => `<code class="scope-token">${escapeHtml(item)}</code>`)
    .join(' ');
}

function renderComparisonCard(
  entry: ClaimComparisonEntry,
  dataset: BattleDataset,
): string {
  const peer = entry.peerClaim;
  const peerSideLabel = getSideShortName(dataset.battle, peer.claimed_by);
  const peerValue = formatValueRange(peer.value);
  const peerUnit = formatUnitLabel(peer.unit);
  const peerPurpose = formatPurposeLabel(peer.purpose);
  const peerStance = formatClaimStance(peer);
  const peerIsSecondary = entry.peerSource?.source_tier === 'secondary_quoted';

  let resultBlock = '';
  if (entry.multiplier) {
    const mult = entry.multiplier;
    const statusClass = `mult-status--${mult.status}`;
    const reasonsHtml =
      mult.reasons.length > 0
        ? `<ul class="incomparable-reasons">
            ${mult.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>`
        : '';

    resultBlock = `
      <div class="comparison-result ${statusClass}">
        <div class="comparison-result__label">可比性與倍數結果</div>
        <div class="comparison-result__value mono">${escapeHtml(mult.display)}</div>
        ${reasonsHtml}
      </div>
    `;
  } else {
    const compClass = entry.comparability.comparable
      ? 'mult-status--exact'
      : 'mult-status--incomparable';
    const reasonsHtml =
      entry.comparability.reasons.length > 0
        ? `<ul class="incomparable-reasons">
            ${entry.comparability.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>`
        : '';
    resultBlock = `
      <div class="comparison-result ${compClass}">
        <div class="comparison-result__label">口徑檢查（並列對照，不作膨脹倍數分母）</div>
        <div class="comparison-result__value">
          ${entry.comparability.comparable ? '結構化口徑一致（可並列對照）' : '結構化口徑不一致（不可直接比較）'}
        </div>
        ${reasonsHtml}
      </div>
    `;
  }

  return `
    <article class="comparison-card">
      <header class="comparison-card__header">
        <span class="comparison-card__relation">${escapeHtml(entry.relationLabel)}</span>
        <button
          type="button"
          class="comparison-card__jump"
          data-claim-id="${escapeHtml(peer.id)}"
          title="切換檢視此筆說法"
        >
          檢視 <span class="mono">${escapeHtml(peer.id)}</span> →
        </button>
      </header>
      <div class="comparison-card__peer">
        <span class="side-pill side-pill--${peer.claimed_by}">${escapeHtml(peerSideLabel)}</span>
        <strong class="mono comparison-card__num">${escapeHtml(peerValue)}</strong>
        <span class="comparison-card__unit">${escapeHtml(peerUnit)}</span>
        <span class="meta-chip">${escapeHtml(peerStance)}</span>
        <span class="meta-chip meta-chip--${peer.purpose}">${escapeHtml(peerPurpose)}</span>
        ${peerIsSecondary ? '<span class="badge-secondary-quoted">二手轉引</span>' : ''}
      </div>
      <div class="comparison-card__doc">
        ${escapeHtml(peer.doc_type)}・<span class="mono">${escapeHtml(peer.made_on)}</span>
      </div>
      ${resultBlock}
    </article>
  `;
}

export function renderInspectionDrawer(
  inspection: ClaimInspectionSummary | null,
  dataset: BattleDataset,
): string {
  if (!inspection) {
    return `
      <div class="drawer-backdrop" data-action="close-drawer" aria-hidden="true"></div>
      <aside
        class="inspection-drawer"
        aria-label="史料與可比性檢視抽屜"
        aria-hidden="true"
      ></aside>
    `;
  }

  const { claim, source, event, excerpt, clues, comparisons, assessments, caveat } = inspection;
  const sideLabel = getSideShortName(dataset.battle, claim.claimed_by);
  const subjectLabel = getSideShortName(dataset.battle, claim.subject);
  const valueText = formatValueRange(claim.value);
  const unitText = formatUnitLabel(claim.unit);
  const stanceText = formatClaimStance(claim);
  const purposeText = formatPurposeLabel(claim.purpose);
  const tierText = formatSourceTierLabel(source.source_tier);
  const isSecondary = source.source_tier === 'secondary_quoted';

  const sourceLinkHtml = source.url
    ? `<a class="source-link" href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">開啟原始出處連結 ↗</a>`
    : '<span class="source-link-unavailable">紙本館藏／無線上公開網址</span>';

  const originalDocRefHtml =
    isSecondary && source.original_document_ref
      ? `
        <div class="secondary-ref-box">
          <div class="secondary-ref-box__title">二手轉引原件資訊</div>
          <p class="secondary-ref-box__body">${escapeHtml(source.original_document_ref)}</p>
          <p class="secondary-ref-box__loc">轉引著作位置：${escapeHtml(source.citation_location)}</p>
        </div>
      `
      : '';

  const excerptQuoteHtml = excerpt
    ? `
      <section class="drawer-section">
        <h3 class="drawer-section__title">對應戰報短摘 <span class="mono">${escapeHtml(excerpt.id)}</span></h3>
        <blockquote class="drawer-quote">
          <p class="drawer-quote__zh">${escapeHtml(excerpt.translation_zh)}</p>
          <p class="drawer-quote__orig" lang="${escapeHtml(excerpt.original_lang)}">${escapeHtml(excerpt.original_text)}</p>
          <footer class="drawer-quote__meta">${escapeHtml(excerpt.translator_note)}・${escapeHtml(excerpt.citation_location)}</footer>
        </blockquote>
      </section>
    `
    : '';

  const comparabilitySectionHtml = claim.comparison_group_id
    ? `
      <section class="drawer-section">
        <div class="drawer-section__head">
          <h3 class="drawer-section__title">同群組可比性與落差檢視</h3>
          <code class="group-code">${escapeHtml(claim.comparison_group_id)}</code>
        </div>
        <div class="caveat-banner" role="note">
          <span class="caveat-banner__mark">檔案警語</span>
          <strong>${escapeHtml(caveat)}</strong>
        </div>
        ${
          comparisons.length > 0
            ? `<div class="comparison-list">
                ${comparisons.map((entry) => renderComparisonCard(entry, dataset)).join('')}
              </div>`
            : '<p class="drawer-empty-note">同群組目前尚無其他可對照說法。</p>'
        }
      </section>
    `
    : `
      <section class="drawer-section">
        <h3 class="drawer-section__title">同群組可比性檢視</h3>
        <p class="drawer-empty-note">此筆說法未列入可比對群組（<code>comparison_group_id: null</code>），僅作單獨史料紀錄呈現。</p>
        <div class="caveat-banner" role="note">
          <span class="caveat-banner__mark">檔案警語</span>
          <strong>${escapeHtml(caveat)}</strong>
        </div>
      </section>
    `;

  const assessmentsSectionHtml =
    assessments.length > 0
      ? `
        <section class="drawer-section drawer-section--historiography">
          <h3 class="drawer-section__title">後來研究結論（現代史學對照）</h3>
          ${assessments
            .map(({ assessment, sources }) => {
              const aVal = formatValueRange(assessment.value);
              const aUnit = formatUnitLabel(assessment.unit);
              return `
                <article class="assessment-card">
                  <header class="assessment-card__header">
                    <span class="mono assessment-card__id">${escapeHtml(assessment.id)}</span>
                    <span class="consensus-badge consensus-badge--${assessment.scholarly_consensus}">
                      ${escapeHtml(formatConsensusLabel(assessment.scholarly_consensus))}
                    </span>
                  </header>
                  <div class="assessment-card__figure">
                    <strong class="mono">${escapeHtml(aVal)}</strong>
                    <span>${escapeHtml(aUnit)}</span>
                  </div>
                  <p class="assessment-card__reasoning">${escapeHtml(assessment.reasoning)}</p>
                  <div class="assessment-card__sources">
                    <span class="assessment-card__sources-label">引用研究：</span>
                    ${sources
                      .map((s) => `<span class="assessment-source-pill">${escapeHtml(s.title)}</span>`)
                      .join('')}
                  </div>
                </article>
              `;
            })
            .join('')}
        </section>
      `
      : '';

  return `
    <div class="drawer-backdrop is-open" data-action="close-drawer" aria-hidden="false"></div>
    <aside
      class="inspection-drawer is-open"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-claim-heading"
    >
      <header class="drawer-header drawer-header--${claim.claimed_by}">
        <div class="drawer-header__top">
          <div class="drawer-header__ids">
            <span class="mono drawer-claim-id">${escapeHtml(claim.id)}</span>
            <span class="side-pill side-pill--${claim.claimed_by}">${escapeHtml(sideLabel)}說法</span>
            ${isSecondary ? '<span class="badge-secondary-quoted">二手轉引</span>' : ''}
          </div>
          <button
            type="button"
            class="drawer-close-btn"
            data-action="close-drawer"
            aria-label="關閉史料檢視抽屜"
          >
            ✕ 關閉
          </button>
        </div>
        <h2 id="drawer-claim-heading" class="drawer-title">
          <span class="mono drawer-title__value">${escapeHtml(valueText)}</span>
          <span class="drawer-title__unit">${escapeHtml(unitText)}</span>
          <span class="drawer-title__topic">・${escapeHtml(formatTopicLabel(claim.topic))}</span>
        </h2>
        <div class="drawer-subtitle">
          <span>描述對象：${escapeHtml(subjectLabel)}</span>
          <span>・</span>
          <span>${escapeHtml(stanceText)}</span>
          <span>・</span>
          <span>${escapeHtml(purposeText)}</span>
          ${event ? `<span>・</span><span class="mono">${escapeHtml(event.id)}</span>` : ''}
        </div>
      </header>

      <div class="drawer-body">
        ${claim.notes ? `<p class="drawer-claim-note">${escapeHtml(claim.notes)}</p>` : ''}

        <section class="drawer-section">
          <h3 class="drawer-section__title">檔案來源與出處</h3>
          <dl class="dossier-grid">
            <dt>來源層級</dt>
            <dd>
              <span class="tier-badge tier-badge--${source.source_tier}">${escapeHtml(tierText)}</span>
              <span class="mono muted-id">${escapeHtml(source.id)}</span>
            </dd>
            <dt>文件類型</dt>
            <dd>${escapeHtml(claim.doc_type)}</dd>
            <dt>成文日期</dt>
            <dd class="mono">${escapeHtml(claim.made_on)}</dd>
            <dt>檔案名稱</dt>
            <dd>${escapeHtml(source.title)}</dd>
            <dt>作者／單位</dt>
            <dd>${escapeHtml(source.author_or_org)}</dd>
            <dt>出處位置</dt>
            <dd>${escapeHtml(source.citation_location)}</dd>
            <dt>授權／取得</dt>
            <dd>${escapeHtml(source.license_or_access)}</dd>
            <dt>原始連結</dt>
            <dd>${sourceLinkHtml}</dd>
          </dl>
          ${originalDocRefHtml}
        </section>

        <section class="drawer-section">
          <h3 class="drawer-section__title">結構化範圍定義（Scope）</h3>
          <p class="scope-note-callout">${escapeHtml(claim.scope.note)}</p>
          <dl class="dossier-grid">
            <dt>UTC 時間窗</dt>
            <dd class="mono">${escapeHtml(claim.scope.time_window_utc)}</dd>
            <dt>統計口徑</dt>
            <dd>${escapeHtml(formatQualifierLabel(claim.scope.qualifier))}</dd>
            <dt>包含項目</dt>
            <dd>${renderScopeList(claim.scope.includes)}</dd>
            <dt>排除項目</dt>
            <dd>${renderScopeList(claim.scope.excludes)}</dd>
          </dl>
        </section>

        <section class="drawer-section">
          <div class="drawer-section__head">
            <h3 class="drawer-section__title">6 項可信度線索</h3>
            <span class="no-score-note">只列線索・不打分數</span>
          </div>
          <ol class="clue-list">
            ${clues
              .map(
                (clue) => `
                  <li class="clue-item">
                    <div class="clue-item__head">
                      <span class="clue-item__category">${escapeHtml(clue.category)}</span>
                      <strong class="clue-item__label">${escapeHtml(clue.label)}</strong>
                    </div>
                    <p class="clue-item__detail">${escapeHtml(clue.detail)}</p>
                  </li>
                `,
              )
              .join('')}
          </ol>
        </section>

        ${comparabilitySectionHtml}
        ${assessmentsSectionHtml}
        ${excerptQuoteHtml}
      </div>
    </aside>
  `;
}
