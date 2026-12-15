/**
 * Share card: a 1080x1920 PNG drawn on a canvas in the browser. System fonts only, no images or
 * fonts are fetched, nothing is uploaded. Long text is wrapped or truncated so it never leaves the card.
 */

export const CARD_W = 1080;
export const CARD_H = 1920;

const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Heiti TC", sans-serif';
const C = {
  bg: '#fbf6e9', paper: '#fffdf7', paper2: '#f3ecd9', ink: '#1f1b16', muted: '#5e574b', accent: '#e9b949',
};

export interface ShareCardAxis { n1: string; n2: string; p1: number }
export interface ShareCardData {
  siteName: string;
  typeLabel: string;
  typeName: string;
  sentence: string;
  axes: ShareCardAxis[];
  closestLabel: string;
  ideologyLabel: string;
  ideology: string;
  figureLabel: string;
  figure: string;
  url: string;
  /** Taiwan edition badge text, or '' for the standard edition. */
  twLabel: string;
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

/** Draws the whole card on a 1080x1920 context. */
export function drawShareCard(ctx: Ctx, d: ShareCardData): void {
  const PAD = 72;
  const W = CARD_W - PAD * 2;
  const meas = (size: number, weight = 400): Measure => (s) => { setFont(ctx, size, weight); return ctx.measureText(s).width; };
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, CARD_W - 48, CARD_H - 48);
  ctx.fillStyle = C.accent;
  ctx.fillRect(24, 24, CARD_W - 48, 20);

  // Header: site name and the Taiwan-edition badge.
  let badgeW = 0;
  if (d.twLabel) {
    setFont(ctx, 30, 700);
    badgeW = ctx.measureText(d.twLabel).width + 44;
    ctx.fillStyle = C.accent;
    roundRect(ctx, CARD_W - PAD - badgeW, 96, badgeW, 52, 26);
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.fillText(d.twLabel, CARD_W - PAD - badgeW + 22, 133);
  }
  ctx.fillStyle = C.ink;
  setFont(ctx, 38, 700);
  ctx.fillText(fitText(meas(38, 700), d.siteName, W - (badgeW ? badgeW + 24 : 0)), PAD, 135);

  // Type name and sentence.
  ctx.fillStyle = C.muted;
  setFont(ctx, 32);
  ctx.fillText(fitText(meas(32), d.typeLabel, W), PAD, 235);
  ctx.fillStyle = C.ink;
  let y = 330;
  for (const ln of wrapText(meas(90, 700), d.typeName, W, 2)) {
    setFont(ctx, 90, 700);
    ctx.fillText(ln, PAD, y);
    y += 104;
  }
  y += 6;
  ctx.fillStyle = C.muted;
  for (const ln of wrapText(meas(34), d.sentence, W, 3)) {
    setFont(ctx, 34);
    ctx.fillText(ln, PAD, y);
    y += 48;
  }

  // 12 axes.
  const top = 640;
  const rowH = 74;
  const half = W / 2 - 16;
  d.axes.forEach((a, i) => {
    const ry = top + i * rowH;
    const p1 = Math.round(Math.min(100, Math.max(0, a.p1)));
    const l1 = `${a.n1} ${p1}%`;
    const l2 = `${100 - p1}% ${a.n2}`;
    ctx.fillStyle = C.ink;
    setFont(ctx, 26, 700);
    ctx.textAlign = 'left';
    ctx.fillText(fitText(meas(26, 700), l1, half), PAD, ry);
    ctx.textAlign = 'right';
    ctx.fillText(fitText(meas(26, 700), l2, half), PAD + W, ry);
    ctx.textAlign = 'left';
    const by = ry + 12;
    ctx.fillStyle = C.paper2;
    ctx.fillRect(PAD, by, W, 24);
    ctx.fillStyle = C.ink;
    ctx.fillRect(PAD, by, (W * p1) / 100, 24);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(PAD, by, W, 24);
  });

  // Closest ideology and figure.
  const cy = top + d.axes.length * rowH + 28;
  ctx.fillStyle = C.paper;
  roundRect(ctx, PAD, cy, W, 214, 20);
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = C.muted;
  setFont(ctx, 28);
  ctx.fillText(fitText(meas(28), d.closestLabel, W - 64), PAD + 32, cy + 52);
  const entry = (label: string, name: string, ey: number) => {
    ctx.fillStyle = C.muted;
    setFont(ctx, 26);
    ctx.fillText(fitText(meas(26), label, 200), PAD + 32, ey);
    ctx.fillStyle = C.ink;
    setFont(ctx, 40, 700);
    ctx.fillText(fitText(meas(40, 700), name, W - 64 - 220), PAD + 32 + 220, ey);
  };
  entry(d.ideologyLabel, d.ideology, cy + 112);
  entry(d.figureLabel, d.figure, cy + 176);

  // Footer: site URL and the standing disclaimer.
  ctx.fillStyle = C.ink;
  setFont(ctx, 30, 700);
  ctx.fillText(fitText(meas(30, 700), d.url, W), PAD, CARD_H - 104);
  ctx.fillStyle = C.muted;
  const dis = wrapText(meas(22), d.disclaimer, W, 1);
  setFont(ctx, 22);
  if (dis[0]) ctx.fillText(dis[0], PAD, CARD_H - 64);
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
