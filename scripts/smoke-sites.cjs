// Browser smoke test of the built GitHub Pages site (run by CI after `npm run build` and the
// deploy copy steps). Serves the site directory locally, then checks with Chromium:
//   - every page loads without page errors or Content-Security-Policy violations
//   - the 12axes quiz can be completed
//   - the tarot reading table (spread preview, altar controls, card codex, reset) at desktop and phone widths
//   - regression tests: tarot journal import XSS (a02c042), tarot quiz-stats injection,
//     prototype-key URL hashes (#constructor) on the maps
//   - the ancient-world what-if page plays rounds against a mock OpenAI-compatible API (/mock-llm/v1)
//   - 立法院觀測站: every page shows its data; vote page counts match the tally
//   - the horoscope site works at 360 px, from the keyboard and offline, with no request for birth data
//   - 東線戰前推演 plays to a cancel and an attack ending at 390 px and keeps the game across a reload
//   - the mod workbench reads its demo data, draws and edits the map, edits events, and exports a zip
//   - the bus map (main, beta and gamma copies) explains a missing map instead of hanging; the
//     main, beta and gamma analysis pages draw their result files
// External requests (fonts, map tiles, open data) are blocked so the test is offline.
//
// Usage: node scripts/smoke-sites.cjs dist
'use strict';
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(process.argv[2] || 'dist');
const TYPES = { '.bmp': 'image/bmp', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.csv': 'text/csv' };

// Mock OpenAI-compatible API for the what-if page: GET /mock-llm/v1/models and a streamed
// POST /mock-llm/v1/chat/completions. Requests are kept so the test can check what was sent.
const llmRequests = [];
function mockRound(year, decision) {
  return `<think>先想想局勢</think>【年份】${year}\n【經過】${decision ? '你決定：' + decision + '。' : '漢軍前鋒抵達平城。'}<img src=x onerror="window.__xss=true">\n\n第二段。\n` +
    // 決定的回合裡韓王信有具體行動；連續兩回合都只是觀望會被當成問題而請模型重寫
    '【各方反應】\n- 冒頓單于：圍困白登山\n- 陳平：建議送禮給閼氏\n- 韓王信：' + (decision ? '率部南下劫掠代郡' : '觀望') + '\n' +
    '【局勢】糧草將盡。\n【狀態】\n- 兵力：三十萬\n- 糧草：七日\n- 士氣：低落\n' +
    '【選項】\n1. 派陳平去見閼氏\n2. 集中精兵突圍\n3. 死守待援\n【摘要】劉邦被圍。';
}
function mockLlm(req, res, rel) {
  if (rel === '/mock-llm/v1/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'text-embedding-x' }, { id: 'mock-qwen' }] }));
    return;
  }
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let j = {};
    try { j = JSON.parse(body); } catch (e) { /* checked by the test */ }
    llmRequests.push(j);
    const last = (j.messages || []).slice(-1)[0] || {};
    const m = /我的決定：([^\n]*)/.exec(last.content || '');
    const text = mockRound(m ? -199 : -200, m && m[1]);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunks = text.match(/[\s\S]{1,7}/g);
    let i = 0;
    const next = () => {
      if (i < chunks.length) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: chunks[i++] } }] })}\n\n`);
        setTimeout(next, 2);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
        res.end();
      }
    };
    next();
  });
}

function serve() {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://x').pathname;
    if (pathname.startsWith('/mock-llm/')) { mockLlm(req, res, pathname); return; }
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(ROOT, '.' + rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (ok) return;
  failures.push(msg);
  // On GitHub Actions, also as an annotation, so the failing check shows on the PR without the log
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${String(msg).replace(/[\r\n%]/g, ' ')}`);
};

async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));

  async function page(b = browser) {
    const ctx = await b.newContext();
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const p = await ctx.newPage();
    p.errors = []; p.violations = [];
    p.on('pageerror', (e) => p.errors.push(e.message));
    p.on('dialog', (d) => d.accept());
    await p.exposeFunction('__csp', (v) => p.violations.push(v));
    await p.addInitScript(() => document.addEventListener('securitypolicyviolation',
      (e) => window.__csp(`${e.violatedDirective} ${e.blockedURI}`)));
    return p;
  }
  const clean = (p, what) => {
    check(p.errors.length === 0, `${what}: no page errors ${p.errors.length ? JSON.stringify(p.errors.slice(0, 2)) : ''}`);
    check(p.violations.length === 0, `${what}: no CSP violations ${p.violations.length ? JSON.stringify(p.violations.slice(0, 2)) : ''}`);
  };

  // ---- hub (index.html): every site link and every preview image exists in the built site,
  // and the category filter hides the other sections.
  let p = await page();
  await p.goto(base + 'index.html');
  await p.waitForSelector('.site-card');
  const hub = await p.evaluate(() => ({
    links: [...document.querySelectorAll('main a[href]')].map((a) => a.getAttribute('href')),
    imgs: [...document.querySelectorAll('.site-shot img')].flatMap((i) => (i.getAttribute('srcset') || '').split(',').map((x) => x.trim().split(' ')[0])),
  }));
  check(hub.links.length >= 11, `hub: lists all sites and their other versions (${hub.links.length} links)`);
  for (const href of [...hub.links, ...hub.imgs]) {
    // Projects in other repositories link to their own site or GitHub repository.
    if (/^https:/.test(href)) {
      check(/^https:\/\/(kio0420\.github\.io|github\.com\/kio0420)\//.test(href), `hub: ${href} is one of the owner's sites or repositories`);
      continue;
    }
    let rel = decodeURI(href.replace(/^\.\//, '').split(/[?#]/)[0]);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    check(fs.existsSync(path.join(ROOT, rel)), `hub: ${href} exists`);
  }
  await p.click('.chip[data-f="transit"]');
  const shown = await p.evaluate(() => [...document.querySelectorAll('.hub-sec')].filter((s) => !s.hidden).map((s) => s.id));
  check(shown.length === 1 && shown[0] === 'cat-transit', `hub: filter shows only the transit section (${shown})`);
  await p.click('.view-seg[data-v="list"]');
  check(await p.evaluate(() => document.querySelector('.hub-main').classList.contains('is-list')), 'hub: list view toggles');
  // obsidian redesign (2026-12): search box, preview dialog whose main button opens the site, no sideways scrolling
  await p.click('.chip[data-f="all"]');
  await p.fill('#search-input', 'HOI4');
  await p.waitForTimeout(250);
  const found = await p.evaluate(() => [...document.querySelectorAll('.site-item')].filter((i) => !i.hidden && !i.closest('.hub-sec').hidden).map((i) => i.dataset.key));
  check(found.length === 1 && found[0] === 'ModWb', `hub: search finds a site by tag (${found})`);
  await p.fill('#search-input', 'zzzz-no-match');
  await p.waitForTimeout(250);
  check(await p.isVisible('.empty'), 'hub: search with no match shows the empty state');
  await p.fill('#search-input', '');
  await p.waitForTimeout(250);
  await p.click('.view-seg[data-v="grid"]');
  const firstHref = await p.getAttribute('.site-item:first-child .site-link', 'href');
  await p.click('.site-item:first-child .site-peek');
  check(await p.evaluate(() => document.getElementById('project-modal').open), 'hub: a card opens the preview dialog');
  check((await p.getAttribute('#pv-cta', 'href')) === firstHref, `hub: the preview's main button opens the site (${firstHref})`);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  check(!(await p.evaluate(() => document.getElementById('project-modal').open)), 'hub: Esc closes the preview dialog');
  await p.click('.icon-btn');
  check(await p.evaluate(() => document.getElementById('info-modal').open), 'hub: info button opens the about dialog');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  await p.click('.lang-seg[lang="en"]');
  check((await p.textContent('.chip[data-f="all"]')).includes('All'), 'hub: language switch redraws in English');
  await p.click('.lang-seg[lang="zh-TW"]');
  clean(p, 'hub');
  for (const [w, hgt, name] of [[360, 780, 'phone'], [1440, 900, 'desktop']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt } });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const q = await ctx.newPage();
    await q.goto(base + 'index.html');
    await q.waitForSelector('.site-card');
    check(await q.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `hub: no sideways scrolling at ${w}px`);
    if (process.env.SMOKE_SHOTS) {
      fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
      await q.waitForTimeout(1200);
      await q.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `hub-${name}.png`), fullPage: true });
    }
    await ctx.close();
  }

  // ---- 12axes
  p = await page();
  for (const pg of ['index', 'axes', 'method', 'credits']) await p.goto(base + pg + '.html');
  // cream redesign (2026-12): home has the Taiwan card, three version cards and the four-area axis overview
  await p.goto(base + 'axes.html');
  check((await p.locator('.tw-promo a[href="taiwan.html"]').count()) === 1, '12axes: home links to the Taiwan edition card');
  check((await p.locator('.mode-card').count()) === 3 && (await p.locator('.cat-card').count()) === 4, '12axes: home shows 3 version cards and 4 axis areas');
  check((await p.locator('.cat-card li').count()) === 12, '12axes: axis overview lists 12 axes');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '12axes: home has no sideways scrolling');
  // list pages: every ideology listed and searchable; figures page in pages of 48 with a country filter
  await p.goto(base + 'ideologies.html');
  const nIdeo = await p.locator('#ideo-list > li').count();
  check(nIdeo >= 50, `12axes: ideology list shows all ideologies (${nIdeo})`);
  await p.fill('#ideo-q', 'zzzz-no-match');
  check((await p.locator('#ideo-list > li:visible').count()) === 0, '12axes: ideology search filters the list');
  await p.goto(base + 'figures.html');
  check((await p.locator('#fig-list > li').count()) === 48, '12axes: figure list shows the first 48');
  await p.click('#fig-more');
  check((await p.locator('#fig-list > li').count()) === 96, '12axes: figure list shows more on request');
  await p.selectOption('#fig-country', '台灣');
  const nTw = await p.locator('#fig-list > li').count();
  check(nTw > 0 && nTw < 48, `12axes: figure country filter (${nTw})`);
  await p.locator('#fig-list details summary').first().click();
  check((await p.locator('#fig-list .coord').count()) > 0, '12axes: figure coordinates open');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '12axes: figures page has no sideways scrolling');
  clean(p, '12axes lists');
  if (process.env.SMOKE_SHOTS) {
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    for (const [pg, q] of [['axes', ''], ['taiwan', ''], ['quiz', '?mode=mini'], ['ideologies', ''], ['figures', '']]) {
      await p.goto(base + pg + '.html' + q);
      await p.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `axes-${pg}.png`), fullPage: true });
    }
  }
  await p.goto(base + 'quiz.html?mode=mini');
  for (let i = 0; i < 60 && !p.url().includes('result.html'); i++) {
    await p.click('button.answer >> nth=2').catch(() => {});
    await p.waitForTimeout(30);
  }
  await p.waitForTimeout(300);
  check(p.url().includes('result.html?m=mini&r='), '12axes: mini quiz reaches the result page');
  clean(p, '12axes');

  // 9-point beta scale (taiwan edition): 9 options, finishes with sc=9&r7&st in the result URL
  await p.goto(base + 'quiz.html?mode=mini&ed=tw&scale=9');
  check((await p.locator('button.answer').count()) === 9, '12axes beta: 9 answer options');
  for (let i = 0; i < 60 && !p.url().includes('result.html'); i++) {
    await p.click('button.answer >> nth=3').catch(() => {});
    await p.waitForTimeout(30);
  }
  await p.waitForTimeout(300);
  check(/result\.html\?m=mini&r=\w+&sc=9&r7=\w+&st=\w+&ed=tw/.test(p.url()), '12axes beta: result URL carries sc=9, r7, st, ed');
  check((await p.locator('#style-sec').count()) === 1, '12axes beta: style section rendered');
  clean(p, '12axes beta');

  // ---- tarot: journal import XSS regression + quiz stats injection
  p = await page();
  await p.goto(base + 'tarot/');
  await p.click('[data-view="journal"]');
  const evil = { readings: [
    { id: 'x1', time: '<img src=x onerror="window.__xss=true">', spreadName: 'x', cards: [{ cardId: 'major-00', reversed: false }] },
    { id: 'x2', time: '2026-01-01T00:00:00.000Z', topic: 'constructor', cards: [{ cardId: 'major-00', reversed: false }] },
    { id: 'x3', time: '2026-01-01T00:00:00.000Z', spreadName: '<img src=x onerror="window.__xss=true">', cards: [{ cardId: 'major-00', reversed: false }] },
  ] };
  fs.writeFileSync(path.join(tmp, 'evil.json'), JSON.stringify(evil));
  await p.setInputFiles('#import-file', path.join(tmp, 'evil.json'));
  await p.waitForTimeout(500);
  await p.evaluate(() => localStorage.setItem('tarot.quiz', JSON.stringify({
    cards: { 'major-00': { seen: 1, correct: '<img src=x onerror="window.__xss=true">', wrong: 0, weight: 1 } },
    totals: { answered: '<img src=x onerror="window.__xss=true">', correct: 0 } })));
  await p.reload();
  await p.click('[data-view="journal"]');
  await p.click('[data-view="quiz"]');
  await p.waitForTimeout(300);
  check(await p.evaluate(() => !window.__xss && !document.querySelector('img[src="x"]')), 'tarot: imported/stored data never runs as HTML');
  clean(p, 'tarot');

  // ---- tarot: question first, spread suggested, start button on the first screen
  for (const [width, height] of [[360, 740], [375, 812], [500, 900], [1040, 800]]) {
    p = await page();
    await p.setViewportSize({ width, height });
    await p.goto(base + 'tarot/');
    const m = await p.evaluate(() => ({ b: document.querySelector('#btn-draw').getBoundingClientRect().bottom, w: document.documentElement.scrollWidth }));
    check(m.b <= height && m.w <= width, `tarot: start button on the first screen at ${width}x${height} (bottom ${Math.round(m.b)}, width ${m.w})`);
    clean(p, `tarot ${width}`);
  }
  p = await page();
  await p.goto(base + 'tarot/');
  const pick = () => p.innerText('#spread-pick');
  check(/單張牌/.test(await pick()), 'tarot: blank question suggests one card');
  await p.click('[data-topic="career"]');
  await p.click('#examples button:nth-child(2)');
  check(await p.inputValue('#question') === '我該留下還是換工作？' && /二選一/.test(await pick()), 'tarot: an example fills the question and the suggested spread');
  await p.click('#btn-spread');
  await p.click('.spread-btn[data-id="three"]');
  await p.fill('#question', '這份工作適合我嗎？');
  check(/你選的：時間之流/.test(await pick()), 'tarot: a spread picked by hand is kept when the question changes');
  await p.uncheck('#allow-reversed');
  await p.click('#btn-draw');
  await p.click('#btn-skip');
  check((await p.locator('.fan-card').count()) === 22, 'tarot: shuffle can be skipped');
  await p.click('#btn-auto');
  await p.click('#btn-reveal');
  await p.waitForSelector('#result .summary');
  const before = await p.innerText('#result');
  check(!/逆位）|（逆位/.test(before) && await p.evaluate(() => JSON.parse(localStorage.getItem('tarot.readings'))[0].cards.every((c) => !c.reversed)), 'tarot: no reversed cards when switched off');
  await p.click('[data-topic="love"]');
  await p.click('#examples button:nth-child(3)');
  check(/是非題/.test(await pick()) && await p.isDisabled('#allow-reversed') && await p.isChecked('#allow-reversed'), 'tarot: yes/no spread always includes reversed cards');
  check(before === await p.innerText('#result') && (await p.locator('#board .slot').count()) === 3, 'tarot: editing the question keeps the finished reading');
  await p.click('[data-topic="general"]');
  await p.fill('#question', '');
  check(!(await p.isChecked('#allow-reversed')), 'tarot: the reversed-cards choice comes back after the yes/no spread');
  await p.click('#daily-card');
  check(await p.locator('.panel.daily.open .keywords').count() === 1, 'tarot: daily card opens in place');
  clean(p, 'tarot reading');

  // ---- tarot: the reading table (preview before shuffling, altar controls, card codex, reset),
  // no sideways scrolling with a finished Celtic Cross, and review screenshots (SMOKE_SHOTS)
  const tarotShot = async (pg, name) => {
    if (!process.env.SMOKE_SHOTS) return;
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    await pg.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `tarot-${name}.png`), fullPage: true });
  };
  for (const [width, height] of [[1440, 900], [1100, 860], [375, 812]]) {
    p = await page();
    await p.setViewportSize({ width, height });
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.goto(base + 'tarot/');
    if (width === 1440) {
      check((await p.locator('#board .slot').count()) === 1 && /單張牌/.test(await p.innerText('#table-title')), 'tarot: the table previews the suggested spread before shuffling');
      check(await p.evaluate(() => ['#btn-skip', '#btn-auto', '#btn-reveal', '#btn-reset'].every((s) => document.querySelector(s).disabled)), 'tarot: altar controls wait until there is something to do');
    }
    await tarotShot(p, `${width}-start`);
    await p.click('#btn-spread');
    await p.click('.spread-btn[data-id="celtic"]');
    check((await p.locator('#board .slot').count()) === 10 && (await p.locator('#codex-body .pos-list li').count()) === 10, `tarot: picking the Celtic Cross lays out its 10 positions (${width})`);
    await p.click('#btn-draw');
    await p.click('#btn-auto');
    await p.click('#btn-reveal');
    await p.waitForSelector('#result .summary');
    check(/已抽 10 張/.test(await p.innerText('#deck-count')) && (await p.locator('#board .pos-card').count()) === 10, `tarot: the deck count and card names follow the reading (${width})`);
    await p.click('#board .slot[data-index="9"]');
    check(await p.isVisible('#callout') && /最終結果/.test(await p.innerText('#callout')) && /最終結果/.test(await p.innerText('#codex-body')), `tarot: a revealed card opens its note and fills the codex (${width})`);
    await p.waitForFunction(() => [...document.querySelectorAll('#board img.card-art')].every((i) => i.complete));
    const w = await p.evaluate(() => document.documentElement.scrollWidth);
    check(w <= width, `tarot: no sideways scrolling with a finished Celtic Cross at ${width} (width ${w})`);
    await tarotShot(p, `${width}-celtic`);
    await p.click('#btn-reset');
    check((await p.locator('#board .slot.empty').count()) === 10 && (await p.innerText('#result')) === '' && /洗牌，開始占卜/.test(await p.innerText('#btn-draw')), `tarot: reset clears the table back to the empty spread (${width})`);
    clean(p, `tarot table ${width}`);
  }
  p = await page();
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(base + 'tarot/');
  await p.fill('#global-search', '愚者');
  await p.press('#global-search', 'Enter');
  check(await p.isVisible('#view-library') && (await p.locator('#library-grid .lib-item').count()) === 1, 'tarot: the header search opens the codex with the matching card');
  clean(p, 'tarot search');

  // ---- maps: normal load and prototype-key hashes
  for (const [name, url] of [
    ['council (old URL)', 'council/'], ['council #constructor (old URL)', 'council/#/新北市/第5選舉區/6/constructor'],
    ['election-map', 'election-map/'], ['election-map #constructor', 'election-map/#constructor'],
    ['election-map #議員', 'election-map/#議員/新北市/第5選舉區/6/B'], ['election-map #議員/constructor', 'election-map/#議員/constructor/constructor/constructor/constructor'],
    ['election-map #2022/constructor', 'election-map/#2022/constructor/constructor'], ['election-map #議員/2018/constructor', 'election-map/#議員/2018/constructor/constructor/constructor/constructor'],
    ['president-map', 'president-map/'], ['president-map #constructor', 'president-map/#constructor/constructor/constructor/constructor'],
    ['president-map #2004/臺東縣/卑南鄉', 'president-map/#2004/臺東縣/卑南鄉'], ['president-map #1996/__proto__', 'president-map/#1996/__proto__/toString'],
    ['us-election-map', 'us-election-map/'], ['us-election-map #constructor', 'us-election-map/#constructor'],
    ['china-map', 'china-map/'], ['china-map #constructor', 'china-map/#constructor'], ['china-map #110108', 'china-map/#110108'],
    ['ancient-world', 'ancient-world/'], ['ancient-world ?year=-221', 'ancient-world/?year=-221'], ['ancient-world ?year=100', 'ancient-world/?year=100'], ['ancient-world ?year=500', 'ancient-world/?year=500'], ['ancient-world ?year=constructor', 'ancient-world/?year=constructor'], ['ancient-world ?year=1990', 'ancient-world/?year=1990'], ['ancient-world ?year=2022', 'ancient-world/?year=2022'],
    ['ancient-world-beta', 'ancient-world-beta/'], ['ancient-world-beta ?year=1066&month=12', 'ancient-world-beta/?year=1066&month=12'], ['ancient-world-beta ?year=-44&month=3', 'ancient-world-beta/?year=-44&month=3'], ['ancient-world-beta ?year=constructor&month=constructor', 'ancient-world-beta/?year=constructor&month=constructor'],
    ['ui-reference', 'ui-reference/'], ['ui-reference #q=地圖&cat=dataviz', 'ui-reference/#q=地圖&cat=dataviz'], ['ui-reference #cat=constructor&tag=__proto__', 'ui-reference/#cat=constructor&tag=__proto__'],
    ['china-map-beta', 'china-map-beta/'], ['china-map-beta #constructor', 'china-map-beta/#constructor'], ['china-map-beta #110108', 'china-map-beta/#110108'],
  ]) {
    p = await page();
    await p.goto(base + encodeURI(url));
    await p.waitForTimeout(1500);
    const text = await p.evaluate(() => document.body.innerText);
    check(!/function Object|is not a function|\[object Object\]/.test(text), `${name}: page renders`);
    check(p.errors.length === 0, `${name}: no page errors ${p.errors.length ? JSON.stringify(p.errors.slice(0, 2)) : ''}`);
  }

  // ---- 立法院觀測站: every page renders its data with no page errors or CSP violations; member,
  // vote and bill detail pages; the vote counts on a vote page match its tally.
  {
    const dataDir = path.join(ROOT, 'legislative', 'data');
    const read = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
    const legs = read('legislators-11.json').legislators;
    const vidx = read('votes/index-11.json');
    const votes = read(`votes/11-${vidx.sessions[vidx.sessions.length - 1]}.json`).votes;
    const meta = read('meta.json');
    const bill = read(`bills-index/11-${meta.bills.sessions.filter((x) => x !== 'x').pop()}.json`).bills[0];
    const member = legs.find((l) => !l.endDate && l.seatType === '區域') || legs[0];
    const vote = votes.find((v) => v.parseQuality === 'ok') || votes[0];
    const pages = [
      ['legislative home', 'legislative/', '#votes table'],
      ['legislative home highlights', 'legislative/', '#highlights .card'],
      ['legislative home recent bills', 'legislative/', '#recent table'],
      ['legislative members', 'legislative/members/', '#members .member'],
      ['legislative member', `legislative/members/?id=${encodeURIComponent(member.id)}`, '#votestats .stat'],
      ['legislative votes', 'legislative/votes/', '#votes tr'],
      ['legislative vote', `legislative/votes/?id=${encodeURIComponent(vote.voteId)}`, '#detail .names a'],
      ['legislative network', 'legislative/network/', '#plot circle'],
      ['legislative network graph', 'legislative/network/', '#net circle'],
      ['legislative bills', 'legislative/bills/', '#bills tr'],
      ['legislative bill', `legislative/bills/?id=${encodeURIComponent(bill.i)}`, '#detail dl'],
      ['legislative about', 'legislative/about/', 'main h1'],
      ['legislative map', 'legislative/map/', '#map path.district'],
      ['legislative history', 'legislative/history/', '#terms table'],
      ['legislative history person', 'legislative/history/?p=1008', '#person .history-chart circle'],
      ['legislative past-term votes', 'legislative/votes/?term=9', '#votes tr'],
      ['legislative past-term member', 'legislative/members/?id=L9-1008', '#history table'],
      ['legislative past-term network', 'legislative/network/?term=10', '#plot circle'],
      ['legislative map district', 'legislative/map/?d=%E8%87%BA%E5%8C%97%E5%B8%82-06', '#detail dl.facts'],
      ['legislative unknown member', 'legislative/members/?id=constructor', '#detail .notice'],
    ];
    for (const [name, url, sel] of pages) {
      p = await page();
      await p.goto(base + url);
      const ok = await p.waitForSelector(sel, { timeout: 15000 }).then(() => true, () => false);
      check(ok, `${name}: shows ${sel}`);
      clean(p, name);
    }
    p = await page();
    await p.goto(base + `legislative/votes/?id=${encodeURIComponent(vote.voteId)}`);
    await p.waitForSelector('#detail .names a');
    const counts = await p.evaluate(() => [...document.querySelectorAll('#detail h3')].map((h) => h.textContent));
    const yes = (counts.find((t) => t.startsWith('贊成')) || '').match(/（(\d+)）/);
    check(yes && Number(yes[1]) === vote.tally.yes, `legislative vote: yes list matches the tally (${counts})`);
    clean(p, 'legislative vote counts');
    p = await page();
    await p.setViewportSize({ width: 360, height: 740 });
    await p.goto(base + 'legislative/members/');
    await p.waitForSelector('#members .member');
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!wide, 'legislative members: no sideways scroll at 360 px');
    clean(p, 'legislative members 360px');
    p = await page();
    await p.goto(base + 'legislative/map/');
    await p.waitForSelector('#map path.district');
    const mapInfo = await p.evaluate(() => ({
      rows: document.querySelectorAll('#rows tr').length,
      unpainted: [...document.querySelectorAll('#map path.district:not(.split)')].filter((e) => !/\b(q[0-4]|f-\w+|nodata)\b/.test(e.getAttribute('class'))).length,
      wide: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    check(mapInfo.rows === 73, `legislative map: 73 districts listed (${mapInfo.rows})`);
    check(mapInfo.unpainted === 0, `legislative map: every district shape has a colour (${mapInfo.unpainted} without)`);
    clean(p, 'legislative map');
    // 色弱友善配色：按頁尾按鈕會切換，換頁後仍保留
    p = await page();
    await p.goto(base + 'legislative/');
    await p.click('#cb-toggle');
    check(await p.evaluate(() => document.documentElement.classList.contains('cb')), 'legislative: colour-blind palette turns on');
    await p.goto(base + 'legislative/map/');
    await p.waitForSelector('#map path.district');
    check(await p.evaluate(() => document.documentElement.classList.contains('cb')), 'legislative: colour-blind palette is kept on the next page');
    clean(p, 'legislative colour-blind toggle');
    for (const pg of ['legislative/', 'legislative/map/', 'legislative/bills/', 'legislative/votes/', 'legislative/network/', 'legislative/history/']) {
      p = await page();
      await p.setViewportSize({ width: 360, height: 740 });
      await p.goto(base + pg);
      await p.waitForLoadState('networkidle');
      const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      check(over <= 1, `${pg}: no sideways scroll at 360 px (${over}px over)`);
      clean(p, `${pg} 360px`);
    }
    check(fs.existsSync(path.join(ROOT, 'legislative', 'og.png')), 'legislative: share image exists');
  }

  // ---- ui-reference: on a phone-width screen the filter chips scroll inside their row, not the page
  p = await page();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + 'ui-reference/');
  await p.waitForSelector('#list .card');
  const uiOverflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(uiOverflow <= 0, `ui-reference: no sideways page scroll at phone width (${uiOverflow}px over)`);

  // ---- ui-reference kit: swatches, icons from the sprite, CSS read from examples.css, no CSP problems, fits a phone
  p = await page();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + 'ui-reference/kit/');
  await p.waitForFunction(() => document.querySelectorAll('#examples pre').length === 6
    && ![...document.querySelectorAll('#examples pre')].some((x) => /讀取|請/.test(x.textContent)), null, { timeout: 10000 });
  const kit = await p.evaluate(() => ({
    swatches: document.querySelectorAll('.swatch').length,
    icons: document.querySelectorAll('#icons .icon-btn').length,
    iconDrawn: (() => { const u = document.querySelector('#icons use'); const b = u && u.getBBox ? u.getBBox() : null; return !!b && b.width > 0; })(),
    tomato9: getComputedStyle(document.documentElement).getPropertyValue('--tomato-9').trim(),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  check(kit.swatches === 72, `ui-reference kit: 6 colour scales of 12 (${kit.swatches})`);
  check(kit.icons === 23 && kit.iconDrawn, `ui-reference kit: icons drawn from the sprite (${kit.icons}, drawn ${kit.iconDrawn})`);
  check(/^#[0-9a-f]{6}$/.test(kit.tomato9), `ui-reference kit: colors.css loaded (${kit.tomato9})`);
  check(kit.overflow <= 0, `ui-reference kit: no sideways page scroll at phone width (${kit.overflow}px over)`);
  check(p.errors.length === 0, `ui-reference kit: no page errors ${p.errors.length ? JSON.stringify(p.errors.slice(0, 2)) : ''}`);
  check(p.violations.length === 0, `ui-reference kit: no CSP violations ${p.violations.length ? JSON.stringify(p.violations.slice(0, 2)) : ''}`);

  // ---- ancient-world: rulers in the legend; the monthly beta lists a dated event and an accession.
  // External requests are blocked here, so these run only when Leaflet (from unpkg) is available;
  // the lookup itself is covered by scripts/ancient-world-rulers.test.mjs.
  p = await page();
  await p.goto(base + 'ancient-world/?year=1453');
  if (await p.evaluate(() => typeof window.L === 'undefined')) {
    console.log('skip ancient-world rulers / beta content checks: Leaflet is not reachable');
  } else {
    await p.locator('#legend li').first().waitFor({ state: 'attached', timeout: 15000 });
    check((await p.evaluate(() => document.getElementById('legend').innerText)).includes('穆罕默德二世'), 'ancient-world: legend lists the ruler of the year');
    // wars of the year: the list loads after the map, a click zooms to the battlefield and shows the chip
    const war = p.locator('#wars .wbtn', { hasText: '君士坦丁堡陷落' });
    await war.waitFor({ timeout: 15000 }).catch(() => {});
    check(await war.count() === 1, 'ancient-world: wars of the year list the fall of Constantinople');
    if (await war.count() === 1) {
      await war.click();
      check(await p.locator('#warChip').isVisible(), 'ancient-world: choosing a war shows the battlefield chip');
      await p.waitForURL(/war=Q160077/, { timeout: 5000 }).catch(() => {});
      check(p.url().includes('war=Q160077'), 'ancient-world: chosen war is kept in the URL');
      await p.click('#warChip .x');
      check(!(await p.locator('#warChip').isVisible()), 'ancient-world: the chip closes');
    }
    await p.click('#legendToggle');
    const shut = await p.evaluate(() => document.getElementById('legendBody').hidden);
    await p.click('#legendToggle');
    check(shut !== (await p.evaluate(() => document.getElementById('legendBody').hidden)), 'ancient-world: the polity list folds and unfolds');
    await p.goto(base + 'ancient-world-beta/?year=1066&month=12');
    await p.locator('#eventBox', { hasText: '征服者威廉一世' }).waitFor({ timeout: 15000 }).catch(() => {});
    check((await p.locator('#eventBox').innerText()).includes('征服者威廉一世'), 'ancient-world-beta: accession of the month');
    check((await p.inputValue('#monthSel')) === '12', 'ancient-world-beta: month from the URL');
    await p.goto(base + 'ancient-world-beta/?year=-44&month=3');
    await p.locator('#eventBox', { hasText: '凱撒遇刺' }).waitFor({ timeout: 15000 }).catch(() => {});
    check((await p.locator('#eventBox').innerText()).includes('凱撒遇刺'), 'ancient-world-beta: dated event of the month');
    await p.click('#nextEv');
    check(!(await p.locator('#yearText').innerText()).includes('前 44 年 3 月'), 'ancient-world-beta: next change moves the month');
    // the monthly page shares the yearly page's wars of the time, judged by month
    await p.goto(base + 'ancient-world-beta/?year=1453&month=5');
    const bwar = p.locator('#wars .wbtn', { hasText: '君士坦丁堡陷落' });
    await bwar.waitFor({ timeout: 15000 }).catch(() => {});
    check(await bwar.count() === 1, 'ancient-world-beta: wars of the month list the fall of Constantinople in May 1453');
    check((await p.locator('#cartYear').innerText()).includes('1453 年 5 月'), 'ancient-world-beta: map cartouche shows the month');
    if (await bwar.count() === 1) {
      await bwar.click();
      check(await p.locator('#warChip').isVisible(), 'ancient-world-beta: choosing a war shows the battlefield chip');
    }
    await p.goto(base + 'ancient-world-beta/?year=1453&month=7');
    await p.waitForFunction(() => !/載入戰爭資料/.test(document.getElementById('wars').innerText), null, { timeout: 15000 }).catch(() => {});
    check(await p.locator('#wars .wbtn', { hasText: '君士坦丁堡陷落' }).count() === 0, 'ancient-world-beta: a war that ended in May is gone in July');
    await p.fill('#legendFilter', '鄂圖曼');
    check(await p.locator('#legend li[data-q]:not([hidden])').count() >= 1, 'ancient-world-beta: the polity filter works');
  }
  clean(p, 'ancient-world rulers and beta');

  // ---- election-map: the council analysis is a tab of the page; old /council/ URLs land on it
  p = await page();
  await p.goto(base + encodeURI('council/#/新北市/第5選舉區/6/A'));
  await p.waitForURL(/election-map\/#/, { timeout: 15000 });
  check((await p.evaluate(() => decodeURIComponent(location.hash))) === '#議員/新北市/第5選舉區/6/A', 'council: old URL redirects to the election-map council tab');
  await p.locator('#vCouncil #main svg').first().waitFor({ timeout: 15000 });
  check(await p.isHidden('#vMap'), 'election-map: council tab hides the map view');
  await p.locator('#map path.c').first().waitFor({ state: 'attached', timeout: 15000 });
  check((await p.textContent('#headline')) === '縣市議員選區分析', 'election-map: council tab keeps its own headline after the map data loads');
  await p.click('#vtMap');
  await p.locator('#map path.c').first().waitFor({ timeout: 15000 });
  check(await p.isHidden('#vCouncil') && await p.isVisible('#map'), 'election-map: map tab shows the map again');
  await p.click('#list .row[data-id="臺中市"]');
  await p.locator('#detail h2', { hasText: '臺中市' }).waitFor({ timeout: 15000 });
  await p.click('#detail a.xlink');
  await p.waitForFunction(() => decodeURIComponent(location.hash).startsWith('#議員/臺中市/'), null, { timeout: 15000 });
  check(await p.isVisible('#vCouncil'), 'election-map: county link opens the council tab for that county');
  clean(p, 'election-map tabs');

  // ---- election-map: past rounds (2022, 2018, 2014, 2009/2010) on both tabs
  p = await page();
  await p.goto(base + encodeURI('election-map/#2022/臺北市'));
  await p.locator('#detail h2', { hasText: '臺北市' }).waitFor({ timeout: 15000 });
  check((await p.textContent('#rounds a[aria-current="true"]')) === '2022', 'election-map: #2022 selects the 2022 round');
  check(await p.locator('#seg .tile').count() === 5 && await p.locator('#seg .tile[data-k="ref"]').count() === 0, 'election-map: past rounds have no referendum layer');
  check(/蔣萬安/.test(await p.textContent('#detail')), 'election-map: 2022 Taipei mayor result is shown');
  await p.click('#rounds a:text-is("2009／2010")');
  await p.waitForFunction(() => decodeURIComponent(location.hash) === '#2009-2010/臺北市', null, { timeout: 15000 });
  await p.goto(base + encodeURI('election-map/#2009-2010/桃園市/中壢區'));
  await p.locator('#detail h2', { hasText: '當年為中壢市' }).waitFor({ timeout: 15000 });
  check(true, 'election-map: 2009/2010 shows the old town name');
  await p.click('#rounds a:text-is("2026")');
  await p.waitForFunction(() => decodeURIComponent(location.hash) === '#桃園市/中壢區', null, { timeout: 15000 });
  await p.locator('#seg .tile[data-k="ref"]').waitFor({ timeout: 15000 });
  check(true, 'election-map: back to 2026 keeps the town and brings back the referendum layer');
  await p.goto(base + encodeURI('election-map/#議員/2018/臺北市/第1選舉區//D'));
  await p.locator('#vCouncil .rbars').waitFor({ timeout: 15000 });
  check(/當選/.test(await p.textContent('#vCouncil .rbars')), 'election-map: 2018 council district shows official winners');
  check((await p.textContent('#headline')).includes('2018'), 'election-map: council headline names the round');
  clean(p, 'election-map past rounds');

  // ---- president-map: county → town → village and polling stations; switching year keeps the place
  p = await page();
  await p.goto(base + encodeURI('president-map/#2024/臺北市/大安區'));
  await p.locator('#detail h2', { hasText: '大安區' }).waitFor({ timeout: 15000 });
  check((await p.textContent('#rounds a[aria-current="true"] .yy')) === '2024', 'president-map: #2024 selects 2024');
  check(await p.locator('#cands .cand').count() === 3, 'president-map: 2024 has a card for each of the 3 tickets');
  check(await p.locator('#map path.u.v').count() > 40, 'president-map: a town shows its villages on the map');
  check(await p.locator('#detail table').nth(2).locator('tbody tr').count() > 50, 'president-map: the town lists its polling stations');
  await p.locator('#list .brow').first().click();
  await p.waitForFunction(() => decodeURIComponent(location.hash).split('/').length === 4, null, { timeout: 15000 });
  check(/的投開票所/.test(await p.textContent('#detail')), 'president-map: picking a village filters the polling stations');
  await p.click('#rounds a:has(.yy:text-is("2000"))');
  await p.locator('#detail h2', { hasText: '2000' }).waitFor({ timeout: 15000 });
  check(decodeURIComponent(await p.evaluate(() => location.hash)) === '#2000/臺北市/大安區', 'president-map: switching year keeps the town');
  check(/宋楚瑜/.test(await p.textContent('#cands')), 'president-map: 2000 shows its five tickets');
  await p.goto(base + encodeURI('president-map/#2004/新北市'));
  await p.locator('#detail h2', { hasText: '新北市' }).waitFor({ timeout: 15000 });
  check(/當年為臺北縣/.test(await p.textContent('#detail .sub')), 'president-map: 2004 notes the old county name');
  await p.click('#vtog');
  await p.waitForFunction(() => document.querySelectorAll('#map path.u.v').length > 500, null, { timeout: 15000 });
  check(true, 'president-map: the village toggle shows every village in the county');
  // national view uses the counties of the time: 25 before the 2010 mergers, 22 after
  await p.goto(base + encodeURI('president-map/#1996'));
  await p.locator('#detail h2', { hasText: '1996' }).waitFor({ timeout: 15000 });
  check(await p.locator('#map path.u.c').count() === 25 && /臺中縣/.test(await p.textContent('#list')) && /臺北縣/.test(await p.textContent('#list')),
    'president-map: 1996 shows the 25 counties of the time (臺北縣, 臺中縣 and 臺中市 apart)');
  check(/1996 首屆總統直選/.test(await p.textContent('#headline')) && await p.locator('#cands .cand.won .ribbon').count() === 1, 'president-map: 1996 banner and the winner\'s card');
  await p.click('#modes [data-m="heat"]');
  check(await p.locator('#heat .pill[aria-pressed="true"]').count() === 1, 'president-map: heat mode picks a candidate');
  await p.click('#modes [data-m="win"]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check(csv.split('\n').length > 26 && csv.includes('臺中縣') && csv.includes('5813699'), 'president-map: CSV export has the county table');
  await p.goto(base + encodeURI('president-map/#2016'));
  await p.locator('#detail h2', { hasText: '2016' }).waitFor({ timeout: 15000 });
  check(await p.locator('#map path.u.c').count() === 22 && !/臺北縣|桃園縣/.test(await p.textContent('#list')), 'president-map: 2016 shows the 22 current counties');
  // review screenshots (desktop and phone width)
  const pmShot = async (name) => {
    if (!process.env.SMOKE_SHOTS) return;
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `president-map-${name}.png`), fullPage: true });
  };
  for (const [w, hh] of [[1280, 900], [390, 844]]) {
    await p.setViewportSize({ width: w, height: hh });
    for (const hash of ['1996', '2024', '2008/臺中市']) {
      await p.goto(base + encodeURI('president-map/#' + hash));
      await p.locator('#detail h2', { hasText: hash.slice(0, 4) }).waitFor({ timeout: 15000 });
      check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `president-map #${hash} at ${w}px: no sideways scrolling`);
      await pmShot(`${hash === '2008/臺中市' ? '2008-taichung' : hash}-${w}`);
    }
  }
  clean(p, 'president-map');

  // ---- ancient-world what-if: a year after 1500 waits for the later data file, then picks the polity from the URL
  p = await page();
  await p.goto(base + 'ancient-world/whatif.html?year=1700&polity=qing');
  await p.waitForFunction(() => document.getElementById('polity').value === 'qing', null, { timeout: 30000 }).catch(() => {});
  check(await p.evaluate(() => document.getElementById('polity').value) === 'qing', 'whatif ?year=1700: 1501～1800 data loads and the polity from the URL is selected');
  clean(p, 'whatif ?year=1700');

  // ---- ancient-world what-if: two rounds against the mock API, undo, resume after reload
  p = await page();
  await p.goto(base + 'ancient-world/whatif.html?year=-200&polity=western_han');
  await p.evaluate((b) => localStorage.setItem('aw-whatif-settings', JSON.stringify({ base: b })), base + 'mock-llm/v1');
  await p.reload();
  await p.waitForFunction(() => !document.getElementById('start').disabled, null, { timeout: 15000 });
  check(await p.inputValue('#polity') === 'western_han', 'whatif: ?year=&polity= preselects the polity');
  check((await p.locator('#refBox li').count()) > 3, 'whatif: reference list shows neighbours and events');
  await p.click('#presets .chip >> nth=0');
  await p.click('#start');
  await p.waitForSelector('#log .round', { timeout: 15000 });
  await p.waitForFunction(() => document.getElementById('live').hidden, null, { timeout: 15000 });
  check((await p.locator('#options .opt').count()) === 3, 'whatif: opening shows 3 options');
  check(await p.isVisible('#statusBox'), 'whatif: status panel shown');
  check(llmRequests[0] && llmRequests[0].model === 'mock-qwen' && llmRequests[0].stream === true, 'whatif: picks the first non-embedding model and streams');
  check(llmRequests[0] && llmRequests[0].messages[0].role === 'system' && /西漢/.test(llmRequests[0].messages[0].content), 'whatif: system prompt carries the setup');
  await p.click('#options .opt >> nth=1');
  check(await p.inputValue('#decision') === '集中精兵突圍', 'whatif: clicking an option fills the decision');
  await p.click('#send');
  await p.waitForFunction(() => document.querySelectorAll('#log .round').length === 2 && document.getElementById('live').hidden, null, { timeout: 15000 });
  const r2 = await p.locator('#log .round >> nth=1').innerText();
  check(/集中精兵突圍/.test(r2) && /西元前 199 年/.test(r2) && !/先想想局勢/.test(r2), 'whatif: round 2 shows the decision and year, hides thinking');
  const sent = llmRequests[1] && llmRequests[1].messages.map((m) => m.role).join(',');
  check(sent === 'system,user,assistant,user', `whatif: round 2 sends the history (${sent})`);
  const turn = llmRequests[1] ? String(llmRequests[1].messages.slice(-1)[0].content) : '';
  check(/大事記/.test(turn) && /現在是西元前 200 年/.test(turn) && llmRequests.length === 2, 'whatif: round 2 carries the timeline and the current date, no rewrite needed');
  await p.click('#undo');
  check((await p.locator('#log .round').count()) === 1, 'whatif: undo removes the last round');
  await p.reload();
  await p.waitForSelector('#resumeBox:not([hidden])', { timeout: 15000 });
  await p.click('#resume');
  check((await p.locator('#log .round').count()) === 1, 'whatif: resumes the saved game after reload');
  check(await p.evaluate(() => !window.__xss && !document.querySelector('img[src="x"]')), 'whatif: model output never runs as HTML');
  clean(p, 'whatif');
  for (const [name, url] of [['whatif ?polity=constructor', 'ancient-world/whatif.html?year=constructor&polity=constructor']]) {
    p = await page();
    await p.goto(base + url);
    await p.waitForTimeout(1500);
    check(p.errors.length === 0, `${name}: no page errors ${p.errors.length ? JSON.stringify(p.errors.slice(0, 2)) : ''}`);
  }

  // ---- bus map (main, beta, gamma): with MapLibre and the open data blocked the page still runs and says why
  for (const [name, dir] of [['bus main', 'taipei-bus-pulse/'], ['bus beta', 'taipei-bus-pulse-beta/'], ['bus gamma', 'taipei-bus-pulse-gamma/']]) {
    p = await page();
    await p.goto(base + dir);
    await p.waitForSelector('#map-note:not([hidden])', { timeout: 15000 });
    check(/地圖無法顯示/.test(await p.innerText('#map-note')), `${name}: says the map is unavailable instead of hanging`);
    {
      // 捷運站資訊卡 (gamma, beta since 2026-12-23, main since 2026-12-26): typing a station name lists it; choosing it opens the card
      await p.fill('#search', '台北車站');
      await p.waitForSelector('#results button[data-mrt]', { timeout: 15000 });
      await p.click('#results button[data-mrt]');
      await p.waitForSelector('#mrt-card:not([hidden]) .mrt-times tbody tr', { timeout: 15000 });
      check((await p.locator('#mrt-card .mrt-times tbody tr').count()) >= 4, `${name}: station card lists trains each way`);
      check((await p.locator('#mrt-card .mrt-exits button').count()) >= 4, `${name}: station card lists the exits`);
      check(await p.locator('#mrt-card .mrt-bars').count() === 1, `${name}: station card draws the hourly riders`);
    }
    check(p.errors.length === 0, `${name}: no page errors ${p.errors.length ? JSON.stringify(p.errors.slice(0, 2)) : ''}`);
  }
  // 資料分析 page (main since 2026-12-23, beta, gamma): draws the three committed result files
  for (const [name, dir] of [['bus main', 'taipei-bus-pulse/'], ['bus beta', 'taipei-bus-pulse-beta/'], ['bus gamma', 'taipei-bus-pulse-gamma/']]) {
    p = await page();
    await p.goto(base + dir + 'analysis.html');
    await p.waitForSelector('#own-kpis .kpi', { timeout: 15000 });
    await p.waitForSelector('#err-length svg', { timeout: 15000 });
    await p.waitForSelector('#bun-route svg', { timeout: 15000 });
    check(await p.locator('#notice').isHidden(), `${name} analysis: all result files load`);
    await p.click('#err-h button[data-h="10"]');
    check(/10 分鐘/.test(await p.innerText('#err-h [aria-pressed="true"]')), `${name} analysis: horizon picker switches`);
    {
      // 路線健檢 (gamma, beta since 2026-12-23, main since 2026-12-24): opens on 307 with plain-word lines and the per-window table
      await p.waitForSelector('#rc-body .rc-say li', { timeout: 15000 });
      check(/307/.test(await p.innerText('#rc-body .bun-head')), `${name} analysis: route card shows 307`);
      check((await p.locator('#rc-body table tbody tr').count()) > 0, `${name} analysis: route card table`);
      // 表定和實際班距 and 實際平均等車時間 (gamma, beta 2026-12-23, main 2026-12-24): figures and route lists
      await p.waitForSelector('#hw-kpis .kpi', { timeout: 15000 });
      await p.waitForSelector('#hw-bins svg', { timeout: 15000 });
      check((await p.locator('#hw-worst table tbody tr').count()) > 0, `${name} analysis: headway route list`);
      await p.waitForSelector('#wt-kpis .kpi', { timeout: 15000 });
      check((await p.locator('#wt-worst table tbody tr').count()) > 0, `${name} analysis: wait route list`);
    }
    {
      // 白話摘要 (gamma, beta since 2026-12-23, main since 2026-12-24): hidden until a summary.json is committed (scripts/llm_summary.py)
      check(await p.locator('#ai-summary').isHidden() || /白話摘要/.test(await p.innerText('#ai-summary')), `${name} analysis: summary box hidden or filled`);
    }
    clean(p, `${name} analysis`);
  }

  // ---- library (燃燒書庫): pick books, read one, download one file or a ZIP of several
  p = await page();
  await p.setViewportSize({ width: 360, height: 740 });
  await p.goto(base + 'library/');
  await p.waitForSelector('[data-id] .cover');
  const nBooks = await p.locator('[data-id]').count();
  check(nBooks >= 5 && await p.isHidden('#tray'), `library: books on the shelf, nothing picked (${nBooks})`);
  check(await p.evaluate(() => document.documentElement.scrollWidth) <= 360, 'library: no sideways scroll at 360 px');
  await p.click('[data-id="rails-of-empire"] .pick');
  const [libOne] = await Promise.all([p.waitForEvent('download'), p.click('#get')]);
  check(libOne.suggestedFilename() === 'rails-of-empire-SPEC.md' &&
    fs.readFileSync(await libOne.path()).equals(fs.readFileSync(path.join(ROOT, 'library/books/rails-of-empire.md'))), 'library: one book downloads as its .md file');
  await p.click('#all');
  const [libZip] = await Promise.all([p.waitForEvent('download'), p.click('#get')]);
  const lz = path.join(tmp, 'library.zip');
  await libZip.saveAs(lz);
  // Python's zipfile checks the directory and every CRC
  const lzNames = JSON.parse(require('child_process').execFileSync('python3', ['-I', '-c',
    'import sys,json,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps(z.namelist()))', lz], { encoding: 'utf8' }));
  check(lzNames.length === nBooks && lzNames.includes('chokepoint-lab/SPEC.md'), `library: ZIP holds every picked book (${lzNames.length})`);
  await p.click('[data-id="taiwan-transport-atlas"] .cover');
  await p.waitForSelector('#r-text h2');
  check(p.url().endsWith('#taiwan-transport-atlas') && (await p.locator('#r-text table').count()) > 5 && await p.isVisible('#r-copy'), 'library: a book opens with its text, tables and first prompt');
  check(await p.evaluate(() => document.querySelector('.book-open').scrollWidth) <= 360, 'library: open book has no sideways scroll at 360 px');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#reader').open && !location.hash);
  clean(p, 'library');

  // ---- horoscope (星象日報): 360 px without sideways scroll, keyboard, reduced motion,
  // birth chart computed offline with no network request, same results after a reload
  p = await page();
  await p.setViewportSize({ width: 360, height: 740 });
  await p.goto(base + 'horoscope/');
  await p.waitForSelector('[data-sign="0"]');
  check(await p.isHidden('#today-body') && await p.evaluate(() => {
    const r = document.querySelector('[data-sign="11"]').getBoundingClientRect(); return r.bottom <= innerHeight;
  }), 'horoscope: first visit shows all 12 signs on the first screen and no reading');
  await p.click('[data-sign="9"]');
  await p.waitForSelector('#sign-reading .para');
  check(await p.isHidden('#sign-picker') && (await p.locator('#sign-reading .do-dont dd').count()) === 2, 'horoscope: picking a sign shows its reading with 宜 and 不宜');
  check((await p.locator('#sign-reading .para').count()) === 3, 'horoscope: three paragraphs for the chosen sign');
  // SMOKE_SHOTS (optional): folder for review screenshots, uploaded by CI as an artifact
  const shot = async (pg, name) => {
    if (!process.env.SMOKE_SHOTS) return;
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    await pg.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `horoscope-${name}.png`), fullPage: true });
  };
  await p.evaluate(() => document.querySelector('#sign-reading details').open = true);
  await shot(p, 'today-360');
  check(/沒有科學證據支持其預測力/.test(await p.innerText('.site-footer')), 'horoscope: footer disclaimer');
  const readAll = () => p.evaluate(() => [...Array(12).keys()].map((s) => {
    document.querySelector(`[data-sign="${s}"]`).click();
    return document.querySelector('#today-body').innerText;
  }).join('|'));
  const firstRun = await readAll();
  await p.reload();
  await p.waitForSelector('#sign-reading .para');
  check(/雙魚座/.test(await p.innerText('#sign-name')), 'horoscope: the last sign is remembered after a reload');
  check(firstRun === await readAll(), 'horoscope: the 12 signs are identical after a reload');
  await p.focus('#change-sign');
  await p.keyboard.press('Enter');
  await p.focus('[data-sign="3"]');
  await p.keyboard.press('Enter');
  check(/巨蟹座/.test(await p.innerText('#sign-name')), 'horoscope: sign picker works from the keyboard');
  await p.focus('#sign-reading details summary');
  await p.keyboard.press('Enter');
  check(await p.locator('#sign-reading details').first().evaluate((d) => d.open), 'horoscope: 為什麼？ opens from the keyboard');
  for (const r of ['today', 'chart', 'dict', 'how']) {
    await p.goto(base + 'horoscope/#' + r);
    await p.waitForTimeout(100);
    const w = await p.evaluate(() => document.documentElement.scrollWidth);
    check(w <= 360, `horoscope #${r}: no sideways scroll at 360 px (${w})`);
  }
  await p.goto(base + 'horoscope/#chart');
  await p.waitForSelector('#b-date');
  const reqs = [];
  p.on('request', (r) => reqs.push(r.url()));
  await p.context().setOffline(true);
  await p.fill('#b-date', '1990-01-01');
  await p.fill('#b-time', '12:00');
  await p.selectOption('#b-city', 'taipei');
  await p.click('#birth-form button[type="submit"]');
  await p.waitForSelector('#natal-table tbody tr');
  const natal = await p.innerText('#natal-table');
  check(/土星\s+摩羯座[^\n]*第 10 宮/.test(natal), 'horoscope: offline birth chart puts Saturn in house 10');
  check((await p.locator('#wheel svg').count()) === 1 && (await p.locator('#personal-reading .para').count()) === 3, 'horoscope: wheel and personal reading drawn');
  check(reqs.length === 0, `horoscope: no network request while entering birth data (${reqs.length})`);
  check(!p.url().includes('1990'), 'horoscope: birth data stays out of the URL');
  check(await p.evaluate(() => Object.keys(localStorage).join() === 'xingxiang.sign.v1' && localStorage['xingxiang.sign.v1'] === '3'), 'horoscope: only the sign is stored without 記住我');
  await p.click('#b-clear');
  check(await p.evaluate(() => localStorage.length === 0 && !document.querySelector('#sign-picker').hidden), 'horoscope: clearing removes the sign and returns to the first-visit view');
  await p.click('#birth-form button[type="submit"]');
  check(/出生日期/.test(await p.innerText('#form-error')), 'horoscope: the form is empty after clearing');
  await p.fill('#b-date', '1990-01-01');
  await p.click('#birth-form button[type="submit"]');
  await p.waitForSelector('#natal-table tbody tr');
  const w2 = await p.evaluate(() => document.documentElement.scrollWidth);
  check(w2 <= 360, `horoscope: no sideways scroll with the chart drawn (${w2})`);
  await shot(p, 'chart-360');
  await p.setViewportSize({ width: 1280, height: 900 });
  await shot(p, 'chart-1280');
  await p.context().setOffline(false);
  clean(p, 'horoscope');
  const rm = await browser.newContext({ reducedMotion: 'reduce' });
  const q = await rm.newPage();
  await q.goto(base + 'horoscope/');
  await q.click('[data-sign="9"]');
  await q.waitForSelector('#sign-reading .para');
  check(await q.evaluate(() => getComputedStyle(document.querySelector('.card')).animationName) === 'none', 'horoscope: no animation with reduced motion');
  await q.setViewportSize({ width: 1280, height: 900 });
  await shot(q, 'today-1280');
  await q.goto(base + 'horoscope/#dict');
  await shot(q, 'dict-1280');
  await rm.close();

  // ---- government simulator: a whole year on a 375 px phone, a snap election, then resume from the browser save
  p = await page();
  await p.setViewportSize({ width: 375, height: 740 });
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth);
  await p.goto(base + 'government-sim/');
  await p.waitForSelector('.hero');
  const enterCode = async (code) => { await p.fill('#code', code); await p.click('.code-row .plain'); };
  await enterCode('nope');
  check((await p.locator('.codes .switch').count()) === 0, 'government-sim: a wrong code unlocks nothing');
  await enterCode(' menu ');
  check((await p.locator('.codes .switch[aria-checked="true"]').count()) === 1, 'government-sim: a code unlocks the cheat menu');
  await enterCode('下雪');
  check(await p.evaluate(() => document.documentElement.classList.contains('fx-snow') && document.querySelectorAll('.fx-layer i').length > 0), 'government-sim: a Chinese code turns on the snow effect');
  check(/特效/.test(await p.innerText('.codes .modes')), 'government-sim: unlocked codes show their kind');
  await p.click('.codes .switch[data-mode="snow"]');
  check(await p.evaluate(() => !document.documentElement.classList.contains('fx-snow') && document.querySelectorAll('.fx-layer i').length === 0), 'government-sim: an effect can be switched off');
  await p.click('[data-option="activist"]');
  let widest = await wide();
  await p.click('.bar .primary');
  await p.click('#group-elderly');
  check((await p.locator('[id^="share-"]').count()) === 7, 'government-sim: a seventh group can be added');
  await p.click('[aria-label="人口預設"] .chip:nth-child(3)');
  const sum = await p.evaluate(() => [...document.querySelectorAll('[id^="share-"]')].reduce((t, i) => t + Number(i.value), 0));
  check(sum === 100, `government-sim: population adds up to 100 (${sum})`);
  widest = Math.max(widest, await wide());
  await p.click('.bar .primary');
  check((await p.locator('.seat-art .seat').count()) === 113, 'government-sim: 113 seats drawn by default');
  await p.click('#parties-polarized');
  check((await p.locator('.party-row').count()) === 7 && (await p.locator('.seat-art .seat').count()) === 113, 'government-sim: a seven-party system keeps 113 seats');
  widest = Math.max(widest, await wide());
  await p.click('.bar .primary');
  await p.click('#dlc-war');
  check((await p.locator('.hero .cover-war').count()) === 1, 'government-sim: picking a DLC adds to the cover');
  check(await p.locator('.hero .scene > :last-child').evaluate((el) => el.classList.contains('cover')), 'government-sim: DLC effects sit on the top layer');
  widest = Math.max(widest, await wide());
  await p.click('.bar .primary');
  // 突發事件沒處理完不能送出；選戰期間提案在另一個分頁。
  const tab = (id) => p.click(`#tab-${id}`);
  const settleEvents = async () => {
    while (await p.locator('#event').count()) await p.locator('#event .choices button').first().click();
  };
  check((await p.locator('.status .cover-war').count()) === 1, 'government-sim: picked DLCs show in the game header');
  check(await p.locator('#tab-net[aria-current]').count() === 1 && (await p.locator('.net-list li').count()) === 8, 'government-sim: the policy web opens first with eight inherited laws');
  await p.locator('.net-list li button').first().click();
  await p.click('.law-dialog #law-level-2');
  await p.locator('.net-list li button').first().click();
  check(await p.locator('.law-dialog .ordered').isVisible(), 'government-sim: a law can be strengthened');
  await p.click('.law-dialog #law-level-1');
  check((await p.locator('dialog[open]').count()) === 0 && !/月底改成/.test(await p.innerText('.net-list')), 'government-sim: the order can be cancelled');
  await tab('society');
  check(await p.locator('.radar').isVisible(), 'government-sim: polarization radar is drawn');
  await tab('cabinet');
  check((await p.locator('.ministers li').count()) === 6, 'government-sim: six ministers listed');
  await tab('economy');
  check((await p.locator('.rescue [id^="rescue-"]').count()) === 5 && await p.locator('#rescue-imf').isDisabled() && !(await p.locator('#rescue-amnesty').isDisabled()), 'government-sim: fiscal rescues listed, the IMF only when in debt');
  await tab('parliament');
  const capital = () => p.innerText('.parliament .now-line strong').then(Number);
  const start = await capital();
  await p.click('#lobby-caucus');
  check((await capital()) < start && /遊說 \+3 票/.test(await p.innerText('.parliament')), 'government-sim: lobbying buys votes with political capital');
  await tab('bills');
  await p.locator('.card').first().click();
  await p.click('.menu summary');
  await p.click('.open-cheats');
  await p.click('[data-cheat="support-up"]');
  await p.click('.cheats .primary');
  check((await p.locator('.card[aria-pressed="true"]').count()) === 1, 'government-sim: cheating keeps the chosen policies');
  await p.locator('.card').first().click();
  for (let m = 1; m <= 12; m++) {
    await p.waitForSelector('.desk');
    await settleEvents();
    if (await p.locator('#tab-bills').count()) await tab('bills');
    const cards = p.locator('.card');
    for (let i = 0; i < 5; i++) await cards.nth(((await cards.count()) - 1) - i).click();
    widest = Math.max(widest, await wide());
    await p.click('.bar .primary');
    await p.waitForSelector('.voices li');
    widest = Math.max(widest, await wide());
    if (m < 12) await p.click('.bar .primary');
  }
  await p.click('.menu summary');
  await p.click('.open-timeline');
  await p.locator('#moment').fill('0');
  check(/第 1 年 1 月/.test(await p.innerText('.moment')) && await p.locator('.curve').isVisible(), 'government-sim: the timeline goes back to the first month');
  widest = Math.max(widest, await wide());
  await p.click('dialog .primary');
  check(/第 1 年 12 月月報/.test(await p.innerText('h1')), 'government-sim: played 12 months');
  await p.click('.menu summary');
  await p.click('.snap');
  await p.click('dialog .primary');
  for (let m = 1; m <= 2; m++) {
    await p.waitForSelector('.campaign');
    await settleEvents();
    if (m === 1) {
      check((await p.locator('.area').count()) === 12, 'government-sim: campaign map has 12 districts');
      const before = parseFloat(await p.innerText('.big'));
      await p.locator('.area').first().click();
      await p.click('.district .primary');
      check(parseFloat(await p.innerText('.big')) > before, 'government-sim: a campaign stop raises the projection');
    }
    widest = Math.max(widest, await wide());
    await tab('bills');
    for (let i = 0; i < 5; i++) await p.locator('.card').nth(i).click();
    await p.click('.bar .primary');
    if (m === 1) await p.click('.bar .primary');
  }
  await p.click('.night > .plain');
  const night = await p.innerText('.night .race');
  check(/你贏了|你輸了/.test(night) && (await p.locator('.night .seat').count()) === 113, 'government-sim: election night shows a result');
  widest = Math.max(widest, await wide());
  check(widest <= 375, `government-sim: no sideways scroll (${widest})`);
  await p.reload();
  if (/你贏了/.test(night)) await p.click('.hero .primary');
  check((/你贏了/.test(night) ? /第 2 年 2 月月報/ : /政府模擬器/).test(await p.innerText('h1')), 'government-sim: resumes from the browser save');
  clean(p, 'government-sim');

  // ---- government simulator: all fifteen DLCs and the new leaders and scenarios, on the same 375 px phone
  p = await page();
  await p.setViewportSize({ width: 375, height: 740 });
  await p.goto(base + 'government-sim/');
  await p.waitForSelector('.hero');
  check((await p.locator('[data-option="diplomat"]').count()) === 1 && (await p.locator('[data-option="isolation"]').count()) === 1, 'government-sim: new leaders and scenarios on the first step');
  await p.click('[data-option="diplomat"]');
  for (let i = 0; i < 3; i++) await p.click('.bar .primary');
  check(/可以玩/.test(await p.innerText('#dlc-diplomacy')) && /可以玩/.test(await p.innerText('#dlc-war')) && /可以玩/.test(await p.innerText('#dlc-intel')) && /可以玩/.test(await p.innerText('#dlc-rivalry')) && /可以玩/.test(await p.innerText('#dlc-culture')) && /可以玩/.test(await p.innerText('#dlc-local')) && /可以玩/.test(await p.innerText('#dlc-bank')) && /可以玩/.test(await p.innerText('#dlc-energy')) && /可以玩/.test(await p.innerText('#dlc-census')) && /可以玩/.test(await p.innerText('#dlc-court')) && /可以玩/.test(await p.innerText('#dlc-rebels')) && /可以玩/.test(await p.innerText('#dlc-develop')) && /可以玩/.test(await p.innerText('#dlc-crime')) && !/製作中/.test(await p.innerText('main')), 'government-sim: all fifteen DLCs are marked playable');
  await p.click('#dlc-diplomacy');
  await p.click('#dlc-arms');
  await p.click('#dlc-office');
  await p.click('#dlc-war');
  await p.click('#dlc-intel');
  await p.click('#dlc-rivalry');
  await p.click('#dlc-culture');
  await p.click('#dlc-local');
  await p.click('#dlc-bank');
  await p.click('#dlc-energy');
  await p.click('#dlc-census');
  await p.click('#dlc-court');
  await p.click('#dlc-rebels');
  await p.click('#dlc-develop');
  await p.click('#dlc-crime');
  await p.click('#start-game');
  if (await p.locator('#start-game').count()) await p.click('#start-game');
  while (await p.locator('#event').count()) await p.locator('#event .choices button').first().click();
  await p.click('#tab-world');
  check(await p.locator('#diplomacy-panel').isVisible() && (await p.locator('#diplomacy-panel [id^="target-"]').count()) === 2, 'government-sim: the diplomacy panel lists the neighbours');
  await p.click('#envoy-east');
  check(await p.locator('#envoy-east').isDisabled(), 'government-sim: the foreign minister travels once a month');
  check(await p.locator('#arms-panel').isVisible() && (await p.locator('#arms-panel .media li').count()) >= 10, 'government-sim: the arms panel shows force, branches and loyalty');
  await p.click('#arms-budget-up');
  check(await p.locator('#arms-budget-down').isDisabled(), 'government-sim: the defense budget changes once a month');
  check(await p.locator('#war-panel').isVisible() && (await p.locator('#war-panel [id^="war-declare-"]').count()) === 4, 'government-sim: the war panel offers four war goals');
  check(await p.locator('#war-declare-claim').isDisabled(), 'government-sim: a calm border does not allow a war');
  check((await wide()) <= 375, 'government-sim: the diplomacy, arms and war panels fit a phone');
  check(await p.locator('#rebels-panel').isVisible() && (await p.locator('#rebels-panel .fronts li').count()) >= 1, 'government-sim: the civil war panel sits under the war panel and lists the rebel fronts');
  await p.click('#rebels-hearts');
  check(await p.locator('#rebels-hearts').isDisabled(), 'government-sim: each civil war move once a month');
  check((await wide()) <= 375, 'government-sim: the civil war panel fits a phone');
  await p.click('#tab-cabinet');
  check(await p.locator('#office-panel').isVisible(), 'government-sim: the office panel sits under the cabinet');
  await p.click('#office-speech');
  check(await p.locator('#office-fund').isDisabled(), 'government-sim: a one-level office has one move a month');
  check(await p.locator('#intel-panel').isVisible(), 'government-sim: the intelligence panel sits under the cabinet');
  await p.click('#intel-forecast');
  await p.click('#intel-counter');
  check(await p.locator('#intel-graft').isDisabled(), 'government-sim: the intelligence bureau has two moves a month');
  check((await wide()) <= 375, 'government-sim: the office and intelligence panels fit a phone');
  check(await p.locator('#crime-panel').isVisible() && (await p.locator('#crime-panel .gangs li').count()) === 5, 'government-sim: the crime panel sits under the intelligence panel and lists where gangs reach deepest');
  const crimeFree = p.locator('#crime-panel button.chip:not([disabled])');
  if (await crimeFree.count()) {
    const crimeMove = await crimeFree.first().getAttribute('id');
    await p.click(`#${crimeMove}`);
    check(await p.locator(`#${crimeMove}`).isDisabled(), 'government-sim: each crime move once a month');
  } else check(/政治資本不足/.test(await p.innerText('#crime-panel')), 'government-sim: crime moves wait for political capital');
  check((await wide()) <= 375, 'government-sim: the crime panel fits a phone');
  await p.click('#tab-parliament');
  check(await p.locator('#rivalry-panel').isVisible(), 'government-sim: the party rivalry panel sits in the parliament tab');
  await p.click('#rivalry-fundraise');
  check(await p.locator('#rivalry-organize').isDisabled(), 'government-sim: one party chore a month');
  check((await wide()) <= 375, 'government-sim: the rivalry panel fits a phone');
  check(await p.locator('#court-panel').isVisible() && (await p.locator('#court-panel .bench li').count()) >= 9, 'government-sim: the court panel sits in the parliament tab and lists every seat');
  check(await p.locator('#court-nominate-loyal').isDisabled(), 'government-sim: no nomination without a vacancy');
  await p.click('#court-attack');
  check(await p.locator('#court-attack').isDisabled(), 'government-sim: the court is attacked at most once a month');
  check((await wide()) <= 375, 'government-sim: the court panel fits a phone');
  await p.click('#tab-regions');
  check(await p.locator('#local-panel').isVisible() && (await p.locator('#local-panel .media li').count()) >= 4, 'government-sim: the local autonomy panel lists the regions with a strong identity');
  const localMove = await p.locator('#local-panel button.chip:not([disabled])').first().getAttribute('id');
  await p.click(`#${localMove}`);
  check(await p.locator(`#${localMove}`).isDisabled(), 'government-sim: one local move per region a month');
  check((await wide()) <= 375, 'government-sim: the local autonomy panel fits a phone');
  await p.click('#tab-society');
  check(await p.locator('#culture-panel').isVisible() && (await p.locator('#culture-panel .media li').count()) >= 10, 'government-sim: the culture panel lists both generations of each group');
  await p.click('#culture-heat');
  check(await p.locator('#culture-cool').isDisabled(), 'government-sim: culture salience changes once a month');
  check((await wide()) <= 375, 'government-sim: the culture panel fits a phone');
  check(await p.locator('#census-panel').isVisible() && (await p.locator('#census-panel [id^="census-quota-"]').count()) === 8, 'government-sim: the population panel sits in the society tab with four immigration quotas');
  await p.click('#census-rate-up');
  check(await p.locator('#census-rate-up').isDisabled() && await p.locator('#census-rate-down').isDisabled(), 'government-sim: the pension contribution rate changes once a month');
  check((await wide()) <= 375, 'government-sim: the population panel fits a phone');
  await p.click('#tab-economy');
  check(await p.locator('#bank-panel').isVisible() && (await p.locator('#rate-raise').count()) === 0 && (await p.locator('#bank-panel [id^="bank-regime-"]').count()) === 4, 'government-sim: the central bank panel sits in the economy tab and sets the rates');
  await p.click('#bank-controls');
  check(await p.locator('#bank-controls').isDisabled(), 'government-sim: capital controls change once a month');
  check((await wide()) <= 375, 'government-sim: the central bank panel fits a phone');
  check(await p.locator('#energy-panel').isVisible() && (await p.locator('#energy-panel [id^="energy-build-"]').count()) === 5 && (await p.locator('#energy-panel [id^="energy-retire-"]').count()) === 3, 'government-sim: the energy panel sits in the economy tab with five kinds of power plant');
  await p.click('#energy-subsidy-down');
  check(await p.locator('#energy-subsidy-up').isDisabled() && await p.locator('#energy-subsidy-down').isDisabled(), 'government-sim: the power price subsidy changes once a month');
  check((await wide()) <= 375, 'government-sim: the energy panel fits a phone');
  check(await p.locator('#develop-panel').isVisible() && (await p.locator('#develop-panel [id^="develop-plan-"]').count()) === 6 && (await p.locator('#develop-panel .champions li').count()) >= 1, 'government-sim: the development panel sits under the energy panel with six plans and the national champions');
  const devFree = p.locator('#develop-panel button.chip:not([disabled])');
  if (await devFree.count()) {
    const devMove = await devFree.first().getAttribute('id');
    await p.click(`#${devMove}`);
    check(await p.locator(`#${devMove}`).isDisabled(), 'government-sim: each development move once a month');
  } else check(/政治資本不足/.test(await p.innerText('#develop-panel')), 'government-sim: development moves wait for political capital');
  check((await wide()) <= 375, 'government-sim: the development panel fits a phone');
  await p.click('#tab-bills');
  check((await p.locator('.card .dlc-tag').count()) > 0, 'government-sim: diplomacy cards show up among the proposals');
  check((await p.locator('.card .intel-note').count()) > 0, 'government-sim: the forecast shows hidden effects on the cards');
  clean(p, 'government-sim diplomacy');

  // ---- government simulator: a historical scenario opens with its own parliament, system and a dated event
  p = await page();
  await p.setViewportSize({ width: 375, height: 740 });
  await p.goto(base + 'government-sim/');
  await p.waitForSelector('.hero');
  check(/1930 年 3 月/.test(await p.innerText('[data-option="weimar1930"]')), 'government-sim: historical scenarios show their era');
  await p.click('[data-option="weimar1930"]');
  check((await p.locator('[data-option="weimar1930"][aria-pressed="true"]').count()) === 1 && (await p.locator('[aria-label="開局劇本"] [aria-pressed="true"]').count()) === 0, 'government-sim: picking a historical scenario clears the free start');
  await p.click('.bar .primary');
  await p.click('.bar .primary');
  check(/^國會 491 席/.test(await p.getAttribute('.seat-art svg', 'aria-label')) && (await p.locator('.party-row').count()) === 8, 'government-sim: the Weimar scenario draws the 1928 Reichstag');
  check(await p.locator('[data-option="presparl"]').isDisabled() && (await p.locator('[data-option="presparl"][aria-pressed="true"]').count()) === 1, 'government-sim: the scenario fixes the system of government');
  check((await wide()) <= 375, 'government-sim: the historical parliament fits a phone');
  await p.click('.bar .primary');
  await p.click('.bar .primary');
  await p.waitForSelector('#event');
  check(/史實・1930 年 3 月/.test(await p.innerText('#event .kicker')) && /總統內閣/.test(await p.innerText('#event h2')), 'government-sim: the first historical event opens with its date');
  check(/1930 年 3 月/.test(await p.innerText('.status')), 'government-sim: historical scenarios show the real month');
  await p.locator('#event .choices button').first().click();
  check((await p.locator('#event').count()) === 0 || !/總統內閣/.test(await p.innerText('#event h2')), 'government-sim: a historical event can be resolved');
  check((await wide()) <= 375, 'government-sim: the historical event fits a phone');
  clean(p, 'government-sim history');

  // ---- government simulator beta (desktop only): keyboard, windows, a vote and the monthly report at 1440 × 900
  p = await page();
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(base + 'government-sim/beta/');
  for (let i = 0; i < 6 && !(await p.locator('.shell').count()); i++) await p.locator('button.primary:visible').last().click();
  check((await p.locator('.stage .rule').count()) === 8 && (await p.locator('.deck .play').count()) === 10, 'government-sim beta: eight laws on the web, ten proposals in hand');
  for (const key of ['q', 'u', '1', '2']) await p.keyboard.press(key);
  check((await p.locator('.play[aria-pressed="true"]').count()) === 2 && (await p.locator('.stage .draft').count()) === 2, 'government-sim beta: keys pick proposals onto the web');
  check((await p.locator('.win').count()) === 2, 'government-sim beta: two windows open side by side');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.locator('.stage .rule:not(.draft)').first().click();
  await p.click('#law-level-2');
  check((await p.locator('.side .ordered').count()) === 1, 'government-sim beta: a law can be strengthened');
  await p.keyboard.press('Control+z');
  check((await p.locator('.side .ordered').count()) === 0, 'government-sim beta: the last decision can be undone');
  await p.keyboard.press('n');
  await p.waitForSelector('.vote-show');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.shell.report .voices li');
  await p.keyboard.press('n');
  check(/第 1 年 2 月/.test(await p.innerText('.top h1')), 'government-sim beta: played a month from the keyboard');
  await p.reload();
  await p.locator('button.primary', { hasText: '繼續' }).click();
  check(/第 1 年 2 月/.test(await p.innerText('.top h1')), 'government-sim beta: resumes from its own save');
  clean(p, 'government-sim beta');

  // ---- AML sandbox: build a tiny world in the worker, open the top alert, its flow graph, decide, report
  p = await page();
  await p.goto(base + 'aml-sandbox/');
  await p.waitForSelector('.world-form');
  await p.selectOption('select[name="preset"]', 'tiny');
  await p.fill('input[name="months"]', '1');
  await p.fill('input[name="instances"]', '6');
  await p.click('.world-form .primary');
  await p.waitForSelector('.tiles .tile-v', { timeout: 30000 });
  check(/藏進去的洗錢案/.test(await p.innerText('main')), 'aml-sandbox: the world is built in the worker');
  await p.click('.nav a[href="#/alerts"]');
  await p.waitForSelector('table.alerts tbody tr');
  check((await p.locator('table.alerts tbody tr').count()) > 0, 'aml-sandbox: the alert queue lists alerts');
  await p.locator('table.alerts tbody a').first().click();
  await p.waitForSelector('svg.flow');
  check((await p.locator('svg.flow g.node').count()) > 1, 'aml-sandbox: the case page draws the flow graph');
  const nodesBefore = await p.locator('svg.flow g.node').count();
  if (await p.locator('svg.flow g.node.clickable').count()) {
    await p.locator('svg.flow g.node.clickable').first().click();
    await p.waitForFunction(() => location.hash.includes('?x='));
    check((await p.locator('svg.flow g.node').count()) >= nodesBefore, 'aml-sandbox: a node expands one more hop');
  }
  const amlShot = async (name) => {
    if (!process.env.SMOKE_SHOTS) return;
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    await p.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `aml-sandbox-${name}.png`), fullPage: true });
  };
  await p.click('.flow-tabs a:nth-child(2)');
  await p.waitForSelector('svg.sankey');
  check((await p.locator('svg.sankey .sk-link').count()) > 0, 'aml-sandbox: the case page traces money into a Sankey diagram');
  await amlShot('case-sankey');
  await p.click('.flow-tabs a:nth-child(3)');
  await p.waitForSelector('svg.lanes');
  check((await p.locator('svg.lanes circle.tx').count()) > 0, 'aml-sandbox: the swimlane timeline draws the transactions');
  await amlShot('case-lanes');
  await p.click('.decide button[data-decision="申報"]');
  check(await p.locator('.reveal').isVisible(), 'aml-sandbox: deciding reveals the answer');
  await p.click('.nav a[href="#/report"]');
  await p.waitForSelector('.barlist');
  check(/判對/.test(await p.innerText('main')), 'aml-sandbox: the report counts the decision');
  await p.click('.all-inst summary');
  await p.locator('.all-inst a').first().click();
  await p.waitForSelector('svg.sankey');
  check(/整個案子的注入交易/.test(await p.innerText('main')) && (await p.locator('svg.sankey .sk-node').count()) > 1, 'aml-sandbox: an injected case is drawn as a whole-case Sankey diagram');
  await amlShot('instance-sankey');
  await p.click('.nav a[href="#/report"]');
  await p.waitForSelector('.barlist');
  await p.reload();
  await p.waitForSelector('.barlist', { timeout: 30000 });
  check(/判對/.test(await p.innerText('main')), 'aml-sandbox: the same world and decisions come back after a reload');
  // tuning lab: a slider recomputes in the worker, a sweep draws a curve, a version saves and exports
  await p.click('.nav a[href="#/tune"]');
  await p.waitForSelector('#tune-results .tiles');
  check((await p.locator('.rule-card').count()) === 24, 'aml-sandbox: the tuning lab lists every rule');
  check((await p.locator('table.heatmap td.hm').count()) > 0, 'aml-sandbox: the scenario × rule heat map has hits');
  await p.locator('input[data-action="tune-threshold"]').evaluate((el) => {
    el.value = '30';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await p.waitForFunction(() => document.querySelectorAll('svg.tradeoff .hist-pt').length >= 2, null, { timeout: 20000 });
  check(/30 分/.test(await p.innerText('.tn-toolbar')), 'aml-sandbox: moving a slider recomputes and adds a point to the trade-off curve');
  await p.selectOption('#sweep-target', 'R03:min_count');
  await p.click('[data-action="sweep"]');
  await p.waitForSelector('#sweep-results table.mini tbody tr', { timeout: 30000 });
  check((await p.locator('#sweep-results table.mini tbody tr').count()) >= 5, 'aml-sandbox: the parameter sweep draws a curve');
  await p.click('[data-action="version-save"]');
  check((await p.locator('[data-action="version-load"]').count()) === 1, 'aml-sandbox: a rule-set version is saved');
  const [amlDl] = await Promise.all([p.waitForEvent('download'), p.click('.tn-save [data-action="export"][data-format="yaml"]')]);
  check(/^aml-rules-\d+\.yaml$/.test(amlDl.suggestedFilename()), `aml-sandbox: the rule set exports as YAML (${amlDl.suggestedFilename()})`);
  await amlShot('tune');
  // game mode: a blue-team level with a decision budget, then the red-team sandbox on that world
  await p.click('.nav a[href="#/game"]');
  await p.waitForSelector('.level-card');
  check((await p.locator('.level-card').count()) >= 5, 'aml-sandbox: the game lists at least five blue-team levels');
  await p.click('[data-action="level-start"][data-level="L3"]');
  await p.waitForSelector('.game-live', { timeout: 30000 });
  check(await p.locator('input[data-action="answer"]').isDisabled(), 'aml-sandbox: answer mode is locked during a level');
  await p.click('.game-live a.button');
  await p.waitForSelector('table.alerts tbody tr');
  await p.locator('table.alerts tbody a').first().click();
  await p.waitForSelector('.decide');
  await p.click('.decide button[data-decision="申報"]');
  check(/已判定 1 \/ 20/.test(await p.innerText('.game-bar')), 'aml-sandbox: the level counts decisions against its budget');
  await p.click('.nav a[href="#/game"]');
  await p.click('[data-action="level-end"]');
  await p.waitForSelector('.game-result');
  check(/抓到的洗錢案/.test(await p.innerText('.game-result')) && !(await p.locator('input[data-action="answer"]').isDisabled()), 'aml-sandbox: ending a level reveals the score and unlocks answer mode');
  await amlShot('game-result');
  await p.click('.nav a[href="#/red"]');
  await p.waitForSelector('.red-steps');
  await p.click('[data-action="red-example"]');
  await p.click('[data-action="red-run"]');
  await p.waitForSelector('.red-result', { timeout: 30000 });
  check(/被抓到了/.test(await p.innerText('.red-result')), 'aml-sandbox: the red-team example plan runs against the rules and is caught');
  await p.click('[data-action="red-save"]');
  check((await p.locator('[data-action="red-load"]').count()) === 1, 'aml-sandbox: a red-team plan is saved as a scenario template');
  await amlShot('red');
  await p.click('.nav a[href="#/atlas"]');
  await p.waitForSelector('.atlas-card');
  check((await p.locator('.atlas-card').count()) === 25 && (await p.locator('.atlas-card svg.atlas-svg').count()) === 25, 'aml-sandbox: the scenario atlas lists 16 methods and 9 decoys with diagrams');
  await p.locator('.atlas-card a[href="#/atlas/S06"]').click();
  await p.waitForSelector('.atlas-big svg');
  check(/範本附錄/.test(await p.innerText('main')) && /在目前的世界裡/.test(await p.innerText('main')), 'aml-sandbox: an atlas page shows the typology references and examples from the current world');
  await amlShot('atlas');
  clean(p, 'aml-sandbox');

  // ---- mod workbench: mini demo data, the 1949 example project, map colours and tools, zip export
  // (its map is WebGL2; headless Chromium needs SwiftShader for that)
  const glBrowser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // ---- 台灣交通百年地圖: map, timeline, panel and shareable address (WebGL2, so it uses glBrowser too)
  p = await page(glBrowser);
  await p.goto(base + 'taiwan-transport-atlas/#year=1902&seg=trunk-qing-yangmei-hsinchu');
  await p.waitForSelector('#map canvas');
  check((await p.innerText('#panel h2')) === '楊梅—新竹', 'taiwan-transport-atlas: the address opens a segment');
  check(/已消失/.test(await p.innerText('#panel .status')), 'taiwan-transport-atlas: the 1893 line is gone in 1902');
  await p.fill('.track input', '1893');
  await p.waitForFunction(() => /營運中・年份有爭議/.test(document.querySelector('#panel .status').textContent));
  await p.waitForFunction(() => location.hash.includes('year=1893'));
  check(true, 'taiwan-transport-atlas: moving the timeline updates the status and the address');
  await p.click('#tab-1');
  check((await p.locator('#tabpanel-1 h4').count()) === 6, 'taiwan-transport-atlas: the policy file shows six fields');
  await p.locator('#tabpanel-1 .cite').first().click();
  check(await p.isVisible('#tabpanel-2 li:focus a'), 'taiwan-transport-atlas: a citation opens its source');
  clean(p, 'taiwan-transport-atlas');

  p = await page(glBrowser);
  await p.setViewportSize({ width: 1400, height: 900 });
  await p.goto(base + 'mod-workbench/');
  await p.waitForSelector('[data-action="demo"]');
  await p.click('[data-action="demo"]');
  await p.waitForSelector('.report');
  check(/州：3 個/.test(await p.innerText('.report')) && /解析成功/.test(await p.innerText('.report')), 'mod-workbench: reads the mini demo data');
  await p.click('[data-action="sample"]');
  await p.waitForSelector('.country-editor');
  check(/中華民國（ROC）/.test(await p.innerText('.country-editor h2')), 'mod-workbench: example project opens the ROC country');
  await p.click('[data-sub="flag"]');
  await p.waitForSelector('.flag-preview img');
  check((await p.locator('.flag-preview img').count()) === 4, 'mod-workbench: flag workshop previews three sizes');
  const wbShot = async (name) => {
    if (!process.env.SMOKE_SHOTS) return;
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    await p.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `mod-workbench-${name}.png`) });
  };
  await wbShot('flag');
  await p.click('#tab-map');
  await p.waitForSelector('.map-canvas');
  check((await p.locator('.map-tab .error').count()) === 0, 'mod-workbench: WebGL map starts');
  await p.waitForTimeout(400);
  // map pixel (x, y) of the 64×32 demo map → page position, and the colour drawn there
  const at = async (x, y) => p.evaluate(([mx, my]) => {
    const c = document.querySelector('.map-canvas');
    const r = c.getBoundingClientRect();
    const s = Math.min(r.width / 64, r.height / 32);
    const px = (r.width - 64 * s) / 2 + (mx + 0.5) * s, py = (r.height - 32 * s) / 2 + (my + 0.5) * s;
    const t = document.createElement('canvas');
    t.width = c.width; t.height = c.height;
    t.getContext('2d').drawImage(c, 0, 0);
    const d = t.getContext('2d').getImageData(Math.floor(px * c.width / r.width), Math.floor(py * c.height / r.height), 1, 1).data;
    return { x: r.left + px, y: r.top + py, rgb: [d[0], d[1], d[2]] };
  }, [x, y]);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 6);
  let pt = await at(45, 12);
  check(near(pt.rgb, [36, 64, 160]), `mod-workbench: Taiwan is drawn in ROC blue (${pt.rgb})`);
  pt = await at(14, 24);
  check(near(pt.rgb, [115, 160, 103]), `mod-workbench: Fujian is drawn in China's colour (${pt.rgb})`);
  await p.mouse.click(pt.x, pt.y);
  await p.waitForSelector('.state-panel');
  check(/福建/.test(await p.innerText('.state-panel h2')), 'mod-workbench: clicking the map selects the state');
  await p.selectOption('#brush', 'ROC');
  await p.click('[data-tool="owner"]');
  pt = await at(14, 24);
  await p.mouse.click(pt.x, pt.y);
  await p.waitForTimeout(200);
  pt = await at(14, 24);
  check(near(pt.rgb, [36, 64, 160].map((v) => Math.round(v * 0.55 + 115))) && /已修改 2 州/.test(await p.innerText('.statusbar')), `mod-workbench: owner bucket recolours the (still selected, so lighter) state at once (${pt.rgb})`);
  await p.keyboard.press('Control+z');
  await p.waitForTimeout(200);
  check(/已修改 1 州/.test(await p.innerText('.statusbar')), 'mod-workbench: undo');
  await p.keyboard.press('m');
  pt = await at(22, 24);
  await p.mouse.click(pt.x, pt.y);
  pt = await at(22, 8);
  await p.mouse.click(pt.x, pt.y);
  await p.waitForTimeout(200);
  check(/戰略區/.test(await p.innerText('.toasts')), 'mod-workbench: moving a province across strategic regions is refused');
  await wbShot('map');
  // events (M4): the example's five-event chain, its graph, preview and source mode
  await p.click('#tab-events');
  await p.waitForSelector('.event-tab [data-event="roc1949.1"]');
  check((await p.locator('.event-tab .list [data-event]').count()) === 5, 'mod-workbench: example project has five events');
  await p.click('[data-view="graph"]');
  check((await p.locator('svg.chain .node').count()) === 5 && (await p.locator('svg.chain path[marker-end]').count()) === 5, 'mod-workbench: event chain graph draws five events and five links');
  await wbShot('chain');
  await p.click('svg.chain .node[data-event="roc1949.4"]');
  await p.waitForSelector('.event-form');
  check(/美援到來/.test(await p.innerText('.event-tab .center h2')), 'mod-workbench: clicking a graph node opens the event');
  await p.click('[data-view="preview"]');
  check(/美援到來/.test(await p.innerText('.ev-title')) && /政治點數 \+100/.test(await p.innerText('.ev-options')), 'mod-workbench: event preview shows title and effect summary');
  await p.click('[data-view="source"]');
  const src = await p.inputValue('textarea.source');
  check(/add_political_power = 100/.test(src) && /country_event = \{/.test(src), 'mod-workbench: source mode shows the script');
  await p.fill('textarea.source', src + '}');
  await p.click('[data-action="apply-source"]');
  await p.waitForTimeout(200);
  check(/EVT-019/.test(await p.innerText('.issues-panel')), 'mod-workbench: a stray closing brace in source mode is reported');
  await p.fill('textarea.source', src.replace('add_political_power = 100', 'add_political_power = 120'));
  await p.click('[data-action="apply-source"]');
  await p.waitForTimeout(200);
  await p.click('[data-view="preview"]');
  check(/政治點數 \+120/.test(await p.innerText('.ev-options')) && !/EVT-019/.test(await p.innerText('.issues-panel')), 'mod-workbench: fixed source is applied to the form');
  await wbShot('event');
  await p.click('#export');
  await p.waitForSelector('dialog [data-action="zip"]');
  const [wbDl] = await Promise.all([p.waitForEvent('download'), p.click('dialog [data-action="zip"]')]);
  const zipPath = path.join(tmp, 'wb.zip');
  await wbDl.saveAs(zipPath);
  const zbuf = fs.readFileSync(zipPath);
  const names = [];
  for (let o = 0; o + 30 <= zbuf.length && zbuf.readUInt32LE(o) === 0x04034b50;) {
    const size = zbuf.readUInt32LE(o + 18), nl = zbuf.readUInt16LE(o + 26), xl = zbuf.readUInt16LE(o + 28);
    names.push(zbuf.subarray(o + 30, o + 30 + nl).toString('utf8'));
    o += 30 + nl + xl + size;
  }
  for (const f of ['roc_1949_example.mod', 'roc_1949_example/descriptor.mod', 'roc_1949_example/history/states/3-Taiwan.txt',
    'roc_1949_example/gfx/flags/small/ROC.tga', 'roc_1949_example/localisation/english/roc_1949_example_l_english.yml',
    'roc_1949_example/events/roc_1949_example_roc1949.txt', 'roc_1949_example/common/on_actions/roc_1949_example_on_actions.txt', 'roc_1949_example/thumbnail.png', '安裝說明.txt']) {
    check(names.includes(f), `mod-workbench: zip has ${f}`);
  }
  await wbShot('export');
  clean(p, 'mod-workbench');
  await glBrowser.close();

  // ---- 1948 抉擇: report desk, hand-placed map, save by replay, phone tabs, the true archive at the end
  p = await page();
  await p.setViewportSize({ width: 1024, height: 768 });
  await p.goto(base + 'china-1948/');
  await p.waitForSelector('#end-turn');
  check(/第 1 回合/.test(await p.innerText('.turn')), 'china-1948: starts on turn 1');
  await p.click('#end-turn');
  await p.waitForSelector('#panel-reports .report');
  check(/虛構戰報/.test(await p.innerText('#panel-reports .report .fiction')), 'china-1948: every report is marked as fictional');
  check((await p.locator('svg.map .node').count()) >= 30, 'china-1948: map draws 30+ places');
  await p.click('svg.map .node[data-node="JZ"]');
  await p.fill('#mark-label', '敵約 12 萬');
  await p.click('#mark-add');
  check((await p.locator('svg.map .marker').count()) === 1 && /敵約 12 萬/.test(await p.textContent('svg.map .marker')), 'china-1948: a placed marker shows on the map');
  for (let i = 0; i < 4; i++) await p.click('[data-key="do-verify"]');
  check(/查證點不夠/.test(await p.innerText('.msg.error')), 'china-1948: an engine error (no points left) is shown to the player');
  await p.reload();
  await p.waitForSelector('#end-turn');
  check(/第 2 回合/.test(await p.innerText('.turn')) && (await p.locator('svg.map .marker').count()) === 1, 'china-1948: reload replays the saved actions');
  const c1948Shot = async (name) => {
    if (!process.env.SMOKE_SHOTS) return;
    fs.mkdirSync(process.env.SMOKE_SHOTS, { recursive: true });
    await p.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `china-1948-${name}.png`) });
  };
  await c1948Shot('1024');
  await p.setViewportSize({ width: 390, height: 844 });
  check(await p.isVisible('.tabs'), 'china-1948: phone width shows the tabs');
  await p.click('#tab-map');
  check(await p.isVisible('#panel-map') && !(await p.isVisible('#panel-reports')), 'china-1948: phone tab switches to the map');
  await p.click('#tab-commands');
  check(await p.isVisible('#panel-commands') && /不是對人的評價/.test(await p.innerText('#panel-commands')), 'china-1948: command tab shows the duty notes');
  await p.click('#tab-encyclopedia');
  check(await p.isVisible('#panel-encyclopedia') && (await p.locator('#panel-encyclopedia .enc-entry').count()) >= 20 && /遼瀋戰役/.test(await p.innerText('#panel-encyclopedia')),
    'china-1948: encyclopedia tab lists the entries with both sides\' names');
  await p.click('#tab-reports');
  await c1948Shot('390');
  for (let i = 0; i < 60 && !(await p.isDisabled('#end-turn')); i++) await p.click('#end-turn');
  await p.waitForSelector('#panel-archive');
  check(await p.isVisible('#panel-archive') && (await p.locator('#panel-archive svg.map .truth-own').count()) > 0 && /偏差/.test(await p.innerText('#panel-archive')),
    'china-1948: after the last turn the true archive shows bias and the true map');
  check((await p.locator('#panel-archive .ending-table tbody tr').count()) === 9 && /史實損失估計/.test(await p.innerText('#panel-archive')) && /1,000 局模擬/.test(await p.innerText('#panel-archive')),
    'china-1948: the ending lists three fronts and six cities beside the history, and the 1,000-game distribution');
  clean(p, 'china-1948');

  // ---- coalition-puzzle (組閣拼圖): arithmetic vs politics, a crack with its source, then a government
  p = await page();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + 'coalition-puzzle/');
  const cpPiece = (name) => p.locator('.piece', { hasText: name }).click();
  const cpNarrow = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await p.waitForSelector('.piece');
  check((await p.locator('.hemicycle circle').count()) === 630, 'coalition-puzzle: the chamber shows 630 seats');
  await cpPiece('CDU/CSU'); await cpPiece('AfD');
  check((await p.innerText('.result h2')) === '算術可行' && !(await p.isVisible('.crack')), 'coalition-puzzle: arithmetic mode ignores refusals');
  await p.click('text=加上政治');
  check((await p.innerText('.result h2')) === '算術可行，政治不可行' && (await p.locator('.crack').count()) === 2, 'coalition-puzzle: politics mode blocks the same coalition');
  await p.locator('.crack summary').first().click();
  check(/正式決議/.test(await p.innerText('.crack')) && (await p.locator('.crack a[href^="https://"]').count()) >= 2, 'coalition-puzzle: a crack opens to its kind, date and source');
  check(await cpNarrow(), 'coalition-puzzle: no sideways scrolling at 390px');
  await cpPiece('AfD'); await cpPiece('SPD');
  check(/過關/.test(await p.innerText('.result h2')) && /找到 1 種/.test(await p.innerText('.result')), 'coalition-puzzle: CDU/CSU and SPD form a government');
  // 過關揭曉是 T12，未點開前真實結果與原文不可先出現
  check(!/2025-05|310|325|Zusammenarbeit/.test(await p.innerText('body')), 'coalition-puzzle: the page does not leak the real outcome or quotes');
  await p.click('.reveal-btn');
  check(/2025-05/.test(await p.innerText('.reveal')), 'coalition-puzzle: T12 reveal shows aftermath timeline after passing');
  await p.click('button.level-btn:has-text("日本 2025")');
  check((await p.locator('.hemicycle circle').count()) === 465 && (await p.locator('.unaff-row').count()) === 1, 'coalition-puzzle: JP 2025 loads 465 seats and compacts unaffiliated row');
  await p.click('button.level-btn:has-text("馬來西亞 2026")');
  check(/218/.test(await p.innerText('.bar-note')) && await cpNarrow(), 'coalition-puzzle: MY 2026 shows sitting threshold note and fits 390px');
  await p.click('button.level-btn:has-text("教學關")');
  check(await p.isVisible('.tutorial-box') && await cpNarrow(), 'coalition-puzzle: T13 tutorial level renders steps cleanly');
  clean(p, 'coalition-puzzle');

  // ---- constitution-workshop (憲法工坊): edit a clause → the power graph changes; play one game to the report
  p = await page();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + 'constitution-workshop/#s=12345');
  await p.waitForSelector('#graph .powers li');
  check(await p.isVisible('#tour'), 'constitution-workshop: the tour shows on a first visit');
  await p.click('#tour-skip');
  check((await p.locator('#tour').count()) === 0, 'constitution-workshop: the tour can be closed');
  await p.reload();
  await p.waitForSelector('#graph .powers li');
  check((await p.locator('#tour').count()) === 0, 'constitution-workshop: a closed tour stays closed');
  await p.click('#tour-open');
  check(await p.isVisible('#tour'), 'constitution-workshop: the tour reopens from the header');
  await p.keyboard.press('Escape');
  const cwNarrow = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const cwEmergency = () => p.innerText('#graph li[data-action="declare_emergency"]');
  check(await cwNarrow(), 'constitution-workshop: no sideways scrolling while writing at 390px');
  const cwBefore = await cwEmergency();
  await p.click('#nav-emergency');
  await p.check('#opt-executive_alone');
  check((await cwEmergency()) !== cwBefore && /首長可單獨宣布/.test(await cwEmergency()),
    'constitution-workshop: changing a clause changes the power graph');
  check(await p.evaluate(() => document.activeElement.id) === 'opt-executive_alone', 'constitution-workshop: keyboard focus stays on the chosen option');
  check((await p.locator('.option.on dd').count()) === 3, 'constitution-workshop: the chosen option shows benefit, cost and loophole');
  await p.click('#default');
  check(!(await p.isDisabled('#start')), 'constitution-workshop: the default draft has enough signatures to start');
  await p.click('#start');
  await p.click('#step');
  check(await p.isVisible('#play .card h3') && await cwNarrow(), 'constitution-workshop: the first crisis plays without sideways scrolling');
  await p.click('#skip');
  check((await p.innerText('#ending')).length > 10, 'constitution-workshop: the ending is named and explained');
  await p.click('#autopsy');
  await p.waitForSelector('#report tbody tr', { timeout: 120000 });
  const cwShares = (await p.locator('#report .endings td').allInnerTexts()).map((x) => parseFloat(x));
  check(Math.abs(cwShares.reduce((x, y) => x + y, 0) - 100) < 1, 'constitution-workshop: the shares of the endings add up to 100%');
  check(/重跑後/.test(await p.innerText('#report')) && !/因為|導致/.test(await p.innerText('#report')), 'constitution-workshop: the report shows the rerun comparison without causal wording');
  check(await cwNarrow(), 'constitution-workshop: the report has no sideways scrolling at 390px');
  await p.click('#report .use >> nth=0');
  check(await p.isVisible('#desk'), 'constitution-workshop: a rerun option goes back to the editing desk');
  // M5 challenges: load challenge context and evaluate 20-run check at 390px
  check((await p.locator('#challenges .challenge-card').count()) === 4, 'constitution-workshop: M5 renders 4 challenge cards');
  await p.click('#load-peaceful-longevity');
  await p.click('#eval-peaceful-longevity');
  check(/檢驗結果/.test(await p.innerText('#challenge-peaceful-longevity')) && await cwNarrow(), 'constitution-workshop: M5 challenge evaluates cleanly at 390px');
  // preset constitution → share link → the same clauses and country on a fresh visit
  await p.selectOption('#preset', { index: 1 });
  await p.click('#nav-system');
  check(/條號：.*第/.test(await p.innerText('#origin')) && await cwNarrow(), 'constitution-workshop: a preset shows its article numbers without sideways scrolling');
  await p.selectOption('#axis-army', '2');
  await p.check('#deal-amnesty');
  check(await p.isDisabled('#start'), 'constitution-workshop: a preset without three signatures cannot start as is');
  await p.selectOption('#opening', 'all');
  const cwState = (q) => q.evaluate(() => [...document.querySelectorAll('.fieldnav button, select, .deals input, #signed')]
    .map((e) => (e.type === 'checkbox' ? String(e.checked) : e.tagName === 'SELECT' ? e.value : e.textContent)).join('|'));
  const cwShared = await page();
  await cwShared.goto(p.url());
  await cwShared.waitForSelector('#origin');
  check((await cwState(cwShared)) === (await cwState(p)), 'constitution-workshop: the shared link restores clauses, country, deals and preset');
  await cwShared.click('#start');
  check(/開局設定：五派都接受/.test(await cwShared.innerText('#play')), 'constitution-workshop: the all-accept opening starts and is labelled');
  clean(cwShared, 'constitution-workshop shared link');
  // two constitutions side by side: a noted version against a one-clause change, then back
  await p.click('#note-rival');
  check(await p.isDisabled('#compare-start'), 'constitution-workshop: two identical constitutions cannot be compared');
  await p.click('#nav-amend');
  await p.click('.clause input[type="radio"]:not(:checked) >> nth=0');
  await p.click('#compare-start');
  await p.waitForSelector('#compare-crises', { timeout: 120000 });
  check((await p.locator('#compare-clauses tbody tr').count()) === 1 && (await p.locator('#compare-metrics tbody tr').count()) === 2, 'constitution-workshop: the comparison lists the changed clause and both results');
  check(await cwNarrow() && !/因為|導致/.test(await p.innerText('#comparison')), 'constitution-workshop: the comparison fits 390px and avoids causal wording');
  await p.click('#compare-back');
  check(await p.isVisible('#compare-start'), 'constitution-workshop: back from the comparison');
  clean(p, 'constitution-workshop');

  // ---- eastern-front-eve (庫斯克): wait a week, resume after reload, cancel and attack to the ending
  p = await page();
  p.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + 'eastern-front-eve/#s=12345');
  await p.waitForSelector('#curve svg');
  const efNarrow = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const efFocus = () => p.evaluate(() => document.activeElement.id);
  check((await p.locator('#play svg[role="img"][aria-label]').count()) === 4 && await efNarrow(), 'eastern-front-eve: four labelled charts without sideways scrolling at 390px');
  check(await p.isDisabled('#attack') && /5 月 3 日起才能進攻/.test(await p.innerText('#orders')), 'eastern-front-eve: no attack before 3 May');
  await p.check('input[name="focus"][value="south"]');
  await p.click('#wait');
  await p.click('#wait');
  check(await efFocus() === 'wait' && /5 月 3 日/.test(await p.innerText('#when')) && !(await p.isDisabled('#attack')), 'eastern-front-eve: two weeks later the attack opens and focus stays on the button');
  await p.reload();
  await p.waitForSelector('#curve svg');
  check(/第 3 週/.test(await p.innerText('#when')) && await p.isChecked('input[name="focus"][value="south"]'), 'eastern-front-eve: a reload keeps the game and the last choices');
  await p.click('#cancel');
  await p.click('#confirm-yes');
  check(/你取消了攻勢/.test(await p.innerText('#ending-title')) && await efFocus() === 'ending-title' && /沒有發生/.test(await p.innerText('#ending')), 'eastern-front-eve: cancelling is a full ending, with focus on its title');
  check(await efNarrow(), 'eastern-front-eve: the cancel ending fits 390px');
  await p.click('#ending >> text=同一局重來');
  for (let i = 0; i < 8; i++) await p.click('#wait');
  await p.click('#attack');
  await p.click('#confirm-yes');
  check(/6 月 14 日，你發動了攻勢/.test(await p.innerText('#ending-title')) && (await p.locator('#ending svg').count()) === 2 && /真實是 \d/.test(await p.innerText('#reveal')), 'eastern-front-eve: an attack shows the 14 days and the truth');
  check(await efNarrow(), 'eastern-front-eve: the attack ending fits 390px');
  clean(p, 'eastern-front-eve');

  await browser.close();
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall smoke checks passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
