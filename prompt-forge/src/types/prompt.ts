// 型別照 SPEC §3（PromptForge 規格書）
export type CategoryId =
  | 'quality'        // 畫質與細節詞
  | 'framing_camera' // 構圖與鏡頭角度
  | 'subject'        // 主體人物/物件
  | 'appearance'     // 髮型、五官與外貌
  | 'outfit'         // 服裝與配件
  | 'pose_action'    // 姿勢、神態與動作
  | 'environment'    // 場景與背景
  | 'lighting'       // 光影與氛圍
  | 'style_medium';  // 畫風與媒材質感

export interface CategoryMeta {
  id: CategoryId;
  zh: string;
  en: string;
  compileOrder: number;
  allowMultiple: boolean;
}

export interface VocabItem {
  id: string;
  category: CategoryId;
  zh: string;
  en: string;
  naturalPhrase?: string;
  description?: string;
  aliases?: string[];
  exclusiveGroup?: string;
  conflictsWith?: string[];
  recommendedNegativeIds?: string[];
  source?: 'builtin' | 'custom';
  packId?: string;             // 所屬自訂批次群組 ID，方便整批管理或刪除
}

export interface SelectedToken {
  uid: string;
  itemId?: string;
  category: CategoryId;
  zhLabel: string;
  enText: string;
  naturalText?: string;
  weight: number;              // 0.5 ~ 1.8，步進 0.1，預設 1.0
  locked: boolean;
}

export type ModelId =
  | 'sdxl'
  | 'playground_v25'
  | 'flux_natural'
  | 'booru_tag'
  | 'midjourney';

export type SyntaxMode = 'tag_comma' | 'natural_sentence' | 'mj_cli';
export type WeightSyntax = 'a1111_paren' | 'natural_adverb' | 'double_colon' | 'none';

export interface ModelProfile {
  id: ModelId;
  name: string;
  badge: string;
  syntaxMode: SyntaxMode;
  weightSyntax: WeightSyntax;
  supportsNegative: boolean;
  qualityPosition: 'prefix' | 'suffix' | 'omit';
  defaultNegativePresetIds: string[];
  recommendedParams: {
    cfg: string;
    steps: string;
    sampler: string;
    aspectRatios: { label: string; resolution: string; mjRatio: string }[];
    note: string;
  };
}

export interface NegativePreset {
  id: string;
  zh: string;
  description: string;
  tokens: string[];
}

export interface StylePreset {
  id: string;
  zh: string;
  description: string;
  recommendedModel: ModelId;
  items: { itemId: string; weight?: number }[];
  negativePresetIds: string[];
}

// --- 批次匯入相關型別 ---
export interface CustomVocabPack {
  packId: string;
  name: string;                // 匯入來源名稱，如 "我的光影表.csv"
  createdAt: number;
  items: VocabItem[];
}

export interface ImportRowPreview {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'error';
  reason?: string;
  item?: VocabItem;
}

export interface BatchParseResult {
  rows: ImportRowPreview[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

// --- 側邊參考圖片相關型別 ---
export interface PromptSnapshot {
  modelId: ModelId;
  selectedTokens: SelectedToken[];
  activeNegativePresetIds: string[];
  customNegativeText: string;
  compiledPositive: string;
  savedAt: number;
}

export interface ReferenceImageRecord {
  id: string;
  name: string;                // 檔名或自訂標題
  mimeType: string;
  sizeBytes: number;
  blob: Blob;                  // 存於 IndexedDB
  note: string;                // 使用者備註（如「參考構圖」「成圖 v2」）
  tags: string[];              // 快速標籤（如「參考圖」「成圖」）
  embeddedMetadata?: string;   // 若從 PNG tEXt chunk 偵測到生成參數則存於此
  linkedPrompt?: PromptSnapshot; // 使用者手動綁定的 Prompt 快照
  createdAt: number;
  order: number;
}
