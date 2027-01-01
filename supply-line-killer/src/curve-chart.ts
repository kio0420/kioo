import { computeMaxRangeKm, sampleDeliveryCurve, type TransportSpec } from '../core/index';

export interface CurveSeries {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly transport: TransportSpec;
}

const DENSE_RATIOS = Array.from({ length: 21 }, (_, i) => i / 20);

/**
 * Renders the 3-transport delivery curve comparison as a crisp inline SVG.
 * - normalized: x = d / D_max (0%..100%), y = net / payload (0%..100%) — all 3 overlap on y = 1 - x
 * - absolute: x = distance (km), y = net / payload (0%..100%) — reveals the 24x scale gap
 */
export function renderCurveChartSvg(
  seriesList: readonly CurveSeries[],
  mode: 'normalized' | 'absolute',
): string {
  const width = 560;
  const height = 270;
  const padL = 52;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxKm = Math.max(...seriesList.map((s) => computeMaxRangeKm(s.transport)));
  const xOf = (val: number): number => padL + (mode === 'normalized' ? val : val / maxKm) * plotW;
  const yOf = (ratio: number): number => padT + (1 - ratio) * plotH;

  // Grid lines
  const gridParts: string[] = [];
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    const y = yOf(tick);
    gridParts.push(
      `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#242424" stroke-width="1" />`,
      `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#888888" font-size="11" font-family="IBM Plex Mono, monospace">${Math.round(tick * 100)}%</text>`,
    );

    const x = mode === 'normalized' ? xOf(tick) : xOf(tick * maxKm);
    const xLabel = mode === 'normalized' ? `${Math.round(tick * 100)}%` : `${Math.round(tick * maxKm)} km`;
    gridParts.push(
      `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#242424" stroke-width="1" />`,
      `<text x="${x}" y="${padT + plotH + 18}" text-anchor="middle" fill="#888888" font-size="11" font-family="IBM Plex Mono, monospace">${xLabel}</text>`,
    );
  }

  // Curves & key markers (25%, 50%, 75%)
  const pathParts: string[] = [];
  seriesList.forEach((s, idx) => {
    const points = sampleDeliveryCurve(s.transport, DENSE_RATIOS);
    const coords = points
      .map((p) => {
        const x = mode === 'normalized' ? xOf(p.distanceRatio) : xOf(p.distanceKm);
        const y = yOf(p.cargoRatio);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    // In normalized mode, dash offsets make all 3 overlapping lines visibly distinct
    const dashAttr =
      mode === 'normalized'
        ? idx === 0
          ? ''
          : idx === 1
            ? 'stroke-dasharray="10 6"'
            : 'stroke-dasharray="3 5"'
        : '';

    pathParts.push(
      `<polyline fill="none" stroke="${s.color}" stroke-width="${mode === 'normalized' && idx === 0 ? 4 : 2.5}" ${dashAttr} points="${coords}" />`,
    );

    for (const r of [0.25, 0.5, 0.75]) {
      const pt = sampleDeliveryCurve(s.transport, [r])[0];
      const cx = mode === 'normalized' ? xOf(pt.distanceRatio) : xOf(pt.distanceKm);
      const cy = yOf(pt.cargoRatio);
      pathParts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="${s.color}" stroke="#0a0a0a" stroke-width="1.5" />`,
      );
    }
  });

  const xAxisTitle = mode === 'normalized' ? '距離 ÷ 極限距離 (d / D_max)' : '單程距離 (km)';

  return `
    <svg class="curve-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="三種運具淨送達曲線對照圖">
      ${gridParts.join('\n')}
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#3a3a3a" stroke-width="1.5" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="#3a3a3a" stroke-width="1.5" />
      ${pathParts.join('\n')}
      <text x="${padL + plotW / 2}" y="${height - 6}" text-anchor="middle" fill="#cccccc" font-size="11" font-family="Noto Sans TC, sans-serif">${xAxisTitle}</text>
      <text x="14" y="${padT + plotH / 2}" text-anchor="middle" fill="#cccccc" font-size="11" font-family="Noto Sans TC, sans-serif" transform="rotate(-90 14 ${padT + plotH / 2})">單趟淨送達佔載重 (%)</text>
    </svg>
  `;
}
