import type { SimulationResult } from '../core/index';

/**
 * Renders a crisp SVG time-series chart of front troops, total troops (incl. garrisons),
 * and daily supply shortfall shading across the campaign simulation.
 */
export function renderSimulationChartSvg(
  sim: SimulationResult,
  currentDay: number,
): string {
  const width = 580;
  const height = 220;
  const padL = 58;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const totalDays = Math.max(1, sim.days.length);
  const maxTroops = Math.max(1, sim.summary.initialTroops);

  const xOf = (day: number): number => padL + ((day - 1) / Math.max(1, totalDays - 1)) * plotW;
  const yOf = (troops: number): number => padT + (1 - Math.min(1, Math.max(0, troops / maxTroops))) * plotH;

  // Grid lines
  const grid: string[] = [];
  for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
    const y = padT + (1 - frac) * plotH;
    const val = Math.round(maxTroops * frac);
    const label = val >= 1000 ? `${Math.round(val / 1000)}k` : `${val}`;
    grid.push(
      `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#242424" stroke-width="1" />`,
      `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#888888" font-size="11" font-family="IBM Plex Mono, monospace">${label}</text>`,
    );
  }

  // Shortfall intensity bars in background
  const barW = Math.max(1.5, plotW / totalDays);
  const shortfallBars = sim.days
    .filter((d) => d.shortfallRatio > 0.05)
    .map((d) => {
      const x = xOf(d.day) - barW / 2;
      const h = d.shortfallRatio * plotH;
      const y = padT + plotH - h;
      const color = d.chainBroken ? 'rgba(239, 68, 68, 0.26)' : 'rgba(245, 158, 11, 0.16)';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" />`;
    })
    .join('');

  // Total troops (dashed blue) & front troops (solid electric yellow)
  const totalPts = sim.days.map((d) => `${xOf(d.day).toFixed(1)},${yOf(d.totalTroops).toFixed(1)}`).join(' ');
  const frontPts = sim.days.map((d) => `${xOf(d.day).toFixed(1)},${yOf(d.frontTroops).toFixed(1)}`).join(' ');

  // Day axis ticks
  const dayTicks: string[] = [];
  const step = Math.max(1, Math.round(totalDays / 5));
  for (let d = 1; d <= totalDays; d += step) {
    const x = xOf(d);
    dayTicks.push(
      `<text x="${x.toFixed(1)}" y="${padT + plotH + 18}" text-anchor="middle" fill="#888888" font-size="11" font-family="IBM Plex Mono, monospace">D${d}</text>`,
    );
  }

  // Playhead line
  const clampedDay = Math.min(totalDays, Math.max(1, currentDay));
  const playX = xOf(clampedDay);

  return `
    <svg class="curve-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="兵力變化與短缺時間軸">
      ${grid.join('\n')}
      ${shortfallBars}
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#3a3a3a" stroke-width="1.5" />
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="#3a3a3a" stroke-width="1.5" />
      <polyline fill="none" stroke="#3b82f6" stroke-width="1.75" stroke-dasharray="5 4" points="${totalPts}" />
      <polyline fill="none" stroke="#faff69" stroke-width="2.5" points="${frontPts}" />
      <line x1="${playX.toFixed(1)}" y1="${padT}" x2="${playX.toFixed(1)}" y2="${padT + plotH}" stroke="#ffffff" stroke-width="1.25" stroke-dasharray="3 3" />
      ${dayTicks.join('\n')}
      <text x="${padL + plotW / 2}" y="${height - 4}" text-anchor="middle" fill="#cccccc" font-size="11" font-family="Noto Sans TC, sans-serif">戰役天數（黃線：前線兵力／藍虛線：含中繼站守軍／紅橘底：缺糧程度）</text>
    </svg>
  `;
}
