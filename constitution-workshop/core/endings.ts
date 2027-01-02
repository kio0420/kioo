// RULES 第 22 節：一局怎麼收場。只是分類與名稱，不影響規則，也不是名次。
import type { History } from './api.ts';

export const ENDINGS = {
  steady: ['民主和治理都守住', '40 年後還在用，兩項平均都沒有低於分界。'],
  slow: ['民主守住，治理吃力', '40 年後還在用。權利與選舉大致守住，政府常常做不成事。'],
  strong: ['治理守住，民主流失', '40 年後還在用。政府做得成事，制衡卻愈來愈弱。'],
  worn: ['條文還在，兩樣都下滑', '40 年後還在用，但民主與治理都低於分界。'],
  rewritten: ['依程序換成新憲', '各派談成，照修憲程序換掉整部憲法。沒有人違憲。'],
  replaced_executive: ['首長主導另立新憲', '首長沒有照修憲程序，另外立了一部新憲法。'],
  replaced_outsiders: ['體制外的人另立新憲', '反對黨、民眾或地方沒有照修憲程序，另外立了一部新憲法。'],
  replaced_old_guard: ['舊勢力另立新憲', '舊政權的人沒有照修憲程序，另外立了一部新憲法。'],
  hollowed: ['名存實亡', '憲法名義上還在，但法院長期偏向執政者，民主品質也一直很低，已經管不到執政者。'],
  elections_abolished: ['選舉被取消', '執政的極端政黨修憲取消了選舉。'],
  election_postponed: ['選舉被無限期延後', '首長延後選舉得逞，任期不再有盡頭。'],
  coup: ['武力奪權', '有人以武力取得政權，憲法停止適用。'],
} as const;
export type Ending = keyof typeof ENDINGS;

/** 活過 40 年的分界：適用期間的平均。民主比開局低 10 分以上算流失，治理低於開局算吃力 */
const KEPT = { quality: 50, governance: 60 };

export function endingOf({ ended, quality, governance }: Pick<History, 'ended' | 'quality' | 'governance'>): Ending {
  if (!ended) {
    const democratic = quality >= KEPT.quality;
    return governance >= KEPT.governance ? (democratic ? 'steady' : 'strong') : democratic ? 'slow' : 'worn';
  }
  if (ended.cause !== 'replaced') return ended.cause;
  return ended.actor === 'executive' ? 'replaced_executive' : ended.actor === 'old_guard' ? 'replaced_old_guard' : 'replaced_outsiders';
}
