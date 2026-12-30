import type { KeyMapping, PhonemeRole } from './types.ts';

function entry(key: string, symbol: string, role: PhonemeRole, order: 0 | 1 | 2 | 3): KeyMapping {
  return { key, symbol, role, order };
}

/** 標準大千式注音鍵盤完整對照表（37 音素 + 5 聲調鍵） */
export const DAQIAN_MAPPINGS: readonly KeyMapping[] = [
  // INITIAL (聲母, order = 0)
  entry('1', 'ㄅ', 'INITIAL', 0),
  entry('q', 'ㄆ', 'INITIAL', 0),
  entry('a', 'ㄇ', 'INITIAL', 0),
  entry('z', 'ㄈ', 'INITIAL', 0),
  entry('2', 'ㄉ', 'INITIAL', 0),
  entry('w', 'ㄊ', 'INITIAL', 0),
  entry('s', 'ㄋ', 'INITIAL', 0),
  entry('x', 'ㄌ', 'INITIAL', 0),
  entry('e', 'ㄍ', 'INITIAL', 0),
  entry('d', 'ㄎ', 'INITIAL', 0),
  entry('c', 'ㄏ', 'INITIAL', 0),
  entry('r', 'ㄐ', 'INITIAL', 0),
  entry('f', 'ㄑ', 'INITIAL', 0),
  entry('v', 'ㄒ', 'INITIAL', 0),
  entry('5', 'ㄓ', 'INITIAL', 0),
  entry('t', 'ㄔ', 'INITIAL', 0),
  entry('g', 'ㄕ', 'INITIAL', 0),
  entry('b', 'ㄖ', 'INITIAL', 0),
  entry('y', 'ㄗ', 'INITIAL', 0),
  entry('h', 'ㄘ', 'INITIAL', 0),
  entry('n', 'ㄙ', 'INITIAL', 0),

  // MEDIAL (介音, order = 1)
  entry('u', 'ㄧ', 'MEDIAL', 1),
  entry('j', 'ㄨ', 'MEDIAL', 1),
  entry('m', 'ㄩ', 'MEDIAL', 1),

  // FINAL (韻母, order = 2)
  entry('8', 'ㄚ', 'FINAL', 2),
  entry('i', 'ㄛ', 'FINAL', 2),
  entry('k', 'ㄜ', 'FINAL', 2),
  entry(',', 'ㄝ', 'FINAL', 2),
  entry('9', 'ㄞ', 'FINAL', 2),
  entry('o', 'ㄟ', 'FINAL', 2),
  entry('l', 'ㄠ', 'FINAL', 2),
  entry('.', 'ㄡ', 'FINAL', 2),
  entry('0', 'ㄢ', 'FINAL', 2),
  entry('p', 'ㄣ', 'FINAL', 2),
  entry(';', 'ㄤ', 'FINAL', 2),
  entry('/', 'ㄥ', 'FINAL', 2),
  entry('-', 'ㄦ', 'FINAL', 2),

  // TONE (聲調, order = 3)
  entry(' ', '', 'TONE', 3),
  entry('6', 'ˊ', 'TONE', 3),
  entry('3', 'ˇ', 'TONE', 3),
  entry('4', 'ˋ', 'TONE', 3),
  entry('7', '˙', 'TONE', 3),
];

export const KEY_TO_MAPPING: ReadonlyMap<string, KeyMapping> = new Map(
  DAQIAN_MAPPINGS.map((m) => [m.key, m]),
);

export const SYMBOL_TO_KEY: ReadonlyMap<string, string> = new Map(
  DAQIAN_MAPPINGS.filter((m) => m.symbol !== '').map((m) => [m.symbol, m.key]),
);

/** 同時作為常用標點與大千韻母的一鍵多義鍵位 */
export const AMBIGUOUS_PUNCT_KEYS: ReadonlySet<string> = new Set([',', '.', '/', ';', '-']);

export const TONE_SYMBOLS: ReadonlySet<string> = new Set(['ˊ', 'ˇ', 'ˋ', '˙']);

export function mapKeyToPhoneme(key: string): KeyMapping | undefined {
  return KEY_TO_MAPPING.get(key);
}

export function isDaqianKey(key: string): boolean {
  return KEY_TO_MAPPING.has(key);
}

export function mapKeysToPhonemes(raw: string): (KeyMapping | null)[] {
  const out: (KeyMapping | null)[] = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = KEY_TO_MAPPING.get(raw[i]) ?? null;
  }
  return out;
}
