import type { CategoryMeta, ModelProfile, NegativePreset, VocabItem } from '../src/types/prompt';

// T03 才有正式詞庫；這裡是測試用的小詞庫
export const categories: CategoryMeta[] = [
  { id: 'quality', zh: '畫質與細節詞', en: 'Quality', compileOrder: 0, allowMultiple: true },
  { id: 'style_medium', zh: '畫風與媒材質感', en: 'Style', compileOrder: 1, allowMultiple: true },
  { id: 'framing_camera', zh: '構圖與鏡頭角度', en: 'Framing', compileOrder: 2, allowMultiple: true },
  { id: 'subject', zh: '主體人物/物件', en: 'Subject', compileOrder: 3, allowMultiple: false },
  { id: 'appearance', zh: '髮型、五官與外貌', en: 'Appearance', compileOrder: 4, allowMultiple: true },
  { id: 'outfit', zh: '服裝與配件', en: 'Outfit', compileOrder: 5, allowMultiple: true },
  { id: 'pose_action', zh: '姿勢、神態與動作', en: 'Pose', compileOrder: 6, allowMultiple: true },
  { id: 'environment', zh: '場景與背景', en: 'Environment', compileOrder: 7, allowMultiple: true },
  { id: 'lighting', zh: '光影與氛圍', en: 'Lighting', compileOrder: 8, allowMultiple: true },
];

export const vocab: VocabItem[] = [
  { id: 'q_master', category: 'quality', zh: '傑作', en: 'masterpiece, best quality' },
  { id: 'q_detail', category: 'quality', zh: '高細節', en: 'highly detailed' },
  { id: 'st_film', category: 'style_medium', zh: '底片攝影', en: 'film photography', naturalPhrase: 'a film photograph', exclusiveGroup: 'medium' },
  { id: 'st_oil', category: 'style_medium', zh: '油畫', en: 'oil painting', naturalPhrase: 'an oil painting', exclusiveGroup: 'medium' },
  { id: 'fr_close', category: 'framing_camera', zh: '特寫', en: 'close-up', exclusiveGroup: 'framing' },
  { id: 'fr_full', category: 'framing_camera', zh: '全身', en: 'full body shot, head to toe', exclusiveGroup: 'framing' },
  { id: 'fr_low', category: 'framing_camera', zh: '低角度', en: 'low angle', exclusiveGroup: 'camera_angle' },
  { id: 'su_woman', category: 'subject', zh: '年輕女性', en: '1girl', naturalPhrase: 'a young woman' },
  { id: 'su_knight', category: 'subject', zh: '騎士', en: 'knight', naturalPhrase: 'a knight' },
  { id: 'ap_silver', category: 'appearance', zh: '銀髮', en: 'silver hair', exclusiveGroup: 'hair_color' },
  { id: 'ap_black', category: 'appearance', zh: '黑髮', en: 'black hair', exclusiveGroup: 'hair_color' },
  { id: 'ou_gown', category: 'outfit', zh: '蕾絲長裙', en: 'black lace gown', naturalPhrase: 'a black lace gown' },
  { id: 'ou_armor', category: 'outfit', zh: '全身盔甲', en: 'plate armor' },
  { id: 'po_sit', category: 'pose_action', zh: '坐著', en: 'sitting' },
  { id: 'en_rain', category: 'environment', zh: '雨夜街景', en: 'rainy street at night', exclusiveGroup: 'time_of_day' },
  { id: 'en_beach', category: 'environment', zh: '正午海灘', en: 'sunny beach', exclusiveGroup: 'time_of_day' },
  // 只有這邊宣告互斥，另一邊沒寫，要雙向生效
  { id: 'li_sun', category: 'lighting', zh: '正午陽光', en: 'harsh noon sunlight', conflictsWith: ['li_moon'] },
  { id: 'li_moon', category: 'lighting', zh: '冷調月光', en: 'cold cinematic moonlight' },
  { id: 'li_rim', category: 'lighting', zh: '輪廓光', en: 'rim light' },
];

const params = {
  cfg: '7',
  steps: '30',
  sampler: 'DPM++ 2M Karras',
  aspectRatios: [
    { label: '直式', resolution: '832x1216', mjRatio: '2:3' },
    { label: '寬螢幕', resolution: '1344x768', mjRatio: '16:9' },
  ],
  note: '',
};

export const sdxl: ModelProfile = {
  id: 'sdxl', name: 'SDXL', badge: 'Tag', syntaxMode: 'tag_comma', weightSyntax: 'a1111_paren',
  supportsNegative: true, qualityPosition: 'prefix', defaultNegativePresetIds: ['base_quality'], recommendedParams: params,
};
export const booru: ModelProfile = { ...sdxl, id: 'booru_tag', qualityPosition: 'suffix' };
export const playground: ModelProfile = { ...sdxl, id: 'playground_v25', weightSyntax: 'none', qualityPosition: 'omit' };
export const flux: ModelProfile = {
  ...sdxl, id: 'flux_natural', syntaxMode: 'natural_sentence', weightSyntax: 'natural_adverb',
  supportsNegative: false, qualityPosition: 'suffix', defaultNegativePresetIds: [],
};
export const mj: ModelProfile = {
  ...sdxl, id: 'midjourney', syntaxMode: 'mj_cli', weightSyntax: 'double_colon', qualityPosition: 'omit',
};

export const negatives: NegativePreset[] = [
  { id: 'base_quality', zh: '基礎畫質', description: '', tokens: ['lowres', 'blurry', 'jpeg artifacts'] },
  { id: 'anatomy_fix', zh: '解剖修正', description: '', tokens: ['bad hands', 'extra fingers', 'Blurry'] },
];

export function uidSeq(prefix = 'u'): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}
