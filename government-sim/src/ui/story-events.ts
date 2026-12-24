import { createNation, duelOdds, scaleVotes } from '../engine';
import type { BulletinId, GameState, GroupId, PowerId, StoryEvent, StoryId, SystemId } from '../engine';
import { isBlind } from './blind';
import { POLICY_BY_ID } from './content';
import type { EventText } from './events-text';
import { GROUP_NAMES, MINISTER_NAMES, POWER_NAMES, SHORT_NAMES, SYSTEM_NAMES } from './labels';

/** 公告的 name 可以是「數字|政策 id」或政策 id，取出政策名稱。 */
const policyTitle = (n: string) => `「${POLICY_BY_ID.get(n.split('|').pop()!)?.title ?? '這項改革'}」`;

import { NEW_PARTY_NAMES } from './labels';

export { NEW_PARTY_NAMES };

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
    of: (s, e) => ({
      title: `「${NEW_PARTY_NAMES[e.group!]}」成立`, scene: 'vote', text: `${SHORT_NAMES[e.group!]}覺得沒有一個政黨替他們說話，乾脆自己組黨。兩大黨各有 ${scaleVotes(s.parties, 3)} 名議員跳槽，在野小黨從此換了招牌。`,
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
  disaster: {
    kicker: '地方災情', sources: ['全力救災', '照程序救災', '怪罪地方政府'],
    of: (s, e) => {
      const nation = createNation(s.seed);
      const index = Math.max(0, nation.findIndex((d) => d.id === e.place));
      const [title, text, scene] = DISASTERS[index % DISASTERS.length];
      return { title: `${nation[index].name}${title}`, scene, text, choices: [
        { label: '總理坐鎮，全力救災', note: `${nation[index].name}會記得很久，下次投票大幅加分。` }, { label: '照程序撥款', note: '該給的都給，沒有人特別感謝。' }, { label: '說是地方政府的責任', note: `不花錢，但${nation[index].name}會用選票回答。` }] };
    },
  },
  refugees: {
    kicker: '邊境政策', sources: ['開放邊境', '設定難民名額', '關閉邊境'],
    of: () => ({
      title: '邊境該不該開', scene: 'tents', text: '臨時營區已經住滿，國際組織、邊境居民與軍方都在等你決定。',
      choices: [{ label: '開放收容', note: '短期花費大。九個月後，投入工作的人會帶動經濟。' }, { label: '設定名額', note: '每月收一定人數，誰都不完全滿意。' }, { label: '關閉邊境', note: '邊境安靜了，大洋聯盟公開譴責。' }],
    }),
  },
  tradewar: {
    kicker: '貿易戰', sources: ['取消關稅', '堅持關稅', '補貼受害產業'],
    of: (_s, e) => ({
      title: `${POWER_NAMES[e.place as PowerId]}報復`, scene: 'trade', text: `${POWER_NAMES[e.place as PowerId]}對我國農產品與零件加徵關稅，貨櫃在港口疊到第七層。`,
      choices: [{ label: '取消關稅', note: '關係回溫，工會說你軟腳。' }, { label: '硬撐到底', note: '看誰先受不了。' }, { label: '補貼受害產業', note: '錢包先痛，民間比較不痛。' }],
    }),
  },
  meddling: {
    kicker: '選舉干預', sources: ['公布干預證據', '驅逐外交官', '壓下干預消息'],
    of: (_s, e) => ({
      title: `${POWER_NAMES[e.place as PowerId]}介入選舉`, scene: 'surveillance', text: `情報單位發現，${POWER_NAMES[e.place as PowerId]}出錢買下上千個廣告帳號，專門放你的假消息。`,
      choices: [{ label: '公布全部證據', note: '選民看得到源頭，假消息失效。' }, { label: '驅逐外交官', note: '關係大壞，得票率仍少 1 個百分點。' }, { label: '壓下來不說', note: '怕引起恐慌，得票率少 3 個百分點。' }],
    }),
  },
  mayor: {
    kicker: '地方抗命', sources: ['向市長讓步', '與市長打官司', '刪減地方補助'],
    of: (s, e) => {
      const name = createNation(s.seed).find((d) => d.id === e.place)?.name ?? '';
      return { title: `${name}市長公開抗命`, scene: 'protest', text: `${name}市長拒絕執行中央的新規定，還在直播裡說：「這是我們自己的城市。」`,
        choices: [{ label: '給預算換合作', note: `${name}的民心上升。` }, { label: '交給法院', note: '依法處理，拖得有點久。' }, { label: '刪減補助', note: `國庫省了一筆，${name}的民心大跌。` }] };
    },
  },
  layoffs: {
    kicker: '產業轉型', sources: ['轉職訓練', '資遣補貼', '不管裁員'],
    of: (_s, e) => ({
      title: '轉型的代價', scene: 'labor', text: `舊工廠一間間關門，${SHORT_NAMES[e.group!]}圍在大門口。有人在同一條產線做了二十年，不知道明天要去哪裡。`,
      choices: [{ label: '全額補助轉職訓練', note: '貴，但他們有路可走。' }, { label: '發一筆資遣費', note: '錢花完了，問題還在。' }, { label: '這是市場的選擇', note: '他們會記得這句話。' }],
    }),
  },
  backing: {
    kicker: '選舉干預', sources: ['接受外國助選', '拒絕外國助選'],
    of: (_s, e) => ({
      title: `${POWER_NAMES[e.place as PowerId]}想幫你一把`, scene: 'trade', text: `大使私下表示，${POWER_NAMES[e.place as PowerId]}願意在投票前宣布一筆大投資，並替你說幾句好話。`,
      choices: [{ label: '點頭答應', note: '得票率多 3 個百分點，但主權與制衡都讓了一步。' }, { label: '婉拒', note: '守住底線，對方有點不高興。' }],
    }),
  },
};
const DISASTERS: [string, string, string][] = [
  ['水災', '一夜之間降下半年的雨量，堤防潰決，三個村子只剩屋頂。', 'quake'], ['工廠大火', '化學工廠燒了一整晚，黑煙蓋過市中心，附近學校全部停課。', 'labor'],
  ['土石流', '山坡整片滑落，唯一的聯外道路被埋，直升機正在空投物資。', 'quake'], ['大停水', '水庫見底，居民提著水桶排隊，醫院開始限制手術。', 'environment'],
];

export const storySource = (source: string): string | null => {
  const [, id, choice] = source.split('-');
  const index = { court: ['accept', 'amend', 'defy'], newparty: ['ally', 'ignore', 'smear'], ambition: ['promise', 'demote', 'duel'], trolls: ['admit', 'deny', 'scapegoat'],
    disaster: ['allout', 'standard', 'blame'], refugees: ['open', 'quota', 'closed'], tradewar: ['yield', 'hold', 'subsidy'], meddling: ['expose', 'retaliate', 'silence'], backing: ['accept', 'refuse'],
    mayor: ['yield', 'court', 'punish'], layoffs: ['retrain', 'payoff', 'ignore'] }[id as StoryId]?.indexOf(choice) ?? -1;
  return index < 0 ? null : STORY_TEXT[id as StoryId].sources[index];
};

export const BULLETIN_TEXT: Record<BulletinId, { title: string; good: boolean; scene: string; text: (name: string) => string }> = {
  'duel-won': { title: '總理保住黨主席', good: true, scene: 'vote', text: (n) => `黨員投票結果出爐，${n}在台上和你握手。黨內暫時沒有第二個聲音。` },
  'duel-lost': { title: '總理輸掉黨主席選舉', good: false, scene: 'vote', text: (n) => `${n}當選黨主席。你還是總理，但 4 名議員退黨，政治資本少了一半。` },
  'deal-broken': { title: '貿易協定破裂', good: false, scene: 'trade', text: (n) => `關係持續惡化，${POWER_NAMES[n as PowerId]}宣布退出貿易協定。` },
  'midterm-won': { title: '地方選舉過關', good: true, scene: 'vote', text: (n) => `執政陣營拿下 12 個市長中的 ${n} 個，市長們會配合你施政。` },
  'midterm-lost': { title: '地方選舉失利', good: false, scene: 'vote', text: (n) => `執政陣營只剩 ${n} 個市長，黨內開始有人要你負責。` },
  'lines-drawn': { title: '新選區界線生效', good: true, scene: 'institution', text: () => '地圖上多了幾條彎彎曲曲的線，在野黨說那是一隻蜥蜴。' },
  'lines-struck': { title: '選區重劃遭推翻', good: false, scene: 'court', text: () => '法院認為新界線明顯偏袒執政黨，全部作廢。' },
  'new-system': { title: '憲法修正案通過', good: true, scene: 'institution', text: (n) => `國家改採${SYSTEM_NAMES[n as SystemId]}。街頭有人放煙火，也有人說這是替你量身打造。` },
  cohabit: { title: '進入左右共治', good: false, scene: 'vote', text: () => '國會多數在別人手上，在野黨的人坐進你的內閣，每次開會都像談判。' },
  'cohabit-end': { title: '共治結束', good: true, scene: 'vote', text: () => '執政陣營拿回國會多數，內閣終於又聽同一個人說話。' },
  recall: { title: '執政黨議員被罷免', good: false, scene: 'vote', text: (n) => `民怨高漲的選區發動罷免，執政黨 ${n} 名議員下台，補選由在野黨拿下。` },
  'referendum-passed': { title: '公投通過重大改革', good: true, scene: 'vote', text: (n) => `${policyTitle(n)}交付公投，${n.split('|')[0]}% 同意，正式生效。` },
  'referendum-failed': { title: '公投否決重大改革', good: false, scene: 'vote', text: (n) => `${policyTitle(n)}交付公投，只有 ${n.split('|')[0]}% 同意，國會通過也不算數。` },
  'upper-delay': { title: '上院擱置法案', good: false, scene: 'institution', text: (n) => `${policyTitle(n)}在下院險過，上院退回重審，延後 2 個月生效。` },
  'consensus-veto': { title: '少數否決', good: false, scene: 'tents', text: (n) => `${GROUP_NAMES[n.split('|')[0] as GroupId] ?? '一個群體'}的代表動用否決權，${policyTitle(n)}不生效。` },
  aid: { title: '盟友伸出援手', good: true, scene: 'trade', text: (n) => `${POWER_NAMES[n as PowerId]}派出專家與物資，危機應變進度先加 1 點。` },
};
