/**
 * Direct addresses of Wikimedia Commons files on upload.wikimedia.org. Unlike Special:FilePath, these
 * answer with `Access-Control-Allow-Origin: *`, so the share card can draw them on a canvas and still
 * export it. The path holds the first characters of the MD5 of the file name, computed here.
 */

const THUMB_HOST = 'https://thumb.wikimedia.org/wikipedia/commons/';
const UPLOAD = 'https://upload.wikimedia.org/wikipedia/commons/';

/** Standard thumbnail widths that Wikimedia keeps ready. */
export const THUMB_WIDTHS = [120, 250, 330, 500, 960] as const;

const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

/** MD5 of a string's UTF-8 bytes, as 32 lower-case hex digits (RFC 1321). */
export function md5(text: string): string {
  const bytes = Array.from(new TextEncoder().encode(text));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 0; i < 8; i++) bytes.push(i < 4 ? (bitLen >>> (8 * i)) & 0xff : Math.floor(bitLen / 2 ** (8 * i)) & 0xff);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const m = new Array<number>(16);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      m[i] = (bytes[j] | (bytes[j + 1] << 8) | (bytes[j + 2] << 16) | (bytes[j + 3] << 24)) >>> 0;
    }
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const tmp = d;
      d = c;
      c = b;
      const sum = (a + f + K[i] + m[g]) >>> 0;
      const sh = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((sum << sh) | (sum >>> (32 - sh)))) >>> 0;
      a = tmp;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0].map((w) => [0, 8, 16, 24].map((s) => ((w >>> s) & 0xff).toString(16).padStart(2, '0')).join('')).join('');
}

/** Commons stores names with underscores for spaces and a capital first letter. */
function canonical(file: string): string {
  const n = file.trim().replace(/ /g, '_');
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** Path part of a file: `a/ab/Name.jpg`, with the name percent-encoded. */
function hashPath(file: string): { dir: string; enc: string; name: string } {
  const name = canonical(file);
  const h = md5(name);
  return { dir: `${h[0]}/${h.slice(0, 2)}/`, enc: encodeURIComponent(name).replace(/\(/g, '%28').replace(/\)/g, '%29'), name };
}

/** Address of the original file. */
export function commonsOriginal(file: string): string {
  const { dir, enc } = hashPath(file);
  return `${UPLOAD}${dir}${enc}`;
}

/** Address of a thumbnail of the file `width` pixels wide (SVG comes as PNG, TIFF as JPEG). */
export function commonsThumb(file: string, width: number): string {
  const { dir, enc, name } = hashPath(file);
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  let thumb = `${width}px-${enc}`;
  if (ext === 'svg') thumb += '.png';
  else if (ext === 'tif' || ext === 'tiff') thumb = `lossy-page1-${width}px-${enc}.jpg`;
  return `${UPLOAD}thumb/${dir}${enc}/${thumb}`;
}

/**
 * Addresses to try, best first: a thumbnail of the wanted width, smaller standard widths (a thumbnail
 * wider than the original is refused), then the original itself where a browser can show it.
 */
export function commonsCandidates(file: string, width: number): string[] {
  const widths = THUMB_WIDTHS.filter((w) => w <= width).reverse();
  if (!widths.length) widths.push(THUMB_WIDTHS[0]);
  const first = commonsThumb(file, widths[0]);
  // The same thumbnail from Wikimedia's thumbnail host, then smaller sizes, then the original.
  const out = [first, first.replace(UPLOAD, THUMB_HOST), ...widths.slice(1, 3).map((w) => commonsThumb(file, w))];
  if (/\.(jpe?g|png|gif|webp)$/i.test(file)) out.push(commonsOriginal(file));
  return out;
}
