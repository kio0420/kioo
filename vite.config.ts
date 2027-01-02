import { defineConfig } from 'vitest/config';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const pages = ['index', 'axes', 'quiz', 'result', 'method', 'credits', 'taiwan', 'ideologies', 'figures'];
const input: Record<string, string> = {};
for (const p of pages) {
  const f = resolve(import.meta.dirname, `${p}.html`);
  if (existsSync(f)) input[p] = f;
}
input['government-sim'] = resolve(import.meta.dirname, 'government-sim/index.html');
input['government-sim-beta'] = resolve(import.meta.dirname, 'government-sim/beta/index.html');
input['aml-sandbox'] = resolve(import.meta.dirname, 'aml-sandbox/index.html');
input['mod-workbench'] = resolve(import.meta.dirname, 'mod-workbench/index.html');
input['taiwan-transport-atlas'] = resolve(import.meta.dirname, 'taiwan-transport-atlas/index.html');
input['battle-rashomon'] = resolve(import.meta.dirname, 'battle-rashomon/index.html');
input['china-1948'] = resolve(import.meta.dirname, 'china-1948/index.html');
input['formation-workshop'] = resolve(import.meta.dirname, 'formation-workshop/index.html');
input['constitution-workshop'] = resolve(import.meta.dirname, 'constitution-workshop/index.html');
input['coalition-puzzle'] = resolve(import.meta.dirname, 'coalition-puzzle/index.html');
input['supply-line-killer'] = resolve(import.meta.dirname, 'supply-line-killer/index.html');
input['eastern-front-eve'] = resolve(import.meta.dirname, 'eastern-front-eve/index.html');
input['airlift-command'] = resolve(import.meta.dirname, 'airlift-command/index.html');
input['fighter-bureau'] = resolve(import.meta.dirname, 'fighter-bureau/index.html');

// Content-Security-Policy for the built pages (GitHub Pages cannot send headers, so it is a
// meta tag). The pages share an origin with the other sites on kio0420.github.io, so a CSP
// keeps a stray HTML injection from running scripts. Build only: the dev server needs
// inline scripts and a websocket. style-src-attr: h() sets inline style attributes.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "font-src https://fonts.gstatic.com",
  // Figure photos load from Wikimedia Commons. Special:FilePath redirects to another Wikimedia host
  // (upload. or thumb.wikimedia.org), so every https Wikimedia subdomain is allowed for images.
  "img-src 'self' data: https://*.wikimedia.org",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// 老地圖圖磚只有地圖這一頁要用
const ATLAS_CSP = CSP
  .replace("img-src 'self' data: https://*.wikimedia.org", "$& https://gis.sinica.edu.tw")
  .replace("connect-src 'self'", "$& https://gis.sinica.edu.tw");

export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'kioo-security-meta',
      apply: 'build',
      transformIndexHtml: (_html, { path }) => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: path === '/taiwan-transport-atlas/index.html' ? ATLAS_CSP : CSP }, injectTo: 'head-prepend' },
        { tag: 'meta', attrs: { name: 'referrer', content: 'strict-origin-when-cross-origin' }, injectTo: 'head-prepend' },
      ],
    },
  ],
  build: { rolldownOptions: { input } },
  test: { include: ['src/**/*.test.ts', 'government-sim/tests/**/*.test.{ts,mjs}', 'mod-workbench/tests/**/*.test.ts', 'taiwan-transport-atlas/tests/**/*.test.ts', 'battle-rashomon/tests/comparability.test.ts', 'battle-rashomon/tests/ui-model.test.ts', 'battle-rashomon/tests/historian.test.ts', 'battle-rashomon/tests/patterns.test.ts', 'supply-line-killer/tests/**/*.test.ts'] },
});
