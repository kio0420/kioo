import { SplitError, type SplitConfig, type WorkerRequest, type WorkerResponse } from '../types/pdf.ts';

/** 測試時可換成假的 Worker */
export interface WorkerLike {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(msg: WorkerRequest, transfer: Transferable[]): void;
  terminate(): void;
}

export type InfoResult = Extract<WorkerResponse, { type: 'INFO_LOADED' }>;
export type SplitResult = Extract<WorkerResponse, { type: 'COMPLETED' }>;
export type Progress = Extract<WorkerResponse, { type: 'PROGRESS' }>;

/** 實際的 Worker（Vite 會把它打包成獨立檔案） */
export const createSplitWorker = () =>
  new Worker(new URL('../worker/split.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

export class CancelledError extends Error {
  constructor() {
    super('已取消');
    this.name = 'CancelledError';
  }
}

interface Job {
  resolve: (res: WorkerResponse) => void;
  reject: (err: Error) => void;
  onProgress?: (p: Progress) => void;
}

/**
 * 管理 Worker 生命週期：一次一個工作；取消就 terminate 並在下次用到時重建。
 * 每次都從 File 重新讀 ArrayBuffer 並以 Transferable 移交，主執行緒不留第二份。
 */
export class SplitterClient {
  private worker: WorkerLike | null = null;
  private job: Job | null = null;
  /** 每次取消加一；讀檔途中被取消的工作就不送出 */
  private epoch = 0;

  constructor(private readonly createWorker: () => WorkerLike) {}

  async loadInfo(file: Blob, fileName: string): Promise<InfoResult> {
    const fileBuffer = await this.read(file);
    return (await this.run({ type: 'LOAD_INFO', fileBuffer, fileName })) as InfoResult;
  }

  async split(file: Blob, fileName: string, config: SplitConfig, onProgress?: (p: Progress) => void): Promise<SplitResult> {
    const fileBuffer = await this.read(file);
    return (await this.run({ type: 'EXECUTE_SPLIT', fileBuffer, fileName, config }, onProgress)) as SplitResult;
  }

  /** 中止目前的工作（若有），Worker 直接 terminate。 */
  cancel(): void {
    this.epoch++;
    this.worker?.terminate();
    this.worker = null;
    const job = this.job;
    this.job = null;
    job?.reject(new CancelledError());
  }

  dispose(): void {
    this.cancel();
  }

  private async read(file: Blob): Promise<ArrayBuffer> {
    const epoch = this.epoch;
    const buffer = await file.arrayBuffer();
    if (epoch !== this.epoch) throw new CancelledError();
    return buffer;
  }

  private run(req: WorkerRequest, onProgress?: (p: Progress) => void): Promise<WorkerResponse> {
    if (this.job) this.cancel(); // 新工作取代還在跑的舊工作
    const worker = (this.worker ??= this.createWorker());
    return new Promise((resolve, reject) => {
      const job: Job = { resolve, reject, onProgress };
      this.job = job;
      worker.onmessage = (e) => {
        if (this.job !== job) return; // 已取消的舊工作
        const res = e.data;
        if (res.type === 'PROGRESS') return job.onProgress?.(res);
        this.job = null;
        if (res.type === 'ERROR') reject(new SplitError(res.code, res.message));
        else resolve(res);
      };
      worker.onerror = (e) => {
        if (this.job !== job) return;
        this.job = null;
        reject(new SplitError('UNKNOWN', e.message || '背景處理發生錯誤'));
      };
      worker.postMessage(req, [req.fileBuffer]);
    });
  }
}
