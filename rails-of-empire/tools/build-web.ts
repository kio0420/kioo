// M3：把網頁打包成靜態檔，不需要任何套件。用 Node 內建的 stripTypeScriptTypes 把 .ts 轉成 .js，
// 改寫 import 的副檔名，再把 index.html、style.css、劇本與來源資料複製過去。
// 用法：node rails-of-empire/tools/build-web.ts [輸出資料夾=rails-of-empire/web/dist]
// 這份網頁沒有放進 kioo 的網站建置（scripts/assemble-site.sh），所以不會上線。
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const out = process.argv[2] === undefined ? new URL('web/dist/', root) : pathToFileURL(`${resolve(process.argv[2])}/`);

function walk(dir: URL, rel = ''): string[] {
  const files: string[] = [];
  for (const name of readdirSync(new URL(rel, dir))) {
    const r = rel + name;
    if (statSync(new URL(r, dir)).isDirectory()) files.push(...walk(dir, `${r}/`));
    else files.push(r);
  }
  return files;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
let count = 0;
for (const part of ['core', 'ai', 'web/src']) {
  for (const file of walk(new URL(`${part}/`, root))) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const src = readFileSync(new URL(`${part}/${file}`, root), 'utf8');
    const js = stripTypeScriptTypes(src, { mode: 'strip' })
      .replace(/(from\s+['"])(\.{1,2}\/[^'"]+)\.ts(['"])/g, '$1$2.js$3')
      .replace(/(import\(\s*['"])(\.{1,2}\/[^'"]+)\.ts(['"])/g, '$1$2.js$3');
    const target = new URL(`app/${part}/${file.replace(/\.ts$/, '.js')}`, out);
    mkdirSync(new URL('./', target), { recursive: true });
    writeFileSync(target, js);
    count += 1;
  }
}
for (const f of ['index.html', 'style.css']) cpSync(new URL(`web/${f}`, root), new URL(f, out));
for (const f of ['manchuria/scenario.json', 'manchuria/ai.json', 'manchuria/news.json', 'manchuria/encyclopedia.json', 'tutorial/scenario.json', 'tutorial/ai.json', 'tutorial/tutorial.json']) {
  const target = new URL(`content/${f}`, out);
  mkdirSync(new URL('./', target), { recursive: true });
  cpSync(new URL(`content/${f}`, root), target);
}
// 來源檔只留網頁要顯示的欄位；只接受 https 連結。
mkdirSync(new URL('research/', out), { recursive: true });
for (const f of ['seeds.json', 'map-research.json', 'encyclopedia-sources.json']) {
  const raw = JSON.parse(readFileSync(new URL(`research/${f}`, root), 'utf8')) as { sources: { source_id: string; title: string; url: string; notes?: string }[] };
  const sources = raw.sources.filter((s) => /^https:\/\//.test(s.url)).map((s) => ({ source_id: s.source_id, title: s.title, url: s.url, notes: s.notes }));
  writeFileSync(new URL(`research/${f}`, out), JSON.stringify({ sources }));
}
console.log(`網頁打包完成：${count} 個程式檔，輸出在 ${out.pathname}`);
