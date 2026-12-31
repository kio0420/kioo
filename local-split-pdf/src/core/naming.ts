import type { PageRange } from '../types/pdf.ts';

// 非法字元 /\:*?"<>| 加上控制字元
const ILLEGAL = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;

/** 去掉 .pdf 副檔名與非法字元；清完是空的就用 document。 */
export function sanitizeBaseName(fileName: string): string {
  const base = fileName
    .replace(/\.pdf$/i, '')
    .replace(ILLEGAL, '')
    .trim()
    .replace(/^\.+|\.+$/g, ''); // Windows 不接受結尾的點，開頭的點會變成隱藏檔
  return base || 'document';
}

/** {name}_part{index:02d}_p{start}-{end}.pdf */
export function partFileName(baseName: string, range: PageRange): string {
  const idx = String(range.index).padStart(2, '0');
  return `${baseName}_part${idx}_p${range.startPage}-${range.endPage}.pdf`;
}

/** {name}_split_{parts}parts.zip */
export function zipFileName(baseName: string, parts: number): string {
  return `${baseName}_split_${parts}parts.zip`;
}
