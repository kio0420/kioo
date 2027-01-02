// 在 Chromium 裡玩路線政治模擬器：教學照提示按到完成、劇本 A 與劇本 B 玩到結算、切分頁、重新整理後存檔還在、
// 手機寬度的版面；全程不能有對外請求或頁面錯誤。截圖存到 SMOKE_SHOTS。
// 用法：node route-politics-sim/web/scripts/browser-check.mjs route-politics-sim/web/dist
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve(process.argv[2] ?? 'dist');
const shots = process.env.SMOKE_SHOTS;
const failures = [];
const expect = (ok, msg) => ok || failures.push(msg);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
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
if (shots) await mkdir(shots, { recursive: true });
const shot = async (name) => shots && page.screenshot({ path: join(shots, `route-politics-sim-${name}.png`), fullPage: true });

await page.goto(base);
await page.getByRole('region', { name: '時間列' }).waitFor();
expect(await page.locator('svg.map path.town').count() >= 129, '地圖鄉鎮少於 129 個');
await shot('tutorial-start');

// 教學：有「照這樣選」就按，然後下一季，直到出現「教學完成」
for (let i = 0; i < 14 && !(await page.getByText('教學完成').count()); i++) {
  const pick = page.getByRole('button', { name: '照這樣選' });
  if (await pick.count()) await pick.click();
  await page.getByRole('button', { name: /^下一季/ }).click();
}
expect(await page.getByText('教學完成').count(), '照提示按 14 次還沒完成教學');
await shot('tutorial-done');

// 劇本 A：第一季宣布彰化，點開算法，切分頁
await page.getByRole('button', { name: '開新局（劇本 A）' }).click();
await page.locator('.card', { hasText: '彰化站要不要設' }).getByRole('button', { name: '宣布設站' }).click();
expect(await page.getByRole('button', { name: /送出 1 個決定/ }).count(), '選了決定，下一季按鈕沒顯示數量');
await page.getByRole('button', { name: /^下一季/ }).click();
await page.locator('.poll summary').click();
expect(await page.getByText('連任機率').count(), '民調的算法點不開');
await page.getByRole('button', { name: '彰化站（候選）' }).click();
expect(await page.locator('.station-card').count(), '點地圖上的彰化站沒有出現詳情');
await shot('desk');
for (const tab of ['會議室', '報告櫃', '紀錄']) {
  await page.getByRole('button', { name: tab, exact: true }).click();
  await shot(tab);
}
await page.getByRole('button', { name: '報告櫃', exact: true }).click();
expect(await page.getByText('彰化站的報告').count(), '報告櫃沒有彰化站的報告');

// 重新整理後存檔還在
// 只比回合、預算、信任（民調的算法剛才點開了，重新整理後會收起來）
const head = () => page.locator('.timeline > div').evaluateAll((els) => els.slice(0, 3).map((e) => e.textContent).join('|'));
const turnBefore = await head();
await page.reload();
await page.getByRole('region', { name: '時間列' }).waitFor();
expect((await head()) === turnBefore, '重新整理後回合、預算或信任不一樣');

// 一直按下一季到結算
for (let i = 0; i < 90 && !(await page.getByText('結算（不給總分）').count()); i++) await page.getByRole('button', { name: /^下一季/ }).click();
for (const t of ['運輸', '財務', '公平', '政治存活', '誰受益、誰付出代價', '和真實歷史並排']) expect(await page.getByText(t, { exact: false }).count(), `結算沒有「${t}」`);
await shot('settlement');

// 劇本 B：兩條線都宣布要蓋，點地圖上的紅線，一直按到結算
await page.getByRole('button', { name: '開新局（劇本 B）' }).click();
expect(await page.locator('svg.map polyline.stroke').count() === 2, '劇本 B 的地圖沒有兩條路線');
for (const line of ['紅線', '橘線']) await page.locator('.card', { hasText: `${line}要不要設` }).getByRole('button', { name: '宣布要蓋' }).click();
await page.getByRole('button', { name: /^下一季/ }).click();
await page.getByRole('button', { name: '紅線（候選）' }).click();
expect(await page.locator('.station-card', { hasText: '構造' }).count(), '點地圖上的紅線沒有出現構造');
expect(await page.getByText('構造？').count() + await page.getByText('要用什麼構造').count(), '劇本 B 沒有構造的決定卡');
await shot('b-desk');
for (let i = 0; i < 95 && !(await page.getByText('結算（不給總分）').count()); i++) await page.getByRole('button', { name: /^下一季/ }).click();
for (const t of ['施工期間', '顧問當年預估', '和真實歷史並排']) expect(await page.getByText(t, { exact: false }).count(), `劇本 B 結算沒有「${t}」`);
await shot('b-settlement');

// 手機寬度：分頁固定在下方，不能橫向捲動
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('button', { name: '開新局（劇本 A）' }).click();
const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
expect(!wide, '手機寬度出現橫向捲動');
const tabsPos = await page.locator('.tabs').evaluate((e) => getComputedStyle(e).position);
expect(tabsPos === 'fixed', '手機寬度的分頁沒有固定在下方');
await shot('mobile');

expect(!outside.length, `有對外請求：${outside.join(', ')}`);
expect(!errors.length, `頁面錯誤：${errors.join(' | ')}`);
await browser.close();
server.close();
if (failures.length) {
  console.error(failures.map((f) => `✗ ${f}`).join('\n'));
  process.exit(1);
}
console.log('路線政治模擬器：瀏覽器檢查通過');
