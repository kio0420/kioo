import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseXlsx, readXlsxRows } from '../src/engine/xlsxReader';
import { vocab } from './fixtures';

// 照 Excel 存檔的結構手工做一個 .xlsx：工作表放在 sheet2.xml，用 workbook.xml.rels 指過去
async function makeXlsx(sheetXml: string, shared: string[] = [], extraSheet = true): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'xl/workbook.xml',
    '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      '<sheet name="詞庫" sheetId="1" r:id="rId7"/><sheet name="其他" sheetId="2" r:id="rId1"/></sheets></workbook>',
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet2.xml"/></Relationships>',
  );
  zip.file('xl/worksheets/sheet2.xml', `<worksheet><sheetData>${sheetXml}</sheetData></worksheet>`);
  if (extraSheet) zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>不該讀到</t></is></c></row></sheetData></worksheet>');
  zip.file('xl/sharedStrings.xml', `<sst>${shared.map((s) => `<si>${s}</si>`).join('')}</sst>`);
  return zip.generateAsync({ type: 'uint8array' });
}

describe('readXlsxRows', () => {
  it('讀第一個工作表：共用字串、多段格式文字、內嵌字串、數字、布林、空格與跳列', async () => {
    const shared = ['<t>分類</t>', '<t>英文</t>', '<r><t>full body shot</t></r><r><rPr><b/></rPr><t xml:space="preserve">, head to toe</t></r>', '<t>光影</t><rPh><t>こうえい</t></rPh>'];
    const sheet =
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="inlineStr"><is><t>構圖</t></is></c><c r="B2" t="s"><v>2</v></c><c r="D2"><v>1.5</v></c></row>' +
      '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4" t="str"><v>rim &amp; &lt;light&gt; &#x41;</v></c><c r="C4" t="b"><v>1</v></c><c r="E4"/></row>';
    expect(await readXlsxRows(await makeXlsx(sheet, shared))).toEqual([
      ['分類', '英文'],
      ['構圖', 'full body shot, head to toe', '', '1.5'],
      [],
      ['光影', 'rim & <light> A', 'TRUE', '', ''],
    ]);
  });
  it('沒有 workbook 關聯檔時退回 sheet1.xml', async () => {
    const zip = new JSZip();
    zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="AA1" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>');
    const rows = await readXlsxRows(await zip.generateAsync({ type: 'uint8array' }));
    expect(rows[0]).toHaveLength(27);
    expect(rows[0][26]).toBe('x');
  });
});

describe('parseXlsx', () => {
  it('走同一套表頭對照、重複偵測與驗證', async () => {
    const shared = ['<t>分類</t>', '<t>中文</t>', '<t>英文</t>', '<t>光影</t>', '<t>月光</t>', '<t>cold cinematic moonlight</t>', '<t>霓虹</t>', '<t>neon glow, wet street</t>'];
    const sheet =
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c></row>' +
      '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3" t="s"><v>6</v></c><c r="C3" t="s"><v>7</v></c></row>' +
      '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4" t="s"><v>6</v></c></row>';
    const r = await parseXlsx(await makeXlsx(sheet, shared), { packId: 'x', existing: vocab });
    expect(r.rows.map((x) => x.status)).toEqual(['duplicate', 'valid', 'error']);
    expect(r.rows[1]).toMatchObject({ rowNumber: 3, item: { category: 'lighting', zh: '霓虹', en: 'neon glow, wet street' } });
  });
  it('不是 .xlsx 時回傳一列錯誤', async () => {
    const r = await parseXlsx(new TextEncoder().encode('not a zip'), { packId: 'x' });
    expect(r).toMatchObject({ errorCount: 1, rows: [{ status: 'error', reason: '無法讀取這個 .xlsx 檔' }] });
  });
});
