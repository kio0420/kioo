// 簡單的 SVG 圖表：時間序列長條、橫向長條、直方圖。顏色交給 CSS。

import { esc } from './html.ts';

export interface SeriesPoint {
  label: string;
  value: number;
  title?: string;
}

/** 直立長條圖（每日交易量、每日告警數）。 */
export function columnChart(points: SeriesPoint[], opts: { height?: number; unit?: string; tickEvery?: number; cls?: string } = {}): string {
  const height = opts.height ?? 160;
  const width = Math.max(320, points.length * 8);
  const max = Math.max(1, ...points.map((p) => p.value));
  const bw = width / Math.max(1, points.length);
  const top = 12;
  const base = height - 22;
  const out = [`<svg class="chart ${opts.cls ?? ''}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img">`];
  out.push(`<line class="axis" x1="0" y1="${base}" x2="${width}" y2="${base}"/>`);
  points.forEach((p, i) => {
    const h = ((base - top) * p.value) / max;
    out.push(`<rect class="bar" x="${(i * bw + 0.5).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${h.toFixed(1)}"><title>${esc(p.title ?? `${p.label}：${p.value.toLocaleString('en-US')}${opts.unit ?? ''}`)}</title></rect>`);
    if (opts.tickEvery && i % opts.tickEvery === 0) out.push(`<text class="tick" x="${(i * bw).toFixed(1)}" y="${height - 6}">${esc(p.label)}</text>`);
  });
  out.push(`<text class="tick max" x="2" y="10">${esc(max.toLocaleString('en-US'))}${esc(opts.unit ?? '')}</text>`);
  out.push('</svg>');
  return out.join('');
}

/** 橫向長條（各規則命中數、各情境偵測率）。value 介於 0–max。 */
export function barList(items: Array<{ label: string; value: number; text?: string; cls?: string }>, max?: number): string {
  const m = max ?? Math.max(1, ...items.map((i) => i.value));
  return `<ul class="barlist">${items
    .map((i) => `<li><span class="bl-label">${esc(i.label)}</span><span class="bl-track"><span class="bl-fill ${esc(i.cls ?? '')}" style="width:${Math.max(0, Math.min(100, (i.value / m) * 100)).toFixed(1)}%"></span></span><span class="bl-value">${esc(i.text ?? i.value.toLocaleString('en-US'))}</span></li>`)
    .join('')}</ul>`;
}

/** 分數直方圖：0–100 每 10 分一格，門檻以上另一個顏色。 */
export function scoreHistogram(scores: number[], threshold: number): string {
  const bins = new Array(10).fill(0);
  for (const s of scores) bins[Math.min(9, Math.floor(s / 10))]++;
  const max = Math.max(1, ...bins);
  const width = 400;
  const height = 150;
  const bw = width / 10;
  const base = height - 20;
  const out = [`<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="告警分數分布">`];
  bins.forEach((n, i) => {
    const h = ((base - 12) * n) / max;
    const cls = i * 10 >= threshold ? 'bar hot' : 'bar';
    out.push(`<rect class="${cls}" x="${i * bw + 2}" y="${(base - h).toFixed(1)}" width="${bw - 4}" height="${h.toFixed(1)}"><title>${i * 10}–${i * 10 + 9} 分：${n} 筆</title></rect>`);
    out.push(`<text class="tick" x="${i * bw + bw / 2}" y="${height - 5}" text-anchor="middle">${i * 10}</text>`);
    if (n) out.push(`<text class="tick" x="${i * bw + bw / 2}" y="${(base - h - 3).toFixed(1)}" text-anchor="middle">${n}</text>`);
  });
  out.push('</svg>');
  return out.join('');
}
