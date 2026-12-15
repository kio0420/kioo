/**
 * Share card: a 1080x1920 poster PNG drawn on a canvas in the browser. System fonts only, no images or
 * fonts are fetched, nothing is uploaded. Long text is wrapped or truncated so it never leaves the card.
 * Layout: coloured background themed by the compass quadrant, type name, closest ideologies, the 12
 * axes, closest figures and countries, a two-axis compass, and a QR code of the result link.
 */

import { encodeQr } from './qr';

export const CARD_W = 1080;
export const CARD_H = 1920;

const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
const C = { paper: '#fffdf7', paper2: '#efe8d6', ink: '#1f1b16', muted: '#5e574b' };

/** Compass quadrant: authoritarian/security (a) or libertarian/freedom (l), left/equality (l) or right/markets (r). */
export type Quadrant = 'al' | 'ar' | 'll' | 'lr' | 'c';

/** bg: background; deep: chip; fg: text on bg; tint: compass quadrant; accent: big number on white. */
interface Theme { bg: string; deep: string; fg: string; tint: string; accent: string }
export const THEMES: Record<Quadrant, Theme> = {
  al: { bg: '#b5452f', deep: '#7d2c1d', fg: '#ffffff', tint: '#f3c9bf', accent: '#b5452f' },
  ar: { bg: '#2f5f9e', deep: '#1d3d68', fg: '#ffffff', tint: '#c4d6ef', accent: '#2f5f9e' },
  ll: { bg: '#2f7d4f', deep: '#1d5233', fg: '#ffffff', tint: '#c6e6cf', accent: '#2f7d4f' },
  lr: { bg: '#e0a92b', deep: '#8a5f08', fg: '#1f1b16', tint: '#f6e3a6', accent: '#8a5f08' },
  c: { bg: '#6b4f9e', deep: '#45316a', fg: '#ffffff', tint: '#ddd2ee', accent: '#6b4f9e' },
};
/** Colours of the four axis categories (government, foreign, economy, society). */
const CAT_COLORS = ['#5b6abf', '#c0504d', '#d9a227', '#3f8f5a'];

/**
 * Which quadrant a compass point is in. `x` is 0 (left / equality) to 100 (right / markets), `y` is 0
 * (bottom / freedom) to 100 (top / security). Within 8 points of the centre on both axes counts as centre.
 */
export function posterQuadrant(x: number, y: number): Quadrant {
  if (Math.abs(x - 50) < 8 && Math.abs(y - 50) < 8) return 'c';
  return ((y >= 50 ? 'a' : 'l') + (x >= 50 ? 'r' : 'l')) as Quadrant;
}

export interface PosterItem { name: string; sim: number }
export interface PosterAxis {
  /** Name of the pole the person leans towards. */
  name: string;
  /** Percent towards that pole, 50–100. */
  pct: number;
  /** Category index 0–3 (government, foreign, economy, society). */
  cat: number;
}
export interface ShareCardData {
  siteName: string;
  resultLabel: string;
  /** Taiwan edition badge text, or '' for the standard edition. */
  twLabel: string;
  quadrantLabel: string;
  typeName: string;
  sentence: string;
  ideoTitle: string;
  simLabel: string;
  /** Closest ideologies, best first (up to 3). */
  ideologies: PosterItem[];
  ideoDesc: string;
  axesTitle: string;
  axes: PosterAxis[];
  figTitle: string;
  figures: PosterItem[];
  ctyTitle: string;
  countries: PosterItem[];
  compassTitle: string;
  /** x: 0 left .. 100 right; y: 0 bottom .. 100 top; labels for the four ends. */
  compass: { x: number; y: number; top: string; bottom: string; left: string; right: string };
  footerLead: string;
  /** Site address shown in the footer. */
  url: string;
  /** Text encoded in the QR code (the result link), or '' for no QR code. */
  qrText: string;
  disclaimer: string;
}

type Measure = (s: string) => number;

const NO_LINE_START = '。，、；：！？．）」』》〉】,.;:!?)';
const isCjk = (ch: string) => /[⺀-鿿豈-﫿＀-￯　-〿]/.test(ch);

/** Cuts `s` (adding an ellipsis) until it fits `maxWidth`. */
export function fitText(measure: Measure, s: string, maxWidth: number): string {
  if (measure(s) <= maxWidth) return s;
  const out = Array.from(s);
  while (out.length > 0 && measure(out.join('') + '…') > maxWidth) out.pop();
  return out.join('').trimEnd() + '…';
}

/**
 * Wraps text into at most `maxLines` lines no wider than `maxWidth`: CJK text breaks anywhere, other
 * text at spaces when possible. What does not fit is replaced by an ellipsis on the last line.
 */
export function wrapText(measure: Measure, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of Array.from(text.replace(/\s+/g, ' ').trim())) {
    // Closing punctuation never starts a line: it hangs at the end of the previous one.
    if (measure(line + ch) <= maxWidth || line === '' || NO_LINE_START.includes(ch)) { line += ch; continue; }
    const sp = line.lastIndexOf(' ');
    if (!isCjk(ch) && !isCjk(line[line.length - 1]) && sp > 0 && ch !== ' ') {
      lines.push(line.slice(0, sp));
      line = line.slice(sp + 1) + ch;
    } else {
      lines.push(line.trimEnd());
      line = ch === ' ' ? '' : ch;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitText(measure, kept[maxLines - 1] + '…', maxWidth);
  return kept;
}

type Ctx = CanvasRenderingContext2D;

function setFont(ctx: Ctx, size: number, weight = 400) {
  ctx.font = `${weight} ${size}px ${FONT}`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const clampPct = (n: number) => Math.round(Math.min(100, Math.max(0, n)));

/** Draws the whole poster on a 1080x1920 context. */
export function drawShareCard(ctx: Ctx, d: ShareCardData): void {
  const PAD = 56;
  const W = CARD_W - PAD * 2;
  const th = THEMES[posterQuadrant(d.compass.x, d.compass.y)];
  const meas = (size: number, weight = 400): Measure => (s) => { setFont(ctx, size, weight); return ctx.measureText(s).width; };
  const text = (s: string, x: number, y: number, size: number, weight: number, color: string, maxW: number, align: CanvasTextAlign = 'left') => {
    setFont(ctx, size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(fitText(meas(size, weight), s, maxW), x, y);
    ctx.textAlign = 'left';
  };
  const card = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    roundRect(ctx, x + 8, y + 10, w, h, 28);
    ctx.fill();
    ctx.fillStyle = C.paper;
    roundRect(ctx, x, y, w, h, 28);
    ctx.fill();
  };
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Background with two soft circles.
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(CARD_W - 60, 230, 320, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(80, CARD_H - 260, 240, 0, Math.PI * 2);
  ctx.fill();

  // Header: site name ——— result label.
  setFont(ctx, 38, 700);
  const siteW = Math.min(ctx.measureText(d.siteName).width, W / 2);
  text(d.siteName, PAD, 104, 38, 700, th.fg, W / 2);
  setFont(ctx, 34, 700);
  const resW = Math.min(ctx.measureText(d.resultLabel).width, W / 3);
  text(d.resultLabel, PAD + W, 104, 34, 700, th.fg, W / 3, 'right');
  ctx.strokeStyle = th.fg;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(PAD + siteW + 24, 92);
  ctx.lineTo(PAD + W - resW - 24, 92);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Chips: quadrant and edition.
  let cx = PAD;
  const chip = (label: string, bg: string, fg: string) => {
    setFont(ctx, 28, 700);
    const w = Math.min(ctx.measureText(label).width + 44, W / 2);
    ctx.fillStyle = bg;
    roundRect(ctx, cx, 150, w, 52, 26);
    ctx.fill();
    text(label, cx + 22, 186, 28, 700, fg, w - 44);
    cx += w + 14;
  };
  if (d.quadrantLabel) chip(d.quadrantLabel, th.deep, '#ffffff');
  if (d.twLabel) chip(d.twLabel, C.paper, C.ink);

  // Type name and sentence.
  // Largest title size at which the type name fits on two lines (long English names step down).
  const ts = [92, 80, 68, 58].find((sz) => wrapText(meas(sz, 900), d.typeName, W, 3).length <= 2) ?? 58;
  let y = 210 + ts;
  for (const ln of wrapText(meas(ts, 900), d.typeName, W, 2)) {
    text(ln, PAD, y, ts, 900, th.fg, W);
    y += Math.round(ts * 1.13);
  }
  y += 66 - Math.round(ts * 1.13);
  ctx.globalAlpha = 0.92;
  for (const ln of wrapText(meas(32), d.sentence, W, 2)) {
    text(ln, PAD, y, 32, 400, th.fg, W);
    y += 46;
  }
  ctx.globalAlpha = 1;

  // Middle row: closest ideologies (left) and the 12 axes (right). It starts under the sentence and
  // takes whatever room a short title leaves; the bottom row and footer stay where they are.
  const MY = Math.min(570, Math.max(440, Math.round(y + 24)));
  const MH = 1330 - MY;
  const rowH = Math.min(62, Math.floor((MH - 120) / 12));
  const LX = PAD, LW = 452, RX = PAD + LW + 24, RW = W - LW - 24;
  card(LX, MY, LW, MH);
  const IP = 32, IW = LW - IP * 2;
  text(d.ideoTitle, LX + IP, MY + 56, 26, 700, C.muted, IW);
  const top = d.ideologies[0];
  let iy = MY + 120;
  if (top) {
    for (const ln of wrapText(meas(48, 900), top.name, IW, 2)) {
      text(ln, LX + IP, iy, 48, 900, C.ink, IW);
      iy += 58;
    }
    text(`${clampPct(top.sim)}%`, LX + IP, iy + 98, 116, 900, th.accent, IW);
    text(d.simLabel, LX + IP, iy + 140, 26, 700, C.muted, IW);
    iy += 196;
  }
  const rest = d.ideologies.slice(1, 3);
  const restTop = MY + MH - 40 - rest.length * 60;
  const descLines = Math.max(0, Math.floor((restTop - 24 - iy + 34) / 36));
  for (const ln of wrapText(meas(24), d.ideoDesc, IW, descLines)) {
    text(ln, LX + IP, iy, 24, 400, C.muted, IW);
    iy += 36;
  }
  if (rest.length) {
    ctx.strokeStyle = C.paper2;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(LX + IP, restTop - 8);
    ctx.lineTo(LX + LW - IP, restTop - 8);
    ctx.stroke();
    rest.forEach((it, i) => {
      const ry = restTop + 44 + i * 60;
      text(`${clampPct(it.sim)}%`, LX + LW - IP, ry, 28, 700, C.muted, 90, 'right');
      text(it.name, LX + IP, ry, 30, 700, C.ink, IW - 100);
    });
  }

  card(RX, MY, RW, MH);
  text(d.axesTitle, RX + 32, MY + 58, 30, 900, C.ink, RW - 64);
  d.axes.slice(0, 12).forEach((a, i) => {
    const ry = MY + 104 + i * rowH;
    const pct = clampPct(a.pct);
    ctx.fillStyle = CAT_COLORS[a.cat] ?? C.muted;
    ctx.beginPath();
    ctx.arc(RX + 40, ry + 14, 9, 0, Math.PI * 2);
    ctx.fill();
    text(`${pct}%`, RX + RW - 32, ry + 22, 26, 700, C.ink, 90, 'right');
    text(a.name, RX + 60, ry + 22, 26, 700, C.ink, RW - 60 - 32 - 96);
    const bx = RX + 60, bw = RW - 60 - 32;
    ctx.fillStyle = C.paper2;
    roundRect(ctx, bx, ry + 32, bw, 12, 6);
    ctx.fill();
    ctx.fillStyle = th.bg;
    roundRect(ctx, bx, ry + 32, Math.max(12, (bw * pct) / 100), 12, 6);
    ctx.fill();
  });

  // Bottom row: figures and countries (left), compass (right).
  const BY = MY + MH + 26, BH = 182, BG = 16;
  const people = (title: string, items: PosterItem[], by: number, round: boolean) => {
    card(LX, by, LW, BH);
    text(title, LX + 28, by + 44, 26, 900, C.ink, LW - 56);
    const colW = (LW - 40) / 3;
    items.slice(0, 3).forEach((it, i) => {
      const mx = LX + 20 + colW * i + colW / 2;
      ctx.fillStyle = th.bg;
      if (round) {
        ctx.beginPath();
        ctx.arc(mx, by + 88, 28, 0, Math.PI * 2);
        ctx.fill();
      } else {
        roundRect(ctx, mx - 30, by + 62, 60, 52, 10);
        ctx.fill();
      }
      text(Array.from(it.name)[0] ?? '', mx, by + 99, 28, 900, th.fg, 52, 'center');
      text(it.name, mx, by + 144, 21, 700, C.ink, colW - 10, 'center');
      text(`${clampPct(it.sim)}%`, mx, by + 170, 21, 400, C.muted, colW - 10, 'center');
    });
  };
  people(d.figTitle, d.figures, BY, true);
  people(d.ctyTitle, d.countries, BY + BH + BG, false);

  const CH = BH * 2 + BG;
  card(RX, BY, RW, CH);
  text(d.compassTitle, RX + 28, BY + 44, 26, 900, C.ink, RW - 56);
  const S = 280;
  const px = RX + (RW - S) / 2, py = BY + 76;
  const h2 = S / 2;
  const quads: [number, number, string][] = [
    [0, 0, THEMES.al.tint], [h2, 0, THEMES.ar.tint], [0, h2, THEMES.ll.tint], [h2, h2, THEMES.lr.tint],
  ];
  for (const [qx, qy, col] of quads) {
    ctx.fillStyle = col;
    ctx.fillRect(px + qx, py + qy, h2, h2);
  }
  ctx.strokeStyle = 'rgba(31,27,22,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px + h2, py);
  ctx.lineTo(px + h2, py + S);
  ctx.moveTo(px, py + h2);
  ctx.lineTo(px + S, py + h2);
  ctx.stroke();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(px, py, S, S);
  text(d.compass.top, px + h2, py + 28, 20, 700, C.ink, S - 20, 'center');
  text(d.compass.bottom, px + h2, py + S - 12, 20, 700, C.ink, S - 20, 'center');
  const side = (RW - S) / 2 - 14;
  text(d.compass.left, px - 8, py + h2 + 7, 20, 700, C.ink, side, 'right');
  text(d.compass.right, px + S + 8, py + h2 + 7, 20, 700, C.ink, side);
  const mx = px + (clampPct(d.compass.x) / 100) * S;
  const my = py + (1 - clampPct(d.compass.y) / 100) * S;
  ctx.lineCap = 'round';
  for (const [w, col] of [[11, '#ffffff'], [6, C.ink]] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(mx - 13, my - 13);
    ctx.lineTo(mx + 13, my + 13);
    ctx.moveTo(mx + 13, my - 13);
    ctx.lineTo(mx - 13, my + 13);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  // Footer: lead line, site address, disclaimer and the QR code of the result link.
  const FY = BY + CH + 28;
  const qr = d.qrText ? encodeQr(d.qrText) : null;
  let qrBox = 0;
  if (qr) {
    const n = qr.size + 4; // two modules of quiet zone on each side
    const scale = Math.max(2, Math.floor(150 / n));
    qrBox = n * scale;
    const qx = PAD + W - qrBox, qy = Math.min(FY, CARD_H - 24 - qrBox);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, qx - 6, qy - 6, qrBox + 12, qrBox + 12, 12);
    ctx.fill();
    ctx.fillStyle = '#000000';
    qr.modules.forEach((row, ry) => row.forEach((dark, rx) => {
      if (dark) ctx.fillRect(qx + (rx + 2) * scale, qy + (ry + 2) * scale, scale, scale);
    }));
  }
  const FW = W - (qrBox ? qrBox + 36 : 0);
  text(d.footerLead, PAD, FY + 44, 34, 900, th.fg, FW);
  text(`${d.url} ↗`, PAD, FY + 88, 26, 700, th.fg, FW);
  ctx.globalAlpha = 0.8;
  const dis = wrapText(meas(19), d.disclaimer, FW, 1)[0];
  if (dis) text(dis, PAD, FY + 124, 19, 400, th.fg, FW);
  ctx.globalAlpha = 1;
}

/** Draws the card and hands the PNG to the user. Resolves false if the browser cannot make a canvas/PNG. */
export function downloadShareCard(d: ShareCardData, filename = 'kioo-result.png'): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(false); return; }
      drawShareCard(ctx, d);
      canvas.toBlob((blob) => {
        if (!blob) { resolve(false); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve(true);
      }, 'image/png');
    } catch {
      resolve(false);
    }
  });
}
