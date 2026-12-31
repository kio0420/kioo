export type SplitMode = 'equal' | 'size' | 'fixed' | 'custom';

export interface SplitConfig {
  mode: SplitMode;
  parts?: number; // mode === 'equal'
  maxSizeMB?: number; // mode === 'size'
  pagesPerPart?: number; // mode === 'fixed'
  customRanges?: string; // mode === 'custom'
}

export interface PageRange {
  index: number; // 1-based 分段編號
  startPage: number; // 1-based 起始頁（含）
  endPage: number; // 1-based 結束頁（含）
}

export interface SplitOutputFile {
  filename: string;
  range: PageRange;
  pageCount: number;
  byteLength: number;
  bytes: Uint8Array;
  oversizedWarning?: boolean; // 單頁即超過容量上限時為 true
}

export type SplitErrorCode = 'ENCRYPTED_PDF' | 'INVALID_PDF' | 'INVALID_RANGE' | 'UNKNOWN';

// Main Thread -> Worker
export type WorkerRequest =
  | { type: 'LOAD_INFO'; fileBuffer: ArrayBuffer; fileName: string }
  | { type: 'EXECUTE_SPLIT'; fileBuffer: ArrayBuffer; fileName: string; config: SplitConfig };

// Worker -> Main Thread
export type WorkerResponse =
  | { type: 'INFO_LOADED'; totalPages: number; fileSize: number }
  | { type: 'PROGRESS'; phase: 'loading' | 'splitting' | 'zipping'; percent: number; message: string }
  | {
      type: 'COMPLETED';
      files: SplitOutputFile[];
      zipBytes: Uint8Array;
      zipFilename: string;
      elapsedMs: number;
    }
  | { type: 'ERROR'; code: SplitErrorCode; message: string };

/** 核心模組丟出的錯誤，Worker 直接轉成 ERROR 回應。 */
export class SplitError extends Error {
  readonly code: SplitErrorCode;
  constructor(code: SplitErrorCode, message: string) {
    super(message);
    this.name = 'SplitError';
    this.code = code;
  }
}
