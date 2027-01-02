import type { CategoryMeta, ModelProfile, NegativePreset, StylePreset, VocabItem } from '../types/prompt';
import categoriesJson from './categories.json';
import modelProfilesJson from './model-profiles.json';
import negativesJson from './negatives.json';
import stylePresetsJson from './style-presets.json';
import vocabCoreJson from './vocab-core.json';

// JSON 的字串型別比較寬，這裡轉成正式型別；內容是否合法由 tests/dataIntegrity.test.ts 把關。
export const categories = categoriesJson as CategoryMeta[];
export const modelProfiles = modelProfilesJson as ModelProfile[];
export const negativePresets = negativesJson as NegativePreset[];
export const stylePresets = stylePresetsJson as StylePreset[];
export const vocabCore = vocabCoreJson as VocabItem[];
