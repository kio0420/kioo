import { INTERNAL_RECORD_CAVEAT } from '../domain/comparability';
import type { BattleDataset } from '../data/loadBattle';
import type { ClaimRecord } from '../types/schema';
import { escapeHtml } from './escape';
import {
  SINGLE_BATTLE_SCOPE_CAVEAT,
  formatClaimStance,
  formatConsensusLabel,
  formatPurposeLabel,
  formatQualifierLabel,
  formatTopicLabel,
  formatUnitLabel,
  formatValueRange,
  getSideShortName,
  type DiscrepancyComparison,
  type DiscrepancyRow,
  type IncomparableScopeVariant,
  type InternalPublicGapEntry,
} from './model';

function renderScopeTokens(items: string[]): string {
  if (items.length === 0) {
    return '<span class="scope-empty">無</span>';
  }
  return items
    .map((item) => `<code class="scope-token">${escapeHtml(item)}</code>`)
    .join(' ');
}

function renderClaimNumberButton(
  claim: ClaimRecord,
  dataset: BattleDataset,
  selectedClaimId: string | null,
  roleTag: string,
): string {
  const source = dataset.sourceById.get(claim.source_id);
  const isSecondary = source?.source_tier === 'secondary_quoted';
  const sideLabel = getSideShortName(dataset.battle, claim.claimed_by);
  const valueText = formatValueRange(claim.value);
  const unitText = formatUnitLabel(claim.unit);
  const purposeText = formatPurposeLabel(claim.purpose);
  const stanceText = formatClaimStance(claim);
  const isSelected = selectedClaimId === claim.id;

  return `
    <button
      type="button"
      class="disc-claim-btn disc-claim-btn--${claim.claimed_by} ${isSelected ? 'is-selected' : ''}"
      data-claim-id="${escapeHtml(claim.id)}"
      aria-pressed="${isSelected ? 'true' : 'false'}"
    >
      <span class="disc-claim-btn__top">
        <span class="side-pill side-pill--${claim.claimed_by}">${escapeHtml(sideLabel)}</span>
        <span class="disc-claim-btn__role">${escapeHtml(roleTag)}</span>
        <span class="meta-chip meta-chip--${claim.purpose}">${escapeHtml(purposeText)}</span>
        ${isSecondary ? '<span class="badge-secondary-quoted">二手轉引</span>' : ''}
      </span>
      <span class="disc-claim-btn__figure">
        <strong class="mono disc-claim-btn__val">${escapeHtml(valueText)}</strong>
        ${
          claim.value.min !== null || claim.value.max !== null
            ? `<span class="disc-claim-btn__unit">${escapeHtml(unitText)}</span>`
            : ''
        }
        <span class="disc-claim-btn__inspect">檢視史料 ↗</span>
      </span>
      <span class="disc-claim-btn__meta">
        <span>${escapeHtml(stanceText)}</span>
        <span>・</span>
        <span>${escapeHtml(claim.doc_type)}</span>
        <span>・</span>
        <span class="mono">${escapeHtml(claim.made_on)}</span>
      </span>
    </button>
  `;
}

function renderProportionalBarRow(
  claim: ClaimRecord,
  dataset: BattleDataset,
  selectedClaimId: string | null,
  roleTag: string,
  scaleMax: number,
): string {
  const minVal = claim.value.min ?? 0;
  const maxVal = claim.value.max ?? minVal;
  const safeScale = scaleMax > 0 ? scaleMax : 1;
  const solidPct = Math.max(0, Math.min(100, (minVal / safeScale) * 100));
  const rangePct = Math.max(0, Math.min(100 - solidPct, ((maxVal - minVal) / safeScale) * 100));
  const isRange = maxVal > minVal;
  const sideLabel = getSideShortName(dataset.battle, claim.claimed_by);
  const valueText = formatValueRange(claim.value);
  const unitText = formatUnitLabel(claim.unit);
  const purposeText = formatPurposeLabel(claim.purpose);
  const source = dataset.sourceById.get(claim.source_id);
  const isSecondary = source?.source_tier === 'secondary_quoted';
  const isSelected = selectedClaimId === claim.id;

  return `
    <div class="disc-bar-item">
      <div class="disc-bar-item__head">
        <button
          type="button"
          class="disc-bar-claim-trigger ${isSelected ? 'is-selected' : ''}"
          data-claim-id="${escapeHtml(claim.id)}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
        >
          <span class="side-pill side-pill--${claim.claimed_by}">${escapeHtml(sideLabel)}</span>
          <span class="disc-bar-item__role">${escapeHtml(roleTag)}</span>
          <span class="meta-chip meta-chip--${claim.purpose}">${escapeHtml(purposeText)}</span>
          ${isSecondary ? '<span class="badge-secondary-quoted">二手轉引</span>' : ''}
          <span class="disc-bar-item__doc mono">${escapeHtml(claim.made_on)}</span>
          <span class="disc-bar-item__value">
            <strong class="mono">${escapeHtml(valueText)}</strong>
            <span>${escapeHtml(unitText)}</span>
            <span class="disc-bar-item__arrow">↗</span>
          </span>
        </button>
      </div>
      <div
        class="disc-bar-track"
        role="img"
        aria-label="${escapeHtml(sideLabel)}${escapeHtml(roleTag)}：${escapeHtml(valueText)} ${escapeHtml(unitText)}"
      >
        <div
          class="disc-bar-solid disc-bar-solid--${claim.claimed_by}"
          style="width: ${solidPct.toFixed(2)}%"
        ></div>
        ${
          isRange
            ? `<div
                class="disc-bar-range disc-bar-range--${claim.claimed_by}"
                style="width: ${rangePct.toFixed(2)}%"
                title="區間上界延伸（${escapeHtml(valueText)}）"
              ></div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderComparisonBlock(
  comp: DiscrepancyComparison,
  dataset: BattleDataset,
  selectedClaimId: string | null,
): string {
  const { opponentClaim, internalClaim, multiplier, isComputable } = comp;

  if (isComputable) {
    const oppMax = opponentClaim.value.max ?? 0;
    const intMax = internalClaim.value.max ?? 0;
    const scaleMax = Math.max(oppMax, intMax, 1);
    const hasRange =
      (opponentClaim.value.min ?? 0) !== (opponentClaim.value.max ?? 0) ||
      (internalClaim.value.min ?? 0) !== (internalClaim.value.max ?? 0);

    return `
      <div class="disc-pair disc-pair--computable">
        <div class="disc-pair__bars">
          ${renderProportionalBarRow(opponentClaim, dataset, selectedClaimId, '對方宣稱（分子）', scaleMax)}
          ${renderProportionalBarRow(internalClaim, dataset, selectedClaimId, '當事方內部紀錄（分母）', scaleMax)}
          ${
            hasRange
              ? '<div class="disc-bar-legend">實心段為區間下界，半透明斜紋段為區間上界延伸。</div>'
              : ''
          }
        </div>
        <div class="disc-multiplier-box disc-multiplier-box--${multiplier.status}">
          <span class="disc-multiplier-box__label">膨脹／落差倍數</span>
          <strong class="mono disc-multiplier-box__value">${escapeHtml(multiplier.display)}</strong>
          <span class="disc-multiplier-box__formula">對方宣稱 ÷ 內部紀錄</span>
        </div>
      </div>
    `;
  }

  if (multiplier.status === 'zero_denominator') {
    return `
      <div class="disc-pair disc-pair--zero">
        <div class="disc-refusal-banner disc-refusal-banner--zero" role="note">
          <span class="disc-refusal-tag">拒絕相除</span>
          <strong class="mono">${escapeHtml(multiplier.display)}</strong>
          <span class="disc-refusal-desc">分母為 0，依規則不繪製倍數條，並列雙方原始數字供檢視。</span>
        </div>
        <div class="disc-raw-pair">
          ${renderClaimNumberButton(opponentClaim, dataset, selectedClaimId, '對方宣稱')}
          ${renderClaimNumberButton(internalClaim, dataset, selectedClaimId, '當事方內部紀錄（0）')}
        </div>
      </div>
    `;
  }

  return `
    <div class="disc-pair disc-pair--incomparable">
      <div class="disc-refusal-banner disc-refusal-banner--incomparable" role="note">
        <div class="disc-refusal-banner__head">
          <span class="disc-refusal-tag disc-refusal-tag--incomparable">不可比較</span>
          <strong>拒絕計算倍數（結構化範圍或數值不一致）</strong>
        </div>
        <ul class="disc-reasons-list">
          ${multiplier.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')}
        </ul>
      </div>
      <div class="disc-raw-pair">
        ${renderClaimNumberButton(opponentClaim, dataset, selectedClaimId, '對方宣稱')}
        ${renderClaimNumberButton(internalClaim, dataset, selectedClaimId, '當事方內部紀錄')}
      </div>
    </div>
  `;
}

function renderScopeVariantsBlock(
  variants: IncomparableScopeVariant[],
  dataset: BattleDataset,
  selectedClaimId: string | null,
): string {
  if (variants.length === 0) return '';

  return `
    <div class="disc-variants-block">
      <div class="disc-variants-block__title">
        <span class="disc-refusal-tag disc-refusal-tag--incomparable">不可比較</span>
        <span>同群組另收錄不同口徑紀錄（依規則拒絕混算倍數）</span>
      </div>
      ${variants
        .map(
          (variant) => `
            <div class="disc-variant-item">
              <div class="disc-raw-pair">
                ${renderClaimNumberButton(variant.claim, dataset, selectedClaimId, '不同口徑紀錄')}
                ${renderClaimNumberButton(variant.referenceClaim, dataset, selectedClaimId, '基準口徑紀錄')}
              </div>
              <ul class="disc-reasons-list">
                ${variant.comparability.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
              </ul>
            </div>
          `,
        )
        .join('')}
    </div>
  `;
}

function renderInternalPublicGapsBlock(
  gaps: InternalPublicGapEntry[],
  dataset: BattleDataset,
  selectedClaimId: string | null,
): string {
  if (gaps.length === 0) return '';

  return `
    <div class="disc-internal-public">
      <div class="disc-internal-public__head">
        <span class="disc-internal-public__tag">內外落差</span>
        <span class="disc-internal-public__title">同方公開公報 vs 內部紀錄矛盾（公開公報依規則不作分母）</span>
      </div>
      ${gaps
        .map(
          (gap) => `
            <div class="disc-raw-pair">
              ${renderClaimNumberButton(gap.publicClaim, dataset, selectedClaimId, '同方公開公報')}
              ${renderClaimNumberButton(gap.internalClaim, dataset, selectedClaimId, '同方內部紀錄')}
            </div>
            ${
              !gap.comparability.comparable
                ? `<ul class="disc-reasons-list">
                    ${gap.comparability.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
                  </ul>`
                : ''
            }
          `,
        )
        .join('')}
    </div>
  `;
}

function renderRowStatusBadge(row: DiscrepancyRow): string {
  if (row.status === 'computable') {
    const allUnderreported =
      row.comparisons.length > 0 &&
      row.comparisons.every((c) => c.multiplier.status === 'underreported');
    if (allUnderreported) {
      return '<span class="disc-status-badge disc-status-badge--underreported">低報／未察覺</span>';
    }
    return '<span class="disc-status-badge disc-status-badge--computable">可計算倍數</span>';
  }
  if (row.status === 'zero_denominator') {
    return '<span class="disc-status-badge disc-status-badge--zero">無法計算（分母為 0）</span>';
  }
  if (row.status === 'incomparable') {
    return '<span class="disc-status-badge disc-status-badge--incomparable">不可比較</span>';
  }
  return '<span class="disc-status-badge disc-status-badge--single">單側紀錄</span>';
}

function renderDiscrepancyRow(
  row: DiscrepancyRow,
  dataset: BattleDataset,
  selectedClaimId: string | null,
): string {
  const subjectLabel = getSideShortName(dataset.battle, row.subject);
  const topicLabel = formatTopicLabel(row.topic);

  const singleSideHtml =
    row.status === 'single_side_only'
      ? `
        <div class="disc-single-side">
          <p class="disc-single-side__note">
            本群組目前僅收錄單側數值紀錄，缺乏雙邊可比之分子／分母，因此不計算膨脹倍數。
          </p>
          <div class="disc-raw-pair">
            ${[...row.opponentClaims, ...row.ownInternalClaims, ...row.ownPublicClaims]
              .map((claim) =>
                renderClaimNumberButton(
                  claim,
                  dataset,
                  selectedClaimId,
                  claim.claimed_by === claim.subject ? '當事方紀錄' : '對方紀錄',
                ),
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  const assessmentsHtml =
    row.assessments.length > 0
      ? `
        <footer class="disc-row__assessments">
          <div class="disc-row__assessments-label">
            <span class="brass-dot" aria-hidden="true"></span>
            <span>後來研究結論（現代史學綜合雙邊檔案）</span>
          </div>
          <div class="disc-assessments-list">
            ${row.assessments
              .map(({ assessment, sources }) => {
                const valText = formatValueRange(assessment.value);
                const unitText = formatUnitLabel(assessment.unit);
                return `
                  <div class="disc-assessment-item">
                    <div class="disc-assessment-item__head">
                      <span class="disc-assessment-item__figure">
                        <strong class="mono">${escapeHtml(valText)}</strong>
                        <span>${escapeHtml(unitText)}</span>
                      </span>
                      <span class="consensus-badge consensus-badge--${assessment.scholarly_consensus}">
                        ${escapeHtml(formatConsensusLabel(assessment.scholarly_consensus))}
                      </span>
                    </div>
                    <p class="disc-assessment-item__reasoning">${escapeHtml(assessment.reasoning)}</p>
                    <div class="disc-assessment-item__sources">
                      ${sources.map((s) => `<span>${escapeHtml(s.title)}</span>`).join(' ／ ')}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </footer>
      `
      : '';

  return `
    <article
      class="disc-card disc-card--${row.status}"
      data-group-id="${escapeHtml(row.groupId)}"
    >
      <header class="disc-card__header">
        <div class="disc-card__title-wrap">
          <div class="disc-card__kicker">
            <span class="side-tag side-tag--${row.subject}">對象：${escapeHtml(subjectLabel)}</span>
            <code class="group-code">${escapeHtml(row.groupId)}</code>
            ${
              row.event
                ? `<span class="disc-event-tag mono">0${row.event.order} ${escapeHtml(row.event.id)}</span>`
                : ''
            }
          </div>
          <h3 class="disc-card__title">
            ${escapeHtml(subjectLabel)}・${escapeHtml(topicLabel)}
          </h3>
        </div>
        <div class="disc-card__status">
          ${renderRowStatusBadge(row)}
        </div>
      </header>

      <div class="disc-scope-box">
        <div class="disc-scope-box__note">${escapeHtml(row.scope.note)}</div>
        <div class="disc-scope-box__meta">
          <span><strong>口徑：</strong>${escapeHtml(formatQualifierLabel(row.scope.qualifier))}</span>
          <span><strong>UTC：</strong><span class="mono">${escapeHtml(row.scope.time_window_utc)}</span></span>
          <span><strong>包含：</strong>${renderScopeTokens(row.scope.includes)}</span>
          <span><strong>排除：</strong>${renderScopeTokens(row.scope.excludes)}</span>
        </div>
      </div>

      <div class="disc-card__body">
        ${row.comparisons
          .map((comp) => renderComparisonBlock(comp, dataset, selectedClaimId))
          .join('')}
        ${renderScopeVariantsBlock(row.scopeVariants, dataset, selectedClaimId)}
        ${singleSideHtml}
        ${renderInternalPublicGapsBlock(row.internalVsPublicGaps, dataset, selectedClaimId)}
      </div>

      ${assessmentsHtml}
    </article>
  `;
}

function renderCaveatStrip(position: 'top' | 'bottom'): string {
  return `
    <div class="disc-caveat-strip disc-caveat-strip--${position}" role="note">
      <div class="disc-caveat-strip__item">
        <span class="caveat-banner__mark">檔案警語</span>
        <strong>${escapeHtml(INTERNAL_RECORD_CAVEAT)}</strong>
      </div>
      <div class="disc-caveat-strip__item">
        <span class="disc-caveat-strip__rule-mark">統計邊界</span>
        <strong>${escapeHtml(SINGLE_BATTLE_SCOPE_CAVEAT)}</strong>
      </div>
    </div>
  `;
}

export function renderDiscrepancyView(
  rows: DiscrepancyRow[],
  dataset: BattleDataset,
  selectedClaimId: string | null,
): string {
  const computableCount = rows.filter((r) => r.hasComputable).length;
  const zeroCount = rows.filter((r) => r.hasZeroDenominator).length;
  const incomparableCount = rows.filter((r) => r.hasIncomparable).length;
  const internalPublicCount = rows.filter((r) => r.internalVsPublicGaps.length > 0).length;

  return `
    <section class="discrepancy-desk" aria-labelledby="discrepancy-page-title">
      <header class="disc-page-header">
        <div class="disc-page-header__kicker mono">
          DISCREPANCY &amp; INFLATION LEDGER ・ ${escapeHtml(dataset.battle.id.toUpperCase())}
        </div>
        <h2 id="discrepancy-page-title" class="disc-page-header__title">
          ${escapeHtml(dataset.battle.title)} — 落差表與膨脹倍數
        </h2>
        <p class="disc-page-header__desc">
          彙整本場戰役全部 <strong>${rows.length}</strong> 個可比對群組（<code>comparison_group_id</code>）。
          點擊任一數字卡片即可開啟史料檢視抽屜，查閱原始檔案出處、6 項可信度線索與結構化範圍定義。
        </p>

        ${renderCaveatStrip('top')}

        <div class="disc-summary-strip" aria-label="單場戰役群組統計">
          <div class="disc-stat">
            <span class="disc-stat__num mono">${rows.length}</span>
            <span class="disc-stat__label">對照群組總數</span>
          </div>
          <div class="disc-stat">
            <span class="disc-stat__num mono">${computableCount}</span>
            <span class="disc-stat__label">可計算倍數</span>
          </div>
          <div class="disc-stat">
            <span class="disc-stat__num mono">${zeroCount}</span>
            <span class="disc-stat__label">分母為 0（拒絕相除）</span>
          </div>
          <div class="disc-stat">
            <span class="disc-stat__num mono">${incomparableCount}</span>
            <span class="disc-stat__label">含不可比較口徑</span>
          </div>
          <div class="disc-stat">
            <span class="disc-stat__num mono">${internalPublicCount}</span>
            <span class="disc-stat__label">同方內外落差</span>
          </div>
        </div>
      </header>

      <div class="disc-list">
        ${rows.map((row) => renderDiscrepancyRow(row, dataset, selectedClaimId)).join('')}
      </div>

      ${renderCaveatStrip('bottom')}
    </section>
  `;
}
