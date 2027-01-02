// 在 Chromium 裡操作 PromptForge 工作台：點詞、互斥替換與復原、權重、切模型保留負向、
// 重新整理後狀態還在、風格範本、批次抽卡、快速新增、複製、版面；全程不能有對外請求或頁面錯誤。
// 用法：node prompt-forge/scripts/browser-check.mjs prompt-forge/dist
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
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

// 1×1 的真 PNG，帶一段 A1111 格式的 parameters
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
const PNG_PARAMS = 'rim light, 1girl\nNegative prompt: lowres\nSteps: 30, CFG scale: 7';
const testPng = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk('IHDR', ihdr),
  pngChunk('tEXt', Buffer.from(`parameters\0${PNG_PARAMS}`, 'latin1')),
  pngChunk('IDAT', deflateSync(Buffer.from([0, 200, 80, 40]))),
  pngChunk('IEND', Buffer.alloc(0)),
]);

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
// 記下建立與釋放的 ObjectURL，確認刪圖時有釋放
await context.addInitScript(() => {
  const made = new Set();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (b) => {
    const u = create(b);
    made.add(u);
    return u;
  };
  URL.revokeObjectURL = (u) => {
    made.delete(u);
    revoke(u);
  };
  window.__liveUrls = () => made.size;
});
const idbCount = () =>
  page.evaluate(
    () =>
      new Promise((res, rej) => {
        const r = indexedDB.open('promptforge_media_db');
        r.onsuccess = () => {
          const q = r.result.transaction('reference_images').objectStore('reference_images').count();
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        };
        r.onerror = () => rej(r.error);
      }),
  );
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

  // 批次匯入：貼上 Excel 表格（Tab 分隔，含重複與缺英文）（驗收 4）
  await page.getByTestId('open-import').click();
  const modal = page.getByTestId('import-modal');
  await modal.getByRole('tab', { name: '貼上文字或表格' }).click();
  await page.getByTestId('import-paste').fill('分類\t中文\t英文\t互斥群組\n光影\t極光\taurora glow, green sky\t\n光影\t輪廓\tRim Light\t\n光影\t沒英文\t\t');
  expect((await page.getByTestId('count-valid').innerText()).includes('1'), '貼上表格應有 1 筆有效');
  expect((await page.getByTestId('count-duplicate').innerText()).includes('1'), '貼上表格應偵測到 1 筆重複');
  expect((await page.getByTestId('count-error').innerText()).includes('1'), '缺英文應標成錯誤');
  await page.getByTestId('confirm-import').click();
  expect((await page.getByTestId('pack-list').innerText()).includes('1 筆'), '匯入後詞庫包沒出現');

  // TXT 檔：區塊與 | 分欄，英文逗號不切開（驗收 3）
  await modal.getByRole('tab', { name: '上傳檔案' }).click();
  await page.getByTestId('import-file').setInputFiles({ name: 'mine.txt', mimeType: 'text/plain', buffer: Buffer.from('# 註解\n[光影與氛圍]\n柔和逆光 | soft backlit glow, rim haze\n') });
  await page.getByTestId('import-preview').waitFor();
  expect((await page.getByTestId('import-preview').innerText()).includes('soft backlit glow, rim haze'), 'TXT 英文逗號被切開了');
  expect((await page.getByTestId('import-preview').innerText()).includes('光影與氛圍'), 'TXT 區塊分類沒對到光影');

  // CSV 檔：BOM、中文表頭、引號內逗號（驗收 4）
  await page.getByTestId('import-file').setInputFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFF分類,中文,英文,互斥群組\n構圖,超遠景,"ultra wide shot, tiny figure",framing\n', 'utf8') });
  await page.waitForFunction(() => document.querySelector('[data-testid="import-preview"]')?.textContent?.includes('ultra wide shot, tiny figure'));
  await page.getByTestId('confirm-import').click();

  // 範本下載：CSV 開頭是 BOM
  await modal.getByRole('tab', { name: '上傳檔案' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-csv-template').click()]);
  const tpl = await readFile(await download.path(), 'utf8');
  expect(tpl.charCodeAt(0) === 0xfeff, 'CSV 範本開頭沒有 BOM');
  await modal.getByRole('button', { name: '關閉', exact: true }).click();
  await page.getByTestId('vocab-search').fill('ultra wide shot');
  expect((await page.getByTestId('vocab-grid').locator('button').count()) === 1, '匯入的 CSV 詞條沒出現在詞庫');
  await page.getByTestId('vocab-search').fill('');

  // 參考圖：上傳 PNG → 讀出參數、備註、綁定 Prompt；重新整理後都還在（驗收 5）
  const ref = page.getByTestId('ref-panel');
  await page.getByTestId('ref-file').setInputFiles({ name: 'result.png', mimeType: 'image/png', buffer: testPng });
  await page.getByTestId('ref-main').waitFor();
  expect(await page.getByTestId('ref-main').evaluate((img) => img.complete && img.naturalWidth === 1), '參考圖沒有顯示');
  expect((await page.getByTestId('ref-png-meta').innerText()).includes('檢視 PNG 原始參數'), '沒讀到 PNG 參數');
  await page.getByTestId('ref-note').fill('成圖 v2');
  await page.getByTestId('ref-note').press('Enter');
  const boundPrompt = await positive();
  const boundModel = await page.getByTestId('model-select').inputValue();
  await page.getByTestId('ref-bind').click();
  await page.getByTestId('ref-restore').waitFor();
  await page.reload();
  await page.getByTestId('ref-main').waitFor();
  expect((await page.getByTestId('ref-note').inputValue()) === '成圖 v2', '重新整理後備註不見了');
  await page.getByTestId('model-select').selectOption('midjourney');
  await page.getByTestId('ref-restore').click();
  expect((await page.getByTestId('model-select').inputValue()) === boundModel, '還原後模型不對');
  expect((await positive()) === boundPrompt, `還原後 Prompt 不對：${await positive()}`);

  // Ctrl+V 貼上截圖
  await page.evaluate((bytes) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'shot.png', { type: 'image/png' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, [...testPng]);
  await page.waitForFunction(() => document.querySelector('[data-testid="ref-stats"]')?.textContent?.startsWith('2 張'));
  expect((await idbCount()) === 2, 'IndexedDB 應該有 2 張圖');
  await ref.getByRole('button', { name: '切換成格狀情緒板' }).click();
  expect((await page.getByTestId('ref-grid').locator('img').count()) === 2, '格狀模式應該有 2 張');
  await ref.getByRole('button', { name: '切換成主圖檢視' }).click();
  await shot('reference');

  // 刪除：IndexedDB 少一張，預覽網址有釋放
  const liveBefore = await page.evaluate(() => window.__liveUrls());
  await page.getByTestId('ref-delete').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ref-stats"]')?.textContent?.startsWith('1 張'));
  expect((await idbCount()) === 1, '刪除後 IndexedDB 應該剩 1 張');
  expect((await page.evaluate(() => window.__liveUrls())) < liveBefore, '刪除圖片後 ObjectURL 沒有釋放');

  // 清空全部（二次確認）
  page.once('dialog', (d) => d.accept());
  await ref.getByRole('button', { name: '清空全部圖片' }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="ref-stats"]')?.textContent?.startsWith('0 張'));
  expect((await idbCount()) === 0, '清空後 IndexedDB 應該是空的');

  // 版面：寬螢幕三欄並排，手機不橫向捲動
  const left = await page.locator('#vocab-title').boundingBox();
  const mid = await page.locator('#active-title').boundingBox();
  const right = await page.locator('#ref-title').boundingBox();
  expect(left && mid && right && mid.x > left.x + 200 && right.x > mid.x + 200, '寬螢幕時應該三欄並排');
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
  // 窄螢幕參考圖改成右側抽屜
  await page.getByTestId('toggle-reference').click();
  await page.getByTestId('ref-drawer').waitFor();
  const drawerOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(drawerOverflow <= 1, `打開參考圖抽屜後會橫向捲動 ${drawerOverflow}px`);
  await shot('phone-drawer');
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
