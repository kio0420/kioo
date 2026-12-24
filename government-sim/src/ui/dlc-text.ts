import { dip } from '../engine';
import type { DiplomacyFlag, DlcEvent, DlcId, ForeignRegime, GameState, NeighborId, OpId, PowerId, PowerLeader } from '../engine';
import type { EventText } from './events-text';
import { DLC_NAMES, POWER_NAMES } from './labels';

export const NEIGHBOR_NAMES: Record<NeighborId, string> = { bay: '灣岸共和國', ridge: '山脊王國', isle: '群島聯邦' };
export const FOREIGN_REGIME_NAMES: Record<ForeignRegime, string> = { democracy: '民選政府', junta: '軍政府', party: '一黨專政' };
export const OP_NAMES: Record<OpId, string> = { coup: '宮廷政變', landing: '流亡者登陸', storm: '特種部隊奪宮', invasion: '斬首入侵', nofly: '禁航區', invite: '應邀出兵' };
export const FOCUS_NAMES: Record<PowerLeader['focus'], string> = { order: '秩序', liberty: '自由與人權', market: '市場開放' };
export const FLAG_NAMES: Record<DiplomacyFlag, string> = {
  hallstein: '不承認原則', estrada: '不表態承認原則', restraint: '自我約束協定', climate: '多邊氣候協定', diversified: '能源進口多元化',
  sanction: '經濟制裁中', finland: '芬蘭化友好條約', broadcast: '對外廣播',
};
export const PACT_NAMES = ['沒有盟約', '安全諮商', '共同防禦', '正式同盟'];

const power = (id: string | undefined) => POWER_NAMES[(id ?? 'ocean') as PowerId] ?? '強權';
const neighbor = (id: string | undefined) => NEIGHBOR_NAMES[(id ?? 'bay') as NeighborId] ?? '鄰國';

/** DLC 事件的標題、內文與選項，順序和 dlc/ 模組的 choices 相同。 */
const DIPLOMACY_EVENTS: Record<string, { kicker: string; sources: string[]; of: (state: GameState, event: DlcEvent) => EventText }> = {
  summit: {
    kicker: '兩強高峰會', sources: ['公開抗議高峰會', '低調接受高峰會', '轉向第三個強權'],
    of: (_s, e) => {
      const [near, far] = (e.place ?? 'ocean|north').split('|');
      return {
        title: `${power(near)}與${power(far)}握手`, scene: 'trade',
        text: `兩強元首在第三國見面，聯合聲明裡提到我國的那一段只有一句話。${power(near)}的大使私下說：「大局為重。」`,
        choices: [{ label: '公開抗議', note: `國際上同情我們，但${power(near)}不高興。` }, { label: '低調接受', note: '關係保住了，邦交國開始懷疑我們靠不靠得住。' }, { label: '轉向第三個強權', note: '另找靠山，代價是現在的盟友。' }],
      };
    },
  },
  entrap: {
    kicker: '同盟義務', sources: ['依盟約出兵', '象徵性支援', '拒絕盟友'],
    of: (_s, e) => ({
      title: `${power(e.place)}要我們出兵`, scene: 'defense',
      text: `${power(e.place)}在遠方的衝突越陷越深，依照盟約，它要求我國派兵支援。`,
      choices: [{ label: '依盟約出兵', note: '盟友會記得，但國內的年輕人不想去打別人的仗。' }, { label: '只派醫療隊', note: '面子做足了，盟友不太滿意。' }, { label: '拒絕', note: '下次我們出事，它也可能這樣回答。' }],
    }),
  },
  aidscandal: {
    kicker: '外交醜聞', sources: ['撤換外交部長', '力挺外交部長', '交給審計部'],
    of: (s) => ({
      title: '援助款去向不明', scene: 'scandal',
      text: `一筆換取邦交的援助款，最後出現在中間人的帳戶裡。媒體要外交部長${dip(s).minister.name}說清楚。`,
      choices: [{ label: '撤換外交部長', note: '新部長上任頭幾個月還在摸索。' }, { label: '政治力挺', note: '部長留下，信任和制衡一起下降。' }, { label: '交給審計部', note: '花一點錢查清楚，國際上有點難看。' }],
    }),
  },
  lie: {
    kicker: '國際組織', sources: ['承認介入', '否認介入', '推給情報單位'],
    of: (s) => ({
      title: '大使在講台上被質問', scene: 'vote',
      text: `${neighbor(dip(s).target)}在國際組織指控我國干涉內政，還拿出照片。我國大使要在半小時後發言。`,
      choices: [{ label: '承認並說明', note: '痛一次，曝光的風險降下來。' }, { label: '全盤否認', note: '暫時過關。如果之後被拆穿，代價會加倍。' }, { label: '推給情報單位', note: '說是個別人員擅自行動，穩定受影響。' }],
    }),
  },
  leak: {
    kicker: '干涉曝光', sources: ['成立調查委員會', '拒絕調查'],
    of: (s, e) => ({
      title: '秘密行動見報', scene: 'surveillance',
      text: `外國報紙刊出我國介入${neighbor(e.place)}的內部文件，連付款日期都有。${dip(s).lied ? '大使之前在國際組織的否認，現在全世界都看到了。' : '國會要求政府說明。'}`,
      choices: [{ label: '成立調查委員會', note: '信任受傷，但制衡上升，曝光值降下來。' }, { label: '拒絕調查', note: '傷害更大，自由也受影響。' }],
    }),
  },
  secondtry: {
    kicker: '政變失敗', sources: ['再發動一次政變', '收手'],
    of: (_s, e) => ({
      title: `${neighbor(e.place)}的政變失敗了`, scene: 'surveillance',
      text: `${neighbor(e.place)}的部隊沒有跟著行動，國家元首已經出國避難。我們的人說，再給幾天，街頭的群眾和軍官還可以再試一次。`,
      choices: [{ label: '再試一次', note: '下個月再發動，成功率更高，但曝光也更多。' }, { label: '收手', note: '對方領袖的聲望會大漲，並倒向敵對強權。' }],
    }),
  },
  puppet: {
    kicker: '扶植的政權', sources: ['繼續施壓', '容忍新路線'],
    of: (_s, e) => ({
      title: `${neighbor(e.place)}不聽話了`, scene: 'court',
      text: `我們扶上台的${neighbor(e.place)}政府，面對和前任一樣的壓力，開始和其他強權接觸。`,
      choices: [{ label: '繼續施壓', note: '暫時拉住它，但當地人更恨我們。' }, { label: '容忍', note: '它不再是我們的人，關係下降。' }],
    }),
  },
  quagmire: {
    kicker: '佔領', sources: ['增兵', '撤軍', '換一個傀儡'],
    of: (_s, e) => ({
      title: `${neighbor(e.place)}的泥沼`, scene: 'army',
      text: `佔領已經超過兩年，每週都有士兵陣亡，國內的母親開始在國防部前靜坐。`,
      choices: [{ label: '增兵', note: '叛亂壓下來一些，花費與青年的不滿上升。' }, { label: '撤軍', note: '國際地位下降，留下的政府很不穩。' }, { label: '換一個傀儡', note: '找個更有聲望的當地人，仇恨還在。' }],
    }),
  },
  riot: {
    kicker: '邦交國暴動', sources: ['加碼援助', '撤僑'],
    of: () => ({
      title: '邦交國的街頭燒起來了', scene: 'protest',
      text: '我們用援助換來的邦交國發生暴動，群眾說政府被外國收買，燒了我國商人開的店。',
      choices: [{ label: '加碼援助', note: '花錢幫它穩住，聲望略升。' }, { label: '撤僑', note: '人救回來了，這個邦交可能保不住。' }],
    }),
  },
  march: {
    kicker: '反戰遊行', sources: ['驅散反戰遊行', '向反戰民意讓步', '不理會反戰遊行'],
    of: () => ({
      title: '千萬人反戰遊行', scene: 'protest',
      text: '沒有國際授權就出兵，全國與世界各大城市同一天湧上街頭。',
      choices: [{ label: '驅散', note: '街頭安靜了，自由下降。' }, { label: '讓步', note: '承諾不再擴大行動，國際上看到了。' }, { label: '不理會', note: '年輕人不會忘記。' }],
    }),
  },
  cable: {
    kicker: '外交電報外洩', sources: ['為外洩電報道歉', '堅持電報內容', '撤換外交部長'],
    of: (_s, e) => ({
      title: '大使的私人電報被公開', scene: 'media',
      text: `一封駐${power(e.place)}大使寫回國內的電報外洩，裡面把對方領導人形容得很難聽。`,
      choices: [{ label: '公開道歉', note: '對方接受，國際上有點丟臉。' }, { label: '堅持立場', note: '國內有人叫好，對方很不高興。' }, { label: '撤換外交部長', note: '新部長上任頭幾個月還在摸索。' }],
    }),
  },
};

const NEWS: Record<string, { title: string; good: boolean; scene: string; text: (name: string) => string }> = {
  leader: { title: '強權換領導人', good: true, scene: 'vote', text: (n) => { const [p, f] = n.split('|'); return `${power(p)}換了新的領導人，最看重的是${FOCUS_NAMES[f as PowerLeader['focus']] ?? '新的方向'}。對我國的態度可能跟著改變。`; } },
  poached: { title: '邦交國斷交', good: false, scene: 'trade', text: (n) => `又一個小國宣布改承認對手，據說${power(n)}在背後開了更好的條件。同陣營的其他邦交國開始動搖。` },
  gained: { title: '新增一個邦交國', good: true, scene: 'trade', text: () => '一個小國宣布和我國建交，外交部長親自到機場迎接。' },
  'sanction-start': { title: '遭到經濟制裁', good: false, scene: 'crash', text: (n) => `${power(n)}宣布對我國實施經濟制裁。研究顯示制裁很少真的達到目的，但企業和工人會先受苦。` },
  'sanction-end': { title: '制裁解除', good: true, scene: 'trade', text: (n) => `關係回溫，${power(n)}解除了對我國的制裁。` },
  embargo: { title: '資源斷供', good: false, scene: 'energy', text: (n) => `${power(n)}和它的盟國停止出口能源給我國，物價開始上漲。` },
  'pact-aid': { title: '盟友依約援助', good: true, scene: 'defense', text: (n) => `依照盟約，${power(n)}第一時間派出援助，危機應變進度加 1。` },
  'op-success': { title: '鄰國政權更迭', good: true, scene: 'vote', text: (n) => { const [t, op] = n.split('|'); return `${OP_NAMES[op as OpId] ?? '行動'}成功，${neighbor(t)}換上了親我國的政府。新政府很不穩，當地的仇恨也開始累積。`; } },
  'op-failed': { title: '干涉行動失敗', good: false, scene: 'scandal', text: (n) => { const [t, op] = n.split('|'); return `${OP_NAMES[op as OpId] ?? '行動'}失敗，${neighbor(t)}的領袖反而更受擁戴，並倒向敵對的強權。`; } },
  'nofly-denied': { title: '禁航區提案被否決', good: false, scene: 'vote', text: (n) => `國際組織沒有通過對${neighbor(n)}設立禁航區，我國的聲望不夠高。` },
  redline: { title: '踩到強權的紅線', good: false, scene: 'defense', text: (n) => `${power(n)}認為我們動了它的勢力範圍，關係大幅惡化，邊境開始緊張。` },
  fruit: { title: '仇恨的果實', good: false, scene: 'protest', text: (n) => `${neighbor(n)}爆發革命，我們扶植的政府倒台。新政權極度敵視我國，所有協議作廢。` },
  'friendly-win': { title: '鄰國友好政黨勝選', good: true, scene: 'vote', text: (n) => `${neighbor(n)}改選，親我國的政黨上台，雙邊關係大幅改善。` },
  handover: { title: '佔領結束', good: true, scene: 'vote', text: (n) => `${neighbor(n)}的叛亂平息，我國部隊把治安交給當地政府，佔領結束。` },
};

/** 事件的小標。 */
export const dlcKicker = (event: DlcEvent) => (event.dlc === 'diplomacy' ? DIPLOMACY_EVENTS[event.id]?.kicker : undefined) ?? DLC_NAMES[event.dlc];

export function dlcEventText(state: GameState, event: DlcEvent): EventText {
  const text = event.dlc === 'diplomacy' ? DIPLOMACY_EVENTS[event.id] : undefined;
  return text ? text.of(state, event) : { title: DLC_NAMES[event.dlc], text: '', scene: 'institution', choices: [] };
}

export function dlcNewsText(dlc: DlcId, id: string, name: string): { title: string; text: string; scene: string; good: boolean } {
  const item = dlc === 'diplomacy' ? NEWS[id] : undefined;
  return item ? { title: item.title, good: item.good, scene: item.scene, text: item.text(name) } : { title: DLC_NAMES[dlc], good: true, scene: 'institution', text: '' };
}
export const isDlcNews = (dlc: string, id: string) => dlc === 'diplomacy' && id in NEWS;
export const isDlcEvent = (dlc: string, id: string) => dlc === 'diplomacy' && id in DIPLOMACY_EVENTS;

const SOURCES: Record<string, string> = {
  sanctions: '遭到經濟制裁', 'our-sanctions': '我國的經濟制裁', embargo: '資源斷供', occupation: '佔領鄰國', 'op-failed': '干涉行動失敗',
};

/** dlc-diplomacy-… 這類變化來源的名稱。 */
export function dlcSource(source: string): string | null {
  const [, dlc, id, choice] = source.split('-');
  if (dlc !== 'diplomacy') return null;
  const rest = source.split('-').slice(2).join('-');
  if (SOURCES[rest]) return SOURCES[rest];
  if (choice !== undefined) {
    const event = DIPLOMACY_EVENTS[id];
    const index = event ? choiceIds[id]?.indexOf(choice) ?? -1 : -1;
    return index >= 0 ? event.sources[index] : null;
  }
  return null;
}
/** 每個事件的選項 id，順序和 dlc/diplomacy.ts 相同，用來找來源的名稱。 */
const choiceIds: Record<string, string[]> = {
  summit: ['protest', 'accept', 'turn'], entrap: ['send', 'token', 'refuse'], aidscandal: ['sack', 'back', 'audit'], lie: ['admit', 'deny', 'blame'],
  leak: ['inquiry', 'stonewall'], secondtry: ['again', 'withdraw'], puppet: ['press', 'tolerate'], quagmire: ['surge', 'withdraw', 'proxy'],
  riot: ['aid', 'evacuate'], march: ['repress', 'concede', 'ignore'], cable: ['apologize', 'defend', 'sack'],
};
