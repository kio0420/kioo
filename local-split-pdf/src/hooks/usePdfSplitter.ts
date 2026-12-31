import { useCallback, useEffect, useRef, useState } from 'react';
import { SplitError, type SplitConfig, type SplitErrorCode, type SplitOutputFile } from '../types/pdf.ts';
import { CancelledError, SplitterClient, createSplitWorker, type Progress, type WorkerLike } from './splitterClient.ts';
import { UrlBag } from './urlBag.ts';

export type SplitterStatus = 'idle' | 'loading-info' | 'ready' | 'running' | 'done' | 'error';

export interface FileInfo {
  file: File;
  totalPages: number;
  fileSize: number;
}

export interface SplitDownload extends Omit<SplitOutputFile, 'bytes'> {
  url: string;
}

export interface SplitDownloads {
  files: SplitDownload[];
  zipUrl: string;
  zipFilename: string;
  zipByteLength: number;
  elapsedMs: number;
}

/** 封裝 Worker、取消與 Blob URL 釋放，給介面用。 */
export function usePdfSplitter(createWorker: () => WorkerLike = createSplitWorker) {
  const clientRef = useRef<SplitterClient | null>(null);
  const urlsRef = useRef(new UrlBag());
  const [status, setStatus] = useState<SplitterStatus>('idle');
  const [info, setInfo] = useState<FileInfo | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<SplitDownloads | null>(null);
  const [error, setError] = useState<{ code: SplitErrorCode; message: string } | null>(null);

  useEffect(() => {
    const client = new SplitterClient(createWorker);
    const urls = urlsRef.current;
    clientRef.current = client;
    return () => {
      client.dispose();
      urls.revokeAll();
    };
    // 只在掛載時建立一次
  }, []);

  const clearResult = () => {
    urlsRef.current.revokeAll();
    setResult(null);
    setProgress(null);
    setError(null);
  };

  const fail = (err: unknown, fallback: SplitterStatus) => {
    if (err instanceof CancelledError) return setStatus(fallback);
    setError(
      err instanceof SplitError
        ? { code: err.code, message: err.message }
        : { code: 'UNKNOWN', message: err instanceof Error ? err.message : String(err) },
    );
    setStatus('error');
  };

  const loadFile = useCallback(async (file: File) => {
    clearResult();
    setInfo(null);
    setStatus('loading-info');
    try {
      const res = await clientRef.current!.loadInfo(file, file.name);
      setInfo({ file, totalPages: res.totalPages, fileSize: res.fileSize });
      setStatus('ready');
    } catch (err) {
      fail(err, 'idle');
    }
  }, []);

  const split = useCallback(
    async (config: SplitConfig) => {
      if (!info) return;
      clearResult();
      setStatus('running');
      try {
        const res = await clientRef.current!.split(info.file, info.file.name, config, setProgress);
        const urls = urlsRef.current;
        setResult({
          files: res.files.map(({ bytes, ...rest }) => ({ ...rest, url: urls.create(bytes, 'application/pdf') })),
          zipUrl: urls.create(res.zipBytes, 'application/zip'),
          zipFilename: res.zipFilename,
          zipByteLength: res.zipBytes.byteLength,
          elapsedMs: res.elapsedMs,
        });
        setStatus('done');
      } catch (err) {
        fail(err, 'ready');
      }
    },
    [info],
  );

  const cancel = useCallback(() => clientRef.current?.cancel(), []);

  return { status, info, progress, result, error, loadFile, split, cancel };
}
