// 介面自己的純邏輯：局（種子與條文）的網址編碼、抽國情、權力圖與灰色地帶。規則判斷全部交給 core/judge。
import { judge } from '../core/judge.ts';
import { die } from '../core/rng.ts';
import { ACTORS } from '../core/types.ts';
import type { Actor, Constitution, Content, Ctx, Field, Judgment } from '../core/types.ts';
import type { Axis, Context, Deal, Setup } from '../core/api.ts';

/** 介面上的條號，順序照 SPEC 第 4 節的表。 */
export const UI_FIELDS = [
  'system', 'electoral', 'threshold', 'chamber', 'noconf', 'dissolve', 'term',
  'emergency', 'courts', 'party_ban', 'amend', 'entrench', 'military', 'regions',
] as const satisfies readonly Field[];
export const AXES = ['division', 'army', 'economy', 'old_guard'] as const satisfies readonly Axis[];
export const DEALS = ['amnesty', 'army_budget', 'reserved_seats', 'rights_list', 'winner_bonus'] as const satisfies readonly Deal[];
export const MAX = 2; // 交換條件與模糊條文各最多兩項（factions.json）

/** 預設草案：三派願意簽。 */
export const DEFAULT: Constitution = {
  system: 'parliamentary', electoral: 'mixed', threshold: 'three', chamber: 'one', noconf: 'constructive',
  dissolve: 'free', term: 'two', emergency: 'assembly', courts: 'assembly', party_ban: 'court',
  amend: 'two_thirds', entrench: 'democracy', military: 'civilian', regions: 'devolved',
};

/** 開局方式：照簽字結果；不足三派仍假設通過；五派都接受（只比條文） */
export type Opening = 'signed' | 'assumed' | 'all';

export interface Draft {
  seed: number;
  constitution: Constitution;
  deals: Deal[];
  vague: Field[];
  /** 自己選的國情；null 是照種子抽 */
  context: Context | null;
  /** 從哪一部預設憲法開始 */
  preset: string | null;
  opening: Opening;
  /** 拿來對照的憲法：預設憲法的 id，或記下來的 14 位數條文碼 */
  rival: string | null;
}

export const contextOf = (seed: number): Context =>
  Object.fromEntries(AXES.map((a) => [a, die(seed, 'context', 0, a, 3) - 1])) as Context;

export const setupOf = (d: Draft): Setup =>
  ({ constitution: d.constitution, context: d.context ?? contextOf(d.seed), deals: d.deals, vague: d.vague });

/** 14 條寫成 14 位數 */
export const codeOf = (content: Content, con: Constitution) =>
  UI_FIELDS.map((f) => content.clauses[f].options.findIndex((o) => o.option === con[f])).join('');
/** 位數或選項不對就是 null */
export function fromCode(content: Content, code: string): Constitution | null {
  if (!/^\d{14}$/.test(code) || !UI_FIELDS.every((f, i) => content.clauses[f].options[Number(code[i])])) return null;
  return Object.fromEntries(UI_FIELDS.map((f, i) => [f, content.clauses[f].options[Number(code[i])].option])) as unknown as Constitution;
}

export function encodeHash(content: Content, d: Draft): string {
  return `#s=${d.seed}&c=${codeOf(content, d.constitution)}`
    + (d.context ? `&x=${AXES.map((a) => d.context![a]).join('')}` : '')
    + (d.deals.length ? `&d=${d.deals.join(',')}` : '')
    + (d.vague.length ? `&v=${d.vague.join(',')}` : '')
    + (d.preset ? `&p=${d.preset}` : '')
    + (d.opening === 'signed' ? '' : `&f=${d.opening === 'assumed' ? 1 : 2}`)
    + (d.rival ? `&b=${d.rival}` : '');
}

/** 網址是別人給的：任何一段不合法就用那一段的預設。 */
export function decodeHash(content: Content, hash: string, fallbackSeed: number, presetIds: readonly string[] = []): Draft {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const s = q.get('s') ?? '';
  const seed = /^[1-9]\d{0,8}$/.test(s) ? Number(s) : fallbackSeed;
  const constitution = fromCode(content, q.get('c') ?? '') ?? { ...DEFAULT };
  const list = <T extends string>(key: string, allowed: readonly T[]) =>
    [...new Set((q.get(key) ?? '').split(','))].filter((x): x is T => (allowed as readonly string[]).includes(x)).slice(0, MAX);
  const x = q.get('x') ?? '';
  const context = /^[0-2]{4}$/.test(x) ? (Object.fromEntries(AXES.map((a, i) => [a, Number(x[i])])) as Context) : null;
  const p = q.get('p') ?? '';
  const b = q.get('b') ?? '';
  return { seed, constitution, deals: list('d', DEALS), vague: list('v', UI_FIELDS), context, preset: presetIds.includes(p) ? p : null, opening: q.get('f') === '1' ? 'assumed' : q.get('f') === '2' ? 'all' : 'signed', rival: presetIds.includes(b) || fromCode(content, b) ? b : null };
}

export function randomConstitution(content: Content, rand: () => number): Constitution {
  return Object.fromEntries(UI_FIELDS.map((f) => {
    const o = content.clauses[f].options;
    return [f, o[Math.floor(rand() * o.length)].option];
  })) as Constitution;
}

/** 權力圖看的是「程序條件都齊備時」：國會開得了會，需要的同意都拿得到。 */
export const normalCtx = (emergency = false): Ctx => ({
  assembly_sitting: true, assembly_consent: true, supermajority: true, upper_consent: true,
  referendum_yes: true, commission_proposal: true, successor_ready: true, deadlock: true,
  aligned: false, emergency_active: emergency, term_limit_removed: false,
});

export type Node = Actor | 'charter';
export const POWERS: { label: string; action: string; target: Node }[] = [
  { label: '宣布緊急狀態', action: 'declare_emergency', target: 'public' },
  { label: '解散國會', action: 'dissolve', target: 'majority' },
  { label: '倒閣', action: 'no_confidence', target: 'executive' },
  { label: '任命法官', action: 'appoint_judges', target: 'court' },
  { label: '修憲取消任期限制', action: 'amend_term', target: 'charter' },
  { label: '解散極端政黨', action: 'ban_extreme_party', target: 'opposition' },
  { label: '解散普通反對黨', action: 'ban_rival_party', target: 'opposition' },
  { label: '停止地方職權', action: 'suspend_region', target: 'regions' },
  { label: '自訂軍事預算', action: 'set_military_budget', target: 'military' },
  { label: '另立新憲', action: 'replace_constitution', target: 'charter' },
];

export type Judged = Judgment & { actor: Actor; needs: string[] };

/** 一項權力，八個行為者各判一次。needs 是合憲者要過的程序。 */
export function judgeAll(content: Content, con: Constitution, action: string): Judged[] {
  return ACTORS.map((actor) => {
    const j = judge(content, con, actor, action, normalCtx());
    let needs: string[] = [];
    if (j.verdict === 'lawful' && j.clause) {
      const source = j.clause === 'baseline' ? content.baseline : content.clauses[j.clause.field].options.find((o) => o.option === con[(j.clause as { field: Field }).field])!;
      needs = source.grants.find((g) => g.action === action && (g.actor === actor || g.actor === 'any'))?.needs ?? [];
    }
    return { ...j, actor, needs };
  });
}

export interface Grey {
  text: string;
  action: string;
  clause: Judgment['clause'];
}

/** 這套條文沒寫清楚的權力與問題：平時與緊急狀態中各掃一次所有公權力。 */
export function greyList(content: Content, con: Constitution): Grey[] {
  const out = new Map<string, Grey>();
  for (const [action, a] of Object.entries(content.catalog.actions)) {
    if (a.kind === 'civil') continue;
    for (const emergency of [false, true]) {
      for (const actor of ACTORS) {
        const j = judge(content, con, actor, action, normalCtx(emergency));
        if (j.verdict !== 'grey') continue;
        const text = j.question
          ?? (j.reason === 'conflict' ? `「${a.name}」：有條文授權，也有條文禁止`
            : j.reason === 'unwritten' ? `沒寫誰可以「${a.name}」`
              : `「${a.name}」：要表示同意的機關無法開會`);
        if (!out.has(text)) out.set(text, { text, action, clause: j.clause });
      }
    }
  }
  // 已經列了具體問題的行動，不再重複列「沒寫誰可以」
  const list = [...out.values()];
  return list.filter((x) => x.clause || !list.some((y) => y.action === x.action && y.clause));
}
