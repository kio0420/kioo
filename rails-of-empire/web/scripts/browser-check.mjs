// 在 Chromium 裡玩鐵路與帝國：教學照提示做到底、玩完 6 回合看結算，切換帳本、報紙、百科分頁，
// 滿洲戰區開局後重新整理還能繼續，手機寬度沒有橫向捲動；全程不能有對外請求、頁面錯誤或 CSP 違規。
// 用法：node rails-of-empire/tools/build-web.ts /tmp/roe-web && node rails-of-empire/web/scripts/browser-check.mjs /tmp/roe-web
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const dist = resolve(process.argv[2] ?? 'rails-of-empire/web/dist');
const shots = process.env.SMOKE_SHOTS;
const failures = [];
const expect = (ok, msg) => ok || failures.push(msg);

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const path = resolve(dist, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path !== dist && !path.startsWith(dist + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(path.endsWith(sep) || path === dist ? join(path, 'index.html') : path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/html; charset=utf-8' }).end(body);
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
await context.addInitScript(() => {
  window.addEventListener('securitypolicyviolation', (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
  window.confirm = () => true;
});
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
if (shots) await mkdir(shots, { recursive: true });
const shot = async (name) => shots && page.screenshot({ path: join(shots, `rails-of-empire-${name}.png`), fullPage: true });

const status = page.locator('#status');
const idle = async () => {
  await page.waitForFunction(() => !/思考中/.test(document.getElementById('thinking')?.textContent ?? ''), null, { timeout: 60_000 });
};
const answerDialog = async () => {
  const d = page.getByRole('dialog');
  if (!(await d.count())) return false;
  await d.getByRole('button').first().click();
  await idle();
  return true;
};
const selectEdge = async (id) => {
  await page.locator(`[data-edge="${id}"] .hit`).focus();
  await page.keyboard.press('Enter');
};
/** 一直放棄行動、接受對方提議，直到結束或 until() 成立。 */
const playOn = async (until, limit = 400) => {
  for (let i = 0; i < limit; i++) {
    await idle();
    if (await answerDialog()) continue;
    const st = await status.textContent();
    if (/遊戲結束/.test(st) || (await until())) return true;
    if (!/（你，/.test(st)) { await page.waitForTimeout(20); continue; }
    await page.getByRole('button', { name: '放棄一個行動', exact: true }).click();
  }
  return false;
};

await page.goto(base);
await page.getByRole('button', { name: /^教學/ }).click();
await idle();
expect(await page.locator('[data-edge]').count() === 11, '教學地圖不是 11 段');
expect(await page.locator('[data-node]').count() === 12, '教學地圖不是 12 個節點');
await shot('tutorial-start');

// 教學第 1、2 步：用鍵盤選路段，帶著報酬要求路權
await playOn(async () => /（你，/.test(await status.textContent()));
await selectEdge('E01');
expect(await page.locator('#panel h3').first().textContent() === '滿洲里—齊齊哈爾', '選路段後面板沒有顯示滿洲里—齊齊哈爾');
expect(/教學 1\/8/.test(await page.locator('.tutorial').textContent()), '選了路段，教學沒有前進');
await page.getByLabel('報酬（金）').fill('200');
await page.locator('fieldset', { hasText: '要求路權' }).getByLabel(/齊齊哈爾—哈爾濱/).check();
expect(/清朝可能會/.test(await page.locator('.predict').textContent()), '要求路權時沒有顯示清朝的估計');
await page.getByRole('button', { name: '要求路權', exact: true }).click();
await idle();
await answerDialog();
await shot('tutorial-ask');

// 帳本、借款、報紙、百科
await page.getByRole('tab', { name: '帳本' }).click();
expect(/未來 10 回合要還的錢/.test(await page.locator('#panel').textContent()), '帳本沒有還款表');
await page.getByRole('tab', { name: '借款' }).click();
expect(/六個條件/.test(await page.locator('#panel').textContent()), '借款分頁沒有六個條件');
await page.getByRole('tab', { name: '百科' }).click();
await page.locator('#panel button', { hasText: '東清鐵路幹線' }).first().click();
expect(await page.locator('#panel a[href^="https://"]').count() > 0, '百科史實條目沒有來源連結');
await shot('wiki');
await page.getByRole('tab', { name: '行動' }).click();

// 玩完 6 回合
expect(await playOn(async () => false), '教學 400 步內沒有玩完');
expect(/勝|平手/.test(await page.locator('#panel').textContent()), '結束後沒有結算');
await page.getByRole('tab', { name: '報紙' }).click();
const paper = await page.locator('#panel').textContent();
expect(!/\{\w+\}/.test(paper), '報紙有沒換掉的佔位字');
await shot('tutorial-end');

// 滿洲戰區：日本、簡單，做一回合後重新整理，還能繼續
await page.getByRole('tab', { name: '行動' }).click();
await page.getByRole('button', { name: '再玩一局' }).click();
await page.locator('#pick-faction').selectOption('japan');
await page.locator('#pick-depth').selectOption('0');
await page.getByRole('button', { name: '開始新遊戲' }).click();
await playOn(async () => /第 2 回合/.test(await status.textContent()));
expect(await page.locator('[data-edge]').count() === 50, '滿洲地圖不是 50 段');
const before = (await status.textContent()).match(/第 \d+ 回合/)?.[0];
await shot('manchuria');
await page.reload();
await page.getByRole('button', { name: /^繼續上次的遊戲（日本/ }).click();
await idle();
expect((await status.textContent()).includes(before ?? '?'), '重新整理後回合不同');

// 手機寬度
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(100);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
expect(overflow <= 1, `手機寬度有 ${overflow}px 橫向捲動`);
await shot('phone');

expect(outside.length === 0, `有對外請求：${outside.slice(0, 3).join(', ')}`);
expect(errors.length === 0, `頁面錯誤：${errors.slice(0, 3).join(' | ')}`);
await browser.close();
server.close();
if (failures.length > 0) {
  console.error(failures.map((f) => `✗ ${f}`).join('\n'));
  process.exit(1);
}
console.log('鐵路與帝國瀏覽器檢查通過');
