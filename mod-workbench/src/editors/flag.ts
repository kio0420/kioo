import type { FlagAsset, FlagTemplate } from '../model/types';
import type { FlagImages } from '../games/hoi4/exporter';
import { FLAG_SIZES } from '../games/hoi4/rules';

// Flag workshop drawing: templates are drawn at 82×52 on a canvas; the two smaller sizes the
// game needs are scaled from that picture.

export const PATTERNS: { id: FlagTemplate['pattern']; label: string }[] = [
  { id: 'h3', label: '橫三色' }, { id: 'v3', label: '直三色' }, { id: 'nordic', label: '北歐十字' },
  { id: 'triangle', label: '左側三角' }, { id: 'star', label: '單色加徽章' }, { id: 'canton', label: '左上角方塊' },
];
export const EMBLEMS = [{ id: 'none', label: '沒有' }, { id: 'star', label: '五角星' }, { id: 'sun', label: '十二道光芒的太陽' }, { id: 'circle', label: '圓' }];

function star(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.4 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}

function sun(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, bg: string) {
  g.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 12, rr = i % 2 ? r * 0.55 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
  const fg = g.fillStyle;
  g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, r * 0.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = fg; g.beginPath(); g.arc(cx, cy, r * 0.42, 0, Math.PI * 2); g.fill();
}

function emblem(g: CanvasRenderingContext2D, kind: string, color: string, bg: string, cx: number, cy: number, r: number) {
  g.fillStyle = color;
  if (kind === 'star') star(g, cx, cy, r);
  else if (kind === 'sun') sun(g, cx, cy, r, bg);
  else if (kind === 'circle') { g.beginPath(); g.arc(cx, cy, r * 0.7, 0, Math.PI * 2); g.fill(); }
}

export function drawTemplate(t: FlagTemplate, W = 82, H = 52): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const [a, b, d] = t.colors;
  g.fillStyle = a;
  g.fillRect(0, 0, W, H);
  switch (t.pattern) {
    case 'h3': g.fillStyle = b; g.fillRect(0, H / 3, W, H / 3); g.fillStyle = d; g.fillRect(0, (2 * H) / 3, W, H / 3 + 1); emblem(g, t.emblem, d === a ? b : '#ffffff', b, W / 2, H / 2, H / 5); break;
    case 'v3': g.fillStyle = b; g.fillRect(W / 3, 0, W / 3, H); g.fillStyle = d; g.fillRect((2 * W) / 3, 0, W / 3 + 1, H); emblem(g, t.emblem, a, b, W / 2, H / 2, H / 5); break;
    case 'nordic': g.fillStyle = b; g.fillRect(W * 0.28, 0, W * 0.14, H); g.fillRect(0, H * 0.42, W, H * 0.16); g.fillStyle = d; g.fillRect(W * 0.32, 0, W * 0.06, H); g.fillRect(0, H * 0.47, W, H * 0.06); break;
    case 'triangle': g.fillStyle = b; g.fillRect(0, H / 2, W, H / 2); g.fillStyle = d; g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.4, H / 2); g.lineTo(0, H); g.fill(); emblem(g, t.emblem, '#ffffff', d, W * 0.13, H / 2, H / 7); break;
    case 'star': emblem(g, t.emblem === 'none' ? 'star' : t.emblem, b, a, W / 2, H / 2, H / 3); break;
    case 'canton': g.fillStyle = b; g.fillRect(0, 0, W / 2, H / 2); emblem(g, t.emblem, d, b, W / 4, H / 4, H / 6); break;
    case 'upload': break;
  }
  return c;
}

/** Cover-fit an uploaded picture into 82×52. */
export async function drawUpload(file: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = 82; c.height = 52;
  const g = c.getContext('2d')!;
  const s = Math.max(82 / bmp.width, 52 / bmp.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (82 - bmp.width * s) / 2, (52 - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  return c;
}

async function canvasOf(f: FlagAsset): Promise<HTMLCanvasElement> {
  if (f.png) {
    const img = new Image();
    img.src = f.png;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 82; c.height = 52;
    c.getContext('2d')!.drawImage(img, 0, 0, 82, 52);
    return c;
  }
  return drawTemplate(f.template ?? { pattern: 'h3', colors: ['#888888', '#aaaaaa', '#cccccc'], emblem: 'none' });
}

function scaled(src: HTMLCanvasElement, w: number, h: number): Uint8ClampedArray {
  // step down in halves for a cleaner 10×7
  let cur = src;
  while (cur.width / 2 >= w * 1.5) {
    const n = document.createElement('canvas');
    n.width = Math.round(cur.width / 2); n.height = Math.round(cur.height / 2);
    const g = n.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, n.width, n.height);
    cur = n;
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

export async function flagImages(flags: Record<string, FlagAsset>): Promise<FlagImages> {
  const out: FlagImages = {};
  for (const [id, f] of Object.entries(flags)) {
    const c = await canvasOf(f);
    out[id] = FLAG_SIZES.map((s) => ({ w: s.w, h: s.h, rgba: scaled(c, s.w, s.h) }));
  }
  return out;
}

/** Data URLs of the three sizes, for the preview. */
export async function previews(f: FlagAsset): Promise<string[]> {
  const c = await canvasOf(f);
  return FLAG_SIZES.map((s) => {
    const n = document.createElement('canvas');
    n.width = s.w; n.height = s.h;
    const px = scaled(c, s.w, s.h);
    n.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), s.w, s.h), 0, 0);
    return n.toDataURL('image/png');
  });
}

export const templatePng = (t: FlagTemplate) => drawTemplate(t).toDataURL('image/png');
