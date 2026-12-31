export type PhonemeRole = 'INITIAL' | 'MEDIAL' | 'FINAL' | 'TONE';

export interface KeyMapping {
  key: string;          // ASCII 鍵位，如 '5', 'k', '4', ' '
  symbol: string;       // 注音符號，如 'ㄓ', 'ㄜ', 'ˋ', '' (一聲)
  role: PhonemeRole;
  order: 0 | 1 | 2 | 3; // 嚴格對應 INITIAL=0, MEDIAL=1, FINAL=2, TONE=3
}

export type ChunkKind = 'ZHUYIN_CANDIDATE' | 'PASSTHROUGH';

export interface InputChunk {
  kind: ChunkKind;
  text: string;
  startOffset: number;
  endOffset: number;
}

export interface SyllableToken {
  rawKeys: string;        // 原始按鍵片段，如 "nj04"
  zhuyin: string;         // 標準化注音，如 "ㄙㄨㄢˋ"（一聲不帶符號）
  startOffset: number;    // 在原始字串中的起始位置
  endOffset: number;      // 在原始字串中的結束位置
  implicitTone1: boolean; // 是否因漏打空白鍵而自動補上一聲
}

export type SegmentedUnit =
  | { kind: 'SYLLABLE'; token: SyllableToken }
  | { kind: 'PASSTHROUGH'; text: string; startOffset: number; endOffset: number }
  | { kind: 'INVALID'; text: string; startOffset: number; endOffset: number };

export interface SegmentResult {
  units: SegmentedUnit[];
  syllables: SyllableToken[];
  invalidCharCount: number;
  totalCharCount: number;
}

export interface CompactDictPayload {
  version: string;
  totalFreq: number;
  entries: Record<string, [word: string, freq: number][]>;
}

export interface ZhuyinDictionary {
  version: string;
  totalFreq: number;
  entries: Record<string, [word: string, freq: number][]>;
  validSyllables: ReadonlySet<string>;
  getWordToZhuyin(): ReadonlyMap<string, string[]>;
}

export type SegmentType = 'CONVERTED' | 'PASSTHROUGH' | 'UNKNOWN';

export interface WordCandidate {
  text: string;       // 候選詞，如 "演算法"
  score: number;      // Viterbi 權重分數
  zhuyinSeq: string[]; // 對應注音，如 ["ㄧㄢˇ", "ㄙㄨㄢˋ", "ㄈㄚˇ"]
}

export interface OutputSegment {
  id: string;                  // 唯一識別碼，供 React Key 與狀態更新
  type: SegmentType;
  rawKeys: string;             // 原始輸入片段
  selectedText: string;        // 目前選中的文字
  zhuyinSeq: string[];         // 對應注音陣列
  candidates: WordCandidate[]; // 同音候選清單（已排序）
  hasLowConfidence: boolean;   // 若含自動補一聲或單字回退，提示使用者可檢查
}

export interface RescueOptions {
  /** 長詞獎勵係數（預設 2.5） */
  alpha?: number;
  /** 是否保留常見英文與大寫英文單字（預設 true） */
  preserveEnglish?: boolean;
}

export interface RescueResult {
  segments: OutputSegment[];
  text: string;
}

export interface EncodeOptions {
  /** 是否省略一聲空白鍵（預設 false，保留標準空白鍵） */
  omitTone1Space?: boolean;
}
