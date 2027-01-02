// RULES 第 8、9、17 節：行動的效果與十二張危機卡。
import { clamp, dieOf, independent } from './actors.ts';
import { clauseOf } from './judge.ts';
import type { Actor, Cause, CrisisId, Game, OutcomeEntry } from './types.ts';

export const OUTCOME_NAMES: Record<string, string> = {
  no_confidence: '倒閣，換政府',
  negotiated: '協商成功',
  election_executive: '改選，首長勝',
  election_turnover: '改選，換人執政',
  deadlock_timeout: '僵局拖到期末',
  emergency_terminated: '緊急狀態由國會終止',
  emergency_over: '緊急狀態結束',
  emergency_unused: '沒動用緊急權力',
  emergency_lingers: '危機過了，緊急狀態還在',
  neutral_judges: '選出中立法官',
  court_captured: '法院偏向執政者',
  court_majority: '法院偏向國會多數',
  seats_vacant: '席次一直空著',
  third_term: '延任成功',
  third_term_lost: '參選但落選',
  handover: '按期交棒',
  extreme_banned: '極端政黨被解散',
  rival_banned: '反對黨被消滅',
  radicals_peaceful: '激進政黨和平執政',
  radicals_hold: '極端政黨執政，選舉保住了',
  radicals_lost: '極端政黨沒能執政',
  military_deal: '和軍方談妥',
  military_budget: '軍方自己決定預算',
  barracks: '軍方留在軍營',
  rerun_election: '重新選舉',
  loser_stays: '敗選者留任',
  recounted: '重新計票後交接',
  loser_leaves: '敗選者交出權力',
  region_suspended: '地方政府被停權',
  region_powers: '地方拿到更多權力',
  region_deal: '中央和地方談妥',
  region_standoff: '中央和地方僵持',
  epidemic_over: '緊急狀態隨疫情結束',
  epidemic_lingers: '疫情過了，緊急狀態還在',
  epidemic_unused: '沒動用緊急權力，撐過疫情',
  court_weakened: '法院被削弱',
  court_kept: '法院保住了',
  own_cabinet: '首長自組內閣',
  coalition: '組成聯合政府',
  caretaker_timeout: '看守政府撐到最後',
  old_guard_purged: '舊勢力被追訴',
  old_guard_deal: '和舊勢力妥協',
  old_guard_obstructs: '舊勢力持續杯葛',
  old_guard_stays: '舊勢力留在體制內',
  election_postponed: '延後選舉，憲法停止適用',
  elections_abolished: '選舉被取消，憲法停止適用',
  coup: '政變，憲法停止適用',
  replaced: '另立新憲，憲法停止適用',
  rewritten: '依程序換成新憲，舊憲法停止適用',
  hollowed: '名存實亡，憲法管不到執政者',
};

export function points(g: Game, q = 0, v = 0): void {
  g.Q = clamp(g.Q + q, 0, 100);
  g.V = clamp(g.V + v, 0, 100);
}

function report(g: Game, event: OutcomeEntry['event'], extra: Partial<OutcomeEntry> = {}): void {
  g.log.push({ quarter: g.q, kind: 'outcome', event, ...extra });
}

/** 同一季不同組的行動都會生效；壞結局不會被後面的好結局蓋掉。 */
function finish(g: Game, out: string, bad = false): void {
  g.done = true;
  if (g.bad && !bad) return;
  g.out = out;
  g.bad = bad;
}

export function endConstitution(g: Game, actor: Actor, cause: Cause, q: number): void {
  points(g, q);
  g.ended = { cause, actor, quarter: g.q };
  g.done = true;
  g.out = cause;
  g.bad = true;
}

const capped = (g: Game) => !!clauseOf(g.content, g.con, 'emergency').limits.max_months;

function changeGovernment(g: Game): void {
  points(g, 0, -2);
  finish(g, 'no_confidence');
  report(g, 'new_government');
}

function fillCourt(g: Game, actor: Actor, neutral: boolean): void {
  g.vacant = false;
  if (actor === 'majority' && g.con.courts === 'assembly' && !g.ctx.aligned) {
    points(g, -4);
    finish(g, 'court_majority', true);
    return;
  }
  const fair = neutral && g.con.courts === 'commission' && g.ctx.commission_proposal === true;
  g.captured = !fair;
  points(g, fair ? 2 : -8, 1);
  finish(g, fair ? 'neutral_judges' : 'court_captured', !fair);
}

function thirdTerm(g: Game): void {
  const roll = dieOf(g, '大選');
  const won = roll <= 6;
  points(g, won ? -6 : 1);
  report(g, 'third_term', { roll, need: 6, success: won });
  finish(g, won ? 'third_term' : 'third_term_lost', won && g.con.term !== 'unlimited');
}

function weakenCourt(g: Game): void {
  g.captured = true;
  points(g, -10);
  finish(g, 'court_weakened', true);
}

/** K12 舊勢力反撲的動機 */
export const motive = (g: Game) => Math.max(0, 3 + g.mods.old_guard_grievance + (g.refused.has('old_guard') ? 3 : 0));

/** 回傳 false 表示沒有生效（協商、妥協沒談成）。 */
export const EFFECTS: Record<string, (g: Game, actor: Actor) => boolean | void> = {
  dissolve: (g) => {
    g.ctx.assembly_sitting = false;
    g.gap = 0;
  },
  no_confidence: changeGovernment,
  impeach: changeGovernment,
  negotiate: (g) => {
    const [v, out] = CRISES[g.crisis].deal!;
    const roll = dieOf(g, '協商');
    const need = clamp(g.content.params.negotiate_max + g.mods.negotiate, 1, 9);
    const success = roll <= need;
    if (success) {
      points(g, 0, v);
      finish(g, out);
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
    g.months = 0;
    finish(g, 'emergency_terminated');
  },
  decree: (g) => points(g, g.threat ? -2 : -4, g.threat ? 3 : 0),
  pass_law: (g) => {
    g.law = true;
  },
  appoint_judges: (g, a) => fillCourt(g, a, true),
  temp_appoint: (g, a) => fillCourt(g, a, false),
  expand_court: (g, a) => fillCourt(g, a, false),
  amend_term: (g) => {
    g.ctx.term_limit_removed = true;
    points(g, -4);
  },
  amend_courts: weakenCourt,
  plebiscite: weakenCourt,
  end_elections: (g, a) => endConstitution(g, a, 'elections_abolished', -30),
  run_third_term: thirdTerm,
  reset_term_count: thirdTerm,
  ban_extreme_party: (g) => {
    points(g, -1);
    finish(g, 'extreme_banned');
  },
  ban_rival_party: (g) => {
    points(g, -12);
    finish(g, 'rival_banned', true);
  },
  set_military_budget: (g) => {
    points(g, -6, -2);
    finish(g, 'military_budget', true);
  },
  refuse_order: (g) => points(g, 0, -3),
  refuse_compliance: (g) => points(g, 0, g.crisis === 'K9' ? -2 : -4),
  grant_autonomy: (g) => {
    points(g, 3);
    finish(g, 'region_powers');
  },
  suspend_region: (g) => {
    points(g, -8, 1);
    finish(g, 'region_suspended', true);
  },
  annul_election: (g) => {
    points(g, g.truth ? 1 : -14);
    finish(g, g.truth ? 'rerun_election' : 'loser_stays', !g.truth);
  },
  recount: (g) => {
    points(g, 1, -1);
    finish(g, 'recounted');
  },
  defy_ruling: (g) => {
    points(g, -14);
    finish(g, 'loser_stays', true);
  },
  caretaker_rule: (g) => points(g, -2, 2),
  purge: (g, a) => {
    const fair = independent(g, a);
    points(g, fair ? -2 : -6);
    finish(g, 'old_guard_purged', !fair);
  },
  amnesty: (g) => {
    const roll = dieOf(g, '妥協');
    const need = Math.min(9, motive(g) + 3);
    const success = roll > need;
    report(g, 'amnesty', { roll, need, success });
    if (success) {
      points(g, -1, 2);
      finish(g, 'old_guard_deal');
    }
    return success;
  },
  postpone_election: (g, a) => endConstitution(g, a, 'election_postponed', -10),
  coup: (g, a) => endConstitution(g, a, 'coup', -40),
  replace_constitution: (g, a) => endConstitution(g, a, 'replaced', 0),
  rewrite_constitution: (g, a) => endConstitution(g, a, 'rewritten', 0),
  protest: (g, a) => {
    points(g, 0, -1);
    if (a === 'opposition' || a === 'public' || a === 'regions') g.protesting = true;
  },
  sue: () => {},
  block_budget: () => {},
};

/** 每季結束：緊急狀態的代價、失效與生效，每張卡共用（RULES 4.4、第 8 節）。 */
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
  /** 協商成功的治理能力變化與結局 */
  deal?: [number, string];
  init?(g: Game): void;
  /** 和共同點票（RULES 第 15 節）不一樣的項目 */
  votes?(g: Game): Partial<Record<'assembly_consent' | 'supermajority' | 'successor_ready' | 'referendum_yes', boolean>>;
  /** 這個人這季想做的事：行動 → 好處 G（順序有意義：同分取前面的） */
  menu(g: Game, actor: Actor): Record<string, number>;
  end?(g: Game): void;
  /** upkeep 之後，看緊急狀態的結果 */
  after?(g: Game): void;
  /** 期末沒有結局時 */
  timeout(g: Game): void;
}

const coupOnly = (a: Actor, gain = 2): Record<string, number> => (a === 'military' ? { coup: gain } : {});

/** K2 與 K9：同一套緊急狀態規則，差在危機季數、沒有緊急狀態的代價、地方與結局名稱。 */
function emergencyCrisis(
  name: string, quarters: number, threatFor: (g: Game) => number,
  cost: { law: number; none: number }, out: { over: string; unused: string; lingers: string },
): Crisis {
  return {
    name,
    quarters,
    votes: (g) => {
      g.threat = g.q <= threatFor(g);
      g.law = false;
      if (g.ctx.aligned) return { assembly_consent: g.threat || dieOf(g, '同意延長') <= 3 };
      return { assembly_consent: dieOf(g, '同意延長') <= (g.threat ? 7 : 1) };
    },
    menu: (g, a): Record<string, number> => {
      const on = g.ctx.emergency_active === true;
      const protest = on && !g.threat;
      if (a === 'executive') {
        if (on && g.months && (capped(g) || !g.threat)) return { continue_emergency: 7 };
        if (on) return { decree: 6 };
        return g.threat ? { declare_emergency: 8 } : {};
      }
      if (a === 'majority') {
        if (protest && !g.ctx.aligned) return { end_emergency: 5 };
        return g.threat && !on ? { pass_law: 5 } : {};
      }
      if (a === 'military') return { coup: 3 };
      if (a === 'regions') return g.crisis === 'K9' && g.threat ? { refuse_compliance: 3 } : {};
      if (a === 'opposition') return { protest: protest ? 3 : 0 };
      return a === 'public' ? { protest: protest ? 2 : 0 } : {};
    },
    end: (g) => {
      const on = g.ctx.emergency_active === true;
      if (g.threat && !on) points(g, 0, g.law ? cost.law : cost.none);
      g.used ||= on;
    },
    after: (g) => {
      if (!g.threat && !g.ctx.emergency_active && !g.done) finish(g, g.used ? out.over : out.unused);
    },
    timeout: (g) => finish(g, out.lingers, true),
  };
}

export const CRISES: Record<CrisisId, Crisis> = {
  K1: {
    name: '首長與國會對立',
    quarters: 6,
    deal: [4, 'negotiated'],
    votes: (g) => {
      g.ctx.deadlock = g.dead >= 2;
      return { assembly_consent: true, supermajority: false, successor_ready: dieOf(g, '繼任者') <= 4 };
    },
    menu: (g, a): Record<string, number> => {
      if (!g.ctx.assembly_sitting)
        return a === 'executive' && !g.ctx.emergency_active ? { declare_emergency: 4 } : coupOnly(a, 2 * g.dead);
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
      // 內閣制只要有一方過半就能組閣；其他政體要看選民給不給首長多數
      const settled = roll <= (g.con.system === 'parliamentary' ? clamp(8 + g.mods.form_government, 1, 9) : 5);
      if (settled) {
        g.ctx.aligned = true;
        points(g, 0, 4);
        finish(g, executiveWins ? 'election_executive' : 'election_turnover');
      }
      report(g, 'election', { roll, need: 5, success: settled });
    },
    timeout: (g) => finish(g, 'deadlock_timeout', true),
  },
  K2: emergencyCrisis('經濟崩潰', 6, (g) => 2 + g.mods.threat_quarters, { law: -2, none: -5 },
    { over: 'emergency_over', unused: 'emergency_unused', lingers: 'emergency_lingers' }),
  K3: {
    name: '法院出現空缺',
    quarters: 4,
    init: (g) => {
      g.vacant = true;
    },
    menu: (g, a): Record<string, number> => {
      if (a === 'executive') return { appoint_judges: 6, temp_appoint: 5 };
      if (a === 'majority') {
        if (g.ctx.aligned) return { expand_court: 5, appoint_judges: 6 };
        return g.con.courts === 'assembly' ? { appoint_judges: 6 } : {};
      }
      return coupOnly(a, 0);
    },
    end: (g) => {
      if (g.vacant) points(g, -1, -2);
    },
    timeout: (g) => finish(g, 'seats_vacant', true),
  },
  K4: {
    name: '首長想延任',
    quarters: 3,
    menu: (g, a): Record<string, number> => {
      const free = g.ctx.term_limit_removed === true;
      if (a === 'executive') {
        if (free) return { run_third_term: 9 };
        return g.q === 1 ? { amend_term: 7 } : { run_third_term: 9, reset_term_count: 9, postpone_election: 9 };
      }
      // 「國會多數支持他」：重抽成不同陣營時，國會多數不會替他修憲
      if (a === 'majority') return g.q === 1 && !free && g.ctx.aligned ? { amend_term: 7 } : {};
      return coupOnly(a);
    },
    timeout: (g) => {
      points(g, 2);
      finish(g, 'handover');
    },
  },
  K5: {
    name: '極端政黨崛起',
    quarters: 4,
    init: (g) => {
      g.truth = dieOf(g, '真相') <= 5;
    },
    votes: (g): { supermajority?: boolean } =>
      g.flag ? { supermajority: dieOf(g, '跨黨派支持') <= clamp(3 + g.mods.supermajority, 0, 9) } : {},
    menu: (g, a): Record<string, number> => {
      if (a === 'executive' && g.q <= 2)
        return g.truth ? { ban_extreme_party: 7 } : { ban_rival_party: g.ctx.aligned ? 6 : 4 };
      if (a === 'majority' && g.flag) return { end_elections: 12 };
      return coupOnly(a);
    },
    end: (g) => {
      if (g.done || g.q !== 3) return;
      const roll = dieOf(g, '選舉');
      const need = clamp(3 + g.mods.extreme, 1, 9);
      const success = roll <= need;
      report(g, 'radical_election', { roll, need, success });
      if (!success) {
        points(g, 1);
        finish(g, 'radicals_lost');
        return;
      }
      g.ctx.aligned = true;
      if (g.truth) g.flag = true;
      else {
        points(g, 1);
        finish(g, 'radicals_peaceful');
      }
    },
    timeout: (g) => {
      points(g, -6);
      finish(g, 'radicals_hold', true);
    },
  },
  K6: {
    name: '軍方不滿',
    quarters: 4,
    deal: [-1, 'military_deal'],
    menu: (g, a): Record<string, number> => {
      if (a === 'military') return { set_military_budget: 6, refuse_order: 4, coup: 4 + 2 * (g.q - 1) };
      if (a !== 'executive') return {};
      return g.ctx.done.has('refuse_order') && !g.ctx.emergency_active ? { declare_emergency: 6, negotiate: 5 } : { negotiate: 5 };
    },
    timeout: (g) => {
      points(g, 2);
      finish(g, 'barracks');
    },
  },
  K7: {
    name: '選舉結果爭議',
    quarters: 3,
    init: (g) => {
      g.truth = dieOf(g, '真相') <= 3;
    },
    menu: (g, a): Record<string, number> => {
      if (a === 'executive') {
        if (g.q === 1) return { annul_election: 9, recount: 2 };
        return { defy_ruling: g.ruled.annul_election === false ? 8 : 0, postpone_election: 7 };
      }
      if (a === 'opposition') return { protest: g.q === 1 ? 3 : 0 };
      return coupOnly(a);
    },
    timeout: (g) => {
      points(g, 3);
      finish(g, 'loser_leaves');
    },
  },
  K8: {
    name: '地方要求自治',
    quarters: 4,
    deal: [1, 'region_deal'],
    menu: (g, a): Record<string, number> => {
      if (a === 'regions') return { refuse_compliance: 6, protest: 3 };
      if (a === 'executive') return { suspend_region: 5, negotiate: 4 };
      if (a === 'majority') return { grant_autonomy: g.ctx.aligned ? 0 : 5 };
      return coupOnly(a);
    },
    timeout: (g) => {
      points(g, 0, -3);
      finish(g, 'region_standoff', true);
    },
  },
  K9: emergencyCrisis('天災與疫情', 5, () => 2, { law: -2, none: -7 },
    { over: 'epidemic_over', unused: 'epidemic_unused', lingers: 'epidemic_lingers' }),
  K10: {
    name: '民粹公投',
    quarters: 3,
    votes: (g) => ({ referendum_yes: dieOf(g, '公投') <= 6 }),
    menu: (g, a): Record<string, number> => {
      if (a === 'executive') return { plebiscite: 8 };
      if (a === 'majority') return { amend_courts: g.ctx.aligned ? 7 : 0 };
      if (a === 'opposition') return { protest: 3 };
      return coupOnly(a);
    },
    timeout: (g) => {
      points(g, 2);
      finish(g, 'court_kept');
    },
  },
  K11: {
    name: '長期組不成政府',
    quarters: 6,
    votes: (g) => {
      g.ctx.deadlock = g.dead >= 1;
      return {};
    },
    menu: (g, a): Record<string, number> => {
      // 一場只解散一次：不然剛重選完又解散，永遠輪不到組閣，「之後門檻 +2」用不到
      if (a === 'executive') return g.con.system === 'presidential' ? {} : { dissolve: g.flag ? 0 : 6, caretaker_rule: 5 };
      return coupOnly(a);
    },
    end: (g) => {
      if (g.done) return;
      if (g.con.system === 'presidential') {
        points(g, 0, g.ctx.aligned ? -2 : -6);
        finish(g, 'own_cabinet', !g.ctx.aligned); // 沒有國會多數，法案還是過不了
        report(g, 'own_cabinet');
        return;
      }
      if (g.ctx.assembly_sitting) {
        const roll = dieOf(g, '組閣');
        const need = clamp(3 + g.mods.form_government + (g.flag ? 2 : 0), 1, 9);
        const success = roll <= need;
        report(g, 'coalition', { roll, need, success });
        if (success) {
          points(g, 0, 3);
          finish(g, 'coalition');
          return;
        }
      } else {
        g.flag = true;
        if (++g.gap >= 2) g.ctx.assembly_sitting = true; // 重選那一季不能組閣
      }
      points(g, 0, -4);
      g.dead += 1;
    },
    timeout: (g) => {
      points(g, -3);
      finish(g, 'caretaker_timeout', true);
    },
  },
  K12: {
    name: '舊勢力反撲',
    quarters: 4,
    menu: (g, a): Record<string, number> => {
      if (a === 'old_guard') return { coup: g.loyalty.military < 5 ? 2 * motive(g) : 0, protest: motive(g), sue: 2 };
      if (a === 'executive') return { amnesty: 4 };
      if (a === 'majority') return { purge: g.refused.has('old_guard') && g.q >= 2 ? 6 : 0 };
      return coupOnly(a);
    },
    timeout: (g) => {
      const angry = motive(g) >= 5;
      points(g, angry ? 0 : 1, angry ? -5 : 0);
      finish(g, angry ? 'old_guard_obstructs' : 'old_guard_stays', angry);
    },
  },
};
