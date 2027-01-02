import type {
  CategoryId,
  CategoryMeta,
  ModelProfile,
  NegativePreset,
  SelectedToken,
} from '../types/prompt';
import { formatWeighted } from './weightFormatter';

export interface CompileInput {
  profile: ModelProfile;
  tokens: readonly SelectedToken[];
  categories: readonly CategoryMeta[];
  /** 'category' 依分類 compileOrder 排；'manual' 照 tokens 的拖拽順序。預設 'category'。 */
  order?: 'category' | 'manual';
  negativePresets: readonly NegativePreset[];
  activeNegativePresetIds: readonly string[];
  customNegativeText?: string;
  /** Midjourney 的 --ar；沒給就用模型建議的第一個比例。 */
  aspectRatio?: string;
  /** natural_adverb 權重副詞開關，預設開。 */
  naturalAdverbs?: boolean;
}

export interface CompileOutput {
  positive: string;
  /** 另外一欄的負向詞；不支援負向或 MJ（已併入 --no）時為空字串。 */
  negative: string;
  /** separate：獨立負向欄；inline：併進正向的 --no；unsupported：模型不支援（介面反灰，但勾選狀態不動）。 */
  negativeMode: 'separate' | 'inline' | 'unsupported';
}

const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const splitTags = (s: string) => s.split(',').map((p) => p.trim()).filter(Boolean);

function sortTokens(input: CompileInput): SelectedToken[] {
  const rank = new Map(input.categories.map((c) => [c.id, c.compileOrder]));
  const sorted =
    input.order === 'manual'
      ? [...input.tokens]
      : [...input.tokens].sort((a, b) => (rank.get(a.category) ?? 99) - (rank.get(b.category) ?? 99));
  const quality = sorted.filter((t) => t.category === 'quality');
  const rest = sorted.filter((t) => t.category !== 'quality');
  switch (input.profile.qualityPosition) {
    case 'prefix':
      return [...quality, ...rest];
    case 'suffix':
      return [...rest, ...quality];
    case 'omit':
      return rest;
  }
}

/** 逗號分隔的 Tag 流：每個詞條拆成單一 tag 做大小寫無關去重，剩下的部分一起加權。 */
function compileTags(tokens: readonly SelectedToken[], input: CompileInput): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const token of tokens) {
    const fresh = splitTags(token.enText).filter((tag) => {
      const k = key(tag);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (fresh.length === 0) continue;
    parts.push(formatWeighted(fresh.join(', '), token.weight, input.profile.weightSyntax, input));
  }
  return parts.join(', ');
}

/** 負向詞：勾選的模組包（依勾選順序）＋自訂負向文字，大小寫無關去重。 */
export function compileNegativeList(input: CompileInput): string[] {
  const byId = new Map(input.negativePresets.map((p) => [p.id, p]));
  const all = [
    ...input.activeNegativePresetIds.flatMap((id) => byId.get(id)?.tokens ?? []),
    ...splitTags(input.customNegativeText ?? ''),
  ];
  const seen = new Set<string>();
  return all.filter((t) => {
    const k = key(t);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** a / a and b / a, b, and c */
export function oxfordList(items: readonly string[]): string {
  if (items.length <= 2) return items.join(' and ');
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * 自然語句模板（確定性）：
 * 「{媒材與鏡頭} of {主體} with {外貌服裝}. {動作場景}. {光影畫質}.」缺哪段就略過哪段。
 */
function compileNatural(tokens: readonly SelectedToken[], input: CompileInput): string {
  const seen = new Set<string>();
  // 依 cats 的順序取詞（媒材在鏡頭前），同分類內維持原本順序
  const phrases = (cats: CategoryId[]) =>
    cats
      .flatMap((cat) => tokens.filter((t) => t.category === cat))
      .flatMap((t) => {
        const text = (t.naturalText ?? t.enText).trim().replace(/[.\s]+$/, '');
        const k = key(text);
        if (!k || seen.has(k)) return [];
        seen.add(k);
        return [formatWeighted(text, t.weight, input.profile.weightSyntax, input)];
      });

  const medium = phrases(['style_medium', 'framing_camera']);
  const subject = phrases(['subject']);
  const look = phrases(['appearance', 'outfit']);
  const scene = phrases(['pose_action', 'environment']);
  const finish = phrases(input.profile.qualityPosition === 'omit' ? ['lighting'] : ['lighting', 'quality']);

  let lead = [oxfordList(medium), oxfordList(subject)].filter(Boolean).join(' of ');
  if (look.length) lead = lead ? `${lead} with ${oxfordList(look)}` : oxfordList(look);
  return [lead, oxfordList(scene), oxfordList(finish)]
    .filter(Boolean)
    .map((s) => `${capitalize(s)}.`)
    .join(' ');
}

export function compilePrompt(input: CompileInput): CompileOutput {
  const { profile } = input;
  const tokens = sortTokens(input);
  const negatives = profile.supportsNegative ? compileNegativeList(input) : [];

  switch (profile.syntaxMode) {
    case 'tag_comma':
      return {
        positive: compileTags(tokens, input),
        negative: negatives.join(', '),
        negativeMode: profile.supportsNegative ? 'separate' : 'unsupported',
      };
    case 'natural_sentence':
      return {
        positive: compileNatural(tokens, input),
        negative: negatives.join(', '),
        negativeMode: profile.supportsNegative ? 'separate' : 'unsupported',
      };
    case 'mj_cli': {
      const ar = input.aspectRatio ?? profile.recommendedParams.aspectRatios[0]?.mjRatio;
      const positive = [
        compileTags(tokens, input),
        negatives.length ? `--no ${negatives.join(', ')}` : '',
        ar ? `--ar ${ar}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return { positive, negative: '', negativeMode: profile.supportsNegative ? 'inline' : 'unsupported' };
    }
  }
}
