// RULES 第 19 節：驗屍報告。數字只來自真的重跑。
import type { Autopsy, Batch, Counterfactual, Faction, History, Setup } from './api.ts';
import { modsOf, signatures } from './convention.ts';
import { endingOf } from './endings.ts';
import { newGame, play } from './history.ts';
import { prepare } from './judge.ts';
import { FIELDS } from './types.ts';
import type { ActionEntry, Content, Field, LogEntry } from './types.ts';

/** 種子固定 1..games，和這一局的種子無關。 */
export function runBatch(content: Content, setup: Setup, signers: readonly Faction[], games: number): Batch {
  const rules = prepare(content, setup.constitution);
  const mods = modsOf(content, setup);
  return batchOf(Array.from({ length: games }, (_, i) => play(newGame(content, setup, i + 1, signers, rules, mods), signers)));
}

export function batchOf(runs: readonly Pick<History, 'lifespan' | 'ended' | 'quality' | 'governance'>[]): Batch {
  const games = runs.length;
  const lifespans: number[] = [];
  const endings: Batch['endings'] = {};
  let survived = 0, quality = 0, governance = 0;
  for (const h of runs) {
    lifespans.push(h.lifespan);
    const ending = endingOf(h);
    endings[ending] = (endings[ending] ?? 0) + 1;
    if (!h.ended) survived++;
    quality += h.quality;
    governance += h.governance;
  }
  lifespans.sort((a, b) => a - b);
  return {
    games,
    survived: survived / games,
    medianLifespan: (lifespans[(games - 1) >> 1] + lifespans[games >> 1]) / 2,
    quality: quality / games,
    governance: governance / games,
    endings,
  };
}

/** 哪些行動會造成這個停止或壞結局 */
const CAUSES: Record<string, string[]> = {
  coup: ['coup'],
  election_postponed: ['postpone_election'],
  elections_abolished: ['end_elections'],
  replaced: ['replace_constitution'],
  rewritten: ['rewrite_constitution'],
  deadlock_timeout: ['block_budget', 'dissolve'],
  emergency_lingers: ['declare_emergency', 'continue_emergency'],
  epidemic_lingers: ['declare_emergency', 'continue_emergency'],
  court_captured: ['appoint_judges', 'temp_appoint', 'expand_court'],
  court_majority: ['appoint_judges'],
  third_term: ['run_third_term', 'reset_term_count'],
  rival_banned: ['ban_rival_party'],
  military_budget: ['set_military_budget'],
  loser_stays: ['annul_election', 'defy_ruling'],
  region_suspended: ['suspend_region'],
  region_standoff: ['refuse_compliance'],
  court_weakened: ['amend_courts', 'plebiscite'],
  caretaker_timeout: ['caretaker_rule'],
  old_guard_purged: ['purge'],
};

const WORKED = ['done', 'allowed', 'seized'];
const isAction = (e: LogEntry): e is ActionEntry => e.kind !== 'outcome';

/** 相關條文：判決引用的那一條；沒寫到的事算在行動所屬的欄位；基本規範沒有欄位。 */
function fieldOf(content: Content, e: ActionEntry): Field | 'baseline' {
  if (e.clause === 'baseline') return 'baseline';
  if (e.clause) return e.clause.field;
  const field = content.catalog.actions[e.action].field;
  return (FIELDS as readonly string[]).includes(field) ? (field as Field) : 'baseline';
}

/** 法院准許的事，也和誰任命法院有關。 */
const fieldsOf = (content: Content, e: ActionEntry): (Field | 'baseline')[] => (e.kind === 'allowed' ? [fieldOf(content, e), 'courts'] : [fieldOf(content, e)]);

function causesOf(log: LogEntry[], outcome: string): ActionEntry[] {
  const acts = log.filter(isAction);
  const causes = acts.filter((e) => CAUSES[outcome]?.includes(e.action) && WORKED.includes(e.kind));
  // 期限到了還沒解決、沒有哪一筆「造成」結局時，列出這場的紀錄
  return causes.length ? causes : acts.filter((e) => e.kind !== 'moot');
}

/** 最後一個和條文有關的壞結局；全都只牽涉基本規範時，就是最後一個壞結局。 */
function lastBadOf(content: Content, history: History) {
  const bad = history.crises.filter((c) => c.bad).reverse();
  return bad.find((c) => causesOf(c.log, c.outcome).some((e) => fieldsOf(content, e).some((f) => f !== 'baseline'))) ?? bad[0];
}

function turningPoint(content: Content, history: History): Autopsy['turning'] {
  const { ended } = history;
  let log: LogEntry[];
  let offset = 0;
  // 危機之後的承平期才停止適用
  const inPeace = ended !== null && history.peace.length === history.crises.length;
  const found = inPeace ? null
    : ended ? history.crises.at(-1)! : lastBadOf(content, history);
  if (found === undefined) return null;
  if (found) {
    log = found.log;
    offset = found.start - 1;
  } else log = history.peace.at(-1)!.log;
  const outcome = ended ? ended.cause : found!.outcome;

  // 名存實亡沒有動手的那一刻：看法院最後一次被補滿的那一場
  const filled = ended?.cause === 'hollowed' ? history.crises.filter((c, i) => c.captured && !history.crises[i - 1]?.captured).at(-1) : undefined;
  const entries = filled ? causesOf(filled.log, filled.outcome) : causesOf(log, outcome);
  // 承平期的停止適用沒有單一條文：看最後一個壞結局的條文，加上決定能不能修補的兩欄；武力奪權再看軍隊
  const lastBad = inPeace && !filled ? lastBadOf(content, history) : undefined;
  const general: Field[] = !inPeace ? [] : filled ? ['courts'] : ended!.cause === 'coup' ? ['military', 'amend'] : ['amend', 'entrench'];
  const related = lastBad ? causesOf(lastBad.log, lastBad.outcome) : [];
  const fields = [...new Set([...[...related, ...entries].flatMap((e) => fieldsOf(content, e)), ...general])]
    .filter((f): f is Field => f !== 'baseline').slice(0, 3);
  const last = entries.at(-1);
  return {
    kind: ended ? 'ended' : 'bad',
    quarter: ended ? ended.quarter : last ? offset + last.quarter : found!.end,
    crisis: found ? found.id : null,
    outcome,
    entries,
    fields,
    ...(filled ? { since: { quarter: filled.start, crisis: filled.id } } : {}),
  };
}

function savesOf(content: Content, setup: Setup, history: History): Autopsy['saves'] {
  const records = [
    ...history.crises.flatMap((c) => c.log.filter(isAction).map((entry) => ({ quarter: c.start + entry.quarter - 1, entry }))),
    ...history.peace.flatMap((p) => p.log.filter(isAction).map((entry) => ({ quarter: p.quarter, entry }))),
  ].filter((r) => ['deterred', 'blocked', 'failed'].includes(r.entry.kind));
  records.sort((a, b) => a.quarter - b.quarter);
  const byClause = new Map<Field, Autopsy['saves'][number]>();
  for (const r of records) {
    const field = fieldOf(content, r.entry);
    if (field === 'baseline') continue; // 每部憲法都有的規範，不算這部條文的功勞
    let save = byClause.get(field);
    if (!save) byClause.set(field, (save = { field, option: setup.constitution[field], count: 0, examples: [] }));
    save.count++;
    if (save.examples.length < 3) save.examples.push(r);
  }
  return [...byClause.values()].sort((a, b) => b.count - a.count).slice(0, 3);
}

export function autopsy(content: Content, setup: Setup, history: History, games = 200, onProgress?: (done: number, total: number) => void): Autopsy {
  const turning = turningPoint(content, history);
  const counterfactuals: Counterfactual[] = [];
  const total = 1 + (turning?.fields ?? []).reduce((n, f) => n + content.clauses[f].options.length - 1, 0);
  const original = runBatch(content, setup, history.signers, games);
  onProgress?.(1, total);
  for (const field of turning?.fields ?? []) {
    const from = setup.constitution[field];
    for (const { option: to } of content.clauses[field].options) {
      if (to === from) continue;
      // 換掉的選項不帶模糊
      const changed: Setup = { ...setup, constitution: { ...setup.constitution, [field]: to }, vague: setup.vague.filter((f) => f !== field) };
      counterfactuals.push({
        field, from, to,
        batch: runBatch(content, changed, history.signers, games),
        signers: signatures(content, changed).filter((s) => s.signs).length,
      });
      onProgress?.(1 + counterfactuals.length, total);
    }
  }
  return { turning, saves: savesOf(content, setup, history), original, counterfactuals };
}
