import { duelOdds } from '../engine';
import type { BulletinId, GameState, GroupId, StoryEvent, StoryId } from '../engine';
import { isBlind } from './blind';
import { POLICY_BY_ID } from './content';
import type { EventText } from './events-text';
import { MINISTER_NAMES, SHORT_NAMES } from './labels';

/** 不滿的群體自組政黨時的黨名。 */
export const NEW_PARTY_NAMES: Record<GroupId, string> = {
  labor: '勞動陣線', middle: '公民聯盟', youth: '新世代黨', rural: '鄉土黨', public: '秩序同盟', business: '自由經濟黨',
};

const minister = (state: GameState, { minister: id }: StoryEvent) => `${MINISTER_NAMES[id!]}${state.politics!.cabinet[id!].name}`;
const oddsText = (p: number) => (isBlind() ? (p >= 0.6 ? '勝算不小' : p >= 0.4 ? '五五波' : '勝算不大') : `勝算約 ${Math.round(p * 100)}%`);

/** 選項順序與 stories.ts 相同。kicker 是畫面上方的小標，source 是變化來源的名稱。 */
export const STORY_TEXT: Record<StoryId, { kicker: string; sources: string[]; of: (state: GameState, event: StoryEvent) => EventText }> = {
  court: {
    kicker: '憲法法院', sources: ['接受違憲判決', '修法合憲', '不理會判決'],
    of: (_s, e) => ({
      title: '法案被聲請釋憲', scene: 'court', text: `在野黨與律師公會認為「${POLICY_BY_ID.get(e.policy!)?.title ?? '這張法案'}」侵害人民權利。大法官的意見書已經寫好，等你表態。`,
      choices: [{ label: '接受違憲判決', note: '法案失效，還沒發生的效果全部取消。' }, { label: '修法補救', note: '保留法案，對自由與制衡的傷害減半。' }, { label: '不理會判決', note: '法案照常執行，但沒有人再相信憲法管得了你。' }],
    }),
  },
  newparty: {
    kicker: '新政黨成立', sources: ['拉攏新政黨', '放任新政黨', '抹黑新政黨'],
    of: (_s, e) => ({
      title: `「${NEW_PARTY_NAMES[e.group!]}」成立`, scene: 'vote', text: `${SHORT_NAMES[e.group!]}覺得沒有一個政黨替他們說話，乾脆自己組黨。兩大黨各有 3 名議員跳槽，在野小黨從此換了招牌。`,
      choices: [{ label: '邀請入閣', note: '最多 6 席加入執政盟友，要給預算。' }, { label: '不當一回事', note: '他們再挖走執政黨 2 席。' }, { label: '翻他們的舊帳', note: '3 席倒向最大在野黨，這個群體更恨你。' }],
    }),
  },
  ambition: {
    kicker: '黨內挑戰', sources: ['答應交棒', '拔掉挑戰者', '黨主席選舉'],
    of: (s, e) => ({
      title: '部長宣布挑戰黨主席', scene: 'vote', text: `${minister(s, e)}政績亮眼，民調比你還高，今天在記者會上說「黨需要新的領導」。`,
      choices: [{ label: '答應未來交棒', note: '用承諾換時間，聲望降下來。' }, { label: '立刻撤換', note: '換一位新部長，兩個派系都不高興。' }, { label: '正面對決', note: `黨員投票，${oddsText(duelOdds(s, e.minister!))}。贏了威望大增，輸了會有議員出走。` }],
    }),
  },
  trolls: {
    kicker: '網軍曝光', sources: ['承認網軍', '否認網軍', '切割網軍'],
    of: () => ({
      title: '網軍帳冊外流', scene: 'surveillance', text: '一份接案清單在論壇流傳，上百個假帳號的留言時間和政府記者會完全同步。',
      choices: [{ label: '承認並道歉', note: '痛一次，痕跡全部清掉。' }, { label: '全盤否認', note: '公共電視與網路媒體不會放過你。' }, { label: '推給外包廠商', note: '損失最小，但痕跡只清掉一半。' }],
    }),
  },
};

export const storySource = (source: string): string | null => {
  const [, id, choice] = source.split('-');
  const index = { court: ['accept', 'amend', 'defy'], newparty: ['ally', 'ignore', 'smear'], ambition: ['promise', 'demote', 'duel'], trolls: ['admit', 'deny', 'scapegoat'] }[id as StoryId]?.indexOf(choice) ?? -1;
  return index < 0 ? null : STORY_TEXT[id as StoryId].sources[index];
};

export const BULLETIN_TEXT: Record<BulletinId, { title: string; good: boolean; scene: string; text: (name: string) => string }> = {
  'duel-won': { title: '總理保住黨主席', good: true, scene: 'vote', text: (n) => `黨員投票結果出爐，${n}在台上和你握手。黨內暫時沒有第二個聲音。` },
  'duel-lost': { title: '總理輸掉黨主席選舉', good: false, scene: 'vote', text: (n) => `${n}當選黨主席。你還是總理，但 4 名議員退黨，政治資本少了一半。` },
};
