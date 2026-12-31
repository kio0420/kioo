/// <reference lib="webworker" />
import type { WorkerRequest } from '../types/pdf.ts';
import { runRequest } from './runRequest.ts';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  void runRequest(e.data, (res, transfer) => ctx.postMessage(res, { transfer: transfer ?? [] }));
};
