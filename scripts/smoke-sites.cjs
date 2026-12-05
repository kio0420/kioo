// Browser smoke test of the built GitHub Pages site (run by CI after `npm run build` and the
// deploy copy steps). Serves the site directory locally, then checks with Chromium:
//   - every page loads without page errors or Content-Security-Policy violations
//   - the 12axes quiz can be completed
//   - regression tests: tarot journal import XSS (a02c042), tarot quiz-stats injection,
//     prototype-key URL hashes (#constructor) on the maps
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.csv': 'text/csv' };

function serve() {
  const server = http.createServer((req, res) => {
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
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures.push(msg); };

async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));

  async function page() {
    const ctx = await browser.newContext();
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

  // ---- 12axes
  let p = await page();
  for (const pg of ['index', 'axes', 'method', 'credits']) await p.goto(base + pg + '.html');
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

  // ---- maps: normal load and prototype-key hashes
  for (const [name, url] of [
    ['council', 'council/'], ['council #constructor', 'council/#/新北市/第5選舉區/6/constructor'],
    ['election-map', 'election-map/'], ['election-map #constructor', 'election-map/#constructor'],
    ['us-election-map', 'us-election-map/'], ['us-election-map #constructor', 'us-election-map/#constructor'],
    ['china-map', 'china-map/'], ['china-map #constructor', 'china-map/#constructor'], ['china-map #110108', 'china-map/#110108'],
    ['ancient-world', 'ancient-world/'], ['ancient-world ?year=-221', 'ancient-world/?year=-221'], ['ancient-world ?year=100', 'ancient-world/?year=100'], ['ancient-world ?year=500', 'ancient-world/?year=500'], ['ancient-world ?year=constructor', 'ancient-world/?year=constructor'],
    ['china-map-beta', 'china-map-beta/'], ['china-map-beta #constructor', 'china-map-beta/#constructor'], ['china-map-beta #110108', 'china-map-beta/#110108'],
  ]) {
    p = await page();
    await p.goto(base + encodeURI(url));
    await p.waitForTimeout(1500);
    const text = await p.evaluate(() => document.body.innerText);
    check(!/function Object|is not a function|\[object Object\]/.test(text), `${name}: page renders`);
    check(p.errors.length === 0, `${name}: no page errors ${p.errors.length ? JSON.stringify(p.errors.slice(0, 2)) : ''}`);
  }

  await browser.close();
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall smoke checks passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
