/**
 * Share card: a 1080x1920 poster PNG drawn on a canvas in the browser. Nothing is uploaded. Portraits
 * and flags are read from Wikimedia Commons (upload.wikimedia.org, which allows canvas use); any picture
 * that does not arrive is replaced by an initial, so the card is always made. Long text is wrapped or
 * truncated so it never leaves the card.
 * Layout: dark background themed by the compass quadrant; header; type name with the closest ideology;
 * a large portrait of the closest figure beside the 12 axes; figures and countries with pictures beside a
 * coloured compass; and a footer with the QR code of the result link.
 */

import { commonsCandidates } from './commons';
import { encodeQr } from './qr';

export const CARD_W = 1080;
export const CARD_H = 1920;

const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
const WHITE = '#ffffff';
const MUTED = 'rgba(255,255,255,0.72)';

/** Compass quadrant: authoritarian/security (a) or libertarian/freedom (l), left/equality (l) or right/markets (r). */
export type Quadrant = 'al' | 'ar' | 'll' | 'lr' | 'c';

/** bg: background; panel: boxes on it; accent: light colour for highlights; tint: compass quadrant. */
interface Theme { bg: string; panel: string; accent: string; tint: string }
export const THEMES: Record<Quadrant, Theme> = {
  al: { bg: '#6e211c', panel: '#561813', accent: '#f5ab9f', tint: '#e5787a' },
  ar: { bg: '#183663', panel: '#11284b', accent: '#a7c7f5', tint: '#64aee8' },
  ll: { bg: '#0e4a2c', panel: '#0a3a22', accent: '#8fe0ae', tint: '#8fd17e' },
  lr: { bg: '#5e4710', panel: '#47350a', accent: '#f3d985', tint: '#e6d75c' },
  c: { bg: '#43306a', panel: '#33244f', accent: '#cdb9f2', tint: '#b9a3e3' },
};
/** One colour per axis row, in axis order. */
const AXIS_COLORS = [
  '#e0703a', '#2aa79b', '#dfe9e3', '#d9505f', '#3f8fd8', '#dfe9e3',
  '#d9483b', '#9b4fc2', '#dfe9e3', '#e0703a', '#e0559a', '#5f7fc9',
];

/**
 * Which quadrant a compass point is in. `x` is 0 (left / equality) to 100 (right / markets), `y` is 0
 * (bottom / freedom) to 100 (top / security). Within 8 points of the centre on both axes counts as centre.
 */
export function posterQuadrant(x: number, y: number): Quadrant {
  if (Math.abs(x - 50) < 8 && Math.abs(y - 50) < 8) return 'c';
  return ((y >= 50 ? 'a' : 'l') + (x >= 50 ? 'r' : 'l')) as Quadrant;
}

export interface PosterItem {
  name: string;
  sim: number;
  /** Commons file name of a portrait or flag. */
  pic?: string;
  /** A short line under the name (the figure's country). */
  desc?: string;
}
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
  /** Label over the closest figure's name, e.g. 「最相近的人物」. */
  bestLabel?: string;
  /** Closest ideologies, best first (up to 3). */
  ideologies: PosterItem[];
  ideoDesc: string;
  axesTitle: string;
  axes: PosterAxis[];
  figTitle: string;
  /** Closest figures, best first; the first one gets the large portrait. */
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

/** Pictures by Commons file name, at the two sizes the card uses. */
export interface CardImages { big: Map<string, CanvasImageSource>; small: Map<string, CanvasImageSource> }

type Measure = (s: string) => number;

const NO_LINE_START = '。，、；：！？．）」』》〉】,.;:!?)';
const isCjk = (ch: string) => /[⺀-鿿豈-﫿＀-￯　-〿]/.test(ch);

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

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | [number, number, number, number]) {
  const [tl, tr, br, bl] = typeof r === 'number' ? [r, r, r, r] : r;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.arcTo(x + w, y, x + w, y + h, tr);
  ctx.arcTo(x + w, y + h, x, y + h, br);
  ctx.arcTo(x, y + h, x, y, bl);
  ctx.arcTo(x, y, x + w, y, tl);
  ctx.closePath();
}

const clampPct = (n: number) => Math.round(Math.min(100, Math.max(0, n)));

/** Size of a picture, or 0 when it is not usable. */
function picSize(img: CanvasImageSource): [number, number] {
  const el = img as HTMLImageElement;
  const w = Number(el.naturalWidth || (img as { width?: number }).width || 0);
  const h = Number(el.naturalHeight || (img as { height?: number }).height || 0);
  return [w, h];
}

/**
 * Draws `img` to fill the current clip box (x, y, w, h), cropping the longer side. `focusY` is where the
 * vertical crop sits: 0 keeps the top, 0.5 the middle (portraits keep the face near the top).
 */
function drawCover(ctx: Ctx, img: CanvasImageSource, x: number, y: number, w: number, h: number, focusY = 0.5) {
  const [iw, ih] = picSize(img);
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale, sh = h / scale;
  const sx = (iw - sw) / 2, sy = (ih - sh) * focusY;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/** Draws the whole poster on a 1080x1920 context. Pictures missing from `images` get an initial instead. */
export function drawShareCard(ctx: Ctx, d: ShareCardData, images?: CardImages): void {
  const PAD = 64;
  const W = CARD_W - PAD * 2;
  const th = THEMES[posterQuadrant(d.compass.x, d.compass.y)];
  const big = images?.big ?? new Map<string, CanvasImageSource>();
  const small = images?.small ?? new Map<string, CanvasImageSource>();
  const meas = (size: number, weight = 400): Measure => (s) => { setFont(ctx, size, weight); return ctx.measureText(s).width; };
  const text = (s: string, x: number, y: number, size: number, weight: number, color: string, maxW: number, align: CanvasTextAlign = 'left') => {
    setFont(ctx, size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(fitText(meas(size, weight), s, maxW), x, y);
    ctx.textAlign = 'left';
  };
  const panel = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = th.panel;
    roundRect(ctx, x, y, w, h, 30);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 30);
    ctx.stroke();
  };
  const initial = (name: string) => Array.from(name.trim())[0] ?? '';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Background with a soft circle in the top right corner.
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(CARD_W, 110, 420, 0, Math.PI * 2);
  ctx.fill();

  // Header: site name ——— result label.
  setFont(ctx, 56, 700);
  const siteW = Math.min(ctx.measureText(d.siteName).width, W / 2);
  text(d.siteName, PAD, 122, 56, 700, WHITE, W / 2);
  setFont(ctx, 34, 700);
  const resW = Math.min(ctx.measureText(d.resultLabel).width, W / 3);
  text(d.resultLabel, PAD + W, 112, 34, 700, MUTED, W / 3, 'right');
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD + siteW + 32, 100);
  ctx.lineTo(PAD + W - resW - 32, 100);
  ctx.stroke();

  // Small label (quadrant, edition), the type name and the closest ideology.
  const label = [d.quadrantLabel, d.twLabel].filter(Boolean).join(' · ');
  let y = 212;
  if (label) text(label, PAD, y, 34, 700, th.accent, W);
  const ts = [96, 84, 72, 60].find((sz) => wrapText(meas(sz, 900), d.typeName, W, 3).length <= 2) ?? 60;
  y += Math.round(ts * 1.02);
  for (const ln of wrapText(meas(ts, 900), d.typeName, W, 2)) {
    text(ln, PAD, y, ts, 900, WHITE, W);
    y += Math.round(ts * 1.1);
  }
  const ideo = d.ideologies[0];
  if (ideo) {
    y += 52 - Math.round(ts * 1.1);
    const pct = `${clampPct(ideo.sim)}%`;
    setFont(ctx, 32, 700);
    const pw = ctx.measureText(pct).width;
    const lead = `${d.ideoTitle}：`;
    setFont(ctx, 32, 400);
    const lw = Math.min(ctx.measureText(lead).width, W / 2);
    text(lead, PAD, y, 32, 400, MUTED, W / 2);
    text(ideo.name, PAD + lw, y, 32, 700, WHITE, W - lw - pw - 20);
    setFont(ctx, 32, 700);
    const nw = Math.min(ctx.measureText(fitText(meas(32, 700), ideo.name, W - lw - pw - 20)).width, W - lw - pw - 20);
    text(pct, PAD + lw + nw + 16, y, 32, 700, th.accent, pw + 4);
  }

  // Middle row: the closest figure's portrait (left) and the 12 axes (right).
  const MY = Math.min(470, Math.max(360, Math.round(y + 40)));
  const MB = 1110;
  const MH = MB - MY;
  const LX = PAD, LW = 400, RX = PAD + LW + 24, RW = W - LW - 24;
  panel(LX, MY, LW, MH);
  const hero = d.figures[0];
  const TA = 236; // text area under the portrait
  const PH = MH - TA;
  if (hero) {
    const img = hero.pic ? big.get(hero.pic) : undefined;
    ctx.save();
    roundRect(ctx, LX, MY, LW, PH, [30, 30, 0, 0]);
    ctx.clip();
    if (img) {
      drawCover(ctx, img, LX, MY, LW, PH, 0.18);
      // Grey the photo, then tint it with the theme so every portrait looks alike.
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = '#808080';
      roundRect(ctx, LX, MY, LW, PH, 0);
      ctx.fill();
      ctx.globalCompositeOperation = 'color';
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = th.bg;
      roundRect(ctx, LX, MY, LW, PH, 0);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(ctx, LX, MY, LW, PH, 0);
      ctx.fill();
      text(initial(hero.name), LX + LW / 2, MY + PH / 2 + 60, 170, 900, 'rgba(255,255,255,0.5)', LW - 40, 'center');
    }
    const fade = typeof ctx.createLinearGradient === 'function' ? ctx.createLinearGradient(0, MY + PH - 140, 0, MY + PH) : null;
    if (fade) {
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(1, th.panel);
      ctx.fillStyle = fade;
      roundRect(ctx, LX, MY + PH - 140, LW, 140, 0);
      ctx.fill();
    }
    ctx.restore();
    const IX = LX + 32, IW = LW - 64;
    text(`${clampPct(hero.sim)}%`, IX, MY + PH + 92, 96, 900, WHITE, IW);
    text(d.bestLabel || d.simLabel, IX, MY + PH + 134, 26, 700, MUTED, IW);
    text(hero.name, IX, MY + PH + 182, 42, 900, WHITE, IW);
    if (hero.desc) text(hero.desc, IX, MY + PH + 220, 24, 400, MUTED, IW);
  } else if (ideo) {
    const IX = LX + 32, IW = LW - 64;
    text(d.ideoTitle, IX, MY + 70, 28, 700, MUTED, IW);
    let iy = MY + 140;
    for (const ln of wrapText(meas(52, 900), ideo.name, IW, 3)) {
      text(ln, IX, iy, 52, 900, WHITE, IW);
      iy += 64;
    }
    text(`${clampPct(ideo.sim)}%`, IX, iy + 90, 110, 900, th.accent, IW);
    text(d.simLabel, IX, iy + 136, 26, 700, MUTED, IW);
    iy += 200;
    const lines = Math.max(0, Math.floor((MB - 40 - iy) / 38));
    for (const ln of wrapText(meas(26), d.ideoDesc, IW, lines)) {
      text(ln, IX, iy, 26, 400, MUTED, IW);
      iy += 38;
    }
  }

  panel(RX, MY, RW, MH);
  text(d.axesTitle, RX + 28, MY + 54, 28, 700, MUTED, RW - 56);
  const rows = d.axes.slice(0, 12);
  const rowH = Math.min(64, Math.floor((MH - 84) / 12));
  rows.forEach((a, i) => {
    const cy = MY + 84 + i * rowH + rowH / 2;
    const pct = clampPct(a.pct);
    const col = AXIS_COLORS[i] ?? th.accent;
    ctx.fillStyle = col;
    roundRect(ctx, RX + 24, cy - 22, 44, 44, 11);
    ctx.fill();
    text(initial(a.name), RX + 46, cy + 10, 26, 900, col === '#dfe9e3' ? th.panel : WHITE, 40, 'center');
    const BW = 96, bx = RX + RW - 24 - 76 - BW;
    text(a.name, RX + 84, cy + 10, 29, 700, WHITE, bx - RX - 84 - 12);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(ctx, bx, cy - 5, BW, 10, 5);
    ctx.fill();
    ctx.fillStyle = col;
    roundRect(ctx, bx, cy - 5, Math.max(10, (BW * pct) / 100), 10, 5);
    ctx.fill();
    text(`${pct}%`, RX + RW - 24, cy + 10, 29, 700, WHITE, 76, 'right');
  });

  // Bottom row: figures and countries (left), compass (right).
  const FY = CARD_H - 196;
  const BY = MB + 24, BH = FY - 24 - BY, G = 20, PH2 = (BH - G) / 2;
  const list = (title: string, items: PosterItem[], by: number, flag: boolean) => {
    panel(LX, by, LW, PH2);
    text(title, LX + 28, by + 48, 28, 700, MUTED, LW - 56);
    const rh = Math.min(66, (PH2 - 96) / 3);
    items.slice(0, 3).forEach((it, i) => {
      const cy = by + 76 + rh * i + rh / 2;
      const img = it.pic ? small.get(it.pic) : undefined;
      const [bw, bh] = flag ? [64, 42] : [54, 54];
      const bx = LX + 24, byy = cy - bh / 2;
      ctx.save();
      if (flag) roundRect(ctx, bx, byy, bw, bh, 6);
      else { ctx.beginPath(); ctx.arc(bx + bw / 2, cy, bw / 2, 0, Math.PI * 2); }
      ctx.clip();
      if (img) drawCover(ctx, img, bx, byy, bw, bh, flag ? 0.5 : 0.2);
      else {
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        roundRect(ctx, bx, byy, bw, bh, 0);
        ctx.fill();
        text(initial(it.name), bx + bw / 2, cy + 10, 26, 900, WHITE, bw - 6, 'center');
      }
      ctx.restore();
      const nx = bx + bw + 18;
      text(`${clampPct(it.sim)}%`, LX + LW - 24, cy + 10, 28, 700, WHITE, 80, 'right');
      text(it.name, nx, cy + 10, 28, 700, WHITE, LX + LW - 24 - 84 - nx);
    });
  };
  list(d.figTitle, d.figures, BY, false);
  list(d.ctyTitle, d.countries, BY + PH2 + G, true);

  panel(RX, BY, RW, BH);
  text(d.compassTitle, RX + 28, BY + 48, 28, 700, MUTED, RW - 56);
  // Room under the title for the top label, the grid and the bottom label.
  const S = Math.min(RW - 120, BH - 186);
  const px = RX + (RW - S) / 2, py = BY + 76 + 40 + Math.max(0, (BH - 186 - S) / 2);
  const h2 = S / 2;
  ctx.save();
  roundRect(ctx, px, py, S, S, 14);
  ctx.clip();
  const qcol: [number, number, string][] = [
    [0, 0, THEMES.al.tint], [h2, 0, THEMES.ar.tint], [0, h2, THEMES.ll.tint], [h2, h2, THEMES.lr.tint],
  ];
  for (const [qx, qy, col] of qcol) {
    ctx.fillStyle = col;
    roundRect(ctx, px + qx, py + qy, h2, h2, 0);
    ctx.fill();
  }
  // Soft blend across the middle lines, like a colour wheel opened flat.
  if (typeof ctx.createLinearGradient === 'function') {
    for (const [y0, a, b] of [[py, THEMES.al.tint, THEMES.ar.tint], [py + h2, THEMES.ll.tint, THEMES.lr.tint]] as const) {
      const g = ctx.createLinearGradient(px, 0, px + S, 0);
      if (!g) break;
      g.addColorStop(0, a);
      g.addColorStop(0.38, a);
      g.addColorStop(0.5, y0 === py ? '#b48ce0' : '#c9d96a');
      g.addColorStop(0.62, b);
      g.addColorStop(1, b);
      ctx.fillStyle = g;
      roundRect(ctx, px, y0, S, h2, 0);
      ctx.fill();
    }
    const v = ctx.createLinearGradient(0, py, 0, py + S);
    if (v) {
      v.addColorStop(0.36, 'rgba(232,176,110,0)');
      v.addColorStop(0.5, 'rgba(232,176,110,0.55)');
      v.addColorStop(0.64, 'rgba(232,176,110,0)');
      ctx.fillStyle = v;
      roundRect(ctx, px, py, S, S, 0);
      ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 20; i++) {
    const o = (S * i) / 20;
    ctx.moveTo(px + o, py);
    ctx.lineTo(px + o, py + S);
    ctx.moveTo(px, py + o);
    ctx.lineTo(px + S, py + o);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px + h2, py);
  ctx.lineTo(px + h2, py + S);
  ctx.moveTo(px, py + h2);
  ctx.lineTo(px + S, py + h2);
  ctx.stroke();
  text(d.compass.top, px + h2, py - 14, 22, 700, WHITE, S, 'center');
  text(d.compass.bottom, px + h2, py + S + 34, 22, 700, WHITE, S, 'center');
  const side = (RW - S) / 2 - 12;
  text(d.compass.left, px - 8, py + h2 + 8, 22, 700, WHITE, side, 'right');
  text(d.compass.right, px + S + 8, py + h2 + 8, 22, 700, WHITE, side);
  const mx = px + (clampPct(d.compass.x) / 100) * S;
  const my = py + (1 - clampPct(d.compass.y) / 100) * S;
  ctx.fillStyle = th.panel;
  roundRect(ctx, mx - 22, my - 22, 44, 44, 10);
  ctx.fill();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 3;
  roundRect(ctx, mx - 22, my - 22, 44, 44, 10);
  ctx.stroke();
  ctx.lineCap = 'round';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(mx - 9, my - 9);
  ctx.lineTo(mx + 9, my + 9);
  ctx.moveTo(mx + 9, my - 9);
  ctx.lineTo(mx - 9, my + 9);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // Footer: a rule, lead line, site address, disclaimer and the QR code of the result link.
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, FY + 10);
  ctx.lineTo(PAD + W, FY + 10);
  ctx.stroke();
  const qr = d.qrText ? encodeQr(d.qrText) : null;
  let qrBox = 0;
  if (qr) {
    const n = qr.size + 4; // two modules of quiet zone on each side
    const scale = Math.max(2, Math.floor(156 / n));
    qrBox = n * scale;
    const qx = PAD + W - qrBox, qy = Math.min(FY + 30, CARD_H - 16 - qrBox);
    ctx.fillStyle = WHITE;
    roundRect(ctx, qx, qy, qrBox, qrBox, 12);
    ctx.fill();
    ctx.fillStyle = '#000000';
    qr.modules.forEach((row, ry) => row.forEach((dark, rx) => {
      if (dark) ctx.fillRect(qx + (rx + 2) * scale, qy + (ry + 2) * scale, scale, scale);
    }));
  }
  const FW = W - (qrBox ? qrBox + 36 : 0);
  text(d.footerLead, PAD, FY + 80, 38, 900, WHITE, FW);
  text(`${d.url} ↗`, PAD, FY + 128, 30, 700, WHITE, FW);
  const dis = wrapText(meas(19), d.disclaimer, FW, 1)[0];
  if (dis) text(dis, PAD, FY + 168, 19, 400, MUTED, FW);
}

/** Loads one picture with CORS so the canvas can still be exported; tries each address in turn. */
function loadPic(urls: string[], timeoutMs: number): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let i = 0;
    let done = false;
    const finish = (img: HTMLImageElement | null) => { if (!done) { done = true; resolve(img); } };
    setTimeout(() => finish(null), timeoutMs);
    const next = () => {
      if (done) return;
      const url = urls[i++];
      if (!url) { finish(null); return; }
      const img = new Image();
      let moved = false;
      // A slow address gets a share of the time, then the next one is tried.
      const step = () => { if (!moved) { moved = true; next(); } };
      setTimeout(step, Math.max(1500, timeoutMs / 3));
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.onload = () => { if (img.naturalWidth) finish(img); else step(); };
      img.onerror = step;
      img.src = url;
    };
    next();
  });
}

/** Fetches the card's pictures (portraits and flags). Missing ones are simply left out. */
export async function loadCardImages(d: ShareCardData, timeoutMs = 12000): Promise<CardImages> {
  const out: CardImages = { big: new Map(), small: new Map() };
  const jobs: Promise<void>[] = [];
  const want = (file: string | undefined, width: number, into: Map<string, CanvasImageSource>) => {
    if (!file || into.has(file)) return;
    into.set(file, null as unknown as CanvasImageSource);
    jobs.push(loadPic(commonsCandidates(file, width), timeoutMs).then((img) => {
      if (img) into.set(file, img); else into.delete(file);
    }));
  };
  want(d.figures[0]?.pic, 500, out.big);
  for (const it of [...d.figures.slice(0, 3), ...d.countries.slice(0, 3)]) want(it.pic, 120, out.small);
  await Promise.all(jobs);
  return out;
}

/** Draws the card and hands the PNG to the user. Resolves false if the browser cannot make a canvas/PNG. */
export async function downloadShareCard(d: ShareCardData, filename = 'kioo-result.png'): Promise<boolean> {
  let images: CardImages | undefined;
  try {
    images = await loadCardImages(d);
  } catch {
    images = undefined;
  }
  const make = (imgs?: CardImages): Promise<Blob | null> => new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(null); return; }
      drawShareCard(ctx, d, imgs);
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
  // If a picture blocks the export, make the card again without pictures.
  const blob = (await make(images)) ?? (images ? await make(undefined) : null);
  if (!blob) return false;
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
  return true;
}
