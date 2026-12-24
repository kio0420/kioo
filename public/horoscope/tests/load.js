// 測試共用：用 vm 載入 vendor 的瀏覽器版 astronomy-engine 和 js/*.js，模擬瀏覽器全域環境
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function loadBrowser(files) {
  const ctx = { Intl, Date, Math, console };
  ctx.self = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['vendor/astronomy.browser.min.js', ...files]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}

function readJson(f) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
}

module.exports = { loadBrowser, readJson, ROOT };
