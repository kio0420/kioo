// CI 用的瀏覽器檢查：真的開 Worker 切一份 PDF，把結果寫進 #out
import { PDFDocument } from 'pdf-lib';
import { CancelledError, SplitterClient, createSplitWorker } from '../src/hooks/splitterClient.ts';
import { UrlBag } from '../src/hooks/urlBag.ts';

async function makePdf(pages: number): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300 + i, 400]).drawText(`page ${i + 1}`, { x: 20, y: 200 });
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

async function main() {
  const file = await makePdf(30);
  const client = new SplitterClient(createSplitWorker);
  const info = await client.loadInfo(file, '測試.pdf');
  const phases = new Set<string>();
  const res = await client.split(file, '測試.pdf', { mode: 'equal', parts: 3 }, (p) => phases.add(p.phase));

  // 切出來的每份頁序：以頁寬辨認
  const widths: number[] = [];
  for (const f of res.files) {
    const doc = await PDFDocument.load(f.bytes);
    widths.push(...doc.getPages().map((p) => Math.round(p.getWidth())));
  }

  // Blob URL 可以下載到同樣的位元組
  const urls = new UrlBag();
  const zipUrl = urls.create(res.zipBytes, 'application/zip');
  const fetched = new Uint8Array(await (await fetch(zipUrl)).arrayBuffer());
  urls.revokeAll();

  // 取消：工作被拒絕，之後還能再跑
  const pending = client.split(file, '測試.pdf', { mode: 'size', maxSizeMB: 0.5 });
  await new Promise((r) => setTimeout(r, 0));
  client.cancel();
  const cancelled = await pending.then(() => false, (e) => e instanceof CancelledError);
  const after = await client.loadInfo(file, '測試.pdf');

  return {
    totalPages: info.totalPages,
    names: res.files.map((f) => f.filename),
    zipFilename: res.zipFilename,
    phases: [...phases],
    widthsOk: widths.join() === Array.from({ length: 30 }, (_, i) => 300 + i).join(),
    zipFetchedOk: fetched.byteLength === res.zipBytes.byteLength && fetched.byteLength > 0,
    cancelled,
    afterCancelPages: after.totalPages,
  };
}

const out = document.getElementById('root')!;
main().then(
  (r) => (out.dataset.result = JSON.stringify(r)),
  (e) => (out.dataset.result = JSON.stringify({ error: String(e?.message ?? e) })),
);
