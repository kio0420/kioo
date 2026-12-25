import type { CrisisId, GameState, GroupId, LeaderId, LobbyId, MinisterId, News, Outcome, PendingEvent, Regime, StatId } from '../engine';
import { FACTION_TEXT, LEADER_TEXT, SCENARIO_TEXT } from './story-text';
import { INCIDENT_BY_ID, POLICY_BY_ID } from './content';
import { BULLETIN_TEXT, STORY_TEXT, storySource } from './story-events';
import { HISTORY_META, historyEventText, historySource } from './history-text';
import { dlcEventText, dlcNewsText, dlcSource } from './dlc-text';
import { MINISTER_NAMES, REGIME_NAMES, SHORT_NAMES, signed, SOURCE_NAMES, STAT_NAMES } from './labels';

export const LOBBY_TEXT: Record<LobbyId, { name: string; note: string }> = {
  caucus: { name: '黨團協商', note: '和盟友關起門來談，換取一致投票。' },
  rider: { name: '追加農村補貼', note: '在法案裡夾帶在野黨要的補貼，通過後要付錢。' },
  freeze: { name: '凍結一項管制', note: '答應在野黨暫緩一項管制，通過後企業受惠。' },
  pork: { name: '加碼地方建設', note: '用預算換選區代表的票。錢先付，弊案更容易曝光。' },
  rally: { name: '動員民意喊話', note: '公開呼籲選民打電話給議員。多數人不支持時會幫倒忙。' },
  decree: { name: '以命令通過', note: '繞過國會直接實施。只有威權政體做得到。' },
};

const GROUP_PROTEST: Record<GroupId, { title: string; text: string }> = {
  labor: { title: '全國大罷工', text: '港口、工廠與公車同時停擺，工會說不談判就不復工。' },
  middle: { title: '「看緊荷包」大遊行', text: '數萬名上班族帶著空錢包上街，要求政府交代稅金去向。' },
  youth: { title: '學生占領廣場', text: '學生在國會前搭起帳篷，直播二十四小時沒有停過。' },
  rural: { title: '農民開車進城', text: '上千輛曳引機堵住首都外環，路上撒滿賣不出去的菜。' },
  public: { title: '軍公教集體請假', text: '各機關只剩值班人員，退休將領也在遊行隊伍最前面。' },
  business: { title: '企業出走潮', text: '三家大廠同一週宣布遷廠，商會說沒有信心留下來。' },
  military: { title: '退伍將領帶頭陳情', text: '上萬名官兵眷屬包圍國防部，現役軍官私下說基層士氣很差。' },
  civil: { title: '公務員與教師罷教罷工', text: '學校停課、戶政事務所只開半天，工會要求年金不得再砍。' },
  elderly: { title: '銀髮族圍坐國會', text: '數千名長者帶著板凳坐滿國會前的馬路，說年金和長照再拖就來不及了。' },
  migrant: { title: '新移民大遊行', text: '各國語言的標語塞滿車站廣場，他們要求和本地人一樣的工作權。' },
  indigenous: { title: '部落封路抗議', text: '族人在山路上築起路障，說沒有諮詢同意就不讓工程車進來。' },
  faith: { title: '宗教團體百萬人祈福大會', text: '各大宮廟與教會同時動員，台上的牧師和住持都在批評政府。' },
  smallbiz: { title: '商家集體拉下鐵門', text: '整條商店街貼出「撐不下去」的紅紙，公會說成本已經壓垮小店。' },
  tech: { title: '工程師連署出走', text: '上萬名工程師在網路連署，說再不改革就把公司和人才搬到國外。' },
  medical: { title: '醫護集體請辭', text: '急診室只剩一半人手，護理師在醫院門口靜坐，說過勞已經到極限。' },
  fisher: { title: '漁船封港', text: '數百艘漁船把港口塞滿，船長們說油價和漁權再不處理就不出海。' },
};
const SCANDALS: Record<MinisterId, { title: string; text: string }> = {
  finance: { title: '內線交易疑雲', text: '部長的親戚在消息公布前大量買進股票。' },
  interior: { title: '採購圍標弊案', text: '得標廠商和部長的競選金主登記在同一個地址。' },
  defense: { title: '軍購回扣案', text: '一份合約副本流出，每件零件都比市價貴三倍。' },
  welfare: { title: '補助款流向不明', text: '兩千名受補助者查無此人，錢卻都領走了。' },
  education: { title: '論文與標案爭議', text: '部長指導的學生，拿下了部裡大半的研究標案。' },
  justice: { title: '關說風波', text: '錄音檔顯示有人替被告打電話給承辦檢察官。' },
};

export interface EventText { title: string; text: string; scene: string; choices: { label: string; note?: string }[] }

/** 一個待處理事件的標題、內文與選項文字，順序和 eventChoices 相同。 */
export function eventText(state: GameState, event: PendingEvent): EventText {
  if (event.kind === 'incident') {
    const incident = INCIDENT_BY_ID.get(event.id)!;
    return { title: incident.title, text: incident.text, scene: incident.scene, choices: incident.choices.map((c) => ({ label: c.label })) };
  }
  if (event.kind === 'protest') {
    return {
      ...GROUP_PROTEST[event.group], scene: 'protest', choices: [
        { label: '對話妥協', note: '坐下來談，拿出預算回應訴求。' },
        { label: '冷處理', note: '等他們自己散去。接下來三個月信任與穩定持續流失。' },
        { label: '強力驅散', note: '街道馬上安靜，但這個群體會更極端，幾個月後可能反撲。' },
      ],
    };
  }
  if (event.kind === 'story') return STORY_TEXT[event.id].of(state, event);
  if (event.kind === 'dlc') return dlcEventText(state, event);
  if (event.kind === 'history') return historyEventText(state, event);
  if (event.kind === 'revolt') {
    const { name, revolt } = FACTION_TEXT[event.faction];
    return {
      title: `${name}逼宮`, text: `${revolt}不處理的話，下一次表決會更難看。`, scene: 'vote', choices: [
        { label: '讓出資源', note: '給出職位與預算，換取這一派歸隊。' },
        { label: '開除黨籍', note: '帶頭的議員投奔在野小黨，執政黨少掉 5 到 8 席。' },
        { label: '不予理會', note: '他們暫時忍下來，但不滿還在。' },
      ],
    };
  }
  const minister = state.politics!.cabinet[event.minister];
  const { title, text } = SCANDALS[event.minister];
  const policy = POLICY_BY_ID.get(event.source)?.title;
  return {
    title: event.grave ? `${title}擴大` : title, scene: 'scandal',
    text: `${text}${policy ? `事情和「${policy}」有關，` : ''}${event.grave ? `調查報告證實了指控，${minister.name}成為全國焦點。` : `媒體要求${MINISTER_NAMES[event.minister]}${minister.name}下台。`}`,
    choices: [
      { label: `撤換${minister.name}`, note: '新部長隨機產生，上任前四個月能力打折。' },
      { label: '政治力挺', note: '主張這是政治操作，部長留任。' },
      ...(event.grave ? [] : [{ label: '移交調查', note: '先拖三個月。清廉的部長可能還他清白，否則會變成更大的弊案。' },
        { label: '轉移話題', note: '趕在新聞前宣布一項大建設。頭條換掉了，但三個月後可能又被翻出來。' }]),
    ],
  };
}

/** 把一次結果寫成「國庫 −4，中產 +1」。 */
export function outcomeParts(outcome: Outcome, capital = 0): { text: string; good: boolean }[] {
  const stats = Object.entries(outcome.effects ?? {}).map(([k, n]) => ({ text: `${STAT_NAMES[k as StatId]} ${signed(n)}`, good: n > 0 }));
  const groups = Object.entries(outcome.reactions ?? {}).map(([k, n]) => ({ text: `${SHORT_NAMES[k as GroupId]} ${signed(n)}`, good: n > 0 }));
  return [...(capital ? [{ text: `政治資本 ${signed(-capital)}`, good: false }] : []), ...stats, ...groups];
}

export const CRISIS_TEXT: Record<CrisisId, { name: string; text: string; scene: string }> = {
  finance: { name: '全球金融危機', text: '海外大型銀行倒閉，股市連跌三天，企業借不到錢。', scene: 'crash' },
  energy: { name: '能源價格暴漲', text: '產油國減產，電費與運費一起往上衝。', scene: 'energy' },
  threat: { name: '鄰國軍事威脅', text: '鄰國在邊境集結部隊，戰機每天逼近領空。', scene: 'defense' },
  epidemic: { name: '傳染病流行', text: '不明肺炎在三座城市擴散，急診室已經滿床。', scene: 'virus' },
  quake: { name: '強烈地震', text: '凌晨的強震震垮公路與校舍，山區對外交通中斷。', scene: 'quake' },
  food: { name: '糧食價格飆漲', text: '主要產地歉收，米和蛋的價格兩週漲了一倍。', scene: 'economy' },
  refugees: { name: '難民潮', text: '鄰國內戰，每天有上千人徒步越過邊境。', scene: 'tents' },
  blackout: { name: '全國大停電', text: '電網控制系統遭到入侵，半個國家陷入黑暗。', scene: 'surveillance' },
};

export function newsText(item: News, state: GameState): { title: string; text: string; scene: string; good: boolean } {
  switch (item.type) {
    case 'bungle': return {
      title: '執行不力', good: false, scene: 'institution',
      text: `${MINISTER_NAMES[item.minister]}主管的「${POLICY_BY_ID.get(item.policy)?.title ?? '政策'}」進度落後，經費追加，原本支持的人也開始抱怨。`,
    };
    case 'cleared': return { title: '查無實據', good: true, scene: 'court', text: `調查結束，${MINISTER_NAMES[item.minister]}${state.politics?.cabinet[item.minister].name ?? ''}獲得清白。` };
    case 'crisis-start': return { title: CRISIS_TEXT[item.id].name, good: false, scene: CRISIS_TEXT[item.id].scene, text: `${CRISIS_TEXT[item.id].text}部分提案已經換成應變措施。` };
    case 'crisis-solved': return { title: `${CRISIS_TEXT[item.id].name}落幕`, good: true, scene: CRISIS_TEXT[item.id].scene, text: '應變措施奏效，政府提早控制住局面，信任與政治資本上升。' };
    case 'crisis-faded': return { title: `${CRISIS_TEXT[item.id].name}逐漸平息`, good: false, scene: CRISIS_TEXT[item.id].scene, text: '風頭過了，但損失已經造成，沒有人把功勞算在政府頭上。' };
    case 'regime': return { title: `政體變化：${REGIME_NAMES[item.to]}`, good: item.to === 'democracy', scene: 'vote', text: REGIME_NEWS[item.to] };
    case 'goal': {
      const past = state.scenario && HISTORY_META[state.scenario.id] ? `史實：${HISTORY_META[state.scenario.id]!.result}` : '';
      return state.scenario && item.done
        ? { title: '達成劇本目標', good: true, scene: SCENARIO_TEXT[state.scenario.id].scene, text: `「${SCENARIO_TEXT[state.scenario.id].name}」：${SCENARIO_TEXT[state.scenario.id].goal}。你做到了，可以繼續執政。${past}` }
        : { title: '沒有達成劇本目標', good: false, scene: 'institution', text: `時間到了，目標沒有完成。你還在任上，日子要過下去。${past}` };
    }
    case 'law': {
      const policy = POLICY_BY_ID.get(item.policy);
      const name = `「${policy?.title ?? '法律'}」`;
      const scene = policy ? policy.scene ?? policy.category : 'institution';
      if (item.order === 'repeal') return { title: `廢止${name}`, good: true, scene, text: '這項法律不再施行，還沒發生的後果也一併取消。喜歡它的人不會忘記。' };
      return { title: `${name}${['縮減', '恢復標準', '加碼'][item.order]}`, good: true, scene, text: ['經費與執行範圍砍半，反對的人鬆了一口氣。', '執行力度回到原本的規定。', '政府投入更多資源，好處與代價一起放大。'][item.order] };
    }
    case 'rating': return item.up
      ? { title: `信用評等升到 ${item.to}`, good: true, scene: 'economy', text: '國際機構看好財政，借錢的利息降低。' }
      : { title: `信用評等降到 ${item.to}`, good: false, scene: 'crash', text: '國家債券淪為垃圾級，外資撤離，欠債的利息變貴。' };
    case 'bulletin': { const { text, ...rest } = BULLETIN_TEXT[item.id]; return { ...rest, text: text(item.name ?? '') }; }
    case 'no-confidence': return { title: '國會通過倒閣', good: false, scene: 'vote', text: '政府失去信任，國會多數也不在你這邊。兩個月後改選。' };
    case 'dlc': return dlcNewsText(item.dlc, item.id, item.name ?? '');
  }
}
const REGIME_NEWS: Record<Regime, string> = {
  democracy: '自由與制衡都恢復了，國際組織把這裡重新列為自由民主國家。',
  flawed: '選舉還在，但監督政府的力量變弱了。',
  authoritarian: '媒體噤聲，法院不再說不。你可以用命令繞過國會，也可以取消選舉。',
};

const EVENT_SOURCES: Record<string, string> = {
  'scandal-sack': '撤換部長', 'scandal-back': '力挺部長', 'scandal-probe': '弊案移交調查', 'scandal-divert': '轉移話題',
  'revolt-concede': '向逼宮派系讓步', 'revolt-expel': '開除逼宮派系', 'revolt-defy': '不理會逼宮', 'probe-cleared': '部長獲得清白', bungle: '執行不力',
  'protest-talk': '與抗議者對話', 'protest-ignore': '冷處理抗議', 'protest-crackdown': '驅散抗議',
  'crisis-solved': '危機應變成功', overdrawn: '政治資本不足', 'cancel-election': '取消選舉',
};

/** 事件、危機與遊說造成的變化叫什麼名字；不是這些來源時回傳 null。 */
export function eventSource(source: string): string | null {
  if (EVENT_SOURCES[source]) return EVENT_SOURCES[source];
  const [kind, ...rest] = source.split('-');
  const id = rest.join('-');
  if (kind === 'order') return `調整「${POLICY_BY_ID.get(id)?.title ?? '法律'}」`;
  if (kind === 'story') return storySource(source);
  if (kind === 'dlc') return dlcSource(source);
  if (kind === 'history') return historySource(source);
  if (kind === 'lobby') return LOBBY_TEXT[id as LobbyId]?.name ?? null;
  if (kind === 'incident') return INCIDENT_BY_ID.get(id)?.title ?? null;
  if (kind === 'leader') return LEADER_TEXT[id as LeaderId] ? `${LEADER_TEXT[id as LeaderId].name}的專長` : null;
  if (kind === 'unrest') return `${SHORT_NAMES[id as GroupId]}持續抗議`;
  return kind === 'crisis' ? CRISIS_TEXT[id as CrisisId]?.name ?? null : null;
}

/** 任何變化來源的名稱：內建規則、政策或事件。 */
export const sourceName = (id: string) => SOURCE_NAMES[id] ?? POLICY_BY_ID.get(id)?.title ?? eventSource(id) ?? id;
