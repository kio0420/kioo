// 在 Chromium 裡操作 PromptForge 工作台：點詞、互斥替換與復原、權重、切模型保留負向、
// 重新整理後狀態還在、風格範本、批次抽卡、快速新增、複製、版面；全程不能有對外請求或頁面錯誤。
// 用法：node prompt-forge/scripts/browser-check.mjs prompt-forge/dist
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve(process.argv[2] ?? 'dist');
const shots = process.env.SMOKE_SHOTS;
const failures = [];
const expect = (ok, msg) => ok || failures.push(msg);

const html = await readFile(join(dist, 'index.html'), 'utf8');
expect(!/(src|href)="\/(?!\/)/.test(html), 'dist/index.html 有絕對路徑 /…');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const path = resolve(dist, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path !== dist && !path.startsWith(dist + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(path.endsWith(sep) || path === dist ? join(path, 'index.html') : path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const page = await context.newPage();
const outside = [];
const errors = [];
await context.route('**/*', (route) => {
  const url = route.request().url();
  if (url.startsWith(base)) return route.continue();
  outside.push(url);
  return route.abort();
});
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const positive = () => page.getByTestId('positive').inputValue();
const item = (id) => page.locator(`[data-item-id="${id}"]`);
const shot = async (name) => shots && (await mkdir(shots, { recursive: true }), await page.screenshot({ path: join(shots, `prompt-forge-${name}.png`), fullPage: true }));

try {
  await page.goto(base);
  await page.getByTestId('vocab-grid').waitFor();
  expect((await positive()) === '', '一開始正向 Prompt 應該是空的');

  // 點詞 → 即時輸出
  await item('fr_closeup').click();
  await item('su_young_woman').click();
  let text = await positive();
  expect(text.includes('close-up') && text.includes('1girl'), `點詞後沒有輸出：${text}`);

  // 衝突提示點：特寫已選，全身應該有琥珀提示
  expect((await item('fr_full_body').locator('[role="img"]').count()) === 1, '全身應該顯示會替換的提示點');

  // 互斥替換 + 復原（驗收 1）
  await item('fr_full_body').click();
  await page.getByTestId('toast').waitFor();
  expect((await page.getByTestId('toast').innerText()).includes('替換'), 'Toast 應該說替換了什麼');
  text = await positive();
  expect(text.includes('full body shot') && !text.includes('close-up'), `沒有替換：${text}`);
  await shot('replace-toast');
  await page.getByTestId('undo').click();
  text = await positive();
  expect(text.includes('close-up') && !text.includes('full body'), `復原後不對：${text}`);

  // 權重 1.0 → 1.3（驗收 2）
  const girl = page.locator('[data-token-item="su_young_woman"]');
  for (let i = 0; i < 3; i++) await girl.getByRole('button', { name: '權重加 0.1' }).click();
  expect((await girl.getByTestId('weight').innerText()) === '1.3', '權重應該是 1.3');
  expect((await positive()).includes('(1girl, young woman:1.3)'), `權重語法不對：${await positive()}`);

  // 切到 FLUX：自然語句、負向不輸出但勾選保留；切回 SDXL 還原（驗收 2）
  const sdxlNegative = await page.getByTestId('negative').inputValue();
  expect(sdxlNegative.includes('lowres'), 'SDXL 預設應該有負向詞');
  await page.getByTestId('model-select').selectOption('flux_natural');
  text = await positive();
  expect(/^A .+\.$/.test(text), `FLUX 應該是自然語句：${text}`);
  expect(await page.getByTestId('negative-unsupported').isVisible(), 'FLUX 應該提示不支援負向');
  expect(await page.locator('[data-neg-id="base_quality"]').isChecked(), 'FLUX 下負向勾選應該保留');
  await shot('flux');
  await page.getByTestId('model-select').selectOption('sdxl');
  expect((await page.getByTestId('negative').inputValue()) === sdxlNegative, '切回 SDXL 負向沒有完整還原');

  // 重新整理後狀態還在（localStorage）
  const before = await positive();
  await page.reload();
  await page.getByTestId('vocab-grid').waitFor();
  expect((await positive()) === before, `重新整理後 Prompt 不同：${await positive()}`);

  // 複製
  await page.getByTestId('copy-positive').click();
  expect((await page.evaluate(() => navigator.clipboard.readText())) === before, '複製的內容不對');

  // 風格範本 + 復原
  await page.getByTestId('preset-select').selectOption('cyberpunk_rain_street');
  expect((await page.getByTestId('model-select').inputValue()) === 'flux_natural', '範本應該換成建議模型');
  expect((await positive()).includes('neon'), '範本沒有套用');
  await page.getByTestId('undo').click();
  expect((await positive()) === before, '範本復原後不對');

  // 鎖定 + 批次抽卡
  await girl.getByRole('button', { name: /鎖定/ }).click();
  await page.getByTestId('open-variants').click();
  await page.getByTestId('variant-modal').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="variant"]').length > 0);
  expect((await page.getByTestId('variant').count()) === 3, '應該產生 3 組變體');
  await page.getByRole('dialog').locator('select').selectOption('5');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="variant"]').length === 5);
  await shot('variants');
  await page.getByTestId('variant').first().getByRole('button', { name: '套用這組' }).click();
  expect((await page.getByTestId('variant-modal').count()) === 0, '套用後視窗應該關閉');
  expect((await page.locator('[data-token-item="su_young_woman"]').count()) === 1, '鎖定的詞條抽卡後應該還在');

  // 快速新增詞條
  await page.getByRole('button', { name: '快速新增詞條' }).click();
  await page.getByTestId('quick-add').getByLabel('英文詞條').fill('prompt forge test glow');
  await page.getByTestId('quick-add').getByRole('button', { name: '加入詞庫' }).click();
  await page.getByTestId('vocab-search').fill('prompt forge test glow');
  const found = page.getByTestId('vocab-grid').locator('button');
  expect((await found.count()) === 1 && (await found.first().innerText()).includes('自訂'), '快速新增的詞沒出現在詞庫');
  await page.getByTestId('vocab-search').fill('');

  // 版面：寬螢幕兩欄並排，手機不橫向捲動
  const left = await page.locator('#vocab-title').boundingBox();
  const mid = await page.locator('#active-title').boundingBox();
  expect(left && mid && mid.x > left.x + 200, '寬螢幕時詞庫和已選詞應該並排');
  await shot('desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) {
    // 列出超出畫面的元素，方便找原因
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('body *')]
        .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`),
    );
    failures.push(`手機寬度會橫向捲動 ${overflow}px：${wide.join(' | ')}`);
  }
  await shot('phone');
} catch (e) {
  failures.push(`操作中斷：${e.message}`);
}

expect(outside.length === 0, `有對外請求：${outside.join(', ')}`);
expect(errors.length === 0, `頁面錯誤：${errors.join(' | ')}`);
await browser.close();
server.close();

if (failures.length) {
  console.error('PromptForge 瀏覽器檢查失敗：\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('PromptForge 瀏覽器檢查通過');
