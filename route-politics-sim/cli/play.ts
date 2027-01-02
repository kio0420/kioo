#!/usr/bin/env node
// T09：文字版，從頭玩到結算。
// 用法（repo 根目錄）：
//   node route-politics-sim/cli/play.ts                     自己玩
//   node route-politics-sim/cli/play.ts --seed 台中          指定種子
//   node route-politics-sim/cli/play.ts --bot 最大運量       看機器策略玩一局
//   node route-politics-sim/cli/play.ts --save 存檔.json     結束時存檔（只有種子與決策）
//   node route-politics-sim/cli/play.ts --load 存檔.json     重播存檔
//   node route-politics-sim/cli/play.ts --scenario b         劇本 B：高雄紅橘線
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { BOTS } from '../core/bots.ts';
import { offers } from '../core/offers.ts';
import { FORM_NAME, isElection, newGame, phaseName, quarterLabel, replay, step, su } from '../core/sim.ts';
import { scorecard } from '../core/score.ts';
import type { Content, Decision, State } from '../core/types.ts';
import { figures, loadContent } from '../tools/load.ts';
import { modelEntries } from '../core/real.ts';
import { modelYear } from '../core/real-b.ts';

const nameOf = (c: Content, st: string) => c.scenario.stations.find((s) => s.id === st)?.name ?? st;
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function statusText(s: State, c: Content): string {
  const lines: string[] = [];
  const next = s.turn + 1;
  const toElection = [...Array(c.scenario.election_every).keys()].map((k) => next + k).find((t) => isElection(c, t));
  lines.push(`── 第 ${next} 回合（${quarterLabel(c, next)}）── 預算 ${s.budget.toFixed(1)} 億｜信任 ${s.trust.toFixed(0)}｜${toElection === next ? '本季選舉' : `下次選舉 ${quarterLabel(c, toElection!)}`}`);
  for (const pr of s.projects) {
    const extra = pr.phase === 'open' ? '' : pr.returned ? '（被退回）' : ['plan', 'eia', 'approve', 'acquire', 'build', 'trial'].includes(pr.phase) ? `（還要約 ${pr.phase_left} 季）` : '';
    const rep = pr.announced_turn !== null ? `｜報告：每日 ${Math.round(pr.reported_demand)} 人、${pr.reported_cost.toFixed(1)} 億` : '';
    const form = c.scenario.kind === 'metro' ? `｜${FORM_NAME[pr.form ?? 'mixed']}${pr.bot ? '、BOT' : ''}` : '';
    lines.push(`  ${nameOf(c, pr.station)}${su(c)}：${phaseName(pr.phase)}${extra}${rep}${form}`);
  }
  const counties = [...new Set(c.scenario.zones.map((z) => z.county))];
  const voters = c.scenario.voters.map((v) => `${v.name} ${s.support[v.id].toFixed(0)}`).join('、');
  lines.push(`  支持度：${counties.map((k) => `${k} ${avg(c.scenario.zones.filter((z) => z.county === k).map((z) => s.support[z.id])).toFixed(0)}`).join('、')}、${voters}`);
  return lines.join('\n');
}

function direction(x: number, base: number, band: number): string {
  if (base === 0) return x > 0 ? '有' : '沒有';
  const r = x / base - 1;
  return Math.abs(r) <= band ? '差不多' : r > 0 ? '比較多' : '比較少';
}

/** 結算：四面成績單、誰受益誰付出、真實對照、模型誤差。 */
export function settlementText(s: State, c: Content): string {
  if (c.scenario.kind === 'metro') return settlementTextB(s, c);
  const p = c.params;
  const sc = scorecard(s, c);
  const F = figures();
  const lines: string[] = ['', '════ 結算（不給總分）════', ''];
  const exact = p.exact_ridership === 1;
  lines.push('【運輸】');
  const realRiders = scorecard(stateWithAllOpen(s), c).transport.new_hsr_riders;
  lines.push(exact
    ? `  新增高鐵旅客每日 ${Math.round(sc.transport.new_hsr_riders)} 人次`
    : `  新增高鐵旅客：和三站都設相比${direction(sc.transport.new_hsr_riders, realRiders, p.direction_band)}（模型誤差大，只顯示方向）`);
  lines.push(`  劇本地區省下的時間 ${sc.transport.local_gain_hours >= 0 ? '約' : '反而多花'} ${Math.abs(Math.round(sc.transport.local_gain_hours))} 人時/日，過路旅客多花 ${Math.round(sc.transport.through_loss_hours)} 人時/日，淨 ${Math.round(sc.transport.net_hours)} 人時/日`);
  for (const [st, v] of Object.entries(sc.transport.entries)) lines.push(`  ${nameOf(c, st)}站${exact ? `每日約 ${Math.round(v)} 人進站` : '有在營運'}`);
  lines.push('【財務】');
  lines.push(`  總支出 ${sc.finance.spent.toFixed(1)} 億、預算餘額 ${sc.finance.balance.toFixed(1)} 億`);
  for (const x of sc.finance.stations) lines.push(`  ${nameOf(c, x.station)}站：花 ${x.spent.toFixed(1)} 億；報告自償率 ${(x.reported_sl * 100).toFixed(0)}%，實際約 ${(x.true_sl * 100).toFixed(0)}%`);
  lines.push('【公平】');
  lines.push(`  劇本地區到最近高鐵站平均 ${sc.fairness.mean_access.toFixed(0)} 分鐘；最遠的是${sc.fairness.worst_zone} ${sc.fairness.worst_access} 分鐘`);
  lines.push('【政治存活】');
  lines.push(`  ${sc.politics.held} 次選舉連任 ${sc.politics.won} 次；落選後被下一任改案 ${sc.politics.successor_changes} 次；最後信任 ${sc.politics.trust.toFixed(0)}`);
  lines.push('', '【誰受益、誰付出代價】');
  for (const l of sc.ledger) lines.push(`  ${l.who}：${l.gain}`);
  if (!sc.ledger.length) lines.push('  沒有明顯的受益者或付出者');
  lines.push('', '【和真實歷史對照】');
  lines.push(`  真實：苗栗、彰化、雲林三站都設，${quarterLabel(c, 24)} 通車（2015-12-01）。三站站體造價合計約 ${(F['F-215'].value! + F['F-217'].value! + F['F-218'].value!).toFixed(2)} 億（F-215、F-217、F-218）。`);
  const built = s.projects.filter((x) => x.phase === 'open');
  lines.push(`  你：${built.length ? built.map((x) => `${nameOf(c, x.station)}站 ${quarterLabel(c, x.open_turn!)} 通車`).join('、') : '沒有設任何一站'}；${s.projects.filter((x) => x.phase === 'cancelled').map((x) => `${nameOf(c, x.station)}不設`).join('、') || '沒有否決'}。`);
  const m = modelEntries(c, '2016');
  lines.push('  模型照真實方案算 2016 年日均進站，和真的比：');
  for (const st of ['miaoli', 'changhua', 'yunlin']) {
    const a = F[c.scenario.real.entries[st]['2016']].value!;
    lines.push(`    ${nameOf(c, st)}站 模型 ${Math.round(m[st])}，真實 ${a}（${m[st] >= a ? '+' : '−'}${Math.abs(Math.round(((m[st] - a) / a) * 100))}%）`);
  }
  lines.push('  誤差公開在 docs/CALIBRATION.md。真實的決定也受當時資訊限制，不是標準答案。');
  return lines.join('\n');
}

/** 劇本 B 的結算：捷運旅次與省下的時間、財務、公平、政治、真實對照（docs/CALIBRATION-B.md）。 */
export function settlementTextB(s: State, c: Content): string {
  const sc = scorecard(s, c);
  const F = figures('scenario-b');
  const v = (id: string) => F[id].value!;
  const lines: string[] = ['', '════ 結算（不給總分）════', ''];
  lines.push('【運輸】');
  lines.push(`  捷運每日約 ${Math.round(sc.transport.new_hsr_riders)} 人次（成熟後，模型檢驗誤差約 10%）`);
  lines.push(`  高雄市民每天省下約 ${Math.round(sc.transport.local_gain_hours)} 人時`);
  if (sc.transport.construction_hours > 0) lines.push(`  施工期間沿線合計多花約 ${Math.round(sc.transport.construction_hours / 1e4)} 萬人時${sc.transport.local_gain_hours > 0 ? `，要通車後約 ${Math.round(sc.transport.construction_hours / sc.transport.local_gain_hours)} 天才賺得回來` : ''}`);
  lines.push('【財務】');
  lines.push(`  總支出 ${sc.finance.spent.toFixed(0)} 億、預算餘額 ${sc.finance.balance.toFixed(0)} 億`);
  for (const x of sc.finance.stations) lines.push(`  ${nameOf(c, x.station)}：花 ${x.spent.toFixed(0)} 億；報告自償率 ${(x.reported_sl * 100).toFixed(0)}%，實際約 ${(x.true_sl * 100).toFixed(0)}%`);
  lines.push('【公平】');
  lines.push(`  各區到最近捷運站平均 ${sc.fairness.mean_access.toFixed(0)} 分鐘；最遠的是${sc.fairness.worst_zone} ${sc.fairness.worst_access} 分鐘`);
  lines.push('【政治存活】');
  lines.push(`  ${sc.politics.held} 次選舉連任 ${sc.politics.won} 次；落選後被下一任改案 ${sc.politics.successor_changes} 次；最後信任 ${sc.politics.trust.toFixed(0)}`);
  lines.push('', '【誰受益、誰付出代價】');
  for (const l of sc.ledger) lines.push(`  ${l.who}：${l.gain}`);
  lines.push('', '【和真實歷史對照】');
  lines.push(`  真實：兩線都蓋，構造是市區地下、郊區高架，採 BOT。紅線 2008Q1、橘線 2008Q3 通車；BOT 後總建設經費 ${v('F-009')} 億（B-F-009）。`);
  const built = s.projects.filter((x) => x.phase === 'open');
  lines.push(`  你：${built.length ? built.map((x) => `${nameOf(c, x.station)} ${quarterLabel(c, x.open_turn!)} 通車（${FORM_NAME[x.form ?? 'mixed']}${x.bot ? '、BOT' : '、自辦'}）`).join('、') : '沒有蓋任何一條線'}。`);
  const m = modelYear(c, 2010);
  lines.push('  模型照真實方案算 2010 年日運量，和真的比：');
  for (const L of ['red', 'orange']) {
    const a = v(c.scenario.real.entries[L]['2010']);
    lines.push(`    ${nameOf(c, L)} 模型 ${Math.round(m[L])}，真實 ${a}（${m[L] >= a ? '+' : '−'}${Math.abs(Math.round(((m[L] - a) / a) * 100))}%）；顧問當年預估 ${v(c.scenario.real.forecast![L]['2010'])}`);
  }
  lines.push('  誤差公開在 docs/CALIBRATION-B.md。真實的決定也受當時資訊限制，不是標準答案。');
  return lines.join('\n');
}

/** 對照用：同一局面，但三站都開。 */
function stateWithAllOpen(s: State): State {
  const t: State = structuredClone(s);
  for (const pr of t.projects) { pr.phase = 'open'; pr.open_turn = pr.open_turn ?? t.turn - 40; }
  t.shuttles = [];
  return t;
}

async function main(argv: string[]) {
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const c = loadContent(arg('--scenario') === 'b' ? 'scenario-b' : 'scenario-a');
  const out = (x: string) => process.stdout.write(x + '\n');
  const load = arg('--load');
  if (load) {
    const save = JSON.parse(readFileSync(load, 'utf8')) as { seed: string; decisions: Decision[][] };
    const s = replay(c, save.seed, save.decisions);
    for (const l of s.log) out(`${quarterLabel(c, l.turn)}  ${l.text}`);
    out(settlementText(s, c));
    return;
  }
  const seed = arg('--seed') ?? 'kioo';
  const botName = arg('--bot');
  const bot = botName ? BOTS[botName] : undefined;
  if (botName && !bot) { out(`沒有這個策略。可以選：${Object.keys(BOTS).join('、')}`); process.exit(1); }
  // 自己排隊讀行：管線輸入時 readline 會一次讀進很多行，不能只靠 question()
  const queue: string[] = [];
  let waiting: ((line: string | null) => void) | null = null;
  let closed = false;
  const rl = bot ? null : createInterface({ input: process.stdin });
  rl?.on('line', (line) => { if (waiting) { const w = waiting; waiting = null; w(line); } else queue.push(line); });
  rl?.on('close', () => { closed = true; if (waiting) { const w = waiting; waiting = null; w(null); } });
  const ask = (prompt: string): Promise<string | null> => {
    process.stdout.write(prompt);
    if (queue.length) return Promise.resolve(queue.shift()!);
    if (closed) return Promise.resolve(null);
    return new Promise((r) => { waiting = r; });
  };
  const b = c.scenario.kind === 'metro';
  out(`《路線政治模擬器》劇本 ${b ? 'B' : 'A'}：${c.scenario.title}。種子：${seed}`);
  out(b ? '你有一筆預算、兩條候選路線，和每四年一次的市長選舉。數字都是模型算的，誤差見 docs/CALIBRATION-B.md。' : '你有一筆預算、三個候選站，和每四年一次的選舉。數字都是模型算的，誤差見 docs/CALIBRATION.md。');
  let s = newGame(c, seed);
  const decisions: Decision[][] = [];
  let shown = 0;
  while (s.turn < c.scenario.turns) {
    out('');
    out(statusText(s, c));
    const chosen: Decision[] = [];
    if (bot) chosen.push(...bot(s, c));
    else {
      const list = offers(s, c);
      for (const [i, o] of list.entries()) {
        out(`  ${i + 1}. ${o.title}`);
        o.choices.forEach((ch, j) => out(`     ${String.fromCharCode(97 + j)}) ${ch.label}`));
      }
      const line = await ask(list.length ? '你的決定（例如 1a 2b，直接按 Enter 跳過；q 結束）：' : '按 Enter 進到下一季（q 結束）：');
      const ans = (line ?? '').trim(); // 輸入結束（檔案或管線讀完）就當作一直按 Enter
      if (line !== null && !process.stdin.isTTY) process.stdout.write('\n');
      if (ans === 'q') break;
      for (const tok of ans.split(/\s+/).filter(Boolean)) {
        const o = list[Number(tok.slice(0, -1)) - 1];
        const ch = o?.choices[tok.slice(-1).charCodeAt(0) - 97];
        if (ch) chosen.push(ch.decision);
        else out(`  看不懂「${tok}」，略過`);
      }
    }
    decisions.push(chosen);
    s = step(s, c, chosen);
    for (const l of s.log.slice(shown)) out(`  · ${l.text}`);
    shown = s.log.length;
  }
  rl?.close();
  out(settlementText(s, c));
  const save = arg('--save');
  if (save) { writeFileSync(save, JSON.stringify({ seed, decisions }, null, 1)); out(`已存檔：${save}`); }
}

if (import.meta.filename === process.argv[1]) await main(process.argv.slice(2));
