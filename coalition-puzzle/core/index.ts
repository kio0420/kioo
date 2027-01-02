// 一個組合怎麼判定：docs/RULES.md 第 7 節。純函式，型別在 types.ts。
import type { Assignment, Combo, Conflict, Level, Piece, Refusal, Result, Snapshot, Stability } from './types.ts';

const MAX_PIECES = 20;
const LEVELS: Level[] = ['cabinet', 'supply', 'tolerate', 'out'];

/** `basis` 那一欄的總數。 */
function basisTotal(s: Snapshot): number {
  const n = s.seats[s.seats.basis];
  if (n === null) throw new Error(`快照 ${s.id} 沒有 ${s.seats.basis} 總數`);
  return n;
}

export function pieces(s: Snapshot): Piece[] {
  const blocs = new Map(s.blocs.map((b) => [b.id, b]));
  const out = new Map<string, Piece>();
  for (const a of s.actors) {
    const seats = a[s.seats.basis];
    if (seats === null) throw new Error(`${a.id} 沒有 ${s.seats.basis} 席次`);
    const members = a.bloc ? [a.id, a.bloc] : [a.id];
    if (a.kind === 'unaffiliated') {
      for (let i = 1; i <= seats; i++) {
        const id = `${a.id}-${i}`;
        out.set(id, { id, name: a.name, abbr: a.abbr, seats: 1, members: [...members], kind: a.kind });
      }
      continue;
    }
    const bloc = a.bloc ? blocs.get(a.bloc) : undefined;
    const unit = bloc?.play_as === 'one' ? bloc : a;
    const p = out.get(unit.id);
    if (p) {
      p.seats += seats;
      p.members.push(a.id);
    } else {
      out.set(unit.id, { id: unit.id, name: unit.name, abbr: unit.abbr, seats, members, kind: a.kind });
    }
  }
  return [...out.values()].sort((a, b) => b.seats - a.seats);
}

const isSupport = (l: Level) => l === 'cabinet' || l === 'supply';

/** 第 7.2 節的表。 */
const violates: Record<Refusal['level'], (a: Level, b: Level) => boolean> = {
  never_coalition: (a, b) => a === 'cabinet' && b === 'cabinet',
  never_support: (a, b) => isSupport(a) && isSupport(b),
  never_any: (a, b) => a !== 'out' && b !== 'out' && (isSupport(a) || isSupport(b)),
};

/** 第 7.1 節。levels 與 ps 同順序。 */
function tally(s: Snapshot, ps: Piece[], levels: Level[]) {
  let support = 0, tolerated = 0, cabinet = false;
  ps.forEach((p, i) => {
    if (isSupport(levels[i])) support += p.seats;
    if (levels[i] === 'tolerate') tolerated += p.seats;
    if (levels[i] === 'cabinet') cabinet = true;
  });
  const rule = s.rules.majority_base;
  const base = rule === 'statutory' ? s.seats.statutory : basisTotal(s) - (rule === 'votes_cast' ? tolerated : 0);
  const threshold = Math.floor(base / 2) + 1;
  return { support, base, threshold, cabinet, passes: cabinet && support >= threshold };
}

/** 第 7.4 節。用整數比較，2% 與 8% 的邊界不受浮點誤差影響。 */
function grade(margin: number, total: number, pivotal: number): Stability {
  const grades = ['tight', 'normal', 'roomy'] as const;
  let g = margin * 100 < 2 * total ? 0 : margin * 100 < 8 * total ? 1 : 2;
  if (pivotal >= 3) g = Math.max(0, g - 1);
  return { grade: grades[g], margin, marginShare: margin / total, pivotal };
}

function judge(s: Snapshot, ps: Piece[], levels: Level[]): Result {
  const { support, base, threshold, cabinet, passes } = tally(s, ps, levels);
  const margin = support - threshold;

  const blocking: Conflict[] = [], soft: Conflict[] = [];
  for (const refusal of s.refusals) {
    // 第 3.3 節：當天無效的不列
    if (refusal.valid_from > s.as_of || (refusal.valid_to !== null && refusal.valid_to < s.as_of)) continue;
    const hard = refusal.kind !== 'past_behavior' && refusal.scope === 'national' && !refusal.condition;
    // 同一條拒絕只列一次：取第一組觸犯的拼圖
    pairs: for (let i = 0; i < ps.length; i++) {
      if (!ps[i].members.includes(refusal.from)) continue;
      for (let j = 0; j < ps.length; j++) {
        if (i === j || !ps[j].members.includes(refusal.to) || !violates[refusal.level](levels[i], levels[j])) continue;
        (hard ? blocking : soft).push({ refusal, from: ps[i].id, to: ps[j].id });
        break pairs;
      }
    }
  }

  const pivotal = passes
    ? ps.filter((_, i) => isSupport(levels[i]) && !tally(s, ps, levels.map((l, j) => (j === i ? 'out' : l))).passes).map((p) => p.id)
    : [];
  const supporters = levels.filter(isSupport).length;

  return {
    support, base, threshold,
    short: Math.max(0, -margin),
    margin,
    half: support * 2 === base,
    passes,
    allowed: passes && blocking.length === 0,
    laterRound: cabinet && !passes && s.rules.fallback !== 'none',
    blocking, soft,
    pivotal,
    minimal: passes && pivotal.length === supporters,
    stability: passes ? grade(margin, basisTotal(s), pivotal.length) : null,
  };
}

export function evaluate(s: Snapshot, a: Assignment): Result {
  const ps = pieces(s);
  const ids = new Set(ps.map((p) => p.id));
  for (const [id, level] of Object.entries(a)) {
    if (!ids.has(id)) throw new Error(`不認識的拼圖代號：${id}`);
    if (!LEVELS.includes(level)) throw new Error(`不認識的合作程度：${level}`);
  }
  return judge(s, ps, ps.map((p) => (Object.hasOwn(a, p.id) ? a[p.id] : 'out')));
}

/** 第 7.5 節：每塊只分入閣或沒加入，列出算術過關的組合。 */
export function combos(s: Snapshot): Combo[] {
  const ps = pieces(s);
  if (ps.length > MAX_PIECES) throw new Error(`拼圖 ${ps.length} 塊，超過 ${MAX_PIECES} 塊，不列舉`);
  const found: { combo: Combo; mask: number }[] = [];
  for (let mask = 1; mask < 1 << ps.length; mask++) {
    const levels: Level[] = ps.map((_, i) => (mask & (1 << i) ? 'cabinet' : 'out'));
    if (!tally(s, ps, levels).passes) continue;
    const ids = ps.filter((_, i) => mask & (1 << i)).map((p) => p.id);
    found.push({ combo: { ids, result: judge(s, ps, levels) }, mask });
  }
  // 塊數少的在前，同塊數席次多的在前，再同就照拼圖順序（排後面的拼圖用得越少越前面）
  return found
    .sort((a, b) => a.combo.ids.length - b.combo.ids.length || b.combo.result.support - a.combo.result.support || a.mask - b.mask)
    .map((f) => f.combo);
}
