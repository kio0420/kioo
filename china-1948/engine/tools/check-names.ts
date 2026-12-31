// T14：人名、地名、連結檢查。印出待處理清單；清單不是空的就以 1 結束（CI 會擋）。
// 用法：node china-1948/engine/tools/check-names.ts
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HISTORY, MAP } from '../index.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
type Claim = { claim_id: string; statement: string; excerpt: string | null; source_id: string };
type Source = { source_id: string; url: string | null; accessed: string; url_status?: string };
const claims = new Map<string, Claim>();
const sources = new Map<string, Source>();
const todo: string[] = [];
for (const f of readdirSync(join(root, 'research')).filter((x) => x.endsWith('.json') && x !== 'names.json')) {
  const d = read(`research/${f}`);
  for (const s of d.sources) { if (sources.has(s.source_id)) todo.push(`來源編號重複：${s.source_id}`); sources.set(s.source_id, s); }
  for (const c of d.claims) claims.set(c.claim_id, c);
}
const names = read('research/names.json');
const people: { name: string; variants: string[]; sources: string[] }[] = names.people ?? [];
const says = (id: string, w: string) => { const c = claims.get(id); return !!c && (c.statement.includes(w) || (c.excerpt ?? '').includes(w)); };
const spellings = (n: string) => { const p = people.find((x) => x.name === n || x.variants.includes(n)); return p ? [p.name, ...p.variants] : null; };

// 一、人名
for (const p of people) {
  if (!p.sources.length) todo.push(`人名沒有出處：${p.name}`);
  for (const id of p.sources) if (!claims.has(id)) todo.push(`人名 ${p.name} 的出處 ${id} 不存在`);
  for (const w of [p.name, ...p.variants]) if (!p.sources.some((id) => says(id, w))) todo.push(`寫法「${w}」在所列出處裡找不到`);
}
const scenario = readFileSync(join(root, 'engine/core/scenario.ts'), 'utf8');
for (const m of scenario.matchAll(/commander: \{ name: '([^']+)', sources: \[([^\]]*)\]/g)) {
  const [, n, list] = m; const sp = spellings(n);
  if (!sp) { todo.push(`指揮官 ${n} 不在 names.json 的人名表`); continue; }
  for (const id of [...list.matchAll(/'([^']+)'/g)].map((x) => x[1])) {
    if (!claims.has(id)) todo.push(`指揮官 ${n} 的出處 ${id} 不存在`);
    else if (!sp.some((w) => says(id, w))) todo.push(`指揮官 ${n} 的出處 ${id} 沒有提到他`);
  }
}
const enc = read('content/encyclopedia.json');
for (const e of enc.entries.filter((x: { kind: string }) => x.kind === 'person')) {
  for (const n of (e.title as string).split('／')) if (!spellings(n)) todo.push(`百科人物「${n}」不在人名表`);
}

// 二、地名
for (const n of MAP.nodes) {
  const e = names.places.find((p: { id: string }) => p.id === n.id);
  if (!e) todo.push(`地點 ${n.name} 不在對照表`);
  else if (!e.roc.includes(n.name) && !e.prc.includes(n.name)) todo.push(`地點 ${n.name} 的寫法和對照表不同`);
}
for (const e of enc.entries) for (const id of e.nodes) if (!MAP.nodes.some((n) => n.id === id)) todo.push(`百科 ${e.id} 的地點 ${id} 不在地圖上`);
for (const c of HISTORY.cities) if (!MAP.nodes.some((n) => n.id === c.node)) todo.push(`結算的城市 ${c.node} 不在地圖上`);

// 三、連結（格式；能不能打開由 check-links.mjs 在 GitHub Actions 查）
for (const s of sources.values()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.accessed ?? '')) todo.push(`來源 ${s.source_id} 沒有查閱日期`);
  if (s.url === null) continue;
  try { const u = new URL(s.url); if (!/^https?:$/.test(u.protocol)) todo.push(`來源 ${s.source_id} 的連結不是網頁：${s.url}`); }
  catch { todo.push(`來源 ${s.source_id} 的連結格式錯誤：${s.url}`); }
}
const linkReport = join(root, 'research/linkcheck/latest.json');
if (existsSync(linkReport)) {
  const r = JSON.parse(readFileSync(linkReport, 'utf8')) as { results: { source_id: string; ok: boolean }[] };
  for (const x of r.results) if (!x.ok && !sources.get(x.source_id)?.url_status) todo.push(`來源 ${x.source_id} 的連結打不開，還沒標明`);
}
// 文件裡的相對連結
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((x) => x.isDirectory() ? (x.name === 'node_modules' ? [] : walk(join(d, x.name))) : x.name.endsWith('.md') ? [join(d, x.name)] : []);
for (const f of walk(root)) {
  for (const m of readFileSync(f, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
    const href = m[1];
    if (/^(https?:|mailto:|#)/.test(href)) continue;
    if (!existsSync(resolve(dirname(f), href.split('#')[0]))) todo.push(`${f.slice(root.length + 1)} 的連結 ${href} 指向不存在的檔案`);
  }
}

if (todo.length) { console.log(`待處理 ${todo.length} 項：`); for (const t of todo) console.log(`- ${t}`); process.exit(1); }
console.log(`人名 ${people.length}、地點 ${MAP.nodes.length}、來源 ${sources.size}：清單是空的`);
