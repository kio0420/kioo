// 在 Chromium 裡檢查 LocalSplit PDF：
// 1. browser-check 頁：Worker 真的能切 PDF、取消有效、CSP 不擋
// 2. 正式介面：用 220 頁、約 40 MB 的 PDF 等分 2、3 份與按 5、10 MB 切割，下載 ZIP 逐頁核對；
//    加密檔、單頁檔、非 PDF 的提示；全程沒有對外請求、主執行緒不卡
// 用法：node local-split-pdf/scripts/browser-check.mjs local-split-pdf/dist-check
import { createServer } from 'node:http';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { PDFDocument, PDFName } from 'pdf-lib';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve(process.argv[2] ?? 'dist-check');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const path = resolve(dist, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path !== dist && !path.startsWith(dist + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;


// ---- 測試用 PDF ----
const MB = 1024 * 1024;
let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/** 每頁掛一段不能壓縮的亂數資料，頁寬 300 + i 用來核對頁序 */
async function makePdf(bytesPerPage) {
  const doc = await PDFDocument.create();
  for (const [i, n] of bytesPerPage.entries()) {
    const page = doc.addPage([300 + i, 400]);
    page.drawText(`p${i + 1}`, { x: 20, y: 200 });
    const data = new Uint8Array(n);
    for (let k = 0; k < n; k += 4) {
      const v = (rand() * 2 ** 32) >>> 0;
      data[k] = v; data[k + 1] = v >> 8; data[k + 2] = v >> 16; data[k + 3] = v >> 24;
    }
    page.node.setXObject(PDFName.of('Junk'), doc.context.register(doc.context.stream(data)));
  }
  return doc.save();
}

const BIG_PAGES = 220;
const bigSizes = Array.from({ length: BIG_PAGES }, (_, i) =>
  i === 99 ? 6 * MB : i % 25 === 12 ? 1.5 * MB : Math.round((30 + rand() * 170) * 1024),
);

const browser = await chromium.launch();
const failures = [];
const expect = (ok, msg) => ok || failures.push(msg);

/** 開新分頁：擋下並記錄所有對外請求、記錄主控台錯誤 */
async function openPage(path) {
  const page = await browser.newPage({ acceptDownloads: true });
  const external = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(base) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
    external.push(url);
    return route.abort();
  });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}${path}`);
  return { page, external, errors };
}

async function checkUi() {
  const dir = await mkdtemp(join(tmpdir(), 'lsp-'));
  const big = join(dir, '大型報告.pdf');
  await writeFile(big, await makePdf(bigSizes));
  console.log('big PDF', ((await stat(big)).size / MB).toFixed(1), 'MB');
  const single = join(dir, 'one.pdf');
  await writeFile(single, await makePdf([1000]));
  const enc = await PDFDocument.create();
  enc.addPage();
  enc.context.trailerInfo.Encrypt = enc.context.obj({ Filter: 'Standard', V: 1, R: 2 });
  const encrypted = join(dir, 'locked.pdf');
  await writeFile(encrypted, await enc.save({ useObjectStreams: false }));
  const text = join(dir, 'notes.txt');
  await writeFile(text, 'not a pdf');

  const { page, external, errors } = await openPage('/index.html');
  const input = page.getByTestId('file-input');
  const startButton = page.getByRole('button', { name: '開始切割' });

  // 非 PDF、加密、單頁
  await input.setInputFiles(text);
  expect(await page.getByText('「notes.txt」不是 PDF 檔').isVisible(), '選非 PDF 沒有提示');
  await input.setInputFiles(encrypted);
  await page.getByTestId('error').waitFor();
  expect((await page.getByTestId('error').textContent()).includes('密碼'), '加密 PDF 沒有提示要解除密碼');
  await input.setInputFiles(single);
  await page.getByTestId('single-page').waitFor();
  expect(await startButton.isDisabled(), '單頁 PDF 的執行按鈕沒有停用');

  // 大檔
  await input.setInputFiles(big);
  await page.getByTestId('total-pages').filter({ hasText: `${BIG_PAGES} 頁` }).waitFor();
  expect(
    (await page.getByTestId('plan-preview').locator('li').first().textContent()).includes('Part 01：第 1–74 頁（74 頁）'),
    '等分 3 份的預覽不對',
  );

  const cases = [
    { name: '等分 3 份', mode: '平均等分', field: '份數', value: '3', parts: 3 },
    { name: '等分 2 份', mode: '平均等分', field: '份數', value: '2', parts: 2 },
    { name: '按 5 MB', mode: '按容量上限', field: '每份上限', value: '5', limit: 5 * MB, oversized: true },
    { name: '按 10 MB', mode: '按容量上限', field: '每份上限', value: '10', limit: 10 * MB },
  ];
  for (const c of cases) {
    await page.getByRole('radio', { name: c.mode }).click();
    await page.getByLabel(c.field).fill(c.value);
    // 主執行緒卡頓：量切割期間兩個畫面之間最長的間隔
    await page.evaluate(() => {
      const w = window;
      w.__gap = 0;
      w.__stop = false;
      let last = performance.now();
      const tick = (t) => {
        w.__gap = Math.max(w.__gap, t - last);
        last = t;
        if (!w.__stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await startButton.click();
    await page.getByTestId('download-zip').waitFor({ state: 'detached' }); // 上一輪的結果已清掉
    await page.getByTestId('download-zip').waitFor({ timeout: 180_000 });
    const gap = await page.evaluate(() => ((window.__stop = true), window.__gap));

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-zip').click()]);
    const zip = await JSZip.loadAsync(await readFile(await download.path()));
    const names = Object.keys(zip.files).sort();
    const widths = [];
    let tooBig = 0;
    for (const n of names) {
      const bytes = await zip.file(n).async('uint8array');
      const doc = await PDFDocument.load(bytes);
      widths.push(...doc.getPages().map((p) => Math.round(p.getWidth())));
      if (c.limit && bytes.byteLength > c.limit && doc.getPageCount() !== 1) tooBig++;
    }
    const listed = await page.getByTestId('result-list').locator('li').count();
    const badges = await page.getByTestId('oversized').count();
    console.log(`${c.name}: ${names.length} 份, zip ${download.suggestedFilename()}, 最長卡頓 ${Math.round(gap)} ms, 超標單頁 ${badges}`);

    expect(widths.join() === Array.from({ length: BIG_PAGES }, (_, i) => 300 + i).join(), `${c.name}：頁數或頁序不對`);
    expect(listed === names.length, `${c.name}：清單 ${listed} 份，ZIP 裡 ${names.length} 份`);
    expect(download.suggestedFilename() === `大型報告_split_${names.length}parts.zip`, `${c.name}：ZIP 檔名不對`);
    if (c.parts) expect(names.length === c.parts, `${c.name}：份數不是 ${c.parts}`);
    if (c.limit) expect(tooBig === 0, `${c.name}：有 ${tooBig} 份超過上限`);
    expect(c.oversized ? badges === 1 : badges === 0, `${c.name}：單頁超標標示 ${badges} 個`);
    expect(gap < 1000, `${c.name}：主執行緒卡了 ${Math.round(gap)} ms`);
  }

  // 給人看版面：桌機與手機寬度各一張（CI 上傳成 smoke-screenshots）
  if (process.env.SMOKE_SHOTS) {
    await page.screenshot({ path: join(process.env.SMOKE_SHOTS, 'local-split-pdf-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(process.env.SMOKE_SHOTS, 'local-split-pdf-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  // 單檔下載
  const first = page.getByTestId('result-list').getByRole('link').first();
  const [one] = await Promise.all([page.waitForEvent('download'), first.click()]);
  expect(/^大型報告_part01_p1-\d+\.pdf$/.test(one.suggestedFilename()), `單檔下載檔名不對：${one.suggestedFilename()}`);

  // 取消：切到一半按取消，回到可以再切的狀態
  await page.getByRole('radio', { name: '按容量上限' }).click();
  await page.getByLabel('每份上限').fill('1');
  await startButton.click();
  await page.getByRole('button', { name: '取消' }).click();
  await page.getByRole('progressbar').waitFor({ state: 'detached' });
  expect(await startButton.isEnabled(), '取消後不能再切割');

  expect(external.length === 0, `介面有對外請求：${external.join(', ')}`);
  expect(errors.length === 0, `介面主控台錯誤：${errors.join(' | ')}`);
  await page.close();
}

try {
  const { page, external, errors } = await openPage('/browser-check/index.html');
  await page.waitForFunction(() => document.getElementById('root')?.dataset.result, null, { timeout: 60_000 });
  const r = JSON.parse(await page.$eval('#root', (el) => el.dataset.result));
  console.log(JSON.stringify(r, null, 2));
  let downloaded = null;
  if (!r.error) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#zip')]);
    downloaded = { name: download.suggestedFilename(), size: (await stat(await download.path())).size };
    console.log('download', downloaded);
  }

  expect(!r.error, `頁面出錯：${r.error}`);
  expect(r.totalPages === 30, '總頁數不是 30');
  expect(
    JSON.stringify(r.names) ===
      JSON.stringify(['測試_part01_p1-10.pdf', '測試_part02_p11-20.pdf', '測試_part03_p21-30.pdf']),
    '檔名不對',
  );
  expect(r.zipFilename === '測試_split_3parts.zip', 'ZIP 檔名不對');
  expect(['loading', 'splitting', 'zipping'].every((p) => r.phases?.includes(p)), '進度階段不完整');
  expect(r.widthsOk, '頁序不一致');
  expect(
    downloaded?.name === r.zipFilename && downloaded.size === r.zipByteLength && r.zipByteLength > 0,
    '點下載連結拿不到完整的 ZIP',
  );
  expect(r.cancelled, '取消沒有拒絕工作');
  expect(r.afterCancelPages === 30, '取消後無法再次使用');
  expect(external.length === 0, `有對外請求：${external.join(', ')}`);
  expect(errors.length === 0, `主控台錯誤：${errors.join(' | ')}`);
  await page.close();

  await checkUi();
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error('LocalSplit PDF 瀏覽器檢查失敗：\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('LocalSplit PDF 瀏覽器檢查通過');
