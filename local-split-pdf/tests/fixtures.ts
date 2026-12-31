import { PDFDocument, StandardFonts } from 'pdf-lib';

/** 固定種子的亂數，讓測試檔每次一樣 */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/**
 * 產生測試 PDF：第 i 頁塞約 kbPerPage[i] KB 的亂數文字（壓縮不掉），
 * 頁寬設為 300 + i，重新載入後可用頁寬確認頁序。
 */
export async function makePdf(kbPerPage: number[], seed = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Courier);
  const rand = rng(seed);
  const hex = '0123456789abcdef';
  for (const [i, kb] of kbPerPage.entries()) {
    const page = doc.addPage([300 + i, 400]);
    // 亂數十六進位每字約 0.5 byte 熵，壓縮後約 kb KB
    const chars = Math.round(kb * 1024 * 2);
    const lines: string[] = [];
    for (let c = 0; c < chars; c += 80) {
      let line = '';
      for (let k = 0; k < Math.min(80, chars - c); k++) line += hex[Math.floor(rand() * 16)];
      lines.push(line);
    }
    page.drawText(lines.join('\n') || ' ', { x: 5, y: 390, size: 2, lineHeight: 2, font });
  }
  return doc.save();
}

export async function pageWidths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}
