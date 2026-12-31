// RULES 第 2 節的骰子。同步的 SHA-256（Web Worker 裡不能用非同步的 crypto.subtle 擲骰）。

const primes: number[] = [];
for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
const frac = (x: number) => ((x % 1) * 2 ** 32) >>> 0;
const H0: readonly number[] = primes.slice(0, 8).map((p) => frac(Math.sqrt(p)) | 0);
const K: readonly number[] = primes.map((p) => frac(Math.cbrt(p)) | 0);

/** UTF-8 編成大端序字組，接好 SHA-256 的填充。 */
function words(text: string): number[] {
  const m: number[] = [];
  let word = 0;
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    let n = 0; // 後面還有幾個位元組
    if (c >= 0x80) {
      if (c >= 0xd800 && c < 0xe000) {
        const next = text.charCodeAt(i + 1);
        if (c < 0xdc00 && next >= 0xdc00 && next < 0xe000) c = 0x10000 + ((c - 0xd800) << 10) + (text.charCodeAt(++i) - 0xdc00);
        else c = 0xfffd;
      }
      n = c < 0x800 ? 1 : c < 0x10000 ? 2 : 3;
    }
    let byte = n === 0 ? c : ((0xf00 >> (n + 1)) & 0xff) | (c >> (6 * n));
    for (;;) {
      word = (word << 8) | byte;
      if ((++length & 3) === 0) m.push(word);
      if (n === 0) break;
      byte = 0x80 | ((c >> (6 * --n)) & 63);
    }
  }
  // 0x80、補零到一個字，再補到每塊 16 字、最後兩字放位元長度
  m.push(((word << 8) | 0x80) << (8 * (3 - (length & 3))));
  while ((m.length & 15) !== 14) m.push(0);
  m.push(Math.floor((length * 8) / 2 ** 32), (length * 8) | 0);
  return m;
}

/** 字串的 UTF-8 做 SHA-256，回傳 8 個 32 位元字（大端序）。 */
export function sha256(text: string): Uint32Array {
  // 自己編 UTF-8：骰子是模擬裡最熱的地方，TextEncoder 加 DataView 慢很多
  const m = words(text);
  const w = new Int32Array(64);
  let h0 = H0[0], h1 = H0[1], h2 = H0[2], h3 = H0[3], h4 = H0[4], h5 = H0[5], h6 = H0[6], h7 = H0[7];
  for (let block = 0; block < m.length; block += 16) {
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, hh = h7;
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = m[block + i];
      else {
        const x = w[i - 15], y = w[i - 2];
        w[i] = (w[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + w[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
      }
      const t1 = (hh + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + hh) | 0;
  }
  return Uint32Array.of(h0, h1, h2, h3, h4, h5, h6, h7);
}

/** 骰子只看種子、危機、季與事件名稱。 */
export function die(seed: number, crisis: string, quarter: number, name: string, sides = 10): number {
  return (sha256(`${seed}|${crisis}|${quarter}|${name}`)[0] % sides) + 1;
}
