import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_ALPHA, splitSegmentIntoChars } from '../../core/decoder.ts';
import { clearDictionaryCache, loadDictionary } from '../../core/dict-loader.ts';
import { encodeToDaqian } from '../../core/encoder.ts';
import { rescueZhuyin, segmentsToText } from '../../core/pipeline.ts';
import type { OutputSegment, ZhuyinDictionary } from '../../core/types.ts';

export type EngineMode = 'decode' | 'encode';
export type DictStatus = 'loading' | 'ready' | 'error';

const DEBOUNCE_MS = 150;

export interface RescueEngineState {
  mode: EngineMode;
  setMode: (mode: EngineMode) => void;
  input: string;
  setInput: (value: string) => void;
  dictStatus: DictStatus;
  loadProgress: number;
  dictError: string | null;
  dictVersion: string | null;
  segments: OutputSegment[];
  outputText: string;
  encodedOutput: string;
  alpha: number;
  setAlpha: (value: number) => void;
  preserveEnglish: boolean;
  setPreserveEnglish: (value: boolean) => void;
  omitTone1Space: boolean;
  setOmitTone1Space: (value: boolean) => void;
  selectCandidate: (segmentId: string, candidateText: string) => void;
  splitSegment: (segmentId: string) => void;
  reloadDictionary: (clearCache?: boolean) => void;
}

export function useRescueEngine(initialInput = ''): RescueEngineState {
  const [mode, setMode] = useState<EngineMode>('decode');
  const [input, setInput] = useState<string>(initialInput);
  const [dict, setDict] = useState<ZhuyinDictionary | null>(null);
  const [dictStatus, setDictStatus] = useState<DictStatus>('loading');
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [dictError, setDictError] = useState<string | null>(null);

  const [alpha, setAlpha] = useState<number>(DEFAULT_ALPHA);
  const [preserveEnglish, setPreserveEnglish] = useState<boolean>(true);
  const [omitTone1Space, setOmitTone1Space] = useState<boolean>(false);

  const [segments, setSegments] = useState<OutputSegment[]>([]);
  const [encodedOutput, setEncodedOutput] = useState<string>('');
  const abortRef = useRef<AbortController | null>(null);

  const fetchDict = useCallback(async (clearCache = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setDictStatus('loading');
    setDictError(null);
    setLoadProgress(0.05);

    try {
      if (clearCache) {
        await clearDictionaryCache();
      }
      const loaded = await loadDictionary({
        baseUrl: `${import.meta.env.BASE_URL}dict`,
        onProgress: (p) => setLoadProgress(p),
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setDict(loaded);
        setDictStatus('ready');
        setLoadProgress(1);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setDictError(err instanceof Error ? err.message : '詞庫載入失敗');
      setDictStatus('error');
    }
  }, []);

  useEffect(() => {
    void fetchDict(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchDict]);

  // Debounced realtime pipeline execution (150ms)
  useEffect(() => {
    if (!dict) return;

    const run = () => {
      if (mode === 'decode') {
        const res = rescueZhuyin(input, dict, { alpha, preserveEnglish });
        setSegments(res.segments);
      } else {
        setEncodedOutput(encodeToDaqian(input, dict, { omitTone1Space }));
      }
    };

    const timer = window.setTimeout(run, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [dict, input, mode, alpha, preserveEnglish, omitTone1Space]);

  const selectCandidate = useCallback((segmentId: string, candidateText: string) => {
    setSegments((prev) =>
      prev.map((seg) =>
        seg.id === segmentId
          ? { ...seg, selectedText: candidateText, hasLowConfidence: false }
          : seg,
      ),
    );
  }, []);

  const splitSegment = useCallback(
    (segmentId: string) => {
      if (!dict) return;
      setSegments((prev) => {
        const next: OutputSegment[] = [];
        for (const seg of prev) {
          if (seg.id === segmentId && seg.zhuyinSeq.length > 1) {
            next.push(...splitSegmentIntoChars(seg, dict, alpha));
          } else {
            next.push(seg);
          }
        }
        return next;
      });
    },
    [dict, alpha],
  );

  const outputText = segmentsToText(segments);

  return {
    mode,
    setMode,
    input,
    setInput,
    dictStatus,
    loadProgress,
    dictError,
    dictVersion: dict?.version ?? null,
    segments,
    outputText,
    encodedOutput,
    alpha,
    setAlpha,
    preserveEnglish,
    setPreserveEnglish,
    omitTone1Space,
    setOmitTone1Space,
    selectCandidate,
    splitSegment,
    reloadDictionary: (clearCache = false) => {
      void fetchDict(clearCache);
    },
  };
}
