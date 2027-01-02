// 畫面邏輯：按鈕狀態轉換與所有文字。純函式，不碰 DOM。
// 不可輸出 refusal.excerpt、locator、來源標題與 aftermath。
import type { Assignment, Conflict, Level, Piece, Result, Snapshot, Source } from '../core/types.ts';

export type Mode = 'math' | 'politics';

export const LEVEL_NAME: Record<Level, string> = { cabinet: '入閣', supply: '信任供給', tolerate: '容忍', out: '沒有加入' };
export const GRADE_NAME = { tight: '緊繃', normal: '普通', roomy: '寬裕' } as const;
const KIND_NAME = { party_resolution: '正式決議', leader_statement: '領導人聲明', past_behavior: '過去行為' } as const;
const SCOPE_NAME = { national: '全國', state: '邦／州', local: '地方' } as const;
/** 句子裡用中文比縮寫好讀的政黨。 */
const SENTENCE_NAME: Record<string, string> = { gruene: '綠黨', linke: '左翼黨' };

export const SECRET_BALLOT = '投票不公開，席次夠不代表票一定夠。';
export const LATER_ROUND = '第一輪不過。後續輪次中票最多的人可能當選，由總統決定任命或解散。';
export const BREACH = '「政治不可行」是遊戲用語，意思是違反該黨當時公開的立場。';

export const levelOf = (a: Assignment, id: string): Level => a[id] ?? 'out';

export function setLevel(a: Assignment, id: string, level: Level): Assignment {
  const next = { ...a };
  if (level === 'out') delete next[id];
  else next[id] = level;
  return next;
}
/** 點拼圖：沒加入就入閣，已加入（任何程度）就退出。 */
export const toggle = (a: Assignment, id: string) => setLevel(a, id, levelOf(a, id) === 'out' ? 'cabinet' : 'out');

export function gapText(r: Result): string {
  if (r.half) return `剛好一半，還差 ${r.short} 席`;
  if (r.short > 0) return `還差 ${r.short} 席`;
  return r.margin === 0 ? '剛好過半，多 0 席' : `多 ${r.margin} 席`;
}

export interface View { kind: 'empty' | 'no-cabinet' | 'short' | 'math-pass' | 'blocked' | 'win'; title: string; lines: string[] }

export function resultView(ps: Piece[], a: Assignment, r: Result, mode: Mode): View {
  const abbr = (id: string) => ps.find((p) => p.id === id)!.abbr;
  const levels = Object.values(a).filter((l) => l !== 'out');
  if (levels.length === 0) {
    return { kind: 'empty', title: '從下方選一塊拼圖', lines: [`點一下入閣，再點一下退出。支持席次要達到 ${r.threshold} 席。`] };
  }
  if (!levels.includes('cabinet')) {
    return { kind: 'no-cabinet', title: '至少要有一塊拼圖入閣', lines: [`支持 ${r.support} 席，${gapText(r)}。`] };
  }
  if (!r.passes) {
    return { kind: 'short', title: gapText(r), lines: r.laterRound ? [LATER_ROUND] : [] };
  }
  if (mode === 'math') {
    return { kind: 'math-pass', title: '算術可行', lines: ['切換到「加上政治」，看看各黨公開說過的話。', SECRET_BALLOT] };
  }
  if (!r.allowed) {
    return { kind: 'blocked', title: '算術可行，政治不可行', lines: [`被 ${r.blocking.length} 條拒絕擋住。`, BREACH] };
  }
  const lines: string[] = [];
  const st = r.stability;
  if (st) {
    lines.push(
      `穩定度：${GRADE_NAME[st.grade]}`,
      `剩餘空間 ${st.margin} 席，佔 ${(st.marginShare * 100).toFixed(1)}%`,
      `關鍵成員（${st.pivotal}）：${r.pivotal.map(abbr).join('、') || '沒有'}`,
      '政策距離：未評',
    );
  }
  lines.push(r.minimal ? '是最小獲勝：每個支持者都不能少。' : '不是最小獲勝：有支持者退出後仍然過半。', SECRET_BALLOT);
  return { kind: 'win', title: '過關：算術與政治都可行', lines };
}

/** 已找到的政府以入閣與信任供給的組合區分。只有在「加上政治」看到過關才算。 */
export function governmentKey(a: Assignment, r: Result, mode: Mode): string | null {
  if (mode !== 'politics' || !r.passes || !r.allowed) return null;
  return Object.entries(a).filter(([, l]) => l === 'cabinet' || l === 'supply').map(([id, l]) => `${id}:${l}`).sort().join(',');
}

export interface SourceLink { url: string; text: string }
/** 來源標題可能含人名，只顯示發布者與日期。 */
export const sourceLinks = (sources: Source[], ids: string[]): SourceLink[] =>
  ids.map((id) => {
    const x = sources.find((o) => o.id === id);
    if (!x) throw new Error(`沒有這個來源：${id}`);
    return { url: x.url, text: `${x.publisher}，${x.published ?? `查閱 ${x.accessed}`}` };
  });

export function partyLabel(s: Snapshot, id: string): string {
  const x = s.actors.find((o) => o.id === id) ?? s.blocs.find((o) => o.id === id);
  if (!x) throw new Error(`不認識的政黨代號：${id}`);
  return SENTENCE_NAME[id] ?? x.abbr;
}

/** 中文與英數字之間加一個空格。 */
const join = (...parts: string[]) =>
  parts.reduce((out, p) => out + (/[A-Za-z0-9]$/.test(out) !== /^[A-Za-z0-9]/.test(p) && out ? ' ' : '') + p, '');

export interface Crack {
  key: string; soft: boolean; from: string; to: string; headline: string;
  notes: string[]; facts: [string, string][]; sources: SourceLink[];
}

export function crack(s: Snapshot, sources: Source[], c: Conflict, soft: boolean): Crack {
  const f = c.refusal;
  const from = partyLabel(s, f.from);
  const to = partyLabel(s, f.to);
  const valid = s.refusals.filter((x) => x.valid_from <= s.as_of && (x.valid_to === null || x.valid_to >= s.as_of));
  const bloc = (id: string) => s.actors.find((o) => o.id === id)?.bloc ?? null;
  const covers = (target: string, id: string) => target === id || target === bloc(id);
  const notes: string[] = [];
  if (!valid.some((x) => x.from === f.to && covers(x.to, f.from))) notes.push(join('沒有查到', to, '拒絕', from));
  const own = bloc(f.from);
  if (own) {
    for (const sib of s.actors.filter((o) => o.bloc === own && o.id !== f.from)) {
      if (!valid.some((x) => x.from === sib.id && x.to === f.to)) notes.push(join('沒有查到', partyLabel(s, sib.id), '的公開拒絕'));
    }
  }
  if (f.level === 'never_coalition') notes.push('不入閣，沒有排除信任供給。');
  if (soft) notes.push('意願低：只顯示，不擋組合。');
  const facts: [string, string][] = [
    ['摘要', f.summary],
    ['種類', KIND_NAME[f.kind]],
    ['發表者', f.issuer],
    ['起始日期', f.valid_from],
    ['適用範圍', SCOPE_NAME[f.scope]],
  ];
  if (f.condition) facts.push(['附帶條件', f.condition]);
  if (!soft) facts.push(['怎麼判定', BREACH]);
  return { key: f.id, soft, from, to, headline: join(from, '拒絕', to), notes, facts, sources: sourceLinks(sources, f.source_ids) };
}

/** 同一方向的多條拒絕併成一張卡；說明只留每條都成立的。 */
export function groupCracks(list: Crack[]): Crack[][] {
  const groups = new Map<string, Crack[]>();
  for (const c of list) {
    const k = `${c.headline}|${c.soft}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  return [...groups.values()];
}
export const sharedNotes = (group: Crack[]) => group[0].notes.filter((n) => group.every((c) => c.notes.includes(n)));

/** 馬來西亞在任人數少於法定席次時，同時呈現兩種門檻；結論不同時標「依算法而定」（RULES.md 6.4）。 */
export interface SittingThresholdInfo {
  statutoryThreshold: number;
  sitting: number;
  sittingThreshold: number;
  dependsOnMethod: boolean;
  label: string;
}

export function sittingThresholdInfo(s: Snapshot, r: Result): SittingThresholdInfo | null {
  if (s.country !== 'my' || s.seats.sitting === null || s.seats.sitting >= s.seats.statutory) return null;
  const sittingThreshold = Math.floor(s.seats.sitting / 2) + 1;
  const dependsOnMethod = r.support >= sittingThreshold && r.support < r.threshold;
  const label = dependsOnMethod
    ? `依算法而定：法定 ${s.seats.statutory} 席過半為 ${r.threshold} 席（未達）；若以在任 ${s.seats.sitting} 席計過半為 ${sittingThreshold} 席（已達）。`
    : `法定 ${s.seats.statutory} 席過半為 ${r.threshold} 席；若以在任 ${s.seats.sitting} 席計算，過半為 ${sittingThreshold} 席。`;
  return { statutoryThreshold: r.threshold, sitting: s.seats.sitting, sittingThreshold, dependsOnMethod, label };
}

/** T12：揭曉後續時間軸（只於過關後或遇僵局後由玩家主動點開，不提前洩漏）。 */
export interface RevealEntry {
  date: string;
  summary: string;
  sources: SourceLink[];
}

export function revealEntries(s: Snapshot, sources: Source[]): RevealEntry[] {
  return s.aftermath.map((item) => ({
    date: item.date,
    summary: item.summary,
    sources: sourceLinks(sources, item.source_ids),
  }));
}

