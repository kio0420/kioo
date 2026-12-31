import { describe, expect, it } from 'vitest';
import { CancelledError, SplitterClient, type WorkerLike } from '../src/hooks/splitterClient.ts';
import type { WorkerRequest, WorkerResponse } from '../src/types/pdf.ts';

/** 假 Worker：記下收到的訊息，由測試決定何時回覆 */
class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  sent: { msg: WorkerRequest; transfer: Transferable[] }[] = [];
  terminated = false;
  postMessage(msg: WorkerRequest, transfer: Transferable[]) {
    this.sent.push({ msg, transfer });
  }
  terminate() {
    this.terminated = true;
  }
  reply(res: WorkerResponse) {
    this.onmessage?.({ data: res } as MessageEvent<WorkerResponse>);
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const client = new SplitterClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  return { client, workers };
}

const blob = () => new Blob([new Uint8Array([1, 2, 3])]);
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('SplitterClient', () => {
  it('每次從 File 重讀 ArrayBuffer，並以 Transferable 移交', async () => {
    const { client, workers } = setup();
    const p = client.loadInfo(blob(), 'a.pdf');
    await tick();
    const { msg, transfer } = workers[0].sent[0];
    expect(msg.type).toBe('LOAD_INFO');
    expect(transfer).toEqual([msg.fileBuffer]);
    workers[0].reply({ type: 'INFO_LOADED', totalPages: 5, fileSize: 3 });
    await expect(p).resolves.toMatchObject({ totalPages: 5 });
  });

  it('轉發進度，完成後回傳結果，Worker 留著下次用', async () => {
    const { client, workers } = setup();
    const seen: number[] = [];
    const p = client.split(blob(), 'a.pdf', { mode: 'equal', parts: 2 }, (pr) => seen.push(pr.percent));
    await tick();
    workers[0].reply({ type: 'PROGRESS', phase: 'splitting', percent: 50, message: '' });
    workers[0].reply({ type: 'COMPLETED', files: [], zipBytes: new Uint8Array(), zipFilename: 'a.zip', elapsedMs: 1 });
    await expect(p).resolves.toMatchObject({ zipFilename: 'a.zip' });
    expect(seen).toEqual([50]);
    client.loadInfo(blob(), 'a.pdf');
    await tick();
    expect(workers).toHaveLength(1);
  });

  it('ERROR 回應轉成帶代碼的錯誤', async () => {
    const { client, workers } = setup();
    const p = client.loadInfo(blob(), 'a.pdf');
    await tick();
    workers[0].reply({ type: 'ERROR', code: 'ENCRYPTED_PDF', message: '有密碼' });
    await expect(p).rejects.toMatchObject({ code: 'ENCRYPTED_PDF', message: '有密碼' });
  });

  it('取消會 terminate Worker、拒絕目前工作，下次重建新的 Worker', async () => {
    const { client, workers } = setup();
    const p = client.split(blob(), 'a.pdf', { mode: 'equal', parts: 2 });
    await tick();
    client.cancel();
    await expect(p).rejects.toBeInstanceOf(CancelledError);
    expect(workers[0].terminated).toBe(true);
    // 被 terminate 的舊 Worker 晚到的訊息不影響任何事
    workers[0].reply({ type: 'COMPLETED', files: [], zipBytes: new Uint8Array(), zipFilename: 'old', elapsedMs: 1 });

    const p2 = client.loadInfo(blob(), 'b.pdf');
    await tick();
    expect(workers).toHaveLength(2);
    workers[1].reply({ type: 'INFO_LOADED', totalPages: 1, fileSize: 3 });
    await expect(p2).resolves.toMatchObject({ totalPages: 1 });
  });

  it('還在讀檔時取消，工作被拒絕、不會送進 Worker', async () => {
    const { client, workers } = setup();
    const p = client.split(blob(), 'a.pdf', { mode: 'equal', parts: 2 });
    client.cancel();
    await expect(p).rejects.toBeInstanceOf(CancelledError);
    expect(workers).toHaveLength(0);
  });

  it('還在跑時開新工作，舊的被取消', async () => {
    const { client, workers } = setup();
    const p1 = client.split(blob(), 'a.pdf', { mode: 'equal', parts: 2 });
    await tick();
    const p2 = client.split(blob(), 'a.pdf', { mode: 'equal', parts: 3 });
    await expect(p1).rejects.toBeInstanceOf(CancelledError);
    await tick();
    expect(workers[0].terminated).toBe(true);
    workers[1].reply({ type: 'COMPLETED', files: [], zipBytes: new Uint8Array(), zipFilename: 'new', elapsedMs: 1 });
    await expect(p2).resolves.toMatchObject({ zipFilename: 'new' });
  });

  it('Worker 本身出錯回 UNKNOWN', async () => {
    const { client, workers } = setup();
    const p = client.loadInfo(blob(), 'a.pdf');
    await tick();
    workers[0].onerror?.({ message: '爆了' } as ErrorEvent);
    await expect(p).rejects.toMatchObject({ code: 'UNKNOWN', message: '爆了' });
  });
});
