import { voiceOf } from './people';
import { groupsIn } from './types';
import type { BaseGroupId, GameState, GroupId, MonthReport, Policy } from './types';

export type Tone = 'support' | 'wait' | 'unhappy' | 'angry';
/** 通用民意只寫了六個基本群體；新群體借用最接近的基本群體。 */
export type VoiceLines = Record<BaseGroupId, Record<Tone, string[]>>;
export interface Voice { group: GroupId; support: number; tone: Tone; text: string }

const VOICES_PER_MONTH = 4;

export function toneOf(support: number): Tone {
  if (support >= 60) return 'support';
  if (support >= 45) return 'wait';
  return support >= 30 ? 'unhappy' : 'angry';
}

/** 挑出本月對政策反應最強的群體，各說一句話。同一句不會出現兩次。 */
export function monthVoices(state: GameState, report: MonthReport, policies: Policy[], lines: VoiceLines): Voice[] {
  const order = groupsIn(state.groups);
  const reactions = order.map((group) => {
    const changes = report.changes
      .filter((c) => c.kind === 'support' && c.key === group && c.source !== 'decay')
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    return { group, changes, strength: changes.reduce((sum, c) => sum + Math.abs(c.delta), 0) };
  }).sort((a, b) => b.strength - a.strength).slice(0, VOICES_PER_MONTH);

  const picks = state.history.find((h) => h.month === report.month)?.picks ?? [];
  const used = new Set<string>();
  return reactions.map(({ group, changes }) => {
    const { support } = state.groups[group]!;
    const tone = toneOf(support);
    // 由種子與月份挑一句，同一份月報重看時不會變；每月往後移，十個月內不重複。
    const pool = lines[voiceOf(group)][tone];
    let text = pool[(Math.abs(state.seed) + report.month + order.indexOf(group) * 3) % pool.length];
    // 只引用當月選的政策；延遲後果的反應用通用民意，不透露原因。
    for (const change of changes) {
      const policy = picks.includes(change.source) && policies.find((p) => p.id === change.source);
      if (!policy) continue;
      const quote = change.delta > 0 ? policy.quotes.support : policy.quotes.oppose;
      if (used.has(quote)) continue;
      text = quote;
      break;
    }
    used.add(text);
    return { group, support, tone, text };
  });
}
