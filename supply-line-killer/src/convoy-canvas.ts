import type { DailySupplyResult } from '../core/index';

export interface ConvoyRenderState {
  readonly depotLabel: string;
  readonly frontLabel: string;
  readonly transportLabel: string;
  readonly maxAxisKm: number;
  readonly result: DailySupplyResult;
  readonly landmarks: ReadonlyArray<{ label: string; distanceKm: number }>;
  /** Animation phase in [0, 1) advancing continuously with time. */
  readonly phase: number;
  /** Optional active relay depot distances (km) rendered along the track. */
  readonly relayDepotsKm?: readonly number[];
  /** Optional normalized remaining forage stock [0..1] per spatial cell. */
  readonly forageCellRatios?: readonly number[];
}

const CONVOY_COUNT = 6;

const COLORS = {
  bg: '#121212',
  track: '#2a2a2a',
  trackActive: '#444444',
  trackDanger: '#7f1d1d',
  cargo: '#faff69',
  selfBurn: '#f59e0b',
  danger: '#ef4444',
  ink: '#ffffff',
  muted: '#888888',
  depot: '#3b82f6',
  frontOk: '#22c55e',
  frontWarn: '#f59e0b',
  frontCollapse: '#ef4444',
};

/**
 * Draws a single horizontal supply line on a 2D Canvas:
 * - Left: depot; Right (at distanceKm): army front
 * - Vertical dashed line at maxRangeKm
 * - Shuttling convoy bars whose two-color fill strictly matches cargoRatio & selfBurnRatio
 */
export function drawSupplyLineCanvas(
  canvas: HTMLCanvasElement,
  state: ConvoyRenderState,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssWidth = Math.max(300, canvas.clientWidth || 720);
  const cssHeight = Math.max(150, canvas.clientHeight || 220);

  if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  // Background
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const padL = 36;
  const padR = 36;
  const lineW = cssWidth - padL - padR;
  const axisKm = Math.max(state.maxAxisKm, state.result.trip.maxRangeKm * 1.15, state.result.trip.distanceKm * 1.05);
  const xOf = (km: number): number => padL + Math.min(1, Math.max(0, km / axisKm)) * lineW;

  const trackY = Math.round(cssHeight * 0.56);
  const outboundY = trackY - 22;
  const returnY = trackY + 14;

  const depotX = xOf(0);
  const frontX = xOf(state.result.trip.distanceKm);
  const limitX = xOf(state.result.trip.maxRangeKm);
  const { cargoRatio, selfBurnRatio, beyondLimit, maxRangeKm, distanceKm } = state.result.trip;

  // Danger zone shading beyond maxRangeKm
  if (limitX < padL + lineW) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
    ctx.fillRect(limitX, 24, padL + lineW - limitX, cssHeight - 54);
  }

  // Base full-axis rail
  ctx.strokeStyle = COLORS.track;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(depotX, trackY);
  ctx.lineTo(padL + lineW, trackY);
  ctx.stroke();

  // Active supply line segment
  ctx.strokeStyle = beyondLimit ? COLORS.trackDanger : COLORS.trackActive;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(depotX, trackY);
  ctx.lineTo(frontX, trackY);
  ctx.stroke();

  // Optional spatial forage remaining strip beneath the track
  if (state.forageCellRatios && state.forageCellRatios.length > 0) {
    const n = state.forageCellRatios.length;
    const cellPx = lineW / n;
    for (let i = 0; i < n; i++) {
      const ratio = Math.min(1, Math.max(0, state.forageCellRatios[i]));
      if (ratio <= 0.01) continue;
      ctx.fillStyle = `rgba(34, 197, 94, ${(0.12 + ratio * 0.45).toFixed(2)})`;
      ctx.fillRect(padL + i * cellPx, trackY + 28, Math.max(1, cellPx - 1), 5);
    }
  }

  // Optional relay depot markers along the line
  if (state.relayDepotsKm && state.relayDepotsKm.length > 0) {
    for (const dKm of state.relayDepotsKm) {
      if (dKm <= 0 || dKm > axisKm) continue;
      const rx = xOf(dKm);
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(rx - 4, trackY - 8, 8, 16);
      ctx.strokeStyle = '#0a0a0a';
      ctx.lineWidth = 1;
      ctx.strokeRect(rx - 4, trackY - 8, 8, 16);
    }
  }

  // Landmarks along the route
  ctx.font = '11px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  for (const lm of state.landmarks) {
    if (lm.distanceKm <= 0 || lm.distanceKm > axisKm) continue;
    const lx = xOf(lm.distanceKm);
    ctx.fillStyle = '#555555';
    ctx.fillRect(lx - 0.5, trackY - 4, 1, 8);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(lm.label, lx, cssHeight - 14);
  }

  // Limit vertical dashed line (極限距離)
  ctx.save();
  ctx.strokeStyle = COLORS.danger;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(limitX, 22);
  ctx.lineTo(limitX, cssHeight - 28);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = COLORS.danger;
  ctx.font = '600 11px "IBM Plex Mono", "Noto Sans TC", monospace';
  ctx.textAlign = limitX > cssWidth - 130 ? 'right' : 'left';
  ctx.fillText(
    `極限距離 ${Math.round(maxRangeKm).toLocaleString('en-US')} km`,
    limitX > cssWidth - 130 ? limitX - 6 : limitX + 6,
    34,
  );

  // Shuttling convoy bars (top lane = outbound loaded, bottom lane = returning)
  const spanPx = Math.max(0, frontX - depotX);
  if (spanPx > 14) {
    const barW = Math.min(34, Math.max(18, spanPx / 12));
    const barH = 10;

    for (let i = 0; i < CONVOY_COUNT; i++) {
      // Outbound vehicles: depot -> front
      const outT = (state.phase + i / CONVOY_COUNT) % 1;
      const outX = depotX + outT * (spanPx - barW);

      // Strictly reflect cargoRatio & selfBurnRatio computed by core/supply.ts
      // Outbound self-burn is gradually consumed along the trip, leaving return reserve + net cargo
      const cargoW = barW * cargoRatio;
      const selfW = barW * selfBurnRatio;

      // Draw self-consumption portion (left/back) and net cargo portion (right/front)
      ctx.fillStyle = beyondLimit ? COLORS.danger : COLORS.selfBurn;
      ctx.fillRect(outX, outboundY, selfW, barH);

      if (cargoW > 0.25) {
        ctx.fillStyle = COLORS.cargo;
        ctx.fillRect(outX + selfW, outboundY, cargoW, barH);
      }

      ctx.strokeStyle = '#0a0a0a';
      ctx.lineWidth = 1;
      ctx.strokeRect(outX, outboundY, barW, barH);

      // Return vehicles: front -> depot (empty of cargo, burning return half of self-consumption)
      const retT = (state.phase + i / CONVOY_COUNT + 0.5) % 1;
      const retX = frontX - barW - retT * (spanPx - barW);
      const returnReserveRatio = Math.max(0.08, (selfBurnRatio * 0.5) * (1 - retT));
      const retFillW = barW * Math.min(1, returnReserveRatio);

      ctx.fillStyle = '#242424';
      ctx.fillRect(retX, returnY, barW, barH - 2);
      ctx.fillStyle = beyondLimit ? 'rgba(239, 68, 68, 0.55)' : 'rgba(245, 158, 11, 0.65)';
      ctx.fillRect(retX, returnY, retFillW, barH - 2);
      ctx.strokeStyle = '#3a3a3a';
      ctx.strokeRect(retX, returnY, barW, barH - 2);
    }
  }

  // Depot node (left)
  ctx.fillStyle = COLORS.depot;
  ctx.fillRect(depotX - 7, trackY - 12, 14, 24);
  ctx.fillStyle = COLORS.ink;
  ctx.font = '600 12px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(state.depotLabel, depotX - 7, trackY - 38);

  // Army front node (right at distanceKm)
  const frontColor = beyondLimit
    ? COLORS.frontCollapse
    : state.result.dailyShortfallKg > 0
      ? COLORS.frontWarn
      : COLORS.frontOk;
  ctx.fillStyle = frontColor;
  ctx.beginPath();
  ctx.arc(frontX, trackY, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0a0a0a';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = beyondLimit ? COLORS.danger : COLORS.ink;
  ctx.font = '700 12px "IBM Plex Mono", "Noto Sans TC", monospace';
  const labelAlignRight = frontX > cssWidth - 140;
  ctx.textAlign = labelAlignRight ? 'right' : 'left';
  const labelX = labelAlignRight ? frontX - 12 : frontX + 12;
  ctx.fillText(`${state.frontLabel} · ${Math.round(distanceKm).toLocaleString('en-US')} km`, labelX, trackY - 38);

  // Direction hint
  ctx.fillStyle = COLORS.muted;
  ctx.font = '11px "IBM Plex Mono", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`→ 去程：${Math.round(cargoRatio * 100)}% 淨貨 / ${Math.round(selfBurnRatio * 100)}% 自耗`, padL, 18);

  ctx.restore();
}
