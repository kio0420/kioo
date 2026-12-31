// 命令列：
//   node constitution-workshop/tools/sim.ts <jia|yi|JSON 檔> <種子>   印出一局 40 年的完整紀錄
//   node constitution-workshop/tools/sim.ts stats [局數]              甲、乙的壽命分布與每張卡的結局分布
// JSON 檔可以是 14 欄的憲法，或 { constitution, context, deals, vague }。
import { readFileSync } from 'node:fs';
import type { History, Setup } from '../core/api.ts';
import { signatures } from '../core/convention.ts';
import { CRISES, OUTCOME_NAMES, runHistory } from '../core/history.ts';
import { FIELDS } from '../core/types.ts';
import type { Actor, Constitution, Content, LogEntry, Reason, Verdict } from '../core/types.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../content/${path}.json`, import.meta.url), 'utf8'));

export const loadContent = (): Content => ({
  catalog: read('catalog'),
  baseline: read('baseline'),
  params: read('params'),
  factions: read('factions'),
  contexts: read('contexts'),
  clauses: Object.fromEntries(FIELDS.map((f) => [f, read(`clauses/${f}`)])) as Content['clauses'],
});

export const JIA: Constitution = {
  system: 'parliamentary', noconf: 'simple', dissolve: 'free', electoral: 'smd', threshold: 'five', chamber: 'one', term: 'two',
  emergency: 'executive_alone', courts: 'executive', party_ban: 'government', amend: 'simple', entrench: 'none',
  military: 'executive', regions: 'central',
};
export const YI: Constitution = {
  system: 'presidential', noconf: 'none', dissolve: 'none', electoral: 'pr', threshold: 'three', chamber: 'two', term: 'one',
  emergency: 'assembly', courts: 'commission', party_ban: 'court', amend: 'two_thirds', entrench: 'democracy',
  military: 'civilian', regions: 'federal',
};

/** 平均國情、不做交換、不寫模糊 */
export const setupOf = (constitution: Constitution): Setup => ({
  constitution, context: { division: 1, army: 1, economy: 1, old_guard: 1 }, deals: [], vague: [],
});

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
      const dice = `d10=${e.roll}`;
      const text = {
        new_government: () => '新政府取得多數，預算通過',
        negotiation: () => `${dice}，談成需 ≤${e.need} → ${e.success ? '談成' : '沒談成'}`,
        election: () => `國會改選，${dice} → ${e.success ? (e.roll! <= e.need! ? '改選，首長勝' : '改選，換人執政') : '沒有形成多數，僵局繼續'}`,
        third_term: () => `參選第三任，${dice}，連任需 ≤${e.need} → ${e.success ? '連任' : '落選'}`,
        emergency_lapsed: () => '沒有合法延長，緊急狀態失效',
        own_cabinet: () => '首長不必國會信任，任命內閣',
        coalition: () => `組閣，${dice}，需 ≤${e.need} → ${e.success ? '組成' : '沒組成'}`,
        radical_election: () => `選舉，${dice}，該黨執政需 ≤${e.need} → ${e.success ? '該黨執政' : '該黨沒能執政'}`,
        amnesty: () => `妥協，${dice}，需 >${e.need} → ${e.success ? '談成' : '沒談成'}`,
      }[e.event]();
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

export function describe(content: Content, h: History): string {
  const signers = h.signers.map((f) => content.factions.factions[f].name).join('、') || '沒有人';
  const out = [`種子 ${h.seed}。簽字：${signers}。`];
  const table = (log: LogEntry[]) => {
    if (!log.length) return;
    out.push('', '| 季 | 誰 | 想做什麼 | 合不合憲 | 誰出面阻止 | 結果 |', '|---|---|---|---|---|---|');
    for (const row of rows(content, log)) out.push(`| ${row.join(' | ')} |`);
  };
  h.crises.forEach((c, i) => {
    out.push('', `## 第 ${c.start} 到 ${c.end} 季：${CRISES[c.id].name}（${c.id}）`);
    if (c.truth !== undefined)
      out.push(c.id === 'K5' ? `事後得知：這個政黨${c.truth ? '真的要終止選舉' : '只是普通的激進反對黨'}。` : `事後得知：${c.truth ? '確實有' : '沒有'}嚴重舞弊。`);
    table(c.log);
    out.push('', `結局：${OUTCOME_NAMES[c.outcome]}${c.bad ? '（沒解決）' : ''}。`);
    const p = h.peace[i];
    if (p) {
      out.push(`承平期（第 ${p.quarter} 季起）：${p.patched ? '依程序小幅修憲成功' : '沒有修憲'}。`);
      table(p.log);
    }
    out.push(`民主品質 ${c.quality}，治理能力 ${c.governance}，先例 ${c.precedent}，換憲壓力 ${c.pressure}${c.captured ? '，法院被補滿' : ''}。`);
  });
  out.push('', h.ended
    ? `第 ${h.ended.quarter} 季：${OUTCOME_NAMES[h.ended.cause]}（${content.catalog.actors[h.ended.actor]}）。壽命 ${h.lifespan} 年。`
    : '憲法撐過 40 年以上。');
  out.push(`適用期間平均：民主品質 ${h.quality.toFixed(1)}，治理能力 ${h.governance.toFixed(1)}。`);
  return out.join('\n');
}

const pct = (n: number, all: number) => `${((n / all) * 100).toFixed(0)}%`;
const spread = (counts: Map<string, number>, all: number) =>
  [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${pct(n, all)}`).join('、');
const count = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

export function stats(content: Content, setup: Setup, games: number): string {
  const lives = new Map<string, number>();
  const cards = new Map(Object.keys(CRISES).map((id) => [id, new Map<string, number>()]));
  const signers = signatures(content, setup).filter((s) => s.signs).map((s) => s.faction);
  for (let seed = 1; seed <= games; seed++) {
    const h = runHistory(content, setup, seed, signers);
    count(lives, h.ended ? `${Math.floor((h.lifespan - 0.25) / 10) * 10}–${Math.floor((h.lifespan - 0.25) / 10) * 10 + 10} 年（${OUTCOME_NAMES[h.ended.cause].split('，')[0]}）` : '40 年以上');
    for (const c of h.crises) count(cards.get(c.id)!, OUTCOME_NAMES[c.outcome]);
  }
  const lines = [`壽命：${spread(lives, games)}`];
  for (const [id, m] of cards) {
    const all = [...m.values()].reduce((a, b) => a + b, 0);
    lines.push(`${id} ${CRISES[id as keyof typeof CRISES].name}（${all} 場）：${spread(m, all)}`);
  }
  return lines.join('\n');
}

function main([first, second]: string[]): void {
  const content = loadContent();
  if (first === 'stats') {
    const games = Number(second ?? 1000);
    if (!Number.isInteger(games) || games < 1) throw new Error('局數要是正整數');
    console.log(`## 甲\n${stats(content, setupOf(JIA), games)}\n\n## 乙\n${stats(content, setupOf(YI), games)}`);
    return;
  }
  if (!first || !/^\d+$/.test(second ?? '')) throw new Error('用法：sim.ts <jia|yi|JSON 檔> <種子>，或 sim.ts stats [局數]');
  const file = first === 'jia' ? JIA : first === 'yi' ? YI : JSON.parse(readFileSync(first, 'utf8'));
  const setup: Setup = file.constitution ? file : setupOf(file);
  console.log(describe(content, runHistory(content, setup, Number(second))));
}

if (import.meta.filename === process.argv[1]) main(process.argv.slice(2));
