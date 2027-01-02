import { describe, expect, it } from 'vitest';
import { parseFileText, parsePastedText } from '../src/engine/batchImporter';
import { csvCell, csvTemplate, exportCustomCsv, exportCustomJson, txtTemplate } from '../src/engine/templateExporter';
import type { CustomVocabPack, VocabItem } from '../src/types/prompt';

const items: VocabItem[] = [
  { id: 'p-2', category: 'lighting', zh: '霓虹 "夜"', en: 'neon glow, wet street', naturalPhrase: 'glowing neon', exclusiveGroup: 'neon', conflictsWith: ['a', 'b'], aliases: ['霓虹燈'], description: '多行\n說明', source: 'custom', packId: 'p' },
  { id: 'p-3', category: 'subject', zh: '=SUM(A1)', en: '@knight', source: 'custom', packId: 'p' },
];

describe('templateExporter', () => {
  it('CSV 範本開頭是 BOM，5 筆示範都能匯入', () => {
    const csv = csvTemplate();
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const r = parseFileText('template.csv', csv, { packId: 't' });
    expect(r).toMatchObject({ validCount: 5, errorCount: 0 });
  });
  it('TXT 範本能匯入，柔和逆光歸在光影', () => {
    const r = parsePastedText(txtTemplate(), { packId: 't' });
    expect(r.errorCount).toBe(0);
    expect(r.rows.find((x) => x.item?.zh === '柔和逆光')?.item).toMatchObject({ category: 'lighting', en: 'soft backlit, rim light' });
  });
  it('CSV 跳脫與防公式注入', () => {
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('plain')).toBe('plain');
  });
  it('自訂詞庫 CSV 匯出後再匯入，欄位一致', () => {
    const r = parseFileText('mine.csv', exportCustomCsv(items), { packId: 'p' });
    expect(r.validCount).toBe(2);
    const back = r.rows.map((x) => x.item!);
    expect(back[0]).toEqual(items[0]);
    expect(back[1]).toMatchObject({ zh: '=SUM(A1)', en: '@knight', category: 'subject' });
  });
  it('JSON 備份再匯入', () => {
    const packs: CustomVocabPack[] = [{ packId: 'p', name: '我的', createdAt: 1, items }];
    const json = exportCustomJson(packs, 42);
    expect(JSON.parse(json)).toMatchObject({ app: 'PromptForge', version: 1, exportedAt: 42 });
    expect(parseFileText('backup.json', json, { packId: 'p' }).validCount).toBe(2);
  });
});
