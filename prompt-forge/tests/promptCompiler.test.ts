import { describe, expect, it } from 'vitest';
import { buildVocabIndex, createToken } from '../src/engine/conflictEngine';
import { compilePrompt, oxfordList, type CompileInput } from '../src/engine/promptCompiler';
import type { ModelProfile, SelectedToken } from '../src/types/prompt';
import { booru, categories, flux, mj, negatives, playground, sdxl, uidSeq, vocab } from './fixtures';

const index = buildVocabIndex(vocab);
function tokens(spec: (string | [string, number])[]): SelectedToken[] {
  const uid = uidSeq();
  return spec.map((s) => {
    const [id, w] = typeof s === 'string' ? [s, 1] : s;
    return createToken(index.get(id)!, uid(), w);
  });
}
function input(profile: ModelProfile, t: SelectedToken[], extra: Partial<CompileInput> = {}): CompileInput {
  return { profile, tokens: t, categories, negativePresets: negatives, activeNegativePresetIds: [], ...extra };
}

const portrait = tokens(['su_woman', 'q_master', ['fr_full', 1.2], 'li_rim', 'q_detail']);

describe('tag_comma', () => {
  it('依分類順序組裝，畫質詞放前面，權重用 A1111 語法', () => {
    expect(compilePrompt(input(sdxl, portrait)).positive).toBe(
      'masterpiece, best quality, highly detailed, (full body shot, head to toe:1.2), 1girl, rim light',
    );
  });
  it('qualityPosition suffix / omit', () => {
    expect(compilePrompt(input(booru, portrait)).positive).toBe(
      '(full body shot, head to toe:1.2), 1girl, rim light, masterpiece, best quality, highly detailed',
    );
    expect(compilePrompt(input(playground, portrait)).positive).toBe('full body shot, head to toe, 1girl, rim light');
  });
  it('手動拖拽順序照陣列，但畫質詞仍依模型擺放', () => {
    const out = compilePrompt(input(sdxl, portrait, { order: 'manual' })).positive;
    expect(out).toBe('masterpiece, best quality, highly detailed, 1girl, (full body shot, head to toe:1.2), rim light');
  });
  it('大小寫無關去重，詞條內部分重複只拿掉重複的 tag', () => {
    const extra: SelectedToken[] = [
      { uid: 'c1', category: 'lighting', zhLabel: '自訂', enText: 'Best Quality,  bokeh', weight: 1.1, locked: false },
      { uid: 'c2', category: 'lighting', zhLabel: '重複', enText: 'RIM   light', weight: 1, locked: false },
      { uid: 'c3', category: 'lighting', zhLabel: '空白', enText: ' , ', weight: 1, locked: false },
    ];
    expect(compilePrompt(input(sdxl, [...portrait, ...extra])).positive).toBe(
      'masterpiece, best quality, highly detailed, (full body shot, head to toe:1.2), 1girl, rim light, (bokeh:1.1)',
    );
  });
  it('沒有詞條時輸出空字串', () => {
    expect(compilePrompt(input(sdxl, [])).positive).toBe('');
  });
});

describe('負向詞', () => {
  it('依勾選順序合併模組包與自訂文字，大小寫無關去重', () => {
    const out = compilePrompt(
      input(sdxl, portrait, {
        activeNegativePresetIds: ['base_quality', 'anatomy_fix', 'no_such_pack'],
        customNegativeText: 'bad hands, watermark,',
      }),
    );
    expect(out.negative).toBe('lowres, blurry, jpeg artifacts, bad hands, extra fingers, watermark');
    expect(out.negativeMode).toBe('separate');
  });
  it('切到 FLUX 負向輸出為空，勾選狀態不動；切回 SDXL 完整還原（驗收 2）', () => {
    const state = { activeNegativePresetIds: ['base_quality'], customNegativeText: 'watermark' };
    const onFlux = compilePrompt(input(flux, portrait, state));
    expect(onFlux.negative).toBe('');
    expect(onFlux.negativeMode).toBe('unsupported');
    expect(state.activeNegativePresetIds).toEqual(['base_quality']);
    expect(compilePrompt(input(sdxl, portrait, state)).negative).toBe('lowres, blurry, jpeg artifacts, watermark');
  });
});

describe('natural_sentence（FLUX）', () => {
  it('切換到 flux_natural 自動轉成自然英文語句（驗收 2）', () => {
    const t = tokens([
      'q_detail', 'en_rain', ['li_moon', 0.8], 'po_sit', 'ou_gown', ['ap_silver', 1.2], 'su_woman', 'fr_close', 'st_film',
    ]);
    expect(compilePrompt(input(flux, t)).positive).toBe(
      'A film photograph and close-up of a young woman with emphasized silver hair and a black lace gown. ' +
        'Sitting and rainy street at night. ' +
        'Softly rendered cold cinematic moonlight and highly detailed.',
    );
  });
  it('缺段落就略過，三項以上用 Oxford comma，副詞可關閉', () => {
    const t = tokens(['su_knight', ['li_rim', 1.5], 'li_moon', 'q_detail']);
    expect(compilePrompt(input(flux, t)).positive).toBe(
      'A knight. Prominently featuring rim light, cold cinematic moonlight, and highly detailed.',
    );
    expect(compilePrompt(input(flux, t, { naturalAdverbs: false })).positive).toBe(
      'A knight. Rim light, cold cinematic moonlight, and highly detailed.',
    );
  });
  it('句尾已有句號不重複，只有鏡頭沒有主體也成句', () => {
    const t: SelectedToken[] = [
      { uid: 'c1', category: 'framing_camera', zhLabel: '', enText: 'wide shot', naturalText: 'a wide shot.', weight: 1, locked: false },
    ];
    expect(compilePrompt(input(flux, t)).positive).toBe('A wide shot.');
  });
  it('沒有詞條時輸出空字串', () => {
    expect(compilePrompt(input(flux, [])).positive).toBe('');
  });
});

describe('oxfordList', () => {
  it('一到四項', () => {
    expect(oxfordList([])).toBe('');
    expect(oxfordList(['a'])).toBe('a');
    expect(oxfordList(['a', 'b'])).toBe('a and b');
    expect(oxfordList(['a', 'b', 'c', 'd'])).toBe('a, b, c, and d');
  });
});

describe('mj_cli（Midjourney）', () => {
  const t = tokens(['li_rim', ['su_knight', 1.5], 'st_film', 'q_master']);
  it('附加 --no 負向詞與 --ar，預設用第一個建議比例', () => {
    const out = compilePrompt(input(mj, t, { activeNegativePresetIds: ['base_quality'] }));
    expect(out.positive).toBe('film photography, knight::1.5, rim light --no lowres, blurry, jpeg artifacts --ar 2:3');
    expect(out.negative).toBe('');
    expect(out.negativeMode).toBe('inline');
  });
  it('指定比例、沒有負向詞時不附加 --no', () => {
    expect(compilePrompt(input(mj, t, { aspectRatio: '16:9' })).positive).toBe(
      'film photography, knight::1.5, rim light --ar 16:9',
    );
  });
});
