import type { WeightSyntax } from '../types/prompt';

export const WEIGHT_MIN = 0.5;
export const WEIGHT_MAX = 1.8;
export const WEIGHT_STEP = 0.1;
export const WEIGHT_DEFAULT = 1.0;

/** 四捨五入到 0.1 並夾在 0.5～1.8，消除 1.1 + 0.1 這類浮點誤差。非數字回到 1.0。 */
export function normalizeWeight(w: number): number {
  if (!Number.isFinite(w)) return WEIGHT_DEFAULT;
  return Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(w * 10) / 10));
}

/** 權重加減一步（delta 例如 +0.1 / -0.1），結果一定是乾淨的一位小數。 */
export function stepWeight(w: number, delta: number): number {
  return normalizeWeight(normalizeWeight(w) + delta);
}

/** A1111 語法裡括號代表加權，原詞內的括號要轉成 \( \)；已轉義的不重複轉。 */
export function escapeParens(text: string): string {
  return text.replace(/(?<!\\)([()])/g, '\\$1');
}

/** FLUX 等自然語句模型用的權重副詞；1.0 回傳空字串。 */
export function naturalAdverb(weight: number): string {
  const w = normalizeWeight(weight);
  if (w >= 1.3) return 'prominently featuring ';
  if (w >= 1.1) return 'emphasized ';
  if (w <= 0.7) return 'subtle hint of ';
  if (w <= 0.9) return 'softly rendered ';
  return '';
}

export interface FormatOptions {
  /** natural_adverb 模式下是否加副詞（介面上的開關），預設開。 */
  naturalAdverbs?: boolean;
}

/** 依模型的權重語法把一段文字加上權重。 */
export function formatWeighted(
  text: string,
  weight: number,
  syntax: WeightSyntax,
  options: FormatOptions = {},
): string {
  const w = normalizeWeight(weight);
  switch (syntax) {
    case 'a1111_paren': {
      // 1.0 也轉義：A1111 裡沒轉義的括號本身就會加權
      const escaped = escapeParens(text);
      return w === 1 ? escaped : `(${escaped}:${w.toFixed(1)})`;
    }
    case 'natural_adverb':
      return options.naturalAdverbs === false ? text : naturalAdverb(w) + text;
    case 'double_colon':
      return w === 1 ? text : `${text}::${w.toFixed(1)}`;
    case 'none':
      return text;
  }
}
