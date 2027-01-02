import JSZip from 'jszip';
import type { BatchParseResult } from '../types/prompt';
import { parseTable, type ImportOptions } from './batchImporter';

// 只讀第一個工作表的儲存格文字（詞庫匯入只需要這些），不算公式、不處理日期格式。
// shortcut: 數字照 .xlsx 存的原值輸出、不套儲存格格式；詞庫用不到，真的需要再換 SheetJS。

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k[0] === '#') return String.fromCodePoint(parseInt(k[1] === 'x' ? k.slice(2) : k.slice(1), k[1] === 'x' ? 16 : 10));
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[k];
  });

/** <si> 或 <is> 裡所有 <t> 的文字（跳過日文注音 <rPh>）。 */
const runText = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1])).join('');

const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

/** "AB12" → 欄索引 27（從 0 起算） */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

async function firstSheetPath(zip: JSZip): Promise<string> {
  const wb = await zip.file('xl/workbook.xml')?.async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
  const rid = wb && /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
  const rel = rid && rels ? [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].find((m) => attr(m[1], 'Id') === rid) : undefined;
  const target = rel && attr(rel[1], 'Target');
  if (!target) return 'xl/worksheets/sheet1.xml';
  return target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
}

/** .xlsx 第一個工作表 → 二維字串陣列（列、欄都照試算表位置，空格補空字串）。不是有效的 .xlsx 會丟錯。 */
export async function readXlsxRows(data: ArrayBuffer | Uint8Array): Promise<string[][]> {
  const zip = await JSZip.loadAsync(data);
  const sheet = await zip.file(await firstSheetPath(zip))?.async('string');
  if (!sheet) throw new Error('找不到工作表');
  const sharedXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? '';
  const shared = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => runText(m[1]));

  const rows: string[][] = [];
  for (const [, rowAttrs, body] of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rowAttrs, 'r') ?? rows.length + 1) - 1;
    const cells: string[] = [];
    for (const [, cellAttrs, inner = ''] of (body ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(cellAttrs, 'r');
      const c = ref ? colIndex(ref) : cells.length;
      const type = attr(cellAttrs, 't');
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let text = '';
      if (type === 'inlineStr') text = runText(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
      else if (type === 's') text = shared[Number(v)] ?? '';
      else if (type === 'b') text = v === '1' ? 'TRUE' : 'FALSE';
      else if (v !== undefined) text = decode(v);
      while (cells.length < c) cells.push('');
      cells[c] = text;
    }
    while (rows.length < r) rows.push([]);
    rows[r] = cells;
  }
  return rows;
}

/** 讀 .xlsx 後走和 CSV 同一套表頭對照與驗證；讀不了時回傳一列錯誤，不丟例外。 */
export async function parseXlsx(data: ArrayBuffer | Uint8Array, opts: ImportOptions): Promise<BatchParseResult> {
  try {
    return parseTable(await readXlsxRows(data), opts);
  } catch {
    return { rows: [{ rowNumber: 1, status: 'error', reason: '無法讀取這個 .xlsx 檔' }], validCount: 0, duplicateCount: 0, errorCount: 1 };
  }
}
