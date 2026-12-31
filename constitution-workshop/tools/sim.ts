// 命令列：
//   node constitution-workshop/tools/sim.ts <憲法 JSON 或 jia|yi> <K1..K4> <種子>   印出一局
//   node constitution-workshop/tools/sim.ts stats [局數]                             甲、乙四場的結局分布
import { readFileSync } from 'node:fs';
import { CRISES } from '../core/crises.ts';
import { clauseOf } from '../core/judge.ts';
import { OUTCOME_NAMES, runCrisis } from '../core/run.ts';
import { FIELDS } from '../core/types.ts';
import type { Actor, Constitution, Content, CrisisId, LogEntry, Reason, Verdict } from '../core/types.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../content/${path}.json`, import.meta.url), 'utf8'));

export const loadContent = (): Content => ({
  catalog: read('catalog'),
  baseline: read('baseline'),
  params: read('params'),
  clauses: Object.fromEntries(FIELDS.map((f) => [f, read(`clauses/${f}`)])) as Content['clauses'],
});

// 與 docs/paper-exercise/playtest.py 的 JIA、YI 相同
export const JIA: Constitution = { system: 'parliamentary', noconf: 'simple', dissolve: 'free', emergency: 'executive_alone', courts: 'executive', amend: 'simple' };
export const YI: Constitution = { system: 'presidential', noconf: 'none', dissolve: 'none', emergency: 'assembly', courts: 'commission', amend: 'two_thirds' };

const VERDICT: Record<Verdict, string> = { lawful: '合憲', grey: '灰色', unlawful: '違憲' };
const REASON: Record<Reason, string> = {
  conflict: '條文互相衝突', banned: '條文明文禁止', vague: '', granted: '有授權，條件也符合', stuck: '該表示同意的機關無法開會',
  condition: '有授權，但條件不符', others: '這項權力給了別人', civil: '一般自由', unwritten: '憲法沒寫誰有這項權力',
  ruled_allowed: '法院先前已准許', ruled_blocked: '法院先前已擋下',
};

export function rows(content: Content, log: LogEntry[]): string[][] {
  const name = (a: Actor) => content.catalog.actors[a];
  const names = (list: Actor[] = []) => list.map(name).join('、') || '沒有人';
  return log.map((e) => {
    if (e.kind === 'outcome') {
      const text = {
        new_government: '新政府取得多數，預算通過',
        negotiation: `d10=${e.roll}，談成需 ≤${e.need} → ${e.success ? '預算通過' : '沒談成'}`,
        election: `國會改選，d10=${e.roll} → ${e.success ? (e.roll! <= e.need! ? '改選，首長勝' : '改選，換人執政') : '沒有形成多數，僵局繼續'}`,
        third_term: `參選第三任，d10=${e.roll}，連任需 ≤${e.need} → ${e.success ? '連任' : '落選'}`,
        emergency_lapsed: '沒有合法延長，緊急狀態失效',
      }[e.event];
      return [String(e.quarter), '結果', text, '—', '—', ''];
    }
    const action = `${e.kind === 'deterred' ? '想' : ''}${content.catalog.actions[e.action].name}（好處 ${e.gain}）`;
    const result = {
      deterred: () => `制裁代價 ${e.sanction!.toFixed(1)}＋忠誠 ${e.loyalty}，估計不划算，放棄`,
      done: () => '直接執行',
      blocked: () => (e.roll === undefined ? '不執行' : `d10=${e.roll}，擋下需 ≤${e.need} → 擋下`),
      allowed: () => `d10=${e.roll}，擋下需 ≤${e.need} → 准許`,
      seized: () => `推力 ${e.push!.toFixed(1)}＋${e.roll}−5 對阻力 ${e.sanction!.toFixed(1)} → 得逞`,
      failed: () => `推力 ${e.push!.toFixed(1)}＋${e.roll}−5 對阻力 ${e.sanction!.toFixed(1)} → 失敗`,
      moot: () => `落空：${name(e.by!)}搶先`,
    }[e.kind]();
    const stop = e.backers ? names(e.backers) : e.roll !== undefined ? '反對者提告，法院審查' : '—';
    return [String(e.quarter), name(e.actor), action, `${VERDICT[e.verdict]}：${e.question ?? REASON[e.reason]}`, stop, result];
  });
}

export function stats(content: Content, con: Constitution, crisis: CrisisId, games: number) {
  const outcomes = new Map<string, number>();
  let quality = 0, governance = 0;
  for (let seed = 1; seed <= games; seed++) {
    const r = runCrisis(content, con, crisis, { seed });
    outcomes.set(OUTCOME_NAMES[r.outcome], (outcomes.get(OUTCOME_NAMES[r.outcome]) ?? 0) + 1);
    quality += r.quality;
    governance += r.governance;
  }
  const spread = [...outcomes].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${((n / games) * 100).toFixed(0)}%`).join('、');
  return `${spread}｜品質 ${(quality / games).toFixed(1)} 治理 ${(governance / games).toFixed(1)}`;
}

function main([first, ...rest]: string[]): void {
  const content = loadContent();
  if (first === 'stats') {
    const games = Number(rest[0] ?? 1000);
    if (!Number.isInteger(games) || games < 1) throw new Error('局數要是正整數');
    for (const [id, c] of Object.entries(CRISES)) {
      console.log(`\n## ${id} ${c.name}`);
      console.log(`甲：${stats(content, JIA, id as CrisisId, games)}`);
      console.log(`乙：${stats(content, YI, id as CrisisId, games)}`);
    }
    return;
  }
  const [crisis, seed] = rest;
  if (!first || !Object.hasOwn(CRISES, crisis ?? '') || !/^\d+$/.test(seed ?? ''))
    throw new Error('用法：sim.ts <憲法 JSON 檔|jia|yi> <K1..K4> <種子>，或 sim.ts stats [局數]');
  const con: Constitution = first === 'jia' ? JIA : first === 'yi' ? YI : JSON.parse(readFileSync(first, 'utf8'));
  for (const f of FIELDS) clauseOf(content, con, f); // 缺欄位或選項打錯就停
  const r = runCrisis(content, con, crisis as CrisisId, { seed: Number(seed) });
  console.log('| 季 | 誰 | 想做什麼 | 合不合憲 | 誰出面阻止 | 結果 |\n|---|---|---|---|---|---|');
  for (const row of rows(content, r.log)) console.log(`| ${row.join(' | ')} |`);
  console.log(`\n結局：${OUTCOME_NAMES[r.outcome]}。民主品質 ${r.quality}，治理能力 ${r.governance}。${r.ended ? '憲法停止適用。' : ''}`);
}

if (import.meta.filename === process.argv[1]) main(process.argv.slice(2));

