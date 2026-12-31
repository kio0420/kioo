// T14：查 research/ 每份來源的連結還打不打得開。要連網，所以在 GitHub Actions 跑（.github/workflows/china-1948-links.yml）。
// 用法：node china-1948/tools/check-links.mjs [輸出檔]
// 判定：2xx/3xx 為 ok；401、403、429 多半是網站擋機器人，記為 blocked（不算壞掉）；404、410、5xx、連不上、逾時記為 dead。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../research');
const list = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && !['names.json', 'LINKCHECK.json'].includes(x))) {
  for (const s of JSON.parse(readFileSync(join(dir, f), 'utf8')).sources) if (s.url) list.push({ source_id: s.source_id, url: s.url });
}
const check = async ({ source_id, url }) => {
  for (const method of ['HEAD', 'GET']) {
    try {
      const r = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0 (link check for a history game)' } });
      if (method === 'HEAD' && r.status >= 400) continue;
      const status = r.status < 400 ? 'ok' : [401, 403, 429].includes(r.status) ? 'blocked' : 'dead';
      return { source_id, url, code: r.status, status, ok: status !== 'dead' };
    } catch (e) {
      if (method === 'HEAD') continue;
      return { source_id, url, code: null, status: 'dead', ok: false, error: String(e.cause?.code ?? e.name) };
    }
  }
};
const results = [];
for (let i = 0; i < list.length; i += 8) results.push(...(await Promise.all(list.slice(i, i + 8).map(check))));
const out = { checked: new Date().toISOString().slice(0, 10), results };
writeFileSync(process.argv[2] ?? 'linkcheck.json', JSON.stringify(out, null, 1) + '\n');
const dead = results.filter((r) => !r.ok);
const count = (s) => results.filter((r) => r.status === s).length;
const lines = [`${results.length} 個連結：ok ${count('ok')}、blocked ${count('blocked')}、dead ${dead.length}`, ...dead.map((r) => `${r.source_id} ${r.code ?? r.error} ${r.url}`)];
console.log(lines.join('\n'));
if (process.env.GITHUB_ACTIONS) console.log(`::notice title=1948 link check::${lines.join('%0A')}`);
