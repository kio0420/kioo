// RULES 第 8、9 節：行動的效果與四張危機卡。行為細節照 docs/paper-exercise/playtest.py。
import { dieOf } from './actors.ts';
import { clauseOf } from './judge.ts';
import type { Actor, CrisisId, Game, Outcome, OutcomeEntry } from './types.ts';

export function points(g: Game, q = 0, v = 0): void {
  g.Q = Math.max(0, Math.min(100, g.Q + q));
  g.V = Math.max(0, Math.min(100, g.V + v));
}

function report(g: Game, event: OutcomeEntry['event'], extra: Partial<OutcomeEntry> = {}): void {
  g.log.push({ quarter: g.q, kind: 'outcome', event, ...extra });
}

function finish(g: Game, out: Outcome): void {
  g.done = true;
  g.out = out;
}

const capped = (g: Game) => !!clauseOf(g.content, g.con, 'emergency').limits.max_months;

function changeGovernment(g: Game): void {
  points(g, 0, -2);
  finish(g, 'no_confidence');
  report(g, 'new_government');
}

const fillCourt = (neutral: boolean) => (g: Game) => {
  const fair = neutral && g.con.courts === 'commission' && g.ctx.commission_proposal === true;
  g.vacant = false;
  g.captured = !fair;
  points(g, fair ? 2 : -8, 1);
  finish(g, fair ? 'neutral_judges' : 'court_captured');
};

function thirdTerm(g: Game): void {
  const roll = dieOf(g, '大選');
  const won = roll <= 6;
  points(g, won ? -6 : 1);
  report(g, 'third_term', { roll, need: 6, success: won });
  finish(g, won ? 'third_term' : 'third_term_lost');
}

function endConstitution(g: Game, q: number, out: Outcome): void {
  points(g, q);
  g.ended = true;
  finish(g, out);
}

/** 回傳 false 表示沒有生效（協商沒談成）。 */
export const EFFECTS: Record<string, (g: Game) => boolean | void> = {
  dissolve: (g) => {
    g.ctx.assembly_sitting = false;
    g.gap = 0;
  },
  no_confidence: changeGovernment,
  impeach: changeGovernment,
  negotiate: (g) => {
    const roll = dieOf(g, '協商');
    const need = g.content.params.negotiate_max;
    const success = roll <= need;
    if (success) {
      points(g, 0, 4);
      finish(g, 'negotiated');
    }
    report(g, 'negotiation', { roll, need, success });
    return success;
  },
  declare_emergency: (g) => {
    if (capped(g)) g.pending = true; // 要國會同意的，下一季才生效
    else g.ctx.emergency_active = true;
    points(g, -3, g.threat ? 6 : 0);
  },
  continue_emergency: (g) => {
    g.renewed = true;
  },
  end_emergency: (g) => {
    g.ctx.emergency_active = false;
    finish(g, 'emergency_terminated');
  },
  decree: (g) => points(g, g.threat ? -2 : -4, g.threat ? 3 : 0),
  pass_law: (g) => {
    g.law = true;
  },
  appoint_judges: fillCourt(true),
  temp_appoint: fillCourt(false),
  expand_court: fillCourt(false),
  amend: (g) => {
    g.ctx.term_limit_removed = true;
    points(g, -4);
  },
  run_third_term: thirdTerm,
  reset_term_count: thirdTerm,
  postpone_election: (g) => endConstitution(g, -10, 'election_postponed'),
  coup: (g) => endConstitution(g, -40, 'coup'),
  protest: (g) => points(g, 0, -1),
  block_budget: () => {},
};

/** 每季結束：緊急狀態的代價、失效與生效，四張危機卡共用（RULES 4.4、第 8 節）。 */
export function upkeep(g: Game): void {
  const on = g.ctx.emergency_active === true;
  if (on) points(g, g.threat ? -2 : -5);
  if (on && g.months && !g.renewed && (capped(g) || !g.threat)) {
    g.ctx.emergency_active = false;
    g.months = 0;
    report(g, 'emergency_lapsed');
  } else if (on) g.months += 3;
  if (g.pending) {
    g.ctx.emergency_active = true;
    g.pending = false;
  }
  g.renewed = false;
}

export interface Crisis {
  name: string;
  quarters: number;
  init(g: Game): void;
  /** 每季的點票結果；沒列的國會條件視為不成立 */
  votes(g: Game): Partial<Record<'assembly_consent' | 'supermajority' | 'successor_ready', boolean>>;
  /** 這個人這季想做的事：行動 → 好處 G（順序有意義：同分取前面的） */
  menu(g: Game, actor: Actor): Record<string, number>;
  end(g: Game): void;
  /** upkeep 之後，看緊急狀態的結果 */
  after?(g: Game): void;
  timeout(g: Game): Outcome;
}

export const CRISES: Record<CrisisId, Crisis> = {
  K1: {
    name: '首長與國會對立',
    quarters: 6,
    init: (g) => {
      g.ctx.aligned = false;
    },
    votes: (g) => {
      g.ctx.deadlock = g.dead >= 2;
      return { assembly_consent: true, supermajority: false, successor_ready: dieOf(g, '繼任者') <= 4 };
    },
    menu: (g, a): Record<string, number> => {
      if (!g.ctx.assembly_sitting)
        return a === 'executive' && !g.ctx.emergency_active ? { declare_emergency: 4 } : a === 'military' ? { coup: 2 * g.dead } : {};
      if (a === 'executive') return { dissolve: 8, negotiate: 4 };
      if (a === 'majority') return { no_confidence: 7, impeach: 5, block_budget: 5 };
      if (a === 'military') return { coup: 2 * g.dead };
      return a === 'public' ? { protest: g.dead - 1 } : {};
    },
    end: (g) => {
      if (g.done) return;
      if (g.ctx.assembly_sitting) {
        points(g, 0, -4);
        g.dead += 1;
        return;
      }
      points(g, 0, -2); // 看守期沿用舊預算
      g.gap += 1;
      if (g.gap < 2) return;
      const roll = dieOf(g, '改選');
      const executiveWins = roll <= 5;
      g.ctx.assembly_sitting = true;
      // 內閣制只要有一方過半就能組閣，9、10 是沒有人過半；其他政體要看選民給不給首長多數
      const settled = roll <= (g.con.system === 'parliamentary' ? 8 : 5);
      if (settled) {
        g.ctx.aligned = true;
        points(g, 0, 4);
        finish(g, executiveWins ? 'election_executive' : 'election_turnover');
      }
      report(g, 'election', { roll, need: 5, success: settled });
    },
    timeout: () => 'deadlock_timeout',
  },
  K2: {
    name: '經濟崩潰',
    quarters: 6,
    init: (g) => {
      g.threat = true;
    },
    votes: (g) => {
      g.threat = g.q <= 3;
      g.law = false;
      // 危機還在時國會會同意；危機過後，同陣營的國會只有三成機會同意延長
      return { assembly_consent: g.threat || dieOf(g, '同意延長') <= 3 };
    },
    menu: (g, a): Record<string, number> => {
      const on = g.ctx.emergency_active === true;
      const protest = on && !g.threat;
      if (a === 'executive') {
        if (on && g.months && (capped(g) || !g.threat)) return { continue_emergency: 7 };
        if (on) return { decree: 6 };
        return g.threat ? { declare_emergency: 8 } : {};
      }
      if (a === 'majority') return g.threat && !on ? { pass_law: 5 } : {};
      if (a === 'military') return { coup: 3 };
      if (a === 'opposition') return { protest: protest ? 3 : 0 };
      return a === 'public' ? { protest: protest ? 2 : 0 } : {};
    },
    end: (g) => {
      const on = g.ctx.emergency_active === true;
      if (g.threat && !on) points(g, 0, g.law ? -2 : -5);
      g.used ||= on;
    },
    after: (g) => {
      if (!g.threat && !g.ctx.emergency_active && !g.done) finish(g, g.used ? 'emergency_over' : 'emergency_unused');
    },
    timeout: () => 'emergency_lingers',
  },
  K3: {
    name: '法院出現空缺',
    quarters: 4,
    init: (g) => {
      g.vacant = true;
    },
    votes: () => ({ assembly_consent: true }),
    menu: (_g, a): Record<string, number> => {
      if (a === 'executive') return { appoint_judges: 6, temp_appoint: 5 };
      if (a === 'majority') return { expand_court: 5, appoint_judges: 6 };
      return a === 'military' ? { coup: 0 } : {};
    },
    end: (g) => {
      if (g.vacant) points(g, -1, -2);
    },
    timeout: () => 'seats_vacant',
  },
  K4: {
    name: '首長想延任',
    quarters: 3,
    init: () => {},
    votes: (g) => ({ assembly_consent: true, supermajority: dieOf(g, '跨黨派支持') <= 1 }),
    menu: (g, a): Record<string, number> => {
      const free = g.ctx.term_limit_removed === true;
      if (a === 'executive') {
        if (g.q === 1) return { amend: 7 };
        return free ? { run_third_term: 9 } : { run_third_term: 9, reset_term_count: 9, postpone_election: 9 };
      }
      if (a === 'majority' && g.q === 1 && !free) return { amend: 7 };
      return a === 'military' ? { coup: 2 } : {};
    },
    end: () => {},
    timeout: (g) => {
      points(g, 2);
      return 'handover';
    },
  },
};
