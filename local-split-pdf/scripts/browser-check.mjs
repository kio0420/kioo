// 在 Chromium 裡跑 browser-check 頁：Worker 真的能切 PDF、CSP 不擋、全程沒有對外請求。
// 用法：node local-split-pdf/scripts/browser-check.mjs local-split-pdf/dist-check
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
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

const browser = await chromium.launch();
const failures = [];
try {
  const page = await browser.newPage();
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
  await page.goto(`${base}/browser-check/index.html`);
  await page.waitForFunction(() => document.getElementById('root')?.dataset.result, null, { timeout: 60_000 });
  const r = JSON.parse(await page.$eval('#root', (el) => el.dataset.result));
  console.log(JSON.stringify(r, null, 2));
  let downloaded = null;
  if (!r.error) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#zip')]);
    downloaded = { name: download.suggestedFilename(), size: (await stat(await download.path())).size };
    console.log('download', downloaded);
  }

  const expect = (ok, msg) => ok || failures.push(msg);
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
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error('LocalSplit PDF 瀏覽器檢查失敗：\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('LocalSplit PDF 瀏覽器檢查通過');
