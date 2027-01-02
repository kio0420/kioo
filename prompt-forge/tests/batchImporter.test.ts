import { describe, expect, it } from 'vitest';
import {
  normalizeCategory,
  parseDelimited,
  parseFileText,
  parseJson,
  parsePastedText,
  parseTable,
  parseTxt,
  planImport,
  type ImportOptions,
} from '../src/engine/batchImporter';
import type { VocabItem } from '../src/types/prompt';
import { vocab } from './fixtures';

const opts = (extra: Partial<ImportOptions> = {}): ImportOptions => ({ packId: 'p1', existing: vocab, ...extra });

describe('normalizeCategory', () => {
  it('ID、完整中文名、簡稱、英文都認得', () => {
    expect(normalizeCategory('lighting')).toBe('lighting');
    expect(normalizeCategory('光影與氛圍')).toBe('lighting');
    expect(normalizeCategory(' 光影 ')).toBe('lighting');
    expect(normalizeCategory('構圖')).toBe('framing_camera');
    expect(normalizeCategory('服裝')).toBe('outfit');
    expect(normalizeCategory('畫風')).toBe('style_medium');
    expect(normalizeCategory('Style_Medium')).toBe('style_medium');
    expect(normalizeCategory('主體人物/物件')).toBe('subject');
    expect(normalizeCategory('髮型、五官與外貌')).toBe('appearance');
  });
  it('模糊比對只在指向單一分類時成立', () => {
    expect(normalizeCategory('光影效果')).toBe('lighting');
    expect(normalizeCategory('服裝與鏡頭')).toBeUndefined();
    expect(normalizeCategory('天氣')).toBeUndefined();
    expect(normalizeCategory('')).toBeUndefined();
  });
});

describe('parseDelimited（RFC 4180）', () => {
  it('BOM、雙引號內的逗號、跳脫雙引號、引號內換行、CRLF', () => {
    const csv = '\uFEFFa,b,c\r\n"full body shot, head to toe","say ""hi""","line1\nline2"\r\nx,,z';
    expect(parseDelimited(csv)).toEqual([
      ['a', 'b', 'c'],
      ['full body shot, head to toe', 'say "hi"', 'line1\nline2'],
      ['x', '', 'z'],
    ]);
  });
  it('TSV 與結尾換行', () => {
    expect(parseDelimited('a\tb, c\n1\t2\n', '\t')).toEqual([
      ['a', 'b, c'],
      ['1', '2'],
    ]);
  });
});

describe('TXT 匯入（驗收 3）', () => {
  it('註解、[光影與氛圍] 區塊、| 分欄，英文裡的逗號不切開', () => {
    const txt = [
      '# 這是我的自訂詞庫',
      '// 另一種註解',
      '[光影與氛圍]',
      '柔和逆光 | soft backlit, rim light',
      '',
      '電影冷調光 | cold cinematic moonlight, blue tint | time_of_day',
    ].join('\n');
    const r = parseTxt(txt, opts());
    expect(r.validCount).toBe(2);
    expect(r.rows[0]).toMatchObject({
      rowNumber: 4,
      status: 'valid',
      item: { category: 'lighting', zh: '柔和逆光', en: 'soft backlit, rim light', source: 'custom', packId: 'p1' },
    });
    expect(r.rows[1].item).toMatchObject({ en: 'cold cinematic moonlight, blue tint', exclusiveGroup: 'time_of_day' });
  });
  it('1 欄只填英文、Tab 分欄、切換區塊', () => {
    const r = parseTxt('[服裝與配件]\nleather trench coat\n[畫風]\n水彩\twatercolor, wet on wet', opts());
    expect(r.rows.map((x) => x.item)).toMatchObject([
      { category: 'outfit', zh: 'leather trench coat', en: 'leather trench coat' },
      { category: 'style_medium', zh: '水彩', en: 'watercolor, wet on wet' },
    ]);
  });
  it('4 欄以上辨識第 1 欄是否為分類', () => {
    const r = parseTxt(
      ['光影 | 霓虹 | neon glow | neon | glowing neon lights | 夜景用', '霓虹2 | neon haze | | hazy neon | 備註'].join('\n'),
      opts({ defaultCategory: 'environment' }),
    );
    expect(r.rows[0].item).toMatchObject({ category: 'lighting', zh: '霓虹', en: 'neon glow', exclusiveGroup: 'neon', naturalPhrase: 'glowing neon lights', description: '夜景用' });
    expect(r.rows[1].item).toMatchObject({ category: 'environment', zh: '霓虹2', en: 'neon haze', naturalPhrase: 'hazy neon', description: '備註' });
    expect(r.rows[1].item?.exclusiveGroup).toBeUndefined();
  });
  it('沒有區塊時用預設分類；都沒有就是錯誤', () => {
    expect(parseTxt('特寫 | extreme close-up', opts({ defaultCategory: 'framing_camera' })).rows[0].item?.category).toBe('framing_camera');
    expect(parseTxt('特寫 | extreme close-up', opts()).rows[0]).toMatchObject({ status: 'error', reason: '沒有分類，也沒有選預設分類' });
  });
  it('認不出的區塊底下各行標錯誤，不會歸到錯的分類', () => {
    const r = parseTxt('[天氣]\n下雨 | rain\n[光影]\n逆光 | backlight', opts({ defaultCategory: 'lighting' }));
    expect(r.rows[0]).toMatchObject({ status: 'error', reason: '無法辨識的分類「天氣」' });
    expect(r.rows[1]).toMatchObject({ status: 'valid' });
  });
  it('缺英文是錯誤，不影響其他列', () => {
    const r = parseTxt('[光影]\n只有中文 |\n | \n逆光 | backlight', opts());
    expect(r.errorCount).toBe(2);
    expect(r.validCount).toBe(1);
  });
  it('重複：內建詞、同一批前面的列', () => {
    const r = parseTxt('[光影]\n邊緣光 | Rim  Light\n逆光 | backlight\n逆光2 | BACKLIGHT', opts());
    expect(r.rows.map((x) => x.status)).toEqual(['duplicate', 'valid', 'duplicate']);
    expect(r.rows[0].reason).toBe('和內建詞庫重複');
    expect(r.rows[2].reason).toBe('和這批前面的列重複');
    expect(r).toMatchObject({ validCount: 1, duplicateCount: 2, errorCount: 0 });
  });
});

describe('表格匯入（驗收 4）', () => {
  it('UTF-8 BOM、中文表頭、雙引號包覆逗號的 CSV', () => {
    const csv = '\uFEFF分類,中文,英文,互斥群組\r\n構圖,全身到腳,"full body shot, head to toe, wide",framing\r\n光影,霓虹,neon glow,\r\n';
    const r = parseFileText('我的光影表.csv', csv, opts());
    expect(r.validCount).toBe(2);
    expect(r.rows[0]).toMatchObject({
      rowNumber: 2,
      item: { category: 'framing_camera', zh: '全身到腳', en: 'full body shot, head to toe, wide', exclusiveGroup: 'framing' },
    });
    expect(r.rows[1].item).toMatchObject({ category: 'lighting', en: 'neon glow' });
  });
  it('貼上 Excel 的 Tab 表格：偵測重複、缺 en 的列標錯誤但其他列照常', () => {
    const pasted = ['類別\t標籤\tPrompt\t別名\t備註', '光影\t月光\tcold cinematic moonlight\t\t', '光影\t(空)\t\t\t', '服裝\t風衣\tleather trench coat\t風衣;大衣\t秋冬'].join('\n');
    const r = parsePastedText(pasted, opts());
    expect(r.rows.map((x) => x.status)).toEqual(['duplicate', 'error', 'valid']);
    expect(r.rows[1]).toMatchObject({ rowNumber: 3, reason: '缺少英文詞條' });
    expect(r.rows[2].item).toMatchObject({ category: 'outfit', zh: '風衣', aliases: ['風衣', '大衣'], description: '秋冬' });
  });
  it('表頭不分大小寫、可混用，沒有中文欄時 zh 用英文，衝突詞以 ; 分隔', () => {
    const r = parseTable(
      [
        [' EN ', 'Category', 'conflictsWith', 'Natural'],
        ['harsh sun', 'lighting', 'li_moon; li_rim', 'harsh midday sun'],
      ],
      opts(),
    );
    expect(r.rows[0].item).toMatchObject({ zh: 'harsh sun', category: 'lighting', conflictsWith: ['li_moon', 'li_rim'], naturalPhrase: 'harsh midday sun' });
  });
  it('分類欄空白套預設，亂填就標錯誤；空白列略過', () => {
    const r = parseTable([['英文', '分類'], ['a', ''], [' ', ' '], ['b', '天氣']], opts({ defaultCategory: 'quality' }));
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].item?.category).toBe('quality');
    expect(r.rows[1]).toMatchObject({ rowNumber: 4, status: 'error', reason: '無法辨識的分類「天氣」' });
  });
  it('表頭沒有英文欄時整批報錯', () => {
    const r = parseTable([['中文', '分類'], ['月光', '光影']], opts());
    expect(r.errorCount).toBe(1);
    expect(r.rows[0].reason).toMatch(/英文欄/);
  });
  it('貼上沒有表頭的 Tab 清單走 TXT 規則', () => {
    const r = parsePastedText('月光\tmoon glow, soft', opts({ defaultCategory: 'lighting' }));
    expect(r.rows[0].item).toMatchObject({ zh: '月光', en: 'moon glow, soft', category: 'lighting' });
  });
  it('TSV 檔', () => {
    const r = parseFileText('x.tsv', 'en\tcategory\n"quoted\ttab"\tlighting\n', opts());
    expect(r.rows[0].item?.en).toBe('quoted\ttab');
  });
  it('匯出時加的防公式單引號會拿掉', () => {
    const r = parseFileText('x.csv', "英文,分類\n'-flat color,畫風\n", opts());
    expect(r.rows[0].item?.en).toBe('-flat color');
  });
});

describe('JSON 匯入', () => {
  it('匯出備份格式、陣列、格式錯誤', () => {
    const backup = JSON.stringify({ packs: [{ items: [{ category: 'lighting', zh: '霓虹', en: 'neon', aliases: ['n'] }] }] });
    expect(parseJson(backup, opts()).rows[0].item).toMatchObject({ category: 'lighting', en: 'neon', aliases: ['n'] });
    expect(parseJson('[{"en":"x","category":"光影"}]', opts()).validCount).toBe(1);
    expect(parseJson('{oops', opts()).rows[0].reason).toBe('不是有效的 JSON');
    expect(parseJson('{}', opts()).rows[0].reason).toBe('JSON 裡找不到詞條');
  });
});

describe('planImport', () => {
  const mine: VocabItem = { id: 'old-1', category: 'lighting', zh: '舊霓虹', en: 'neon glow', source: 'custom', packId: 'old' };
  const existing = [...vocab.map((v) => ({ ...v, source: 'builtin' as const })), mine];
  const txt = '[光影]\n新霓虹 | Neon Glow | neon\n邊緣光 | rim light\n新詞 | fresh light\n沒英文 |';

  it('預設略過重複', () => {
    const plan = planImport(parseTxt(txt, opts({ existing })), 'skip', existing);
    expect(plan.add.map((v) => v.en)).toEqual(['fresh light']);
    expect(plan.update).toEqual([]);
    expect(plan.skipped).toBe(3);
  });
  it('覆蓋只更新自訂詞，保留原 id 與 packId，內建詞不動', () => {
    const plan = planImport(parseTxt(txt, opts({ existing })), 'overwrite', existing);
    expect(plan.update).toEqual([expect.objectContaining({ id: 'old-1', packId: 'old', zh: '新霓虹', exclusiveGroup: 'neon' })]);
    expect(plan.add.map((v) => v.en)).toEqual(['fresh light']);
    expect(plan.skipped).toBe(2);
  });
});
