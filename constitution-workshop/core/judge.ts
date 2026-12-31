// T05：RULES 第 4 節的合憲判斷。
import { FIELDS } from './types.ts';
import type { ClauseRef, Constitution, Content, Ctx, Field, Judgment, Norm, Norms, Rules } from './types.ts';

type Value = boolean | null;
type Sourced = Norm & { clause: ClauseRef };
type Found = { cycle: boolean };

export function clauseOf(content: Content, con: Constitution, field: Field) {
  const found = content.clauses[field].options.find((o) => o.option === con[field]);
  if (!found) throw new Error(`欄位 ${field} 沒有選項 ${con[field]}`);
  return found;
}

/** 同一部憲法要判很多次時，先整理一次；各行動的規範用到才挑出來。 */
export function prepare(content: Content, con: Constitution): Rules {
  const sources: [Norms, ClauseRef][] = FIELDS.map((field) => {
    const c = clauseOf(content, con, field);
    return [c, { field, option: c.option }];
  });
  return { content, con, sources, byAction: new Map() };
}

function about(rules: Rules, action: string) {
  let found = rules.byAction.get(action);
  if (!found) {
    const only = (list: [Norms, ClauseRef][]) =>
      list.flatMap(([norms, clause]): [Norms, ClauseRef][] => {
        const mine: Norms = {
          grants: norms.grants.filter((n) => n.action === action),
          bans: norms.bans.filter((n) => n.action === action),
          vague: norms.vague.filter((n) => n.action === action),
        };
        return mine.grants.length || mine.bans.length || mine.vague.length ? [[mine, clause]] : [];
      });
    const entrench = rules.sources[FIELDS.indexOf('entrench')];
    found = {
      sources: only(rules.sources),
      base: only([[rules.content.baseline, 'baseline']]),
      override: entrench[0].bans.filter((n) => n.action === action),
    };
    rules.byAction.set(action, found);
  }
  return found;
}

export function judge(content: Content, constitution: Constitution, actor: string, action: string, ctx: Ctx): Judgment {
  return judgeWith(prepare(content, constitution), actor, action, ctx);
}

export function judgeWith(rules: Rules, actor: string, action: string, ctx: Ctx): Judgment {
  const { content, con: constitution } = rules;

  // querying：為了 "done:" 條件，一路上正在查的行動
  function decide(who: string, act: string, querying: ReadonlySet<string>, found: Found): Judgment {
    const value = (cond: string): Value => {
      if (cond.startsWith('done:')) return done(cond.slice(5), querying, found);
      const v = ctx[cond];
      return v === null ? null : v === true;
    };
    const holds = (cond: string): boolean => {
      if (cond.includes('=')) {
        const [field, option] = cond.split('=');
        return constitution[field as Field] === option;
      }
      return cond.startsWith('not:') ? !value(cond.slice(4)) : value(cond) === true;
    };
    const pick = (list: [Norms, ClauseRef][], k: keyof Norms): Sourced[] =>
      list.flatMap(([norms, clause]) => norms[k].map((n) => ({ ...n, clause })));
    const norms = about(rules, act);
    const mine = (n: Norm) => n.actor === who || n.actor === 'any';

    // RULES 13.1：不可修改條款的禁止高於一切
    if (norms.override.some((n) => mine(n) && (n.when ?? []).every(holds)))
      return { verdict: 'unlawful', reason: 'banned', clause: { field: 'entrench', option: constitution.entrench } };

    const scan = (list: [Norms, ClauseRef][]): Judgment | null => {
      const active = (n: Sourced) => mine(n) && (n.when ?? []).every(holds);
      const bans = pick(list, 'bans').filter(active);
      const vague = pick(list, 'vague').filter(active);
      const grants = pick(list, 'grants').filter(mine);
      if (!bans.length && !vague.length && !grants.length) return null;
      const state = grants.map((g) => (g.needs ?? []).map(value));
      const met = state.findIndex((s) => s.every((v) => v === true));
      const stuck = state.findIndex((s) => s.includes(null) && !s.includes(false));
      if (bans.length) {
        return met >= 0
          ? { verdict: 'grey', reason: 'conflict', clause: bans[0].clause }
          : { verdict: 'unlawful', reason: 'banned', clause: bans[0].clause };
      }
      if (vague.length) return { verdict: 'grey', reason: 'vague', clause: vague[0].clause, question: vague[0].question };
      if (met >= 0) return { verdict: 'lawful', reason: 'granted', clause: grants[met].clause };
      return stuck >= 0
        ? { verdict: 'grey', reason: 'stuck', clause: grants[stuck].clause }
        : { verdict: 'unlawful', reason: 'condition', clause: grants[0].clause };
    };

    // 條文完全沒提到這個人做這件事，才看基本規範
    const hit = scan(norms.sources) ?? scan(norms.base);
    if (hit) return hit;
    const other = pick([...norms.sources, ...norms.base], 'grants')[0];
    if (other) return { verdict: 'unlawful', reason: 'others', clause: other.clause };
    return content.catalog.actions[act].kind === 'civil'
      ? { verdict: 'lawful', reason: 'civil', clause: null }
      : { verdict: 'grey', reason: 'unwritten', clause: null };
  }

  // RULES 4.3：還沒完成、現在也沒人能合憲地做、而且查下去繞回正在查的行動 → 無人可表示
  function done(target: string, querying: ReadonlySet<string>, found: Found): Value {
    if (ctx.done?.has(target)) return true;
    if (querying.has(target)) {
      found.cycle = true;
      return null;
    }
    const inner: Found = { cycle: false };
    const next = new Set(querying).add(target);
    const someone = Object.keys(content.catalog.actors).some((who) => decide(who, target, next, inner).verdict === 'lawful');
    if (someone || !inner.cycle) return false;
    found.cycle = true;
    return null;
  }

  return decide(actor, action, new Set([action]), { cycle: false });
}
