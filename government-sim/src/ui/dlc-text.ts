import { CAPTURE_LINE, CRIME_ACTIONS, CHAEBOL, DEVELOP_ACTIONS, MAX_CHAMPIONS, PARTNER_LINE, clearPower, districtLabel, REBEL_ACTIONS, peaceVoteYes, STAGE_MONTHS, peaceOdds, BANK_ACTIONS, CENSUS_ACTIONS, campMajority, canOverride, COURT_ACTIONS, defyOutcome, guardian, overrideLine, VACANT_MONTHS, districtName, dip, ENERGY_ACTIONS, NATIVIST_PARTY, partySeats } from '../engine';
import type { ArmsFlag, BranchId, DiplomacyFlag, DlcEvent, DlcId, ForeignRegime, GameState, NeighborId, OfficeAction, OfficeFlag, OpId, PowerId, PowerLeader, ProjectId, WarEnemy, WarFlag, WarGoal, IntelFlag, IntelOp, RivalAttack, RivalryAction, RivalryFlag, CultureFlag, CultureWork, LocalAction, LocalFlag, BankAction, BankFlag, ExchangeRegime, EnergyAction, EnergyFlag, PlantType, CensusAction, CensusFlag, QuotaType, CourtAction, CourtFlag, RebelAction, RebelFlag, DevelopAction, DevelopFlag, PlanType, CrimeAction, CrimeFlag } from '../engine';
import { POLICY_BY_ID } from './content';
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
type EventDef = { kicker: string; sources: string[]; of: (state: GameState, event: DlcEvent) => EventText };
type NewsDef = { title: string; good: boolean; scene: string; text: (name: string) => string };
const DIPLOMACY_EVENTS: Record<string, EventDef> = {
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

const DIPLOMACY_NEWS: Record<string, NewsDef> = {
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

export const PROJECT_NAMES: Record<ProjectId, string> = {
  sub: '國造潛艦', jet: '自研戰機', stealth: '隱形戰機', shield: '飛彈防禦網', drones: '無人機產線', cybercom: '網路作戰司令部', reserve: '後備動員系統',
  rivalair: '對立陣營的防空飛彈', coprod: '合作生產的防空系統', g2g: '政府間採購的戰機', fleet: '新軍艦',
};
export const BRANCH_NAMES: Record<BranchId, string> = { army: '陸軍', navy: '海軍', air: '空軍', cyber: '網路', missile: '飛彈防禦' };
export const ARMS_FLAG_NAMES: Record<ArmsFlag, string> = {
  conscript: '徵兵制', volunteer: '募兵制', selective: '選擇性徵兵', audit: '軍購稽核', lobby: '軍工遊說管制', austerity: '國防緊縮', native: '國防自主工業', fund: '國防特別基金', offset: '抵銷投資',
};
export const GUARD_NAMES = ['不設防範', '輪調將領', '加上憲兵擴編', '加上文人部長'];
const project = (id: string | undefined) => PROJECT_NAMES[(id ?? 'sub') as ProjectId] ?? '軍購';

const ARMS_EVENTS: Record<string, EventDef> = {
  late: {
    kicker: '軍購延宕', sources: ['等待外購交貨', '改買替代系統', '改成國造'],
    of: (_s, e) => ({
      title: `${project(e.place)}交貨延後`, scene: 'defense', text: `供應國的產線被它自己的戰事占滿，${project(e.place)}至少要再等半年。`,
      choices: [{ label: '繼續等', note: '整備出現缺口。' }, { label: '改買替代系統', note: '多花一筆錢，馬上到貨，但只有一半的效果。' }, { label: '改成國造', note: '再多等一年，但錢留在國內。' }],
    }),
  },
  memo: {
    kicker: '軍方備忘錄', sources: ['接受軍方要求', '拒絕軍方要求', '撤換將領'],
    of: () => ({
      title: '參謀總長遞來一份備忘錄', scene: 'army', text: '將領們說社會失序，要求政府「恢復秩序」，否則軍方將「依憲法履行職責」。',
      choices: [{ label: '接受要求', note: '軍方安靜了，自由與制衡讓了一步。' }, { label: '拒絕', note: '守住文人統治，但軍方更不滿。' }, { label: '撤換將領', note: '加強政變防範，戰力與忠誠一起下降。' }],
    }),
  },
  kickback: {
    kicker: '軍購弊案', sources: ['撤換國防部長', '力挺國防部長', '交給特別檢察官'],
    of: (s) => ({
      title: '軍購佣金案爆發', scene: 'scandal', text: `幾年前的軍購合約，佣金流進了海外帳戶。媒體要國防部長${s.politics!.cabinet.defense.name}說清楚。`,
      choices: [{ label: '撤換國防部長', note: '新部長上任頭幾個月還在摸索。' }, { label: '政治力挺', note: '部長留下，信任和制衡一起下降。' }, { label: '交給特別檢察官', note: '制衡上升，軍工業和將領不高興。' }],
    }),
  },
  evidence: {
    kicker: '情報兩難', sources: ['公開偵察證據', '保密偵察證據'],
    of: () => ({
      title: '偵察照片該不該公開', scene: 'surveillance', text: '偵察照片顯示威脅沒有報告寫的那麼大，但公開它會暴露情報來源。',
      choices: [{ label: '公開', note: '民眾比較安心，敵視的強權知道我們看得到它。' }, { label: '保密', note: '被批評誇大威脅、浪費預算。' }],
    }),
  },
  general: {
    kicker: '軍中不滿', sources: ['撤換批評的將領', '容忍將領批評', '和將領懇談'],
    of: () => ({
      title: '將領公開批評政府', scene: 'army', text: '一位現役將領在退伍軍人聚會上說，政府「不懂國防，也不尊重軍人」。',
      choices: [{ label: '撤換他', note: '樹立文人統治，軍方更不滿。' }, { label: '容忍', note: '信任受影響，軍方覺得被尊重。' }, { label: '找將領們懇談', note: '花一點政治資本與預算，忠誠上升。' }],
    }),
  },
  drill: {
    kicker: '演習意外', sources: ['為演習意外道歉', '推給部隊', '壓下演習意外'],
    of: () => ({
      title: '演習出了意外', scene: 'army', text: '一場演習中，訓練彈誤擊民宅，所幸沒有人傷亡。',
      choices: [{ label: '公開道歉並賠償', note: '花一點錢，信任小降。' }, { label: '說是部隊疏失', note: '軍方覺得被出賣。' }, { label: '壓下來', note: '制衡下降。' }],
    }),
  },
};
const ARMS_NEWS: Record<string, NewsDef> = {
  delay: { title: '軍購專案延宕', good: false, scene: 'defense', text: (n) => `${project(n)}進度落後，交期往後延，預算也追加了。` },
  delivered: { title: '軍購專案完成', good: true, scene: 'defense', text: (n) => `${project(n)}正式交付部隊，戰力上升。對手也看在眼裡。` },
  deterred: { title: '嚇阻奏效', good: true, scene: 'defense', text: () => '我國的戰力讓對手不敢輕舉妄動，軍事威脅提早緩和一步。' },
  exaggerated: { title: '威脅評估被證實誇大', good: false, scene: 'surveillance', text: () => '一年前的最壞情境評估被證實誇大，在野黨說政府嚇唬人民來要預算。' },
};

export const WAR_GOAL_NAMES: Record<WarGoal, string> = { status: '恢復現狀', claim: '奪回爭議地', concede: '迫使對方讓步', regime: '推翻對方政權' };
export const RUNG_NAMES = ['和平', '外交施壓', '封鎖', '有限衝突', '全面戰爭'];
export const WAR_FLAG_NAMES: Record<WarFlag, string> = {
  bonds: '戰爭債券', mobilize: '全民動員', censor: '戰時新聞管制', autonomy: '占領區自治', pension: '退伍軍人撫卹', inquiry: '戰爭罪行調查', rationing: '戰時配給',
  martial: '戒嚴', reconstruct: '戰後重建', memorial: '國殤紀念日', refuge: '難民安置', volunteers: '國際志願軍', coalition: '戰時聯合內閣', wall: '邊境防禦工事', delay: '延後大選',
};
/** 敵國的名字：外交強化開著時是那個鄰國，否則是一個叫赤嶺的鄰國。 */
export const enemyName = (id: WarEnemy | string | undefined) => (id && id in NEIGHBOR_NAMES ? NEIGHBOR_NAMES[id as NeighborId] : '赤嶺共和國');
const enemy = enemyName;
const territory = (s: GameState, id: string | undefined) => s.ext?.war?.gained.find((t) => t.id === id)?.name ?? '新領土';
const WAR_EVENTS: Record<string, EventDef> = {
  incident: {
    kicker: '邊境衝突', sources: ['軍事報復', '海上封鎖', '外交抗議'],
    of: () => ({
      title: '邊境哨所遭到砲擊', scene: 'defense', text: `鄰國的砲彈落在我國的邊境哨所，兩名士兵受傷。對方說是我們先開火。`,
      choices: [{ label: '軍事報復', note: '直接進入有限衝突。團結效應會讓信任先升，但戰爭就此開始。' }, { label: '海上封鎖', note: '從封鎖開始，經濟兩邊都受傷。' }, { label: '外交抗議', note: '邊境緊張下降，強硬派說你軟弱。' }],
    }),
  },
  casualties: {
    kicker: '前線傷亡', sources: ['公開悼念陣亡將士', '壓下傷亡數字', '誓言報復'],
    of: (s, e) => ({
      title: '前線一個營幾乎全滅', scene: 'army', text: `${enemy(e.place)}的反攻打穿了我軍的防線，陣亡名單一夜之間傳遍社群網站。目前累積傷亡 ${(s.ext?.war?.war?.casualties ?? 0).toLocaleString()} 人。`,
      choices: [{ label: '公開悼念', note: '花一點錢照顧遺族，厭戰小降。' }, { label: '壓下傷亡數字', note: '厭戰降得多，但自由與制衡下降。' }, { label: '誓言報復', note: '升一級，對方也可能跟著升。' }],
    }),
  },
  pow: {
    kicker: '戰俘醜聞', sources: ['調查虐待戰俘', '掩蓋虐待戰俘', '從輕處分'],
    of: () => ({
      title: '虐待戰俘的照片曝光', scene: 'scandal', text: '一位士兵把戰俘營裡的照片傳給記者，國際媒體頭版刊出。',
      choices: [{ label: '獨立調查', note: '制衡上升，將領不高興。' }, { label: '掩蓋', note: '信任下降。' }, { label: '從輕處分', note: '軍公教滿意，信任小降。' }],
    }),
  },
  allystop: {
    kicker: '盟友施壓', sources: ['聽盟友的話降級', '拒絕盟友', '拖延盟友'],
    of: () => ({
      title: '盟友要我們停火', scene: 'trade', text: '最重要的盟友公開表示「衝突已經失控」，要求我國把軍事行動降到封鎖以下。',
      choices: [{ label: '照辦，降到封鎖', note: '信任小降，盟友關係保住。' }, { label: '拒絕', note: '盟友關係大跌。' }, { label: '口頭答應，實際拖延', note: '盟友不太高興，制衡小降。' }],
    }),
  },
  riot: {
    kicker: '占領區暴動', sources: ['鎮壓占領區', '對占領區讓步', '撤出占領區'],
    of: (s, e) => ({
      title: `${territory(s, e.place)}爆發暴動`, scene: 'protest', text: `${territory(s, e.place)}的居民包圍了新設的行政中心，要求「回到原本的國家」。`,
      choices: [{ label: '鎮壓', note: '反抗下降，自由與國際聲望下降。' }, { label: '讓步', note: '反抗下降一些，軍公教不滿。' }, { label: '撤出', note: `放棄${territory(s, e.place)}，這個選區從地圖上消失。` }],
    }),
  },
  defy: {
    kicker: '將領抗命', sources: ['撤換抗命將領', '容忍抗命將領', '和將領妥協'],
    of: () => ({
      title: '前線司令拒絕撤退', scene: 'army', text: '前線司令接到撤退命令後公開回應：「我不會把士兵用命換來的土地交出去。」',
      choices: [{ label: '撤換', note: '戰線後退一些，軍方忠誠下降。' }, { label: '容忍', note: '戰線往前推，制衡下降。' }, { label: '妥協', note: '花一點政治資本，軍方忠誠上升。' }],
    }),
  },
  victory: {
    kicker: '勝利在望', sources: ['提出嚴苛的和約', '提出寬大的和約'],
    of: (s, e) => {
      const goal = s.ext?.war?.war?.goal ?? 'status';
      return {
        title: `${enemy(e.place)}請求停戰`, scene: 'defense', text: `我軍守住了「${WAR_GOAL_NAMES[goal]}」的目標線，${enemy(e.place)}派出代表團，問我們要什麼條件。`,
        choices: [{ label: '嚴苛的和約', note: '多拿賠款與土地，邊境之後仍然緊張。' }, { label: '寬大的和約', note: '國際聲望上升，邊境比較容易平靜下來。' }],
      };
    },
  },
  terms: {
    kicker: '敵方開條件', sources: ['接受敵方條件', '拒絕敵方條件'],
    of: (_s, e) => ({
      title: `${enemy(e.place)}開出停戰條件`, scene: 'defense', text: `戰線被壓了三個月，${enemy(e.place)}要求割讓一個邊境選區並支付賠款，才願意停火。`,
      choices: [{ label: '接受', note: '失去一個選區，國庫付賠款，難民湧入，收復失土的運動開始。' }, { label: '拒絕，繼續打', note: '信任下降。全面戰爭被打到底，就只能投降。' }],
    }),
  },
  peace: {
    kicker: '和談', sources: ['簽訂和約', '停戰不簽約', '繼續作戰'],
    of: (s, e) => {
      const front = s.ext?.war?.war?.front ?? 0;
      const border = front >= 40 ? '依現在的戰線劃界，我國可以多一塊領土。' : front <= -40 ? '依現在的戰線劃界，我國要割讓一塊領土。' : '國界大致不變。';
      return {
        title: `和${enemy(e.place)}的和談有了結果`, scene: 'trade', text: `雙方代表在第三國談了幾個星期，終於擬出一份草案。${border}`,
        choices: [{ label: '簽訂和約', note: border }, { label: '停戰但不簽約', note: '國界不變，但邊境會長期緊張，軍事威脅更常出現。' }, { label: '繼續作戰', note: '信任小降。' }],
      };
    },
  },
  mediate: {
    kicker: '強權調停', sources: ['接受強權調停', '拒絕強權調停'],
    of: (_s, e) => ({
      title: `${power(e.place)}提議調停`, scene: 'trade', text: `${power(e.place)}的特使說，他們可以讓雙方坐下來談，「條件由兩國自己決定」。`,
      choices: [{ label: '接受調停', note: '這個月就和談，對方的高估下降，成功機率高很多。' }, { label: '拒絕', note: `${power(e.place)}不太高興。` }],
    }),
  },
  occupy: {
    kicker: '占領地的去留', sources: ['併入占領地', '扶植新政府'],
    of: (_s, e) => ({
      title: `${enemy(e.place)}的舊政權垮了`, scene: 'institution', text: `我軍進入${enemy(e.place)}的首都。接下來要把這裡併入我國，還是扶植一個聽話的新政府？`,
      choices: [{ label: '併入', note: '多一個選區，但居民不歡迎，反抗會持續好幾年。' }, { label: '扶植新政府', note: '它變成我國扶植的政權，當地的仇恨會累積。' }],
    }),
  },
  surge: {
    kicker: '戰時緊急採購', sources: ['戰時緊急採購', '不追加軍購'],
    of: () => ({
      title: '國防部要求追加預算', scene: 'defense', text: '前線的彈藥和裝備消耗比預期快，國防部要求一筆緊急採購，讓進行中的軍購提前交貨。',
      choices: [{ label: '追加', note: '國庫 −5，進行中的軍購提前半年，陸軍與整備回升。' }, { label: '不追加', note: '穩定小降。' }],
    }),
  },
  handwrit: {
    kicker: '手令指揮前線', sources: ['用手令指揮前線', '交給將領指揮'],
    of: () => ({
      title: '秘書室想直接指揮前線', scene: 'institution', text: '秘書室的幕僚說，總理的手令可以直接下到師部，比走國防部快兩天。',
      choices: [{ label: '用手令指揮', note: '戰線往前推，但將領的自主性與忠誠下降，秘書室更繞道。' }, { label: '交給將領', note: '軍方忠誠小升。' }],
    }),
  },
};
const WAR_NEWS: Record<string, NewsDef> = {
  started: { title: '戰爭開始', good: false, scene: 'defense', text: (n) => `我國和${enemy(n)}正式進入對峙。團結效應讓信任暫時上升，但傷亡會慢慢把它吃掉。` },
  answered: { title: '對方升級', good: false, scene: 'defense', text: (n) => `${enemy(n)}跟著升級，衝突又往上一階。` },
  backdown: { title: '對方退讓', good: true, scene: 'trade', text: (n) => `${enemy(n)}判斷打不過，撤回了邊境的部隊，一切恢復原狀。` },
  'talks-failed': { title: '和談破裂', good: false, scene: 'trade', text: (n) => `${enemy(n)}的代表在第一天就離席。他們還以為自己能贏。` },
  victory: { title: '戰爭勝利', good: true, scene: 'defense', text: (n) => `${enemy(n)}接受我方的條件。勝利光環會讓信任上升幾個月，之後選民還是看經濟。` },
  treaty: { title: '簽訂和約', good: true, scene: 'trade', text: (n) => `我國和${enemy(n)}簽下和約，戰爭結束。` },
  truce: { title: '停戰但不簽約', good: false, scene: 'defense', text: (n) => `槍聲停了，但我國和${enemy(n)}沒有簽約，邊境的部隊都還在。` },
  defeat: { title: '戰敗', good: false, scene: 'defense', text: (n) => `我國接受${enemy(n)}的條件：割地、賠款。` },
  surrender: { title: '戰敗投降', good: false, scene: 'defense', text: (n) => `前線全面崩潰，${enemy(n)}的部隊兵臨城下，政府簽下降書。` },
  gained: { title: '新領土', good: true, scene: 'institution', text: (n) => `${n}併入我國，成為新的選區。當地居民大多不支持我們，反抗會持續一段時間。` },
  lost: { title: '失去領土', good: false, scene: 'protest', text: (n) => `${n}割讓給對方，這個選區從地圖上消失。難民湧入，收復失土的運動開始了。` },
  recovered: { title: '收復失土', good: true, scene: 'defense', text: (n) => `${n}回到我國，市長與地方重新選邊。` },
  returned: { title: '歸還占領地', good: false, scene: 'trade', text: (n) => `依照和約，${n}歸還給對方。` },
};

export const INTEL_OP_TEXT: Record<IntelOp, { name: string; note: string }> = {
  counter: { name: '反間諜', note: '降低外國介入選舉。抓到間諜時可能變成外交事件。' },
  foreign: { name: '境外情蒐', note: '三個月內看得比較清楚，戰爭的敵情區間變窄。' },
  forecast: { name: '政策預估', note: '這個月的提案卡會顯示隱藏的效果。' },
  graft: { name: '反貪調查', note: '查最不清廉的部長，查到就移送調查。' },
  domestic: { name: '國內監控', note: '三個月內提早發現政變密謀，平息一次抗議。自由 −2、制衡 −1，曝光大增。' },
  opposition: { name: '調查在野黨', note: '拿到對方的黑資料，選戰多幾個百分點。被發現是最重的醜聞之一。' },
};
export const OVERSIGHT_NAMES = ['無監督', '內部稽核', '國會情報委員會', '國會委員會加法院令狀'];
export const INTEL_FLAG_NAMES: Record<IntelFlag, string> = {
  expand: '情報局擴編', wiretap: '放寬監聽', realname: '網路實名制', declassify: '解密檔案法', whistle: '檢舉人保護', infra: '關鍵基礎設施防護', term: '首長任期限制',
  antiinfil: '反滲透法', pro: '情報專業化', split: '分析與行動分家', redteam: '紅隊評估', digital: '數位監控中心', informants: '線民獎金', secret: '預算保密', hearing: '首長國會聽證',
};
const chief = (s: GameState) => s.ext?.intel?.chief.name ?? '情報首長';
const INTEL_EVENTS: Record<string, EventDef> = {
  whistle: {
    kicker: '內部吹哨者', sources: ['保護吹哨者', '起訴吹哨者', '否認吹哨者的說法'],
    of: () => ({
      title: '情報局的分析員爆料', scene: 'surveillance', text: '一位情報局分析員把監控國內記者的內部文件交給媒體，自己也公開露面。',
      choices: [{ label: '保護他，承認問題', note: '信任小降，制衡上升，曝光風險大降。' }, { label: '依洩密罪起訴', note: '自由與信任下降。' }, { label: '否認', note: '曝光風險再升。' }],
    }),
  },
  blunder: {
    kicker: '情報失誤', sources: ['為情報失誤道歉', '推給情報局', '否認情報失誤'],
    of: () => ({
      title: '錯誤情報引發外交風波', scene: 'trade', text: '情報局說某國大使館在策劃抗議，政府公開譴責，結果是一場誤會。',
      choices: [{ label: '公開道歉', note: '信任小降，強權關係回升一點。' }, { label: '推給情報局', note: '情報首長的忠誠下降。' }, { label: '否認', note: '敵視的強權更不滿。' }],
    }),
  },
  files: {
    kicker: '首長拒交檔案', sources: ['搜索情報局', '和前首長談條件', '公開前首長的檔案'],
    of: (_s, e) => ({
      title: `前首長${e.place ?? ''}不肯交出檔案`, scene: 'institution', text: `被撤換的${e.place ?? '情報首長'}把一批檔案帶回家，暗示裡面有不少政界人物的秘密。`,
      choices: [{ label: '派人搜索', note: '自由與穩定下降，情報局的自主程度下降。' }, { label: '談條件', note: '花政治資本，制衡下降。' }, { label: '把檔案公開', note: '信任大降，制衡上升，舊檔案歸零。' }],
    }),
  },
  double: {
    kicker: '雙面間諜', sources: ['反過來利用雙面間諜', '逮捕雙面間諜'],
    of: () => ({
      title: '情報局裡有雙面間諜', scene: 'surveillance', text: '反情報單位發現一位資深幹員多年來把名單交給外國。',
      choices: [{ label: '反過來利用他', note: '能力上升，曝光風險也上升。' }, { label: '逮捕', note: '信任小升，能力受損。' }],
    }),
  },
  deepstate: {
    kicker: '深層政府', sources: ['清洗情報局', '加強監督', '默許情報局'],
    of: (s) => ({
      title: '情報局開始自己做主', scene: 'surveillance', text: `${chief(s)}沒有知會總理，就對一位部長展開調查。總理府的電話也被發現有異常的線路。`,
      choices: [{ label: '清洗', note: '花政治資本，自主程度大降，能力也受損。' }, { label: '加強監督', note: '監督升一級，自主程度下降。' }, { label: '默許', note: '制衡與自由下降，首長的野心更大。' }],
    }),
  },
  bugged: {
    kicker: '監聽在野黨曝光', sources: ['承認監聽在野黨', '掩蓋監聽在野黨', '讓情報首長負責'],
    of: () => ({
      title: '在野黨總部發現竊聽器', scene: 'scandal', text: '在野黨在總部的天花板裡找到竊聽器，序號查得到情報局的採購紀錄。',
      choices: [{ label: '承認並道歉', note: '信任大跌，黑資料作廢。' }, { label: '掩蓋', note: '曝光風險再升，秘書室也被拖下水。' }, { label: '讓情報首長負責', note: '信任大降，換一位首長，黑資料作廢。' }],
    }),
  },
  expel: {
    kicker: '驅逐外交官', sources: ['聯合盟國集體驅逐', '低調處理間諜案'],
    of: (_s, e) => ({
      title: `抓到${power(e.place)}的間諜`, scene: 'trade', text: `反間諜行動查到${power(e.place)}大使館的三名外交官在收買選舉公關公司。`,
      choices: [{ label: '聯合盟國集體驅逐', note: `國際聲望上升，${power(e.place)}會報復。` }, { label: '低調處理', note: '把人放回去換情報，能力小升。' }],
    }),
  },
  tapping: {
    kicker: '監聽盟國外洩', sources: ['為監聽盟國道歉', '否認監聽盟國'],
    of: () => ({
      title: '我們監聽了盟國元首', scene: 'media', text: '外國報紙刊出文件，顯示我國情報局多年來監聽一位盟國元首的手機。',
      choices: [{ label: '道歉', note: '信任小降，國際聲望小降。' }, { label: '否認', note: '國際聲望大降。' }],
    }),
  },
  concept: {
    kicker: '情報失靈', sources: ['成立調查委員會', '把責任推給前線'],
    of: () => ({
      title: '敵軍突襲，情報局沒有預警', scene: 'defense', text: '情報局上週才報告「對方不會在今年開戰」。今天清晨，敵軍越過邊境。',
      choices: [{ label: '成立調查委員會', note: '戰爭開始。信任下降，換一位情報首長，制衡上升。' }, { label: '推給前線指揮官', note: '戰爭開始，信任大跌。' }],
    }),
  },
  ultra: {
    kicker: '破譯敵方密碼', sources: ['使用破譯的情報', '保護破譯的來源'],
    of: () => ({
      title: '我們破解了敵軍的密碼', scene: 'surveillance', text: '情報局破解了敵軍的通訊。但如果照著攻擊，對方很快就會發現密碼已經被破。',
      choices: [{ label: '馬上使用', note: '戰線往前推，但來源曝光，能力下降。' }, { label: '保護來源', note: '這次不用，接下來半年看得更清楚。' }],
    }),
  },
  plot: {
    kicker: '政變密謀', sources: ['逮捕密謀的軍官', '私下警告密謀的軍官'],
    of: () => ({
      title: '監聽到軍官密謀政變', scene: 'army', text: '國內監控錄到幾位上校在討論「如果政府撐不下去」的計畫。',
      choices: [{ label: '逮捕', note: '軍方忠誠回升，整備下降，自由與穩定下降。' }, { label: '私下警告並加薪', note: '國庫 −3，軍方忠誠回升一些。' }],
    }),
  },
  shooter: {
    kicker: '誰替總理開槍', sources: ['支持秘書室', '支持情報局', '兩邊各打五十大板'],
    of: (s) => ({
      title: '秘書室和情報局爭安全大權', scene: 'institution', text: `${chief(s)}和秘書室的安全主管互不相讓，都說只有自己能保護總理。`,
      choices: [{ label: '支持秘書室', note: '情報首長不服，忠誠下降、野心上升。' }, { label: '支持情報局', note: '秘書室的繞道下降，情報局更自主。' }, { label: '兩邊各打五十大板', note: '花政治資本，首長的野心下降。' }],
    }),
  },
  archives: {
    kicker: '舊政權的檔案', sources: ['開放監控檔案', '封存監控檔案'],
    of: () => ({
      title: '民眾要求開放監控檔案', scene: 'protest', text: '政體回到民主後，民眾聚集在情報局門口，要看自己當年有沒有被監控。',
      choices: [{ label: '開放', note: '信任上升，社會短期動盪，軍公教不滿。' }, { label: '封存', note: '制衡與信任下降。' }],
    }),
  },
};
const INTEL_NEWS: Record<string, NewsDef> = {
  'counter-hit': { title: '反間諜行動奏效', good: true, scene: 'surveillance', text: () => '情報局切斷了一條外國資金流向國內公關公司的管道。' },
  'counter-miss': { title: '反間諜行動撲空', good: false, scene: 'surveillance', text: () => '情報局盯了三個月，只抓到幾個小角色。' },
  foreign: { title: '境外情蒐', good: true, scene: 'surveillance', text: () => '情報局在海外的線人陸續回報，接下來幾個月看得比較清楚。' },
  'graft-hit': { title: '反貪調查有收穫', good: true, scene: 'court', text: () => '情報局查到一位部長的不明資金，案子移送調查。' },
  'graft-miss': { title: '反貪調查沒有結果', good: true, scene: 'court', text: () => '情報局查了一輪，部長們的帳目都說得過去。' },
  exposed: { title: '情報局曝光風險很高', good: false, scene: 'surveillance', text: () => '媒體開始追問情報局最近的行動，再這樣下去很可能出事。' },
};

export const ISSUE_NAMES: Record<string, string> = {
  economy: '經濟', labor: '勞工', health: '醫療社福', education: '教育', security: '治安', defense: '國防', environment: '環境', institution: '制度改革', foreign: '外交',
};
export const ATTACK_NAMES: Record<RivalAttack, string> = {
  economy: '打經濟：「問題在經濟」', scandal: '揭弊', antiwar: '反戰', culture: '打文化戰', target: '鎖定你上次靠的群體', issue: '把選戰拉到它擁有的議題',
};
export const RIVALRY_ACTION_TEXT: Record<RivalryAction, { name: string; note: string }> = {
  fundraise: { name: '募款', note: '黨庫 +12，企業捐款更集中，企業主小升、勞工小降。' },
  organize: { name: '組織動員', note: '黨庫 −10，組織力 +6，地方選舉與大選都有幫助。' },
  hearing: { name: '國會質詢', note: '政治資本 −2，在野黨主席聲望 −8，制衡 −1。' },
  court: { name: '拉攏友黨', note: '政治資本 −2、黨庫 −5，友黨心情 +12。' },
  expose: { name: '丟出黑資料', note: '用情報局的黑資料打擊在野黨主席。情報局的曝光風險大增。' },
};
export const RIVALRY_FLAG_NAMES: Record<RivalryFlag, string> = {
  publicfund: '政黨補助金', donorcap: '政治獻金上限', primary: '初選制度化', whip: '黨鞭制度', quota: '保障名額', banned: '在野黨已被解散', jailed: '在野黨主席入獄',
  debate: '電視辯論', transparency: '政黨財務公開', membership: '黨員招募',
};
const chairName = (s: GameState) => s.ext?.rivalry?.chair.name ?? '在野黨主席';
const RIVALRY_EVENTS: Record<string, EventDef> = {
  ultimatum: {
    kicker: '友黨最後通牒', sources: ['答應友黨的要求', '讓友黨入閣', '拒絕友黨'],
    of: (s) => {
      const demand = s.ext?.rivalry?.ally.demand;
      return {
        title: '友黨要我們表態', scene: 'vote', text: `友黨的黨主席召開記者會：「${demand ? `${ISSUE_NAMES[demand] ?? '我們的'}政策` : '我們的要求'}再沒有進展，我們就重新考慮合作關係。」`,
        choices: [{ label: '答應要求', note: '花政治資本與國庫，友黨的心情大幅回升。' }, { label: '讓友黨多一個部長', note: '友黨滿意，執政黨內的務實派不滿。' }, { label: '拒絕', note: '友黨的心情再降，可能倒戈。' }],
      };
    },
  },
  defect: {
    kicker: '友黨倒戈', sources: ['用利益留住友黨', '讓友黨離開'],
    of: (s) => ({
      title: '友黨準備投向在野黨', scene: 'vote', text: `友黨和${chairName(s)}秘密會面，準備一起提出不信任案。友黨的 ${s.parties.ally.seats} 席會決定政府的去留。`,
      choices: [{ label: '開出更好的條件', note: '花政治資本與國庫，友黨留下。' }, { label: '讓它走', note: '友黨的席次轉給在野黨；掉到過半以下，政府就要提前改選。' }],
    }),
  },
  dossier: {
    kicker: '選前爆料', sources: ['逐條反駁爆料', '道歉止血', '反過來爆對手的料'],
    of: (s) => ({
      title: `${chairName(s)}在選前丟出黑資料`, scene: 'scandal', text: `${chairName(s)}召開記者會，一口氣公開政府的十幾份內部文件，說「這只是開始」。`,
      choices: [{ label: '逐條反駁', note: '花一點國庫和競選資金，黑資料的殺傷力下降。' }, { label: '道歉止血', note: '信任下降，但這批黑資料就此作廢。' }, { label: '反過來爆對手的料', note: '對方主席的聲望下降，醜聞熱度上升。' }],
    }),
  },
  primary: {
    kicker: '黨內初選', sources: ['提名資深黨員', '開放初選', '徵召明星候選人'],
    of: () => ({
      title: '大選前的黨內提名', scene: 'vote', text: '大選快到了，黨內各派系都想推自己的人，派系之間吵得不可開交。',
      choices: [{ label: '提名資深黨員', note: '穩，但改革派不滿。' }, { label: '開放黨員初選', note: '信任上升，組織力上升，黨庫要花錢辦初選。' }, { label: '徵召明星候選人', note: '年輕人和中產喜歡，強硬派不滿。' }],
    }),
  },
  chair: {
    kicker: '在野黨換主席', sources: ['祝賀新主席', '拉攏落選的派系'],
    of: () => ({
      title: '在野黨換了黨主席', scene: 'vote', text: '在野黨輸了選舉，黨主席辭職。新主席上任的第一句話是：「我們會更強硬。」',
      choices: [{ label: '公開祝賀', note: '信任小升。' }, { label: '拉攏落選的派系', note: '花政治資本，新主席的聲望較低，在野黨的組織力下降。' }],
    }),
  },
  donation: {
    kicker: '政治獻金醜聞', sources: ['退回政治獻金', '保留政治獻金'],
    of: () => ({
      title: '企業獻金換政策？', scene: 'scandal', text: '媒體整理出一份名單：捐最多錢給執政黨的企業，剛好都拿到了政府的標案。',
      choices: [{ label: '全數退回', note: '黨庫大減，捐款集中度下降。' }, { label: '保留', note: '信任下降，醜聞熱度大升。' }],
    }),
  },
  split: {
    kicker: '在野黨分裂', sources: ['拉攏出走的議員', '靜觀其變'],
    of: () => ({
      title: '在野黨內鬨', scene: 'vote', text: '在野黨主席的聲望太低，一群議員宣布出走，準備另組新黨。',
      choices: [{ label: '拉攏他們加入友黨', note: '執政陣營多幾席，制衡小降。' }, { label: '靜觀其變', note: '他們成為其他在野與觀望的政黨。' }],
    }),
  },
  faction: {
    kicker: '地方派系', sources: ['和地方派系談條件', '讓地方派系倒戈'],
    of: () => ({
      title: '地方派系要價', scene: 'protest', text: '一個地方派系的大老說，下次選舉要不要幫忙，看中央給不給建設。',
      choices: [{ label: '談條件', note: '花一點政治資本與國庫，組織力上升。' }, { label: '讓它倒戈', note: '一位自己人市長轉向在野黨，組織力下降。' }],
    }),
  },
  newparty: {
    kicker: '新興政黨', sources: ['吸收新興政黨的訴求', '不理新興政黨'],
    of: () => ({
      title: '一個新政黨在網路上爆紅', scene: 'media', text: '一群對兩大黨都失望的年輕人成立新黨，民調一個月就衝到兩位數。',
      choices: [{ label: '吸收它的訴求', note: '年輕人和中產小升，黨內改革派不滿。' }, { label: '不理它', note: '它從兩大黨各挖走一些席次。' }],
    }),
  },
  unity: {
    kicker: '戰時聯合內閣', sources: ['接受戰時聯合內閣', '拒絕戰時聯合內閣'],
    of: (s) => ({
      title: `${chairName(s)}提議組戰時聯合內閣`, scene: 'vote', text: '戰爭拖了半年，在野黨主席說：「國難當前，我們願意入閣。」',
      choices: [{ label: '接受', note: '信任與穩定上升，在野黨暫停攻擊，強硬派不滿。' }, { label: '拒絕', note: '在野黨主席的聲望上升。' }],
    }),
  },
  eastcard: {
    kicker: '東方牌', sources: ['用強鄰不悅壓制在野黨', '不打東方牌'],
    of: () => ({
      title: '強鄰對在野黨的言論不滿', scene: 'trade', text: '和我國簽了友好條約的強權私下表示，在野黨的言論「不利兩國關係」。',
      choices: [{ label: '公開轉述，壓制在野黨', note: '在野黨主席的聲望大降，自由與制衡下降。' }, { label: '不打這張牌', note: '信任小升。' }],
    }),
  },
  procurement: {
    kicker: '軍購案攻防', sources: ['公開軍購細節', '捍衛軍購案'],
    of: () => ({
      title: '在野黨杯葛軍購預算', scene: 'defense', text: '在野黨說軍購案的價格比別國貴三成，要求公開合約。',
      choices: [{ label: '公開細節', note: '制衡與信任上升，軍工複合體小降。' }, { label: '捍衛軍購案', note: '信任下降，對手的黑資料增加。' }],
    }),
  },
  plumbers: {
    kicker: '水電工小組', sources: ['解散秘密小組', '否認秘密小組'],
    of: () => ({
      title: '情報局的「水電工小組」曝光', scene: 'surveillance', text: '在野黨公開證據：情報局有一個專門跟蹤在野黨與記者的小組。',
      choices: [{ label: '解散小組並道歉', note: '信任下降，黑資料作廢，情報局的曝光風險下降。' }, { label: '否認', note: '對手的黑資料與醜聞熱度大增。' }],
    }),
  },
};
const RIVALRY_NEWS: Record<string, NewsDef> = {
  defected: { title: '友黨倒戈', good: false, scene: 'vote', text: (n) => `友黨的 ${n} 席投向在野黨。` },
  toppled: { title: '不信任案通過', good: false, scene: 'vote', text: () => '執政陣營掉到過半以下，政府要提前改選。' },
};

export const WORK_NAMES: Record<CultureWork, string> = { curriculum: '課綱修訂', museum: '國家歷史博物館', film: '國際影視補助', truth: '真相調查委員會', media: '公共媒體重整' };
export const CULTURE_FLAG_NAMES: Record<CultureFlag, string> = {
  language: '國家語言發展法', harshlanguage: '國語強制推行', bookban: '禁書目錄', censor: '出版審查', narrative: '統一歷史口徑', heritage: '文化資產保存', festival: '傳統節慶',
  pluralism: '多元文化基本法', defenseed: '全民國防教育', archives: '政治檔案開放',
};
const CULTURE_EVENTS: Record<string, EventDef> = {
  textbook: {
    kicker: '課綱之爭', sources: ['堅持新課綱', '放慢新課綱', '找家長團體協商'],
    of: () => ({
      title: '家長團體包圍教育部', scene: 'classroom', text: '新課綱的草案外流，家長團體說「孩子不是實驗品」，在教育部外面靜坐。',
      choices: [{ label: '堅持', note: '信任小降，文化議題更熱。' }, { label: '放慢腳步', note: '政府的文化立場往回拉一點，議題降溫。' }, { label: '找家長協商', note: '花政治資本，反彈下降。' }],
    }),
  },
  exhibit: {
    kicker: '展覽爭議', sources: ['捍衛策展', '修改展覽'],
    of: () => ({
      title: '博物館的展覽引發爭議', scene: 'culture', text: '還沒開館的國家歷史博物館公開了一個展區的設計，兩派人馬在網路上吵翻天。',
      choices: [{ label: '捍衛策展人', note: '制衡小升，議題更熱。' }, { label: '修改展覽', note: '信任小降，議題降溫。' }],
    }),
  },
  statue: {
    kicker: '銅像去留', sources: ['遷走銅像', '保留銅像', '移到紀念公園'],
    of: () => ({
      title: '廣場上的銅像怎麼辦', scene: 'protest', text: '一座威權時期的領袖銅像被潑漆，兩邊的支持者每天在廣場對峙。',
      choices: [{ label: '遷走', note: '年輕人支持，軍公教不滿，穩定下降，也算一次強推。' }, { label: '保留', note: '年輕人失望，軍公教滿意。' }, { label: '移到紀念公園', note: '花一點政治資本與國庫，議題降溫。' }],
    }),
  },
  kulturkampf: {
    kicker: '文化鬥爭', sources: ['暫停文化政策', '繼續強推文化政策'],
    of: () => ({
      title: '被打壓的一方團結起來了', scene: 'protest', text: '政府這一年推得太快，反對的那一方反而更團結，還有人宣布要組新黨。',
      choices: [{ label: '暫停', note: '信任小降，反彈大幅下降。' }, { label: '繼續推', note: '穩定與自由下降，反彈更高，執政黨有人出走。' }],
    }),
  },
  reckoning: {
    kicker: '清算', sources: ['廢除審查與禁書', '保留審查與禁書'],
    of: () => ({
      title: '新政府要清算舊的文化管制', scene: 'court', text: '政體回到民主，國會要求廢除禁書目錄、出版審查和統一的歷史口徑。',
      choices: [{ label: '全部廢除', note: '自由與信任上升，靠強硬路線換來的凝聚度消失。' }, { label: '保留', note: '信任與制衡下降。' }],
    }),
  },
  football: {
    kicker: '球賽暴動', sources: ['呼籲冷靜', '煽動民族情緒'],
    of: () => ({
      title: '足球賽後兩國球迷互毆', scene: 'protest', text: '一場資格賽後，兩國球迷在街頭打成一團，國內的電視台整晚重播。底下其實是土地和移民的老問題。',
      choices: [{ label: '呼籲冷靜', note: '信任小降，議題降溫。' }, { label: '煽動民族情緒', note: '軍公教與農村滿意，邊境更緊張。' }],
    }),
  },
  cyberstatue: {
    kicker: '網路攻擊', sources: ['公開指認攻擊者', '低調修復'],
    of: () => ({
      title: '遷銅像之後，國會網站全部停擺', scene: 'surveillance', text: '銅像遷移的隔天，國會、銀行和媒體的網站一起當機。很難確定是誰下的手。',
      choices: [{ label: '公開指認', note: '國際聲望上升，情報局的曝光風險上升，穩定小降。' }, { label: '低調修復', note: '經濟與信任小降。' }],
    }),
  },
  defenseed: {
    kicker: '全民國防教育', sources: ['推動全民國防教育', '不推全民國防教育'],
    of: () => ({
      title: '國防部想進校園', scene: 'classroom', text: '國防部提議在高中加國防課，辦軍事博物館和退伍軍人節。',
      choices: [{ label: '推動', note: '花一點國庫，整備小升，凝聚度小升，年輕人小降。' }, { label: '不推', note: '沒有變化。' }],
    }),
  },
  textbookwar: {
    kicker: '課綱變成選戰主軸', sources: ['捍衛課綱', '凍結課綱'],
    of: () => ({
      title: '在野黨把課綱當選戰主軸', scene: 'vote', text: '在野黨的競選廣告只有一句話：「把孩子的課本還給家長。」',
      choices: [{ label: '捍衛', note: '年輕人支持，農村反對，議題更熱。' }, { label: '凍結課綱修訂', note: '信任小降，課綱工程停止，議題降溫。' }],
    }),
  },
  festival: {
    kicker: '文化慶典', sources: ['補助國際文化節', '不補助文化節'],
    of: () => ({
      title: '國際文化節來申請補助', scene: 'culture', text: '一個每年辦在港口的國際文化節，今年想擴大舉辦，來申請補助。',
      choices: [{ label: '補助', note: '花一點國庫，信任與軟實力上升。' }, { label: '不補助', note: '沒有變化。' }],
    }),
  },
};
const CULTURE_NEWS: Record<string, NewsDef> = {
  done: { title: '文化工程完成', good: true, scene: 'culture', text: (n) => `${WORK_NAMES[n as CultureWork] ?? '文化工程'}完成了，效果要慢慢才看得到。` },
};

export const OFFICE_FLAG_NAMES: Record<OfficeFlag, string> = {
  chief: '幕僚長', nochief: '不設幕僚長', personnel: '人事一元化', directive: '手令治國', noBypass: '不得越級呈報', squad: '秘密任務小組', ghost: '私人文膽',
  security: '府內安全小組', nsc: '國安幕僚', stamp: '簽名章', special: '特別部', politburo: '內政局', envoys: '特使護照', council: '三人協調委員會',
  closed: '內閣會議停開', hostage: '軍售換人質', offbooks: '預算外援助', research: '參事研究室',
};
export const OFFICE_ACTION_TEXT: Record<OfficeAction, { name: string; note: string }> = {
  direct: { name: '手令直達', note: '選一張本月的法案或改革，跳過國會直接施行。繞道與怨氣上升，制衡 −2。' },
  speech: { name: '文膽潤稿', note: '信任 +3、中產 +2。用了私人文膽時曝險上升。' },
  fund: { name: '機密特別預算', note: '國庫 −5，社會穩定 +4，曝險上升。' },
  envoy: { name: '密使外交', note: '不經外交部，直接拉近關係最好的強權。外交部長會不高興。' },
  purge: { name: '一條鞭人事', note: '撤換一名次長，揣摩度上升，軍公教 −3。' },
  watch: { name: '監控部長', note: '查最不清廉的部長，查到就變成弊案。怨氣上升。' },
  party: { name: '政黨與地方操盤', note: '把一個在野黨市長拉過來。自由與制衡各 −4。' },
  squad: { name: '秘密任務小組', note: '揪出洩密的人，三個月不會爆弊案。自由 −3，曝險大增。' },
  cut: { name: '切割止損', note: '曝險 −30，幕僚忠誠下降，信任 −3。' },
};
const OFFICE_EVENTS: Record<string, EventDef> = {
  tablet: {
    kicker: '親信干政', sources: ['道歉並撤換幕僚', '否認親信干政', '交給特別檢察官'],
    of: () => ({
      title: '被遺棄的平板', scene: 'media', text: '電視台拿到一台被丟在辦公室的平板，裡面是總理的講稿，修改的人沒有任何官職。',
      choices: [{ label: '道歉並撤換', note: '信任大跌，但曝險降下來。' }, { label: '全盤否認', note: '如果信任太低，國會可能提出彈劾。' }, { label: '交給特別檢察官', note: '制衡上升，秘書室的帳一筆勾銷。' }],
    }),
  },
  breakin: {
    kicker: '闖入者被捕', sources: ['掩蓋闖入案', '認罪並犧牲幕僚長'],
    of: () => ({
      title: '五名闖入者在對手的辦公室被捕', scene: 'scandal', text: '其中一人的筆記本上，有總理府秘書室的電話。',
      choices: [{ label: '掩蓋', note: '曝險大增，信任太低時可能走向彈劾。' }, { label: '認罪並犧牲幕僚長', note: '信任下降，換一位新的幕僚長。' }],
    }),
  },
  magazine: {
    kicker: '外國雜誌爆料', sources: ['銷毀文件', '自行公布'],
    of: () => ({
      title: '外國雜誌揭露秘密交易', scene: 'media', text: '一本外國雜誌刊出秘書室秘密出售武器、把款項轉給外國武裝團體的細節。',
      choices: [{ label: '銷毀文件', note: '曝險再升，萬一被查到更嚴重。' }, { label: '自行公布並成立調查', note: '信任下降，制衡上升。' }],
    }),
  },
  bodyguard: {
    kicker: '府內安全小組', sources: ['輕罰安全人員', '開除安全人員'],
    of: () => ({
      title: '抗議現場的保鑣', scene: 'protest', text: '影片拍到秘書室的安全人員戴著警察臂章，在抗議現場毆打民眾。',
      choices: [{ label: '輕罰', note: '國會會追下去。' }, { label: '開除並解散小組', note: '安全小組不再運作，曝險下降。' }],
    }),
  },
  coat: {
    kicker: '幕僚長收禮', sources: ['留任幕僚長', '幕僚長請辭'],
    of: (s) => ({
      title: '守門人的大衣', scene: 'scandal', text: `幕僚長${s.ext?.office?.aides.find((a) => a.role === 'chief')?.name ?? ''}收了企業家一件昂貴的大衣，還替對方打過電話。`,
      choices: [{ label: '留任', note: '信任下降。' }, { label: '請辭', note: '秘書室縮編一級，換一位新幕僚長。' }],
    }),
  },
  leak: {
    kicker: '官僚反撲', sources: ['追查洩密的官僚', '恢復正常程序'],
    of: () => ({
      title: '部會開始洩密', scene: 'institution', text: '被繞過的部會把秘書室的公文一份份送給媒體，局長們說「只是依法辦事」。',
      choices: [{ label: '追查洩密者', note: '怨氣更深，自由下降。' }, { label: '恢復正常程序', note: '繞道與怨氣一起下降。' }],
    }),
  },
  rewrite: {
    kicker: '揣摩上意', sources: ['追究改寫公文', '護短'],
    of: () => ({
      title: '改寫的公文', scene: 'court', text: '官員為了配合總理府的說法，改寫了十幾份已經存檔的公文。',
      choices: [{ label: '追究官僚', note: '揣摩度降下來，軍公教不滿。' }, { label: '護短', note: '制衡與信任一起下降。' }],
    }),
  },
  grow: {
    kicker: '幕僚坐大', sources: ['清洗坐大的幕僚', '分權給幕僚', '縮編秘書室'],
    of: (s) => {
      const o = s.ext?.office;
      const rival = o ? [...o.aides].sort((a, b) => (b.ambition - b.loyalty) - (a.ambition - a.loyalty))[0] : undefined;
      return {
        title: `${rival?.name ?? '幕僚'}的權力太大了`, scene: 'institution', text: `${rival?.name ?? '這位幕僚'}掌握所有公文與行程，部長要見總理都得先找他。`,
        choices: [{ label: '清洗', note: '換掉他，其他幕僚的忠誠也下降。' }, { label: '分權給他', note: '換取他的忠誠，制衡下降。' }, { label: '縮編秘書室', note: '幕僚的野心降下來。' }],
      };
    },
  },
  access: {
    kicker: '誰能見領袖', sources: ['在幕僚之爭中挑一邊', '放任幕僚之爭'],
    of: () => ({
      title: '兩名幕僚爭寵', scene: 'institution', text: '秘書長和國安顧問互相封鎖對方的公文，誰都不讓對方先見總理。',
      choices: [{ label: '挑一邊', note: '失勢的一方被換掉。' }, { label: '放任', note: '官僚怨氣上升。' }],
    }),
  },
  quota: {
    kicker: '武器配額', sources: ['調查武器配額', '不理會武器配額', '把配額制度化'],
    of: () => ({
      title: '地方部隊向秘書室行賄', scene: 'army', text: '秘書室負責分配新武器，幾個地方部隊的指揮官私下送錢給幕僚，想多拿一點。',
      choices: [{ label: '調查', note: '制衡上升，將領不高興。' }, { label: '不理會', note: '國防部長更不清廉，整備下降。' }, { label: '把配額制度化', note: '花一點資本，繞道下降。' }],
    }),
  },
  twotrack: {
    kicker: '雙軌外交', sources: ['支持外交部長', '支持秘書室的密使', '劃分外交權責'],
    of: () => ({
      title: '外交部長威脅請辭', scene: 'trade', text: '外交部長發現秘書室的密使私下和強權談判，他說：「那我在這裡做什麼？」',
      choices: [{ label: '支持外交部長', note: '秘書室的繞道下降。' }, { label: '支持密使', note: '外交部長請辭，換新人。' }, { label: '劃分權責', note: '花一點政治資本，兩邊都接受。' }],
    }),
  },
};
const OFFICE_NEWS: Record<string, NewsDef> = {
  ousted: { title: '國會通過彈劾', good: false, scene: 'vote', text: () => '秘書室的醜聞一件件被翻出來，國會通過彈劾案，你被迫下台。' },
  'impeach-failed': { title: '彈劾案沒有通過', good: true, scene: 'vote', text: () => '國會的彈劾案差幾票沒有過，你保住了位子，但秘書室的事還沒結束。' },
};

export const LOCAL_FLAG_NAMES: Record<LocalFlag, string> = {
  charter: '地方制度法', equalize: '財政均衡法', bilingual: '地方語言平等法', clarity: '公投明確法', police: '中央警力進駐', senate: '地方代表院',
  ban: '分離主義政黨禁令', dialogue: '和平對話機制', transfer: '中央補助換忠誠', federal: '聯邦制憲改',
};
export const AUTONOMY_NAMES = ['沒有自治', '下放權力', '特別自治法', '聯邦地位'];
export const LOCAL_ACTION_TEXT: Record<LocalAction, { name: string; note: string }> = {
  devolve: { name: '下放權力', note: '資本 −2、國庫 −1。要求下降，其他地方會跟著要。' },
  fund: { name: '財政分成', note: '資本 −1，之後每月國庫小降。要求下降。' },
  allow: { name: '准許公投', note: '資本 −1，三個月後開票，可能失去這一區。' },
  refuse: { name: '拒絕公投', note: '信任 −1。要求下降，但怨氣與認同上升。' },
  seize: { name: '中央接管', note: '資本 −3、自由與制衡 −3。接管一年，怨氣大增，其他地方的認同也上升。' },
};
const place = (s: GameState, e: DlcEvent) => districtName(s, e.place) || '這個地方';
const LOCAL_EVENTS: Record<string, EventDef> = {
  demand: {
    kicker: '公投要求', sources: ['准許獨立公投', '拒絕獨立公投', '和地方談判'],
    of: (s, e) => ({
      title: `${place(s, e)}要求舉行獨立公投`, scene: 'vote', text: `${place(s, e)}的議會通過決議，要求中央在一年內同意舉行獨立公投。地方首長說：「讓人民自己決定。」`,
      choices: [{ label: '准許公投', note: '三個月後開票。其他地方也會想要。' }, { label: '拒絕', note: '信任小降，要求暫時下降，但怨氣與認同上升。' }, { label: '談判，多給一點自治', note: '花政治資本與國庫，自治升一級，要求大降。其他地方會跟著要。' }],
    }),
  },
  campaign: {
    kicker: '公投造勢', sources: ['承諾更多自治', '警告獨立的代價', '保持中立'],
    of: (s, e) => ({
      title: `${place(s, e)}下個月開票`, scene: 'vote', text: `${place(s, e)}的獨立公投下個月開票，兩邊的看板掛滿每一條街。中央要不要出手？`,
      choices: [{ label: '承諾更多自治', note: '贊成獨立的票少一些，自治馬上升一級。' }, { label: '警告獨立的代價', note: '贊成獨立的票少一點，但怨氣上升，信任小降。' }, { label: '保持中立', note: '制衡小升。' }],
    }),
  },
  declare: {
    kicker: '片面宣布獨立', sources: ['逮捕地方首長', '改為准許公投', '不理會獨立宣言'],
    of: (s, e) => ({
      title: `${place(s, e)}片面宣布獨立`, scene: 'protest', text: `中央已經拒絕過好幾次，${place(s, e)}的地方首長在議會宣讀獨立宣言，群眾在廣場上升起地方旗。`,
      choices: [{ label: '逮捕首長並接管', note: '自由與制衡下降，接管半年，怨氣與武裝化的風險大增。' }, { label: '改為准許公投', note: '兩個月後開票。' }, { label: '不理會', note: '信任下降，要求與認同上升。' }],
    }),
  },
  protest: {
    kicker: '地方抗議', sources: ['派警察驅離', '和抗議者對話', '不理會抗議'],
    of: (s, e) => ({
      title: `${place(s, e)}的群眾包圍中央機關`, scene: 'protest', text: `${place(s, e)}的人覺得一再被拒絕，幾萬人包圍中央派駐的辦公室，要求道歉。`,
      choices: [{ label: '派警察驅離', note: '自由下降，怨氣與武裝化的風險上升。' }, { label: '對話', note: '花一點政治資本，怨氣下降，信任小升。' }, { label: '不理會', note: '穩定下降。' }],
    }),
  },
  peace: {
    kicker: '和平協議', sources: ['簽和平協議', '拒絕和平協議'],
    of: () => ({
      title: '地下組織提議停火', scene: 'institution', text: '開始有人在夜裡炸變電箱。一個地下組織透過中間人傳話：給我們的地方特別自治，我們就停火。',
      choices: [{ label: '簽協議', note: '花國庫，軍公教不滿；怨氣最深的地方得到特別自治，武裝化的風險大降。' }, { label: '拒絕', note: '穩定小降，風險再升。' }],
    }),
  },
  language: {
    kicker: '語言地位', sources: ['給地方語言官方地位', '拒絕地方語言官方地位'],
    of: (s, e) => ({
      title: `${place(s, e)}要讓地方語言成為官方語言`, scene: 'classroom', text: `${place(s, e)}的議會希望公文、法院和學校都能用地方的語言，不只用國語。`,
      choices: [{ label: '同意', note: '農村小升，怨氣與要求下降，認同小升。' }, { label: '拒絕', note: '軍公教小升，怨氣與要求上升。' }],
    }),
  },
  clarity: {
    kicker: '公投之後', sources: ['制定公投明確法', '不立法'],
    of: (s, e) => ({
      title: `${place(s, e)}差一點就獨立了`, scene: 'court', text: `${place(s, e)}的公投以些微差距沒有過。國會有人提議立法：以後的公投題目要清楚、門檻要更高，而且三年內不能再辦。`,
      choices: [{ label: '立法', note: '制衡小升，各地三年內不再要求公投，要求下降。' }, { label: '不立法', note: '信任小升。' }],
    }),
  },
  schools: {
    kicker: '學校用哪種語言', sources: ['學校只教國語', '學校雙語教學'],
    of: () => ({
      title: '學校該用哪一種語言上課', scene: 'classroom', text: '文化部想統一課本，有地方認同的選區則要求學校用地方語言上課。兩邊的家長都在連署。',
      choices: [{ label: '只教國語', note: '軍公教小升，地方的認同與怨氣上升，文化反彈上升。' }, { label: '雙語教學', note: '花一點國庫，地方的怨氣與要求下降，政府的文化立場往多元移一點。' }],
    }),
  },
  surveil: {
    kicker: '監控分離運動', sources: ['准許監控分離運動', '不准監控分離運動'],
    of: () => ({
      title: '情報局想監控分離運動', scene: 'surveillance', text: '情報局長說，幾個地方政黨的幹部和外國有聯繫。他想監聽他們一年。',
      choices: [{ label: '准許', note: '自由小降，一年內各地的認同長得慢，情報局的曝光風險上升。' }, { label: '不准', note: '制衡小升。' }],
    }),
  },
  courted: {
    kicker: '強權插手', sources: ['抗議強權插手', '不回應強權'],
    of: (s, e) => (s.ext?.local?.left.length
      ? {
        title: `${power(e.place)}承認了獨立的新國家`, scene: 'trade', text: `剛獨立出去的地方，第一個建交的就是${power(e.place)}。它的大使說：「這是人民的選擇。」`,
        choices: [{ label: '強烈抗議', note: `和${power(e.place)}的關係大降，國際聲望小升，軍公教小升。` }, { label: '不回應', note: '信任小降，國際聲望下降，各地的認同與要求上升。' }],
      }
      : {
        title: `${power(e.place)}接見分離運動的領袖`, scene: 'trade', text: `${power(e.place)}的外交部長公開接見我國一個地方政黨的主席，還說「尊重各地人民的意願」。`,
        choices: [{ label: '抗議', note: `和${power(e.place)}的關係下降，國際聲望小升，軍公教小升。` }, { label: '不回應', note: '信任小降，國際聲望下降，各地的認同與要求上升。' }],
      }),
  },
  kingmaker: {
    kicker: '關鍵少數', sources: ['地方政黨入閣', '不和地方政黨合作'],
    of: (s) => ({
      title: '地方自治聯盟想談條件', scene: 'vote', text: `執政陣營差幾席才過半。地方自治聯盟的 ${s.ext?.local ? partySeats(s) : 0} 席可以補上，條件是給它的地方更多自治。`,
      choices: [{ label: '請它入閣', note: '地方自治聯盟加入執政聯盟，要求最高的地方自治升一級，其他地方會跟著要。制衡小降。' }, { label: '不合作', note: '各地的要求上升。' }],
    }),
  },
};
const LOCAL_NEWS: Record<string, NewsDef> = {
  left: { title: '一個地方獨立了', good: false, scene: 'protest', text: (n) => `${n}的公投過了。它宣布獨立，不再是國家的一部分，其他地方的要求跟著升高。` },
  stayed: { title: '公投結果：留下來', good: true, scene: 'vote', text: (n) => { const [name, yes] = n.split('|'); return `${name}的獨立公投沒有過，贊成獨立的票約 ${yes}%。這一代人應該不會再要求公投了。`; } },
  breakup: { title: '國家分裂', good: false, scene: 'protest', text: (n) => `${n}也獨立了，國家只剩下原來的一部分。` },
  'takeover-end': { title: '中央接管結束', good: true, scene: 'institution', text: (n) => `${n}的中央接管結束，地方政府恢復運作。` },
  'party-left': { title: '地方政黨退出執政聯盟', good: false, scene: 'vote', text: (n) => `地方自治聯盟不滿中央的做法，帶著 ${n} 席退出執政聯盟。` },
};

export const BANK_FLAG_NAMES: Record<BankFlag, string> = {
  charter: '中央銀行法修正', target: '通膨目標制', deposit: '存款保險條例', tobin: '外匯交易稅', discipline: '財政紀律法', indexation: '薪資物價連動',
  swap: '貨幣互換協定', sterilize: '熱錢沖銷條例', constitution: '央行獨立入憲', supervise: '金融監理委員會',
};
export const REGIME_NAMES: Record<ExchangeRegime, string> = { float: '浮動匯率', peg: '釘住匯率', board: '貨幣局', union: '貨幣同盟' };
export const REGIME_NOTES: Record<ExchangeRegime, string> = {
  float: '利率自己定，物價看央行的公信力。',
  peg: '物價往對方靠，但景氣差、國庫赤字時外匯存底會流失。',
  board: '每一塊錢都要有外匯撐著，不能印鈔，比較不怕投機。',
  union: '用強權的貨幣，沒有自己的利率，也不能印鈔或貶值。',
};
export const STANCE_NAMES: Record<string, string> = { '-2': '鴿派', '-1': '偏鴿', '0': '中間', '1': '偏鷹', '2': '鷹派' };
export const BANK_ACTION_TEXT: Record<BankAction, { name: string; note: string }> = {
  appoint: { name: '任命總裁', note: `從缺時資本 −${BANK_ACTIONS.appoint.capital}；開除現任要 −${BANK_ACTIONS.appoint.fire}，獨立性大降，信用評等降一級。` },
  press: { name: '施壓降息', note: `三個月內央行照政府的意思降息。獨立性高時資本 −${BANK_ACTIONS.press.strong}，獨立性降得多。` },
  print: { name: '印鈔填補赤字', note: `資本 −${BANK_ACTIONS.print.capital}，國庫馬上 +${BANK_ACTIONS.print.treasury}，物價在之後幾個月上漲，印得越多漲得越快。` },
  regime: { name: '調整匯率制度', note: `資本 −${BANK_ACTIONS.regime.capital}，改完兩年內不能再改。` },
  controls: { name: '資本管制', note: '投機壓力下降、存底流失減半，但企業不滿，經濟每月小降。' },
  defend: { name: '動用外匯存底', note: `資本 −${BANK_ACTIONS.defend.capital}，存底 −${BANK_ACTIONS.defend.reserves}，投機壓力 −${BANK_ACTIONS.defend.pressure}。` },
};
const BANK_EVENTS: Record<string, EventDef> = {
  hyper: {
    kicker: '惡性通膨', sources: ['發行新貨幣', '改成貨幣局', '繼續印鈔'],
    of: () => ({
      title: '物價一天一個樣', scene: 'protest', text: '早上買得起的麵包，晚上就買不起了。商店開始拒收本國貨幣，工人領到薪水就衝去換東西。',
      choices: [{ label: '發行新貨幣，舊幣四萬換新幣一元', note: '物價大降，但存款一夕縮水，中產不滿，信任與經濟下降；央行獨立性提高。' }, { label: '改成貨幣局', note: '花政治資本，每一塊錢都要有外匯撐著，從此不能印鈔。' }, { label: '繼續印鈔', note: '國庫小升，穩定下降，物價還會再漲。' }],
    }),
  },
  term: {
    kicker: '總裁任期屆滿', sources: ['任命鷹派總裁', '任命中間派總裁', '任命鴿派總裁'],
    of: () => ({
      title: '央行總裁任期屆滿', scene: 'institution', text: '央行總裁的任期到了，市場在等你提名下一任。鷹派會盯緊物價，鴿派比較願意降息救景氣。',
      choices: [{ label: '任命鷹派', note: '企業與中產小升，獨立性提高。物價高時會升息。' }, { label: '任命中間派', note: '權力制衡小升。' }, { label: '任命鴿派', note: '勞工小升、企業小降，獨立性下降。比較常降息。' }],
    }),
  },
  attack: {
    kicker: '投機攻擊', sources: ['動用存底守住匯率', '放手讓貨幣貶值', '實施資本管制'],
    of: () => ({
      title: '國際炒家開始放空我們的貨幣', scene: 'trade', text: '外匯存底一個月比一個月少，幾個大型基金看準了，開始大量拋售我們的貨幣，賭央行守不住匯率。',
      choices: [{ label: '動用存底守住', note: '存底大降，連升息四個月，經濟、企業與中產受傷。存底不夠時守不住。' }, { label: '放手貶值', note: '放棄釘住，物價跳升、信任下降，之後一年出口變便宜。' }, { label: '實施資本管制', note: '投機壓力大降，但企業不滿，自由與制衡小降。' }],
    }),
  },
  shock: {
    kicker: '強權大幅升息', sources: ['跟著升息', '不跟著升息'],
    of: (_s, e) => ({
      title: `${power(e.place)}的央行把利率拉到兩位數`, scene: 'trade', text: `${power(e.place)}為了壓物價大幅升息，全世界的錢都往它那裡跑。我們的貨幣開始被賣，外資一天比一天少。`,
      choices: [{ label: '跟著升息', note: '連升息四個月，經濟下降，中產與企業不滿，投機壓力下降。' }, { label: '不跟', note: '信任小降，投機壓力大升、存底流失，物價之後會漲。' }],
    }),
  },
  bankrun: {
    kicker: '銀行擠兌', sources: ['政府保證所有存款', '大額存款負擔損失', '讓銀行倒閉'],
    of: () => ({
      title: '銀行門口大排長龍', scene: 'protest', text: '物價和匯率都不穩，謠言說有一家大銀行撐不住了。天還沒亮，就有幾百人在門口等著領錢。',
      choices: [{ label: '政府保證所有存款', note: '國庫下降，穩定上升。' }, { label: '大額存款負擔一部分損失', note: '中產不滿，穩定小降。' }, { label: '讓它倒閉', note: '經濟與穩定下降，企業與中產不滿。' }],
    }),
  },
  dollarize: {
    kicker: '民間改用外幣', sources: ['默許民間用外幣', '禁止用外幣交易'],
    of: () => ({
      title: '大家開始用外幣標價', scene: 'trade', text: '物價漲太快，房租、車子和家電都改用強權的貨幣標價。市場上本國貨幣越來越少人收。',
      choices: [{ label: '默許', note: '物價小降，經濟與企業小升，但央行獨立性與控制力下降。' }, { label: '禁止', note: '自由下降、企業不滿，投機壓力上升。' }],
    }),
  },
  critic: {
    kicker: '總裁公開批評政府', sources: ['尊重央行', '反擊總裁'],
    of: () => ({
      title: '央行總裁在國會說了重話', scene: 'court', text: '央行總裁在國會報告時說：「政府要央行印鈔、降息，是在拿全民的存款填洞。」這段話被所有電視台重播。',
      choices: [{ label: '尊重央行，停止施壓', note: '信任與制衡小升，獨立性提高，施壓降息立刻結束。' }, { label: '反擊總裁', note: '制衡下降、企業小降，獨立性下降。' }],
    }),
  },
  dividend: {
    kicker: '央行盈餘', sources: ['要央行多繳盈餘', '盈餘留在央行'],
    of: () => ({
      title: '央行今年賺了一大筆', scene: 'trade', text: '外匯存底的投資收益很好。財政部長想請央行多繳一些盈餘給國庫，補今年的預算。',
      choices: [{ label: '多繳一些', note: '國庫上升，外匯存底與獨立性下降。' }, { label: '留在央行', note: '權力制衡小升。' }],
    }),
  },
  officecall: {
    kicker: '秘書室打電話給總裁', sources: ['讓秘書室施壓總裁', '叫秘書室收手'],
    of: () => ({
      title: '秘書室想叫央行降息', scene: 'institution', text: '秘書長私下打電話給央行總裁，暗示選前降息「大家都好過」。總裁把通話內容記了下來。',
      choices: [{ label: '讓秘書室繼續施壓', note: '央行獨立性大降，接下來兩個月降息；秘書室的揣摩度上升，信用評等降一級，制衡小降。' }, { label: '叫秘書室收手', note: '制衡小升，秘書室的揣摩度下降。' }],
    }),
  },
  warbonds: {
    kicker: '戰費從哪裡來', sources: ['發行戰爭公債', '叫央行印鈔'],
    of: () => ({
      title: '前線每個月都在燒錢', scene: 'defense', text: '國防部說彈藥和油料的錢只夠撐兩個月。財政部長問：要發戰爭公債，還是請央行直接印？',
      choices: [{ label: '發行戰爭公債', note: '國庫上升，中產小降。' }, { label: '叫央行印鈔', note: '國庫上升更多，但物價會在之後幾個月上漲。' }],
    }),
  },
  freeze: {
    kicker: '外匯存底被凍結', sources: ['談判解凍', '凍結對方的資產', '吞下損失'],
    of: (_s, e) => ({
      title: `${power(e.place)}凍結了我們的外匯存底`, scene: 'trade', text: `我國放在${power(e.place)}的外匯存底被凍結了。它說，制裁結束以前，這筆錢一毛都不能動。`,
      choices: [{ label: '談判解凍', note: `花政治資本，信任小降，只損失一小部分存底，和${power(e.place)}的關係小升。` }, { label: '凍結對方在我國的資產', note: `國庫小升、軍公教小升，但存底損失較多，和${power(e.place)}的關係下降。` }, { label: '吞下損失', note: '存底大降、投機壓力上升，經濟小降。' }],
    }),
  },
  prices: {
    kicker: '在野黨打物價', sources: ['把責任推給央行', '凍漲民生物資', '發物價補貼'],
    of: () => ({
      title: '在野黨在菜市場開記者會', scene: 'protest', text: '最大在野黨主席提著菜籃，一樣一樣念出今年漲了多少：「這個政府讓你的薪水變薄了。」',
      choices: [{ label: '說是央行的責任', note: '制衡小降，央行獨立性下降。' }, { label: '凍漲民生物資', note: '物價小降，勞工小升，但企業不滿、經濟小降；搶回一點經濟議題。' }, { label: '發物價補貼', note: '國庫下降，勞工與中產小升；搶回一點經濟議題。' }],
    }),
  },
};
const BANK_NEWS: Record<string, NewsDef> = {
  imf: { title: '紓困條件：央行要獨立', good: true, scene: 'institution', text: () => '國際貨幣基金的紓困方案要求央行獨立，兩年內不能印鈔、不能施壓降息。' },
  devalued: { title: '放棄釘住匯率', good: false, scene: 'trade', text: () => '政府宣布放棄釘住匯率，貨幣一夜之間貶了一大截，進口的東西都變貴了。' },
  collapse: { title: '匯率崩潰', good: false, scene: 'protest', text: () => '外匯存底用光，央行守不住匯率，貨幣崩跌。存款縮水、進口斷貨，企業一家一家倒。' },
  exit: { title: '退出貨幣同盟', good: false, scene: 'trade', text: () => '我國退出貨幣同盟，重新發行自己的貨幣。換匯的隊伍排了好幾條街。' },
  'regime-peg': { title: '釘住匯率', good: true, scene: 'trade', text: (n) => `央行宣布把匯率釘住${power(n)}的貨幣，物價會往它靠。` },
  'regime-board': { title: '改成貨幣局', good: true, scene: 'trade', text: (n) => `每一塊本國貨幣，都要有等值的${power(n)}貨幣撐著。從今天起不能再印鈔。` },
  'regime-union': { title: '加入貨幣同盟', good: true, scene: 'trade', text: (n) => `我國改用${power(n)}的貨幣。物價會穩下來，但從此沒有自己的利率。` },
  vacant: { title: '央行總裁從缺', good: false, scene: 'institution', text: () => '央行總裁任期屆滿，新總裁還沒上任，由副總裁代理。' },
};

export const PLANT_NAMES: Record<PlantType, string> = { coal: '燃煤', gas: '燃氣', nuclear: '核能', hydro: '水力', renew: '再生能源' };
export const ENERGY_FLAG_NAMES: Record<EnergyFlag, string> = {
  feedin: '再生能源發展條例', carbonTax: '碳費徵收', efficiency: '能源效率標準', safety: '核子安全管制條例', grid: '強韌電網計畫', market: '電業法修正',
  stockpile: '燃料安全存量條例', phaseout: '非核家園推動法', scrubber: '燃煤電廠空污改善', climate: '氣候變遷因應法', transition: '國家能源轉型方案',
};
export const SUBSIDY_NAMES = ['反映成本', '部分補貼', '大幅補貼'];
export const ENERGY_ACTION_TEXT: Record<EnergyAction, { name: string; note: string }> = {
  build: { name: '興建電廠', note: '造價在興建期間每月從國庫扣，工期越長越晚派上用場。可能遇到選址抗爭。' },
  retire: { name: '提前除役', note: `資本 −${ENERGY_ACTIONS.retire.capital}，關掉這種電廠的四分之一，備用電力跟著變少。` },
  subsidy: { name: '電價補貼', note: '每月調一次。補貼越多國庫花越多、大家越不省電；調低就是漲電價，可能引來抗爭。' },
  save: { name: '節電宣導', note: `資本 −${ENERGY_ACTIONS.save.capital}，半年內用電少 ${ENERGY_ACTIONS.save.cut * 100}%，一年一次。` },
  import: { name: '緊急購電', note: `資本 −${ENERGY_ACTIONS.import.capital}，向鄰國買電、進口燃料，三個月多 ${ENERGY_ACTIONS.import.size} 點備用電力，很貴。` },
};
const plant = (id: string | undefined) => PLANT_NAMES[(id ?? 'gas') as PlantType] ?? '電廠';
const site = (s: GameState, e: DlcEvent) => districtName(s, e.place) || '這個地方';
const heldPlant = (s: GameState, e: DlcEvent) => plant(s.ext?.energy?.builds.find((b) => b.held && b.place === e.place)?.type);
const ENERGY_EVENTS: Record<string, EventDef> = {
  siting: {
    kicker: '選址抗爭', sources: ['補償居民後動工', '派警察排除抗爭', '換一個地方蓋', '取消這座電廠'],
    of: (s, e) => ({
      title: `${site(s, e)}的居民圍住${heldPlant(s, e)}電廠工地`, scene: 'protest', text: `${heldPlant(s, e)}電廠要蓋在${site(s, e)}，居民拉起白布條堵住工地門口：「要蓋去蓋在別人家旁邊。」工程停了下來。`,
      choices: [{ label: '補償居民，再動工', note: '國庫下降，農漁民小升，工程恢復。' }, { label: '派警察排除', note: '穩定與自由下降，農漁民與青年不滿，工程恢復。' }, { label: '換一個地方蓋', note: '信任小降，完工延後半年。' }, { label: '取消這座電廠', note: '信任小降、企業不滿，已經花的錢拿不回來。' }],
    }),
  },
  refuse: {
    kicker: '地方拒絕電廠', sources: ['尊重地方，取消電廠', '中央強行興建', '分給地方電費收入'],
    of: (s, e) => ({
      title: `${site(s, e)}的地方政府不准蓋${heldPlant(s, e)}電廠`, scene: 'vote', text: `${site(s, e)}的地方議會通過決議，拒絕發給建照：「中央要電，卻要我們承擔風險。」地方政黨說這是自治的底線。`,
      choices: [{ label: '尊重地方，取消電廠', note: '信任小降，這個地方的怨氣下降。' }, { label: '中央強行興建', note: '花政治資本，自由與制衡下降；這個地方的怨氣與認同上升。' }, { label: '分一部分電費收入給地方', note: '國庫下降，這個地方的要求下降，完工延後三個月。' }],
    }),
  },
  meltdown: {
    kicker: '核電事故', sources: ['全面停用核電', '成立獨立調查', '照常運轉'],
    of: () => ({
      title: '核電廠冷卻系統故障', scene: 'quake', text: '核電廠的冷卻系統在深夜故障，周圍二十公里的居民連夜撤離。電視上一直重播廠房冒煙的畫面。',
      choices: [{ label: '全面停用核電', note: '核電關掉一半、興建中的全部停工，從此不能再蓋。青年支持、企業不滿。' }, { label: '成立獨立調查', note: '制衡與信任小升，興建中的核電廠延後一年。' }, { label: '照常運轉', note: '信任下降、青年不滿，企業小升。' }],
    }),
  },
  blockade: {
    kicker: '燃料進不來', sources: ['全國配給用電', '派軍艦護航油輪', '燃煤電廠全開'],
    of: () => ({
      title: '油輪和運煤船被擋在外海', scene: 'defense', text: '敵軍封鎖了航道，天然氣和燃煤的船進不來。電力公司說，儲槽裡的燃料只夠撐幾個星期。',
      choices: [{ label: '全國配給用電', note: '一年內用電少一些，經濟與中產小降。' }, { label: '派軍艦護航', note: '國庫下降，一年內燃料能進來一半。' }, { label: '燃煤電廠全開', note: '一年內燃煤照常發電，但空氣變差，青年與農漁民不滿。' }],
    }),
  },
  gascut: {
    kicker: '強權斷氣', sources: ['讓步恢復供氣', '改向其他強權買氣', '配給天然氣'],
    of: (_s, e) => ({
      title: `${power(e.place)}切斷了天然氣`, scene: 'trade', text: `${power(e.place)}說管線要「檢修」，供應的天然氣少了一半。誰都知道，這是因為兩國的關係越來越差。`,
      choices: [{ label: '讓步，恢復供氣', note: `花政治資本，信任與制衡小降，和${power(e.place)}的關係上升。` }, { label: '改向其他強權買', note: '國庫下降、燃料變貴，三個月後恢復。' }, { label: '配給天然氣', note: '經濟下降，企業與中產不滿；半年內用電少一些。' }],
    }),
  },
  fueltax: {
    kicker: '燃料稅抗爭', sources: ['撤回漲價', '堅持漲價', '發放能源補助'],
    of: () => ({
      title: '穿著反光背心的人塞滿了圓環', scene: 'protest', text: '電價和油價一起漲，鄉下開車上班的人最受不了。抗議的人穿著反光背心，週末都上街，有的地方開始燒車。',
      choices: [{ label: '撤回漲價', note: '電價補貼回升一級，信任下降，勞工與農漁民小升。' }, { label: '堅持漲價', note: '穩定下降，勞工與農漁民不滿。' }, { label: '發放能源補助', note: '國庫下降，勞工與農漁民小升。' }],
    }),
  },
  heat: {
    kicker: '熱浪', sources: ['分區輪流限電', '高價緊急購電', '賭它撐得過去'],
    of: () => ({
      title: '連續十天超過三十八度', scene: 'energy', text: '熱浪不肯走，每個人都把冷氣開到最強。電力公司說今天下午的備用電力可能不夠，要政府決定怎麼辦。',
      choices: [{ label: '分區輪流限電', note: '經濟下降，企業與中產不滿，但不會全國停電。' }, { label: '高價緊急購電', note: '國庫下降，兩個月多一些備用電力。' }, { label: '賭它撐得過去', note: '備用電力太少時，有一半機會全國大停電。' }],
    }),
  },
  fuelshock: {
    kicker: '燃料價格暴漲', sources: ['國庫吸收漲價', '反映在電價上', '釋出戰備存量'],
    of: () => ({
      title: '天然氣與燃煤一個月漲了六成', scene: 'trade', text: '產氣國減產，國際燃料價格一路往上衝。電力公司每發一度電都在賠錢，問政府誰來付。',
      choices: [{ label: '國庫吸收', note: '國庫下降，勞工與中產小升。' }, { label: '反映在電價上', note: '物價上漲，勞工與中產不滿，企業小升；可能引來抗爭。' }, { label: '釋出戰備存量', note: '國庫小降，燃料價格回落一些。' }],
    }),
  },
  referendum: {
    kicker: '核能公投', sources: ['舉辦核能公投', '拒絕舉辦公投'],
    of: () => ({
      title: '核能公投的連署過了門檻', scene: 'vote', text: '民間團體收集了幾十萬份連署，要大家投票決定：還要不要蓋核電廠。',
      choices: [{ label: '舉辦公投', note: '制衡小升。通過就能繼續蓋核電，沒通過的話興建中的核電廠全部停工。缺過電、燃料貴時比較多人支持；剛出過事故就很少。' }, { label: '拒絕舉辦', note: '制衡下降，青年不滿。' }],
    }),
  },
  summit: {
    kicker: '氣候峰會', sources: ['承諾大幅減碳', '承諾小幅減碳', '不做承諾'],
    of: () => ({
      title: '各國領袖在氣候峰會上簽減碳承諾', scene: 'environment', text: '三個強權都簽了減碳承諾，主辦國等著看你上台。承諾了就要做到，到期沒達成，國內外都會記得。',
      choices: [{ label: '五年內減三成', note: '青年支持、企業不滿，和強權的關係小升。到期達成信任上升，沒達成下降。' }, { label: '四年內減一成五', note: '青年小升。到期再看。' }, { label: '不做承諾', note: '青年不滿、企業小升，和強權的關係小降。' }],
    }),
  },
  smog: {
    kicker: '空污警報', sources: ['燃煤電廠降載', '發口罩、停戶外課', '補助電廠裝濾網'],
    of: () => ({
      title: '天空變成灰黃色', scene: 'environment', text: '空氣品質連續一週紫爆，學校停了戶外課，醫院的呼吸道門診排到走廊。大家都知道燃煤電廠是元凶之一。',
      choices: [{ label: '燃煤電廠降載', note: '經濟小降，青年與農漁民小升，兩個月少 4 點備用電力。' }, { label: '發口罩、停戶外課', note: '穩定小降，青年與農漁民不滿。' }, { label: '補助電廠裝濾網', note: '國庫下降，三年內不會再有空污警報。' }],
    }),
  },
  issue: {
    kicker: '核電變成選戰議題', sources: ['公開辯論核電', '不碰這個議題', '交給公投決定'],
    of: (s) => ({
      title: '在野黨把核電變成選戰主軸', scene: 'vote', text: `最大在野黨主席站在核電廠前開記者會：「${s.ext?.energy?.vote === 'no' || (s.ext?.energy?.accident ?? -99) > -99 ? '要安全，不要核電。' : '缺電的時候，誰來負責？'}」這個議題一下子成了選戰主軸。`,
      choices: [{ label: '公開辯論', note: '花政治資本，信任小升，搶回一些環境議題。' }, { label: '不碰這個議題', note: '青年小降，在野黨拿走環境議題，炒熱它。' }, { label: '交給公投決定', note: '制衡小升，馬上舉辦核能公投。' }],
    }),
  },
};
const ENERGY_NEWS: Record<string, NewsDef> = {
  online: { title: '新電廠併網', good: true, scene: 'energy', text: (n) => `一座${plant(n)}電廠完工併網，備用電力增加了。` },
  utility: { title: '電力公司追加機組', good: true, scene: 'energy', text: (n) => `預計備用電力不夠，國營電力公司自己追加了一座${plant(n)}電廠，造價由國庫支出。` },
  blackout: { title: '供電不足，大停電', good: false, scene: 'energy', text: () => '用電超過發電，電網跳脫，半個國家一片漆黑。電梯困人、紅綠燈全滅，工廠的生產線停了。' },
  chronic: { title: '長期缺電', good: false, scene: 'energy', text: () => '備用電力已經連續三個月不夠，限電成了日常。企業開始把工廠搬到國外，經濟與信任每月流失。' },
  recovered: { title: '供電恢復正常', good: true, scene: 'energy', text: () => '新電廠上線，備用電力終於回到正數，限電結束了。' },
  'pledge-met': { title: '減碳承諾達成', good: true, scene: 'environment', text: () => '碳排放如期降到承諾的目標以下，國際上的評價很好。' },
  'pledge-missed': { title: '減碳承諾跳票', good: false, scene: 'environment', text: () => '期限到了，碳排放還是沒有降到承諾的目標。年輕人說政府只會開空頭支票。' },
  'vote-yes': { title: '核能公投通過', good: true, scene: 'vote', text: () => '多數人投下同意票，核電可以繼續蓋，新核電廠的阻力也小了。' },
  'vote-no': { title: '核能公投沒有通過', good: false, scene: 'vote', text: () => '多數人反對核電，興建中的核電廠全部停工，之後也不能再蓋。' },
  meltdown: { title: '核電事故', good: false, scene: 'quake', text: () => '一座核電廠發生事故，機組永久停機，附近居民撤離。' },
  cancelled: { title: '核電廠停建', good: false, scene: 'energy', text: (n) => `興建中的${plant(n)}電廠宣布停建，已經蓋好的部分只能封存。` },
};

export const QUOTA_NAMES: Record<QuotaType, string> = { work: '工作簽證', skilled: '技術移民', guest: '移工', refugee: '難民' };
export const QUOTA_LEVELS = ['關閉', '少量', '中等', '大量'];
export const BONUS_NAMES = ['沒有', '每胎一筆', '每月津貼', '大幅加碼'];
export const CENSUS_FLAG_NAMES: Record<CensusFlag, string> = {
  childcare: '公共托育法', parental: '育嬰留職停薪延長', housing: '青年社會住宅條例', points: '計點制技術移民法', integrate: '新住民融合法', guestlaw: '移工權益保障法',
  asylum: '難民法', border: '邊境管制強化條例', silver: '中高齡就業促進法', fundreform: '年金基金投資改革', unified: '年金一元化', autoadjust: '年金自動調整機制', citizenship: '歸化條件放寬',
};
export const CENSUS_ACTION_TEXT: Record<CensusAction, { name: string; note: string }> = {
  retire: { name: '延後退休一歲', note: `資本 −${CENSUS_ACTIONS.retire.capital}，繳費的人變多、領年金的人變少，勞動力也多一點。一年一次，最多到 ${CENSUS_ACTIONS.retire.max} 歲；可能引來罷工。` },
  rate: { name: '年金費率', note: `每次調 ${CENSUS_ACTIONS.rate.step} 個百分點，不花政治資本。調高企業與勞工不滿，調低基金更快用完。` },
  benefit: { name: '年金給付', note: `資本 −${CENSUS_ACTIONS.benefit.capital}，每次調 ${CENSUS_ACTIONS.benefit.step} 個百分點。調降長者與軍公教不滿，可能引來抗議。` },
  quota: { name: '移民配額', note: `資本 −${CENSUS_ACTIONS.quota.capital}，每月調一種一級。移民補上勞動力，也讓排外情緒升高；移工做幾年就回國，難民一開始大多不能工作。` },
  bonus: { name: '生育補助', note: `資本 −${CENSUS_ACTIONS.bonus.capital}，每級每月國庫 −${CENSUS_ACTIONS.bonus.monthly}。生育率要好幾年才慢慢回升一點。` },
};
const CENSUS_EVENTS: Record<string, EventDef> = {
  bankrupt: {
    kicker: '年金破產', sources: ['國庫補足年金', '砍年金給付', '大幅調高費率'],
    of: () => ({
      title: '年金基金見底了', scene: 'welfare', text: '年金基金的帳戶歸零，下個月的退休金發不出來。長者在銀行門口排隊，電話打爆了年金局。',
      choices: [{ label: '國庫補足', note: '國庫馬上下降，之後每個月的缺口也由國庫墊，墊的比缺的多。' }, { label: '砍年金給付', note: '給付少十五個百分點，穩定下降，長者、軍公教與農漁民不滿。' }, { label: '大幅調高費率', note: '費率多三個百分點，經濟小降，企業、勞工與中產不滿。' }],
    }),
  },
  strike: {
    kicker: '延後退休的罷工', sources: ['堅持延後退休', '撤回延後退休', '分階段實施'],
    of: () => ({
      title: '工會宣布無限期罷工', scene: 'protest', text: '退休年齡延後一歲的消息一出，鐵路、港口和垃圾車一起停擺。街上堆滿垃圾，工會說：「做到死才能退休嗎？」',
      choices: [{ label: '堅持到底', note: '穩定下降，勞工與軍公教不滿。延後退休照常實施。' }, { label: '撤回', note: '退休年齡改回來，信任下降，勞工小升。' }, { label: '分階段實施', note: '花政治資本，信任小降，勞工小降。延後退休照常實施。' }],
    }),
  },
  protest: {
    kicker: '年金改革抗議', sources: ['堅持調降給付', '設最低給付保障', '延長過渡期'],
    of: () => ({
      title: '退休的老師和公務員包圍了國會', scene: 'protest', text: '年金給付調降的法案三讀前一天，上萬名退休軍公教把國會團團圍住。有人說：「當年說好的，現在全都不算了。」',
      choices: [{ label: '堅持調降', note: '穩定下降，軍公教與長者不滿。' }, { label: '設最低給付保障', note: '給付回升五個百分點，國庫小降，軍公教與長者小升。' }, { label: '延長過渡期', note: '花政治資本，軍公教小升。' }],
    }),
  },
  report: {
    kicker: '高齡社會報告', sources: ['成立年金改革委員會', '公開完整精算報告', '淡化處理'],
    of: (s) => ({
      title: '精算報告：撐起年金的人越來越少', scene: 'institution', text: `主計單位的精算報告指出，長者已經占總人口的${Math.round(s.ext?.census?.cohorts.old ?? 20)}%，每一個長者，背後只有${(s.ext?.census ? s.ext.census.cohorts.working / Math.max(1, s.ext.census.cohorts.old) : 4).toFixed(1)}個工作年齡的人。孩子越生越少，這個數字只會越來越小。`,
      choices: [{ label: '成立年金改革委員會', note: '制衡小升。四年內延後退休少花政治資本，罷工的機會也比較小。' }, { label: '公開完整報告', note: '信任小降、制衡上升。四年內調降給付比較不會引來抗議。' }, { label: '淡化處理', note: '軍公教與長者小升。四年內延後退休比較容易引來罷工。' }],
    }),
  },
  riot: {
    kicker: '反移民暴動', sources: ['強力鎮壓', '暫停所有移民配額', '社區對話'],
    of: () => ({
      title: '移民開的小吃店被砸了', scene: 'protest', text: '一則移工打人的謠言在網路上傳開，晚上就有幾百人衝進移民聚集的街區，砸店、放火。警察到的時候，整條街都是碎玻璃。',
      choices: [{ label: '強力鎮壓', note: '穩定小降、自由下降，排外情緒小降。' }, { label: '暫停所有配額', note: '每種配額降一級，排外情緒大降；企業與新移民不滿，農漁民小升。' }, { label: '社區對話', note: '花政治資本，信任小升，融入程度上升、排外情緒下降。' }],
    }),
  },
  party: {
    kicker: '反移民政黨成立', sources: ['收緊移民，搶回議題', '正面辯論', '不理會'],
    of: () => ({
      title: `「${NATIVIST_PARTY}」成立`, scene: 'vote', text: `幾位在野黨議員退黨，另組「${NATIVIST_PARTY}」，口號是「工作先給自己人」。民調顯示，新黨在鄉下和工業區特別受歡迎。`,
      choices: [{ label: '收緊移民', note: '每種配額降一級，排外情緒下降；企業與新移民不滿，農漁民小升。' }, { label: '正面辯論', note: '花政治資本，信任小升，排外情緒小降。' }, { label: '不理會', note: '農漁民小降。' }],
    }),
  },
  boat: {
    kicker: '難民船', sources: ['收容難民', '送往第三國', '拒絕靠岸'],
    of: () => ({
      title: '一艘擠滿難民的漁船漂到外海', scene: 'tents', text: '海巡在外海發現一艘破舊的漁船，上面擠了三百多個人，已經好幾天沒有水。船長說，他們從戰火裡逃出來。',
      choices: [{ label: '收容', note: '國庫下降，青年小升、農漁民小降；排外情緒上升，國際聲望與強權關係小升。' }, { label: '送往第三國', note: '國庫與自由小降。' }, { label: '拒絕靠岸', note: '自由與信任下降，農漁民小升；排外情緒小降，國際聲望下降。' }],
    }),
  },
  shortage: {
    kicker: '企業缺工', sources: ['放寬移工', '鼓勵中高齡就業', '補助自動化'],
    of: () => ({
      title: '工業總會：再不開放，工廠就要外移', scene: 'labor', text: '工廠招不到人，生產線一半是空的，看護也請不到。工業總會理事長在記者會上說，訂單接得到，卻沒有人做。',
      choices: [{ label: '放寬移工', note: '移工配額多一級，企業支持、勞工不滿。' }, { label: '鼓勵中高齡就業', note: '勞動力暫時多一些，勞工小降。' }, { label: '補助自動化', note: '國庫下降、經濟小升，勞動力暫時多一些。' }],
    }),
  },
  integration: {
    kicker: '移工問題', sources: ['立法保障移工', '加強查緝逃逸移工', '不處理'],
    of: () => ({
      title: '十二個移工擠在貨櫃屋裡', scene: 'labor', text: '記者拍到移工住在工地旁的貨櫃屋，沒有窗、沒有冷氣，薪水還被仲介扣走一半。有人受不了，逃離雇主，成了失聯移工。',
      choices: [{ label: '立法保障', note: '融入程度上升；企業小降，新移民支持。' }, { label: '加強查緝', note: '自由小降，排外情緒小降，融入程度下降；新移民不滿。' }, { label: '不處理', note: '融入程度下降、排外情緒上升。' }],
    }),
  },
  bonus: {
    kicker: '生育補助的成果', sources: ['擴大生育補助', '維持現狀', '再加碼', '取消生育補助'],
    of: (_s, e) => (e.place === 'up'
      ? {
        title: '出生數兩年來第一次回升', scene: 'welfare', text: '戶政統計顯示，新生兒比前兩年多了一些。發放生育補助的官員說，年輕夫妻終於敢生第二胎。',
        choices: [{ label: '擴大補助', note: '生育補助多一級，國庫小降，青年小升。' }, { label: '維持現狀', note: '信任小升。' }],
      }
      : {
        title: '發了兩年錢，孩子還是沒變多', scene: 'welfare', text: '生育補助發了兩年，出生數幾乎沒有變。學者說，年輕人不生，是因為房價、工時和托育，不是一筆錢的問題。',
        choices: [{ label: '再加碼', note: '生育補助多一級，國庫小降。' }, { label: '取消補助', note: '補助歸零，信任小降、青年小降。' }],
      }),
  },
  capital: {
    kicker: '移民集中首都', sources: ['發放地區簽證', '興建社會住宅', '不處理'],
    of: (s, e) => ({
      title: `${districtName(s, e.place) || '首都'}的房租一年漲了兩成`, scene: 'housing', text: `新來的移民幾乎都住進了${districtName(s, e.place) || '首都'}，老公寓一間分成好幾間出租。本地的年輕人說，他們已經住不起自己長大的城市。`,
      choices: [{ label: '發放地區簽證', note: '新移民要先到其他地方工作，首都的怨氣下降，其他有地方認同的地方要求下降；農漁民小升。' }, { label: '興建社會住宅', note: '國庫下降，首都的怨氣下降，中產小升。' }, { label: '不處理', note: '首都的怨氣上升，中產小降。' }],
    }),
  },
  conscripts: {
    kicker: '兵源不足', sources: ['延長役期', '開放新住民從軍', '提高募兵待遇'],
    of: () => ({
      title: '國防部：再過十年，兵就不夠了', scene: 'army', text: '出生數一年比一年少，國防部估計，十年後的適齡役男只剩現在的七成，好幾個營已經湊不滿人。',
      choices: [{ label: '延長役期', note: '青年不滿，軍隊整備上升。' }, { label: '開放新住民從軍', note: '整備小升，融入程度小升，排外情緒小升；新移民支持。' }, { label: '提高募兵待遇', note: '國庫下降，整備小升。' }],
    }),
  },
};
const CENSUS_NEWS: Record<string, NewsDef> = {
  broke: { title: '年金基金用完了', good: false, scene: 'welfare', text: () => '年金基金帳戶見底，每個月的缺口改由國庫墊付。只要繳的比發的少，國庫就會一直失血。' },
  restored: { title: '年金收支恢復平衡', good: true, scene: 'welfare', text: () => '繳進年金的錢終於比發出去的多，基金開始重新累積。' },
  seats: { title: '反移民政黨的席次', good: false, scene: 'vote', text: (n) => `選後，「${NATIVIST_PARTY}」在國會有 ${n} 席。` },
  shrink: { title: '人口開始減少', good: false, scene: 'welfare', text: () => '戶政統計顯示，今年死亡的人比出生與移入的人多，總人口第一次減少。' },
  superaged: { title: '進入超高齡社會', good: false, scene: 'welfare', text: () => '長者已經超過總人口的五分之一。醫院、長照與年金的壓力，接下來每年都會更重。' },
  auto: { title: '年金自動調整', good: false, scene: 'institution', text: () => '依照今年的精算結果，年金給付自動調降一點，費率自動調高一點。' },
};

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
/** 1 到 99 寫成中文數字：十、十一、二十一。 */
export const chineseNumber = (n: number) => (n < 10 ? DIGITS[n] : `${n >= 20 ? DIGITS[Math.floor(n / 10)] : ''}十${DIGITS[n % 10]}`);
/** 大法官的席位名稱，例如「第三席大法官」。 */
export const seatName = (seat: number | string | undefined) => `第${chineseNumber(Number(seat) || 1)}席大法官`;
export const LEAN_WORDS: Record<string, string> = { '-2': '很不友善', '-1': '不友善', '0': '中立', '1': '友善', '2': '很忠誠' };
export const COURT_FLAG_NAMES: Record<CourtFlag, string> = {
  threshold: '提高違憲門檻修正案', term12: '大法官十二年任期', queue: '憲法法庭審理順序法', override: '國會凌駕條款', selection: '司法人事由國會多數任命', reasonable: '限縮合理性審查',
  transparency: '司法透明法', ethics: '法官倫理法', access: '人民聲請釋憲', budget: '司法預算保障條例', entrench: '憲法法院地位入憲', charter: '人權法典入憲', abolish: '廢除違憲審查',
};
export const COURT_ACTION_TEXT: Record<CourtAction, { name: string; note: string }> = {
  nominate: { name: '提名大法官', note: `出缺時才能提。忠誠的人選資本 −${COURT_ACTIONS.nominate.loyal}、法院公信力下降，國會不一定放行；受敬重的人選資本 −${COURT_ACTIONS.nominate.respected}，大多能過，但不一定站在你這邊。` },
  pack: { name: '擴編法院', note: `資本 −${COURT_ACTIONS.pack.capital}，多開幾席全部補上忠誠的人。制衡大降、公信力大降，可能引來抗議與黨內反彈；要國會過半，自己人也可能跑票。` },
  retire: { name: '調低退休年齡', note: `資本 −${COURT_ACTIONS.retire.capital}，大法官的退休年齡提早 ${COURT_ACTIONS.retire.step} 歲，超齡的人馬上退休，空出來的席位由你提名。制衡與公信力下降。` },
  override: { name: '國會推翻判決', note: `資本 −${COURT_ACTIONS.override.capital}，國會再表決一次，讓被宣告違憲的法律繼續有效。執政陣營的席次要夠，公信力與制衡下降。` },
  accept: { name: '接受判決', note: '法律失效，信任與制衡小升，法院公信力上升。' },
  attack: { name: '公開抨擊法院', note: '公信力下降，之後的判決比較不敢對著你來，抗命的代價也變小；有判決等你回應時，等於拒絕執行。' },
};
const lawName = (id: string | undefined) => `「${POLICY_BY_ID.get(id ?? '')?.title ?? '這條法律'}」`;
const refundOf = (s: GameState) => s.ext?.court?.ruling?.refund ?? 0;
const rulingVotes = (s: GameState) => { const r = s.ext?.court?.ruling; return r ? `${r.votes} 比 ${r.of - r.votes}` : '多數'; };
const overrideNote = (s: GameState) => (s.ext?.court ? `執政陣營要有 ${overrideLine(s)} 席，現在${canOverride(s) ? '夠' : '不夠'}；不夠的話法律照樣失效，信任下降。` : '');
const defyNote = (s: GameState) => {
  const o = s.ext?.court ? defyOutcome(s) : null;
  return `法律照常執行。法院公信力越高，代價越大：這次制衡 −${o ? Math.round(-(o.effects?.checks ?? 0)) : 4}、信任 −${o ? Math.round(-(o.effects?.trust ?? 0) * 10) / 10 : 1}，青年與中產不滿，公信力大降。`;
};
const COURT_EVENTS: Record<string, EventDef> = {
  ruling: {
    kicker: '違憲判決', sources: ['接受違憲判決', '修法補救', '國會推翻判決', '拒絕執行判決'],
    of: (s, e) => ({
      title: `大法官宣告${lawName(e.place)}違憲`, scene: 'court', text: `憲法法庭以 ${rulingVotes(s)} 作出判決：${lawName(e.place)}${refundOf(s) ? `侵害人民的財產權與信賴保護，限期兩個月內失效，已經收的錢要退回一部分（國庫 −${refundOf(s)}）` : '侵害人民的權利，限期兩個月內失效'}。記者擠在法院門口，等你的回應。`,
      choices: [{ label: '接受判決', note: '法律失效，信任與制衡小升，法院公信力上升。' }, { label: '修法補救', note: '保留法律，對自由與制衡的傷害減半。' },
        { label: '交國會推翻', note: overrideNote(s) }, { label: '公開抨擊、拒絕執行', note: defyNote(s) }],
    }),
  },
  landmark: {
    kicker: '里程碑判決', sources: ['接受違憲判決', '國會推翻判決', '揚言擴編法院', '拒絕執行判決'],
    of: (s, e) => ({
      title: `你的旗艦改革${lawName(e.place)}被判違憲`, scene: 'court', text: `憲法法庭以 ${rulingVotes(s)} 宣告${lawName(e.place)}違憲。這是你競選時最大的承諾，也是你推得最辛苦的一條法律。支持者在網路上喊：「${chineseNumber(s.ext?.court?.bench.filter((j) => j.lean !== null).length ?? 9)}個沒人選的人，憑什麼？」${refundOf(s) ? `判決生效時，已經收的錢要退回一部分（國庫 −${refundOf(s)}）。` : ''}`,
      choices: [{ label: '接受判決', note: '改革失效，信任小升、制衡上升，法院公信力上升。' }, { label: '交國會推翻', note: overrideNote(s) },
        { label: '揚言擴編法院', note: '花政治資本，改革仍然失效；公信力下降，但中間那位大法官有一半的機會開始往你這邊靠。' }, { label: '公開抨擊、拒絕執行', note: defyNote(s) }],
    }),
  },
  retire: {
    kicker: '大法官退休', sources: ['提名忠誠的人選', '提名受敬重的人選', '先不提名'],
    of: (s, e) => ({
      title: `${seatName(e.place)}宣布退休`, scene: 'court', text: `${seatName(e.place)}在任期最後一天交出辭呈。法院出現空缺，在野黨已經放話：任何人選都要經過最嚴格的審查。`,
      choices: [{ label: '提名忠誠的人選', note: `花政治資本，制衡小降、法院公信力下降。${s.ext?.court && !campMajority(s) ? '執政陣營沒有過半，國會只肯放行一個沒那麼忠誠的人。' : ''}` },
        { label: '提名受敬重的人選', note: '花政治資本，制衡小升、公信力上升，但不一定站在你這邊。' }, { label: '先不提名', note: `之後可以在司法面板提名；${VACANT_MONTHS} 個月沒人提名，國會會協商出一個中間的人選。` }],
    }),
  },
  backlash: {
    kicker: '擴編的黨內反彈', sources: ['黨紀處分', '放手讓反對的人走', '私下交換'],
    of: () => ({
      title: '自己人也不挺擴編法院', scene: 'vote', text: '法院擴編案一出，執政黨的資深議員公開說：「今天我們這樣做，明天換對方執政也可以這樣做。」幾位議員揚言退黨。',
      choices: [{ label: '黨紀處分', note: '花政治資本，穩定小降，少數議員退黨，黨內改革派更不滿。' }, { label: '放手讓他們走', note: '比較多議員退黨，信任小升，法院公信力回升一些。' }, { label: '私下交換', note: '國庫下降，只有一兩位議員退黨。' }],
    }),
  },
  voided: {
    kicker: '選舉無效判決', sources: ['接受判決，重新選舉', '提起上訴', '宣布緊急狀態'],
    of: () => ({
      title: '法院判決你的選舉無效', scene: 'court', text: '大法官認定，執政黨在幾個選區用公家資源輔選，那幾區的當選無效。在野黨要求你下台，你的幕僚說：「還有一條路，宣布緊急狀態，什麼都先停下來。」',
      choices: [{ label: '接受判決，重新選舉', note: '那幾區的席次轉給最大在野黨；信任與制衡上升，法院公信力上升。' }, { label: '提起上訴', note: '花政治資本，制衡小降、公信力小降；一半的機會還是要讓出一些席次。' },
        { label: '宣布緊急狀態', note: '保住席次，穩定小升；自由與制衡大降，青年與中產憤怒，法院公信力崩落。' }],
    }),
  },
  crisis: {
    kicker: '憲政危機', sources: ['讓步，恢復法院', '召開制憲會議', '以命令統治'],
    of: () => ({
      title: '兩個法院，兩套憲法', scene: 'protest', text: '大法官宣布政府的命令一律無效，政府宣布不再承認大法官。公務員不知道該聽誰的，法院門口和總統府門口各站著一群人。',
      choices: [{ label: '讓步，恢復法院', note: '花政治資本，穩定、制衡與信任下降，但法院公信力大幅回升，抗命的紀錄清掉。' }, { label: '召開制憲會議', note: '國庫下降，穩定與信任下降；公信力回到中等，抗命的紀錄減半。' },
        { label: '以命令統治', note: '自由與制衡大降、信任大降，不友善的大法官全部被趕走。政體可能就此滑向威權。' }],
    }),
  },
  reservists: {
    kicker: '後備軍人拒絕服役', sources: ['暫停司法改革', '懲處拒絕服役的人', '和軍方代表談'],
    of: () => ({
      title: '上千名後備軍人說：不再回營', scene: 'army', text: '法院改革引發連續幾個週末的大遊行。上千名後備軍人與飛行員聯名宣布，只要政府繼續打擊法院，他們就不再回營受訓。',
      choices: [{ label: '暫停改革', note: '整備小降，制衡與穩定小升，法院公信力上升，抗命的紀錄少一些。' }, { label: '懲處拒絕服役的人', note: '自由與穩定下降，整備與軍方忠誠下降，青年不滿。' }, { label: '和軍方代表談', note: '花政治資本，穩定小降，整備下降。' }],
    }),
  },
  aidfreeze: {
    kicker: '盟友凍結援助', sources: ['恢復司法獨立', '自己吞下', '轉向其他強權'],
    of: (s) => ({
      title: `${POWER_NAMES[guardian(s)]}凍結了給你的援助`, scene: 'trade', text: `${POWER_NAMES[guardian(s)]}宣布，在法院恢復獨立以前，原本承諾的貸款與援助一律凍結。大使私下說：「我們不是干涉內政，是不想替打擊法院的政府出錢。」`,
      choices: [{ label: '恢復司法獨立', note: '花政治資本，制衡小升，法院公信力上升。' }, { label: '自己吞下', note: `國庫下降，國際聲望下降，和${POWER_NAMES[guardian(s)]}的關係變差。` },
        { label: '轉向其他強權', note: `國庫與制衡小降，和${POWER_NAMES[guardian(s)]}的關係大幅變差，和它的對手變好。` }],
    }),
  },
  decrees: {
    kicker: '命令被判違憲', sources: ['照判決收回命令', '縮小範圍', '照發不誤'],
    of: () => ({
      title: '秘書室的命令被判違憲', scene: 'court', text: '大法官認定，秘書室繞過內閣與國會直接下的命令，沒有法律授權，全部無效。各部會的公文卡在半路，不知道該不該執行。',
      choices: [{ label: '照判決收回', note: '秘書室繞道程度大降，制衡上升，法院公信力上升。' }, { label: '縮小範圍', note: '花政治資本，繞道程度小降，公信力小升。' }, { label: '照發不誤', note: '制衡下降、信任小降，秘書室的醜聞曝險上升，法院公信力大降。' }],
    }),
  },
  warrant: {
    kicker: '監聽令狀被駁回', sources: ['停止監控', '找友善的法官重新聲請', '不理會駁回'],
    of: () => ({
      title: '法院駁回情報局的監聽令狀', scene: 'surveillance', text: '情報局聲請的國內監聽令狀被法院駁回，理由是「看不出急迫的危險」。局長打電話來問：要停手，還是換個法官再試一次？',
      choices: [{ label: '停止監控', note: '國內監控的效果馬上結束，制衡小升，法院公信力小升。' }, { label: '找友善的法官再聲請', note: '花政治資本，制衡小降，情報局曝光小升，公信力下降。' }, { label: '不理會駁回', note: '自由下降、制衡小降，情報局曝光上升，公信力下降。' }],
    }),
  },
  curriculum: {
    kicker: '文化工程被告上法院', sources: ['照判決停止', '修改以後再推', '照做不誤'],
    of: (_s, e) => ({
      title: `${e.place === 'truth' ? '真相調查委員會' : '新課綱'}被判違憲`, scene: 'classroom', text: `${e.place === 'truth' ? '被調查的家屬聲請釋憲，大法官認定真相調查委員會的調查權沒有正當程序。' : '家長團體聲請釋憲，大法官認定新課綱的審議過程跳過了法定程序。'}文化部長問你，接下來怎麼辦。`,
      choices: [{ label: '照判決停止', note: '這項文化工程停下來，制衡小升，法院公信力上升。' }, { label: '修改以後再推', note: '花政治資本，完成時間延後半年，公信力小升。' }, { label: '照做不誤', note: '制衡下降，文化反彈上升，法院公信力大降。' }],
    }),
  },
};
const votesText = (n: string) => { const [v, of] = n.split('|'); return `${v} 比 ${Number(of) - Number(v)}`; };
const COURT_NEWS: Record<string, NewsDef> = {
  vacant: { title: '大法官出缺', good: false, scene: 'court', text: (n) => `${n} 位大法官任期屆滿或到了退休年齡，法院出現空缺。可以在司法面板提名。` },
  filled: { title: '國會協商補上大法官', good: true, scene: 'court', text: (n) => `${seatName(n)}出缺太久，國會協商出一位兩邊都能接受的人選。` },
  paralyzed: { title: '法院人數不足，無法開庭', good: false, scene: 'court', text: () => '在任的大法官太少，達不到開庭的門檻。案子一件也判不下來。' },
  filed: { title: '法律被聲請釋憲', good: false, scene: 'court', text: (n) => `在野黨聲請憲法法庭審理${lawName(n)}，兩個月後宣判。` },
  struck: { title: '法律被宣告違憲', good: false, scene: 'court', text: (n) => `大法官以 ${votesText(n)} 宣告${lawName(n.split('|')[2])}違憲。` },
  upheld: { title: '法律通過釋憲', good: true, scene: 'court', text: (n) => `大法官以 ${votesText(n)} 認定${lawName(n.split('|')[2])}合憲，法院的公信力也高了一點。` },
  lapsed: { title: '判決期限到了', good: false, scene: 'court', text: (n) => `政府沒有在期限內回應，${lawName(n)}依判決失效。` },
};

// ---- 內戰與和平進程 ----

export const STAGE_NAMES = ['還在打', '停火', '談協議', '解除武裝', '重返社會'];
export const REBEL_FLAG_NAMES: Record<RebelFlag, string> = {
  terror: '反恐特別條例', martial: '戰區戒嚴令', land: '農村土地改革', militia: '民兵自衛隊', border: '邊境管制與武器禁運', amnesty: '特赦條例', reintegrate: '重返社會基金',
  party: '政治參與保障', develop: '戰區發展特別預算', joint: '軍警情報聯合指揮', monitors: '人權觀察員進駐', reparation: '戰爭受害者賠償', entrench: '和平協議入憲',
  total: '國土安全總動員', autonomy: '偏鄉自治區', villages: '新村計畫', truth: '真相與和解委員會',
};
export const REBEL_ACTION_TEXT: Record<RebelAction, { name: string; note: string }> = {
  clear: { name: '軍事清剿', note: `資本 −${REBEL_ACTIONS.clear.capital}、國庫 −${REBEL_ACTIONS.clear.treasury}。總戰力越高打得越重，叛軍兵力與控制最多的那一區都會退；但怨氣上升，還可能傷及平民。和談期間只能打分裂派系。` },
  hearts: { name: '民心之戰', note: `資本 −${REBEL_ACTIONS.hearts.capital}、國庫 −${REBEL_ACTIONS.hearts.treasury}。接下來 ${REBEL_ACTIONS.hearts.months} 個月，叛軍招募變少、怨氣下降、據點慢慢退。慢，但不會留下仇恨。` },
  talks: { name: '談判', note: `資本 −${REBEL_ACTIONS.talks.capital}。沒有和談時試著停火，叛軍不一定答應；停火滿 ${STAGE_MONTHS.ceasefire} 個月以後，開始談和平協議。` },
  mediate: { name: '外國調停', note: `資本 −${REBEL_ACTIONS.mediate.capital}。要國際聲望 ${REBEL_ACTIONS.mediate.prestige} 以上，或和某個強權關係很好。接下來一年，和談比較容易成功，停火也比較不會破局。` },
  amnesty: { name: '特赦與重返社會', note: `資本 −${REBEL_ACTIONS.amnesty.capital}、國庫 −${REBEL_ACTIONS.amnesty.treasury}。願意放下武器的人可以回家，叛軍兵力下降；受害者家屬與軍公教不滿。` },
};
const rebelName = (s: GameState) => s.ext?.rebels?.name ?? '叛軍';
const bigFront = (s: GameState) => { const f = [...(s.ext?.rebels?.fronts ?? [])].sort((a, b) => b.control - a.control)[0]; return f ? districtLabel(s, f.id) : '山區'; };
const sponsorName = (place: string | undefined) => (place === 'war' ? '交戰中的敵國' : POWER_NAMES[place as PowerId] ?? '外國');
const REBELS_EVENTS: Record<string, EventDef> = {
  offensive: {
    kicker: '叛軍大攻勢', sources: ['增兵反攻', '固守待援', '趁機提議停火'],
    of: (s) => ({
      title: `${rebelName(s)}攻下了${bigFront(s)}的縣城`, scene: 'army', text: `${rebelName(s)}一夜之間攻進${bigFront(s)}的縣城，燒了警察局，在廣場上升起自己的旗子。逃出來的鎮長打電話到總理府：「再不派人來，整個縣都是他們的了。」`,
      choices: [{ label: '增兵反攻', note: '國庫下降、穩定小降，那一區的控制大幅退回，叛軍兵力下降；平民傷亡的紀錄上升。' }, { label: '固守待援', note: '信任小降，叛軍在那一區站得更穩。' },
        { label: '趁機提議停火', note: `花政治資本，叛軍有${isOnRebels(s) ? `約 ${Math.round(Math.min(0.95, peaceOdds(s) + 0.1) * 100)}% 的` : '一些'}機會答應；不答應的話信任小降。` }],
    }),
  },
  massacre: {
    kicker: '清剿傷及平民', sources: ['調查並起訴', '封鎖消息', '說是叛軍幹的'],
    of: () => ({
      title: '清剿行動打死了一村的人', scene: 'protest', text: '部隊在山裡追擊叛軍，砲彈落在一座村子裡。地方記者拍到的照片裡，有好幾個孩子。國防部說：「現場是交戰區。」',
      choices: [{ label: '調查並起訴', note: '制衡與信任上升，平民傷亡的紀錄下降；軍方不高興。' }, { label: '封鎖消息', note: '自由與制衡下降；消息總會傳出去，怨氣與傷亡紀錄上升。' }, { label: '說是叛軍幹的', note: '信任小降，山裡的人不相信，怨氣大幅上升，國際聲望下降。' }],
    }),
  },
  kidnap: {
    kicker: '人質事件', sources: ['付贖金', '派特種部隊營救', '拒絕談判'],
    of: (s) => ({
      title: '外國工程師被綁架', scene: 'surveillance', text: `${rebelName(s)}綁走了三名在山區蓋水壩的外國工程師，開價一大筆贖金。他們的國家每天打電話來問進度。`,
      choices: [{ label: '付贖金', note: '國庫下降，人平安回來，但叛軍拿到錢買更多槍。' }, { label: '派特種部隊營救', note: `成功的話信任上升、叛軍小挫；失敗的話信任與穩定下降。${isOnRebels(s) ? `成功的機會約 ${Math.round(Math.min(1, 0.45 + clearPower(s) / 100) * 100)}%。` : ''}` },
        { label: '拒絕談判', note: '信任小降，和關係最好的強權變差一點。' }],
    }),
  },
  violation: {
    kicker: '停火破局', sources: ['保持克制', '報復', '請停火監督團進駐'],
    of: (s) => ({
      title: '停火線上有人開槍', scene: 'army', text: `停火才剛開始，一支巡邏隊在停火線附近遭到伏擊。${rebelName(s)}說是不聽指揮的小隊幹的，軍方要求立刻報復。`,
      choices: [{ label: '保持克制', note: '信任小降，停火繼續。' }, { label: '報復', note: '穩定小升，停火破局，叛軍回到戰場，一年內很難再談。' }, { label: '請停火監督團進駐', note: '花政治資本，接下來半年像有外國調停一樣，停火比較穩。' }],
    }),
  },
  splinter: {
    kicker: '分裂派系攻擊', sources: ['和談照常', '暫停和談', '和前叛軍聯手清剿'],
    of: (s) => ({
      title: '不接受和談的人引爆了炸彈', scene: 'protest', text: `一群不接受和談的${rebelName(s)}成員另立門戶，在市場引爆炸彈。反對和談的人說：「這就是跟恐怖分子談的下場。」`,
      choices: [{ label: '和談照常', note: '信任與穩定下降，接下來幾個月，協議公投比較難過。' }, { label: '暫停和談', note: '穩定小升，協議晚三個月，叛軍的怨氣小升。' }, { label: '和前叛軍聯手清剿', note: '花政治資本，分裂派系少一半，平民傷亡的紀錄小升。' }],
    }),
  },
  deal: {
    kicker: '和平協議', sources: ['交付公投', '送國會批准', '再談三個月'],
    of: (s) => ({
      title: '和平協議草案談好了', scene: 'vote', text: `談判代表帶回一份厚厚的協議：${rebelName(s)}繳械、交出據點，換來特赦、土地與參政的保障。接下來要讓它生效。${isOnRebels(s) ? `照現在的民意，公投大約 ${Math.round(peaceVoteYes(s))}% 贊成。` : ''}`,
      choices: [{ label: '交付公投', note: '制衡小升，兩個月後開票；過了的話協議最站得住，分裂派系也少，但可能被否決。' }, { label: '送國會批准', note: '花政治資本，信任與制衡下降，馬上開始解除武裝；不服的人比較多。' }, { label: '再談三個月', note: '穩定小降，三個月後再決定。' }],
    }),
  },
  rejected: {
    kicker: '公投否決', sources: ['修改後送國會', '重新談判', '放棄和談'],
    of: (_s, e) => ({
      title: `和平協議只拿到 ${e.place ?? '不到一半'}% 的贊成`, scene: 'vote', text: '和平協議公投以些微差距沒有過。反對的人說他們要的是和平，不是這份和平。叛軍的代表說，他們願意再等一陣子，但不會等太久。',
      choices: [{ label: '修改後送國會', note: '花政治資本，信任下降，馬上開始解除武裝；不服的人比較多。' }, { label: '重新談判', note: '穩定小降，四個月後再拿出新的協議。' }, { label: '放棄和談', note: '信任下降，叛軍回到戰場，一年內很難再談。' }],
    }),
  },
  newfront: {
    kicker: '分離運動拿起槍', sources: ['戒嚴鎮壓', '談地方自治', '先不處理'],
    of: (s, e) => ({
      title: `${districtLabel(s, e.place) || '一個地方'}出現了新的戰線`, scene: 'protest', text: `${districtLabel(s, e.place) || '那個地方'}的分離運動被壓了太久，一批年輕人帶著槍上山，加入了${rebelName(s)}。地方報紙的頭條是：「他們不再相信選票。」`,
      choices: [{ label: '戒嚴鎮壓', note: '自由與制衡下降，那一區的控制小退，但怨氣上升，地方的怨氣也上升。' },
        { label: '談地方自治', note: `花政治資本，觀望的軍公教小降，那一區的控制減半${s.ext?.local ? '，地方的自治程度升一級、要求與怨氣下降' : ''}。` }, { label: '先不處理', note: '穩定小降。' }],
    }),
  },
  capture: {
    kicker: '抓到叛軍首領', sources: ['公開審判', '秘密處決', '用他換停火'],
    of: (s) => ({
      title: `${rebelName(s)}的首領被捕了`, scene: 'surveillance', text: `情報局追了好幾年，終於在一間舞蹈教室樓上的公寓裡抓到${rebelName(s)}的首領。他沒有抵抗，只問了一句：「你們打算怎麼辦？」`,
      choices: [{ label: '公開審判', note: '制衡與信任上升，叛軍兵力下降，之後招募也變少。' }, { label: '秘密處決', note: '自由與制衡下降，叛軍兵力大降但怨氣大升，平民傷亡紀錄與情報局曝光上升。' },
        { label: '用他換停火', note: `花政治資本，叛軍${isOnRebels(s) ? `約有 ${Math.round(Math.min(0.95, peaceOdds(s) + 0.25 + 0.12) * 100)}% 的機會` : '有機會'}答應停火。` }],
    }),
  },
  foreignarms: {
    kicker: '外國武裝叛軍', sources: ['提出抗議', '在國際上公開證據', '默默承受'],
    of: (_s, e) => ({
      title: `${sponsorName(e.place)}在送槍給叛軍`, scene: 'trade', text: `海關在邊境攔到一卡車武器，彈藥箱上的編號追得到${sponsorName(e.place)}。叛軍最近換上的新槍，很可能都是這樣來的。`,
      choices: [{ label: '提出抗議', note: `觀望的軍公教小升，外國支援下降${e.place && e.place !== 'war' ? `，和${sponsorName(e.place)}的關係變差` : ''}。` }, { label: '在國際上公開證據', note: '國庫小降；國際聲望越高，外國支援降得越多。' }, { label: '默默承受', note: '穩定小降，外國支援繼續增加。' }],
    }),
  },
  truth: {
    kicker: '和平協議的條件', sources: ['設立真相委員會', '全面特赦', '拒絕這個條件'],
    of: (s) => ({
      title: '叛軍要求說出真相', scene: 'court', text: `談判桌上，${rebelName(s)}的代表提出一個條件：戰爭中雙方做過的事，要有人調查、要有人說出來。軍方的代表說，那他們寧可不簽。`,
      choices: [{ label: '設立真相委員會', note: '國庫下降、信任小升，怨氣與平民傷亡紀錄下降，公投比較好過；文化工程的凝聚度長期加成上升，軍方不高興。' },
        { label: '全面特赦', note: '信任小降、觀望的軍公教不滿，叛軍兵力與怨氣小降，公投比較難過。' }, { label: '拒絕這個條件', note: '叛軍的怨氣小升。' }],
    }),
  },
  amnestycourt: {
    kicker: '特赦被判違憲', sources: ['接受判決', '修法補救', '不理會判決'],
    of: () => ({
      title: '大法官宣告特赦違憲', scene: 'court', text: '受害者家屬聲請釋憲，大法官認定特赦範圍太大，侵害了被害人的訴訟權。已經下山的人擔心會被抓回去。',
      choices: [{ label: '接受判決', note: '制衡上升，一部分回家的人又上山，叛軍兵力與怨氣上升；一年內不能再特赦。' }, { label: '修法補救', note: '花政治資本，制衡小升，特赦繼續有效。' }, { label: '不理會判決', note: '制衡下降、信任小降。' }],
    }),
  },
};
const isOnRebels = (s: GameState) => Boolean(s.ext?.rebels);
const REBELS_NEWS: Record<string, NewsDef> = {
  ceasefire: { title: '叛軍答應停火', good: true, scene: 'vote', text: () => `叛軍同意停火。停火滿 ${STAGE_MONTHS.ceasefire} 個月以後，可以開始談和平協議。` },
  broken: { title: '和談破裂', good: false, scene: 'army', text: () => '和談破裂，叛軍回到山裡。一年內很難再坐上談判桌。' },
  disarm: { title: '叛軍開始繳械', good: true, scene: 'army', text: (n) => `協議生效，叛軍開始一批一批交出武器與據點。${Number(n) > 0 ? `不接受協議的人另組分裂派系，兵力大約 ${n}。` : '幾乎所有人都接受了協議。'}` },
  passed: { title: '和平協議公投通過', good: true, scene: 'vote', text: (n) => `和平協議公投以 ${n}% 的贊成通過。叛軍開始繳械。` },
  rejected: { title: '和平協議公投沒有過', good: false, scene: 'vote', text: (n) => `和平協議公投只拿到 ${n}% 的贊成，協議沒有生效。` },
  reintegrate: { title: '叛軍的武器都交出來了', good: true, scene: 'labor', text: () => '最後一批武器交出來了，據點也全部歸還。接下來是重返社會：職訓、住處與工作，國庫每月要花一點錢。' },
  'peace-done': { title: '內戰正式結束', good: true, scene: 'vote', text: () => '最後一批前叛軍完成重返社會的計畫。內戰正式結束，信任與穩定上升。' },
  'peace-splinter': { title: '和平完成，但還有人不肯下山', good: false, scene: 'army', text: () => '大部分前叛軍都回到社會了。不接受協議的分裂派系還在山裡，變成一支小規模的叛軍。' },
  defeated: { title: '叛軍被打散了', good: true, scene: 'army', text: () => '叛軍沒有地盤、也沒有兵力了。內戰結束，信任與穩定上升；只要山裡的怨氣不散，有一天還可能再起。' },
  reborn: { title: '山裡又有人拿起槍', good: false, scene: 'protest', text: (n) => `怨氣一直沒散，${n || '山區'}出現了新的武裝團體。` },
  cleared: { title: '收回一個據點', good: true, scene: 'army', text: (n) => `${n}的叛軍據點全部收回來了。` },
  spread: { title: '叛軍開出新的戰線', good: false, scene: 'army', text: (n) => `叛軍越來越強，開始在${n}活動。` },
  newfront: { title: '分離運動轉成武裝', good: false, scene: 'protest', text: (n) => `${n}的分離運動被壓得太兇，有人帶著槍上山，加入叛軍。` },
  collapse: { title: '國家正在崩解', good: false, scene: 'protest', text: (n) => `叛軍完全占據了 ${n} 個選區，在那裡收稅、審判、發身分證。國家的信任、穩定與經濟每月都在流失，軍方也開始坐不住。` },
};

export const PLAN_NAMES: Record<PlanType, string> = { epz: '加工出口區', park: '科學園區', heavy: '重化工業計畫', tariff: '關稅保護', transfer: '技術移轉協議', defense: '國防自主計畫' };
export const PLAN_NOTES: Record<PlanType, string> = {
  epz: '工廠搬進免稅的園區做外銷，半年後開始賺外匯。勞工多、罷工也多。',
  park: '頭三年幾乎看不到成果，之後科技業越長越快；做完孵出一家民營的科技公司。',
  heavy: '鋼鐵、造船、石化一起上，經濟衝得最快，冠軍企業也借得最兇；做完留下一家國營大廠。',
  tariff: '進口貨課重稅，國庫有收入、本國企業長得快；兩年後受保護的企業變懶，經濟反而變差。',
  transfer: `向關係 ${PARTNER_LINE} 以上的強權買技術，三年內科技業長得快。`,
  defense: '自己造武器，十年才做完，留下一家國營的國防工業公司；軍備擴張開著時，整備與軍工業每月上升。',
};
export const DEVELOP_FLAG_NAMES: Record<DevelopFlag, string> = {
  fair: '公平交易法', donation: '政治獻金法修正', limit: '銀行放款集中度限制', fdi: '外人投資條例', privatize: '國營事業民營化條例', sme: '中小企業發展條例', reformed: '財閥改革',
};
export const SECTOR_WORDS: Record<string, string> = { farm: '農業', factory: '製造業', tech: '科技業', service: '服務業' };
export const DEVELOP_ACTION_TEXT: Record<DevelopAction, { name: string; note: string }> = {
  plan: { name: '啟動計畫', note: `同時最多三項。支出在計畫期間每月從國庫扣，人力從農業慢慢移到要扶植的產業。` },
  champion: { name: '扶植冠軍企業', note: `資本 −${DEVELOP_ACTIONS.champion.capital}、國庫 −${DEVELOP_ACTIONS.champion.treasury}，國營銀行貸款成立一家民間的冠軍企業，最多 ${MAX_CHAMPIONS} 家。規模到 ${CHAEBOL} 就成了財閥。` },
  open: { name: '開放外資', note: `資本 −${DEVELOP_ACTIONS.open.capital}。${DEVELOP_ACTIONS.open.months / 12} 年內外資進來，經濟與科技業成長，冠軍企業長得慢、影響力下降。三年一次。` },
  breakup: { name: '拆分財閥', note: '最大的財閥規模砍四成、影響力大降，銀行曝險也少一些。經濟小降，企業不滿，勞工、青年與中產支持。' },
  deleverage: { name: '要求償債', note: `資本 −${DEVELOP_ACTIONS.deleverage.capital}。一年內冠軍企業每月還債，成長減半。一年半一次。` },
};
const championName = (s: GameState, e: DlcEvent) => s.ext?.develop?.champions.find((c) => String(c.id) === e.place)?.name ?? '那家財閥';
const DEVELOP_EVENTS: Record<string, EventDef> = {
  crash: {
    kicker: '連鎖倒閉', sources: ['國庫紓困', '讓它們倒', '拆解重整'],
    of: () => ({
      title: '財閥一家接一家倒下', scene: 'crash', text: '一家財閥跳票，借錢給它的銀行馬上收緊銀根，另外幾家也周轉不靈。股市連續跌停，外資排隊匯出，銀行門口開始有人排隊領錢。',
      choices: [{ label: '國庫紓困', note: '國庫大降，銀行曝險越大賠越多；信任下降、中產不滿。財閥都活下來，負債減輕，但之後借錢更大膽。' },
        { label: '讓它們倒', note: '經濟與穩定下降，勞工與企業不滿。負債高的冠軍企業全部倒閉，銀行曝險大降。' },
        { label: '拆解重整', note: `花政治資本，經濟、國庫下降，制衡小升，企業不滿。財閥規模砍半、影響力歸零，負債大減。` }],
    }),
  },
  overheat: {
    kicker: '景氣過熱', sources: ['主動降溫', '不理會', '政府出面擔保'],
    of: (s) => ({
      title: '央行的報告說：借太多了', scene: 'economy', text: `冠軍企業平均的負債越堆越高，銀行一大半的放款都在它們身上。經濟學家說這是景氣的尾聲：${s.ext?.develop ? '只要一次衰退，就可能一家拖垮一家。' : '要小心。'}`,
      choices: [{ label: '主動降溫', note: '經濟小降、企業不滿。一年內冠軍企業每月還債。' }, { label: '不理會', note: '企業小升，風險還在。' }, { label: '政府出面擔保', note: '國庫小降，銀行曝險下降；但企業知道政府會救，之後借得更兇。' }],
    }),
  },
  boom: {
    kicker: '出口暢旺', sources: ['趁勢擴張', '存起來', '替工人加薪'],
    of: () => ({
      title: '貨櫃碼頭排滿了要出口的貨', scene: 'trade', text: '加工出口區的訂單接不完，工廠三班輪流趕工。外匯一直進來，商人說這是十年來最好的一年。',
      choices: [{ label: '趁勢擴張', note: '經濟上升、企業小升，冠軍企業長大，物價也跟著上漲。' }, { label: '把外匯存起來', note: '國庫上升。' }, { label: '替工人加薪', note: '經濟小升，勞工支持、企業小降。' }],
    }),
  },
  founder: {
    kicker: '創辦人要保護', sources: ['給它關稅保護', '拒絕', '用出口目標交換'],
    of: (s, e) => ({
      title: `${championName(s, e)}的創辦人到總理府拍桌子`, scene: 'economy', text: `${championName(s, e)}的創辦人說外國貨太便宜，再不擋住，工廠就要關門裁員：「我們養活了幾萬個家庭，政府要站在哪一邊？」`,
      choices: [{ label: '給它關稅保護', note: '企業支持、中產小降。開始一項關稅保護計畫（計畫滿了就讓它的影響力上升）。' }, { label: '拒絕', note: '企業不滿，這家財閥的影響力下降。' }, { label: '用出口目標交換', note: '花政治資本，經濟小升。達到出口目標才給優惠貸款，它的負債下降、規模變大。' }],
    }),
  },
  strike: {
    kicker: '加工區罷工', sources: ['調高基本工資', '派警察驅離', '勞資協商'],
    of: () => ({
      title: '加工出口區的女工走出工廠', scene: 'labor', text: '加工出口區的生產線一天站十二個小時，宿舍八個人一間。今天早上，幾千名工人沒有進廠，坐在園區大門口。',
      choices: [{ label: '調高基本工資', note: '經濟小降，勞工支持、企業小降。' }, { label: '派警察驅離', note: '穩定與自由下降，勞工與青年不滿。' }, { label: '勞資協商', note: '花政治資本，勞工小升。' }],
    }),
  },
  offer: {
    kicker: '技術移轉提議', sources: ['接受', '討價還價', '婉拒'],
    of: (_s, e) => ({
      title: `${power(e.place)}願意轉移關鍵技術`, scene: 'trade', text: `${power(e.place)}的大使帶來一份提議：他們的大廠願意把生產技術教給我國的工程師，條件是我國的訂單優先給他們。其他強權會覺得我們選了邊。`,
      choices: [{ label: '接受', note: `開始一項技術移轉協議。和${power(e.place)}的關係上升，和其他強權小降。` }, { label: '討價還價', note: `花政治資本，計畫的支出少一半，和${power(e.place)}的關係小升。` }, { label: '婉拒', note: `青年小降，和${power(e.place)}的關係小降。` }],
    }),
  },
  donation: {
    kicker: '獻金醜聞', sources: ['退回獻金', '否認', '徹查'],
    of: (s, e) => ({
      title: `${championName(s, e)}的秘密帳本流出`, scene: 'scandal', text: `週刊拿到一本帳本，上面記著${championName(s, e)}這幾年送給執政黨的錢，一筆一筆寫得很清楚。記者在總理府門口等著問：「這些錢換到了什麼？」`,
      choices: [{ label: '退回獻金', note: '花政治資本，信任小升、企業小降，這家財閥的影響力下降。' }, { label: '否認', note: '信任下降；政黨對決開著時，醜聞熱度與在野黨的黑資料上升。' }, { label: '徹查', note: '制衡上升、信任小升、經濟小降，企業不滿。這家財閥的影響力大降。' }],
    }),
  },
  crony: {
    kicker: '親信把持國營事業', sources: ['撤換董事長', '讓他繼續做', '徹底查帳'],
    of: (s, e) => ({
      title: `${championName(s, e)}的新董事長是誰的人？`, scene: 'institution', text: `${championName(s, e)}的新董事長沒有經營過任何企業，卻是秘書室常客。上任三個月，他把工程都包給自己的朋友，還向國營銀行多借了一大筆錢。`,
      choices: [{ label: '撤換董事長', note: '花政治資本，信任小升。' }, { label: '讓他繼續做', note: '企業小升，政治資本 +1；這家企業被親信把持，越借越多。' }, { label: '徹底查帳', note: '制衡小升、經濟小降，這家企業的負債下降。' }],
    }),
  },
  restrict: {
    kicker: '技術出口管制', sources: ['配合對方', '自己研發', '公開抗議'],
    of: (_s, e) => ({
      title: `${power(e.place)}禁止關鍵設備賣給我國`, scene: 'trade', text: `${power(e.place)}把我國列進技術出口管制名單，科學園區買不到最新的設備。他們說，除非我國調整外交立場。`,
      choices: [{ label: '配合對方', note: `信任小降，和${power(e.place)}的關係上升；和它簽的技術移轉協議取消。` }, { label: '自己研發', note: '國庫下降、青年小升，科技業的計畫延後一年。' }, { label: '公開抗議', note: `和${power(e.place)}的關係下降，科技業的計畫延後半年。` }],
    }),
  },
  spy: {
    kicker: '經濟間諜', sources: ['驅逐出境', '吸收當雙面間諜', '低調處理'],
    of: (_s, e) => ({
      title: '調查局在科學園區抓到一名工程師', scene: 'surveillance', text: `一名工程師把晶片的設計圖存進隨身碟，準備交給${power(e.place)}的商務人員。調查局在停車場把兩個人都攔了下來。`,
      choices: [{ label: '驅逐出境', note: `人民小升，和${power(e.place)}的關係下降。` }, { label: '吸收當雙面間諜', note: '花政治資本，企業小降；情報局的能力上升。' }, { label: '低調處理', note: '信任小降，技術外流：科技業的計畫延後半年，科技業的冠軍企業變小。' }],
    }),
  },
  attack: {
    kicker: '在野黨打財閥', sources: ['推動財閥改革', '替財閥辯護', '反過來攻擊在野黨'],
    of: () => ({
      title: '在野黨說：這個國家是財閥的', scene: 'vote', text: '最大在野黨把財閥的捐款明細印成傳單，貼滿大學校園：「財閥賺走了成長，你們只拿到房租。」年輕人轉貼得很兇。',
      choices: [{ label: '推動財閥改革', note: '信任小升、青年小升，企業不滿。所有財閥的影響力下降，企業捐款不再那麼集中。' }, { label: '替財閥辯護', note: '企業小升，青年與勞工不滿；醜聞熱度上升。' }, { label: '反過來攻擊在野黨', note: '花政治資本，信任小降，搶回一些經濟議題。' }],
    }),
  },
};
const DEVELOP_NEWS: Record<string, NewsDef> = {
  'plan-done': { title: '發展計畫完成', good: true, scene: 'economy', text: (n) => `${PLAN_NAMES[n as PlanType] ?? '發展計畫'}全部完成，留下的產業基礎會一直帶動經濟。` },
  founded: { title: '新的冠軍企業', good: true, scene: 'economy', text: (n) => `計畫完成後成立了${n || '一家新公司'}，由國營銀行提供貸款。` },
  chaebol: { title: '冠軍企業成了財閥', good: false, scene: 'economy', text: (n) => `${n || '一家冠軍企業'}的規模大到從銀行到國會都要看它的臉色。它會捐獻金、會遊說，也會越借越多。` },
  donate: { title: '財閥的政治獻金', good: true, scene: 'economy', text: (n) => `${n || '一家財閥'}今年又捐了一大筆政治獻金。政治資本 +1。` },
  crash: { title: '財閥連鎖倒閉', good: false, scene: 'crash', text: () => '負債最高的財閥跳票，銀行收緊銀根，其他財閥跟著周轉不靈。經濟、國庫與信任一起往下掉。' },
};

export const CRIME_FLAG_NAMES: Record<CrimeFlag, string> = {
  emergency: '例外狀態授權法', hooligan: '檢肅流氓條例', special: '特別刑事警察隊', bar: '排除黑道參選條例', vote: '反賄選法', oversight: '警察監督委員會',
  courts: '速審與法官增額法', jobs: '青年就業方案', drugwar: '毒品危害防制條例修正', harmreduce: '毒品減害條例', laundering: '洗錢防制法修正', agency: '國家掃黑總署',
  reformed: '警政全面改革', safety: '社會安全網計畫', prosecutor: '檢察官獨立', takeover: '黑道縣市接管條例',
};
export const CRIME_ACTION_TEXT: Record<CrimeAction, { name: string; note: string }> = {
  sweep: { name: '掃黑專案', note: `資本 −${CRIME_ACTIONS.sweep.capital}、國庫 −${CRIME_ACTIONS.sweep.treasury}。幫派勢力與滲透最深的三區下降，犯罪率小降、自由小降。情報局這個月做過反貪調查時更有力；警察太不清廉時，消息會走漏。` },
  exception: { name: '宣布例外狀態', note: '犯罪率掉得很快，民眾馬上支持；但每月羈押更多人，自由與制衡一點一點流失，關得比床位多時人權紀錄惡化得更快。' },
  lift: { name: '解除例外狀態', note: `資本 −${CRIME_ACTIONS.lift.capital}。被羈押的人慢慢放出來，犯罪率會回升。` },
  reform: { name: '警察改革', note: `資本 −${CRIME_ACTIONS.reform.capital}、國庫 −${CRIME_ACTIONS.reform.treasury}。清廉大升，警力短期下降，軍公教小降。一年一次。` },
  prevent: { name: '社區預防計畫', note: `資本 −${CRIME_ACTIONS.prevent.capital}、國庫 −${CRIME_ACTIONS.prevent.treasury}。一年內犯罪率往下走，幫派招不到年輕人。一年一次。` },
  broker: { name: '收受樁腳', note: `滲透 ${CRIME_ACTIONS.broker.line} 以上的選區民心上升，${CRIME_ACTIONS.broker.months} 個月內選戰也有加成。黑道從此在那裡受保護，滲透與幫派勢力上升，樁腳關係越深，被揭發時越痛。` },
  cut: { name: '切割黑道', note: `資本 −${CRIME_ACTIONS.cut.capital}。樁腳關係大降，信任上升；收過樁腳的地方民心下降，黑道報復讓犯罪率上升。` },
};
const placeName = (s: GameState, e: DlcEvent) => districtLabel(s, e.place) || '那個地方';
const CRIME_EVENTS: Record<string, EventDef> = {
  gangwar: {
    kicker: '幫派火併', sources: ['派特勤隊鎮壓', '找角頭談', '不介入'],
    of: (s, e) => ({
      title: `${placeName(s, e)}的兩個幫派當街開槍`, scene: 'security', text: `為了搶${placeName(s, e)}的砂石場與賭場，兩個幫派在夜市旁邊互相開槍，一個路人中彈。地方議員打電話來，說他可以找兩邊的大哥喝茶。`,
      choices: [{ label: '派特勤隊鎮壓', note: '穩定與自由小降，中產與農村小升。幫派勢力與這一區的滲透下降，人權紀錄小升。' },
        { label: '找角頭談', note: '穩定小升。槍聲停了，但樁腳關係與這一區的滲透上升。' },
        { label: '不介入', note: '穩定與信任下降，中產小降。兩個幫派互相消耗，但這一區的滲透上升。' }],
    }),
  },
  bossarrest: {
    kicker: '大哥落網', sources: ['公開審判', '認罪協商換情報', '移送外島秘密羈押'],
    of: () => ({
      title: '全國最大幫派的老大被捕', scene: 'court', text: '掃黑專案在山上的別墅抓到了通緝十年的幫派老大。電視台整天播他上手銬的畫面，他的律師說他只是「地方上的熱心人士」。',
      choices: [{ label: '公開審判', note: '信任與制衡上升，幫派勢力下降；他的手下報復，犯罪率小升。' },
        { label: '認罪協商換情報', note: '制衡小降。幫派勢力下降、警力上升，滲透最深的地方被清掉一些。' },
        { label: '移送外島秘密羈押', note: '自由與制衡下降，軍公教小升、青年小降。幫派勢力大降，人權紀錄上升。' }],
    }),
  },
  sweepoffer: {
    kicker: '全國大掃蕩', sources: ['全面掃蕩', '只抓首腦', '不要'],
    of: () => ({
      title: '警政首長提出全國大掃蕩', scene: 'security', text: '警政首長帶著一份名單來：上千個「治平對象」，同一個晚上全國一起抓，不必一個一個起訴，先移送管訓再說。「三個月，街上就乾淨了。」',
      choices: [{ label: '全面掃蕩', note: '穩定上升，自由與制衡下降；軍公教、農村、中產支持，青年不滿。幫派勢力與各地滲透大降，羈押人數與人權紀錄上升。' },
        { label: '只抓首腦', note: '花政治資本，穩定小升。幫派勢力下降。' },
        { label: '不要', note: '軍公教與農村小降。' }],
    }),
  },
  buying: {
    kicker: '賄選醜聞', sources: ['切割並送辦', '否認', '犧牲地方樁腳'],
    of: (s, e) => ({
      title: `${placeName(s, e)}的樁腳被拍到發錢`, scene: 'scandal', text: `${placeName(s, e)}的里長在廟口一戶一戶發紅包，信封上印著執政黨候選人的名字。影片在網路上傳開，記者查到他和當地角頭是結拜兄弟。`,
      choices: [{ label: '切割並送辦', note: '信任小升、農村不滿。樁腳關係大降，這一區的滲透下降。' },
        { label: '否認', note: '信任下降；政黨對決開著時，醜聞熱度與在野黨的黑資料上升。' },
        { label: '犧牲地方樁腳', note: '花政治資本，信任小降。樁腳關係小降，這一區的民心下降。' }],
    }),
  },
  corrupt: {
    kicker: '警察包庇', sources: ['大整肅', '內部懲處', '掩蓋'],
    of: () => ({
      title: '分局長每個月收酒店的錢', scene: 'scandal', text: '一名員警把分局的帳本交給週刊：轄區裡的酒店、賭場每個月固定「孝敬」，臨檢前一天一定會接到電話。整個分局都知道。',
      choices: [{ label: '大整肅', note: '信任小升，軍公教不滿。清廉大升，但警力下降。' },
        { label: '內部懲處', note: '信任小降，清廉小升。' },
        { label: '掩蓋', note: '信任下降，清廉下降，幫派勢力小升。' }],
    }),
  },
  prison: {
    kicker: '監獄爆滿', sources: ['蓋新監獄', '大批假釋', '繼續塞'],
    of: (s) => ({
      title: '一間牢房關了三十個人', scene: 'security', text: `例外狀態以來，羈押的人已經${s.ext?.crime ? `有 ${s.ext.crime.detained.toLocaleString()} 人` : '多到關不下'}。監所裡有人中暑死亡，家屬在門口舉著照片，說他只是在路邊被盤查。`,
      choices: [{ label: '蓋新監獄', note: '國庫下降，床位大增。' },
        { label: '大批假釋', note: '軍公教與農村小降。羈押的人少四成，犯罪率上升。' },
        { label: '繼續塞', note: '自由與穩定下降，人權紀錄大升。' }],
    }),
  },
  prosecutor: {
    kicker: '檢察官遇刺', sources: ['全國掃黑總動員', '成立特別檢察署', '低調處理'],
    of: () => ({
      title: '偵辦黑道的檢察官被炸死', scene: 'protest', text: '負責偵辦地方黑金案的檢察官，在高速公路上連同座車被炸。上萬人自發走上街頭，舉著他的照片，喊著要政府說清楚：到底站在哪一邊。',
      choices: [{ label: '全國掃黑總動員', note: '信任與穩定上升、自由下降，中產與青年支持。幫派勢力與各地滲透大降；但檢方一路查下去，政府收過的樁腳也會被查出來，樁腳關係越深，信任掉越多。' },
        { label: '成立特別檢察署', note: '花政治資本，制衡上升、信任小升。幫派勢力下降，清廉上升，兩年內掃黑更有力。' },
        { label: '低調處理', note: '信任大降、穩定下降，幫派勢力上升。' }],
    }),
  },
  killings: {
    kicker: '法外處決', sources: ['公開支持', '下令調查', '否認'],
    of: () => ({
      title: '一個月內，街上多了上百具屍體', scene: 'protest', text: '警方說他們都是「拒捕的毒販」。屍體旁邊常常放著一張紙板，寫著「我是毒販，不要學我」。人權團體說，裡面有很多只是住在貧民區的年輕人。',
      choices: [{ label: '公開支持', note: '自由大降、制衡下降、穩定小升，軍公教與農村支持、青年不滿。犯罪率與幫派勢力下降，人權紀錄大升。' },
        { label: '下令調查', note: '信任與制衡小升，軍公教不滿。清廉小升，犯罪率小升。' },
        { label: '否認', note: '信任與自由下降，人權紀錄上升。' }],
    }),
  },
  oldfriend: {
    kicker: '老朋友來訪', sources: ['見面', '拒見', '公開切割'],
    of: (s, e) => ({
      title: `${placeName(s, e)}的老朋友來總理府泡茶`, scene: 'institution', text: `你還在地方當議長的時候，${placeName(s, e)}的這位「董事長」幫你跑過三次選舉。他今天帶了一盒茶葉來，說兄弟們最近被警察盯得很緊，想請你關照一下。`,
      choices: [{ label: '見面', note: '農村小升，政治資本 +2。樁腳關係與幫派勢力上升。' },
        { label: '拒見', note: '農村小降，犯罪率小升。' },
        { label: '公開切割', note: '花政治資本，信任上升，農村不滿、中產支持。樁腳關係大降，犯罪率小升。' }],
    }),
  },
  wiretap: {
    kicker: '監聽到警察', sources: ['收網', '吸收線民', '壓下來'],
    of: () => ({
      title: '調查局的監聽裡出現了警察的聲音', scene: 'surveillance', text: '調查局監聽一個幫派的電話，錄到刑警隊長告訴他們什麼時候臨檢、哪個證人住在哪裡。局長問你：要現在收網，還是繼續聽下去？',
      choices: [{ label: '收網', note: '信任小升。幫派勢力下降、清廉上升，情報局的曝光風險小升。' },
        { label: '吸收線民', note: '花政治資本，軍公教小降。幫派勢力小降，情報局的能力上升。' },
        { label: '壓下來', note: '信任小降。樁腳關係上升，局長手上的檔案也多了一份。' }],
    }),
  },
  expose: {
    kicker: '在野黨揭黑金', sources: ['道歉切割', '反咬在野黨也有樁腳', '提告誹謗'],
    of: () => ({
      title: '在野黨公布執政黨的樁腳名單', scene: 'vote', text: '最大在野黨在記者會上攤開一張表：執政黨在各地的樁腳，誰有前科、誰是哪個幫派的堂主。他們說：「這就是你們選贏的方法。」',
      choices: [{ label: '道歉切割', note: '信任小降、農村不滿。樁腳關係大降。' },
        { label: '反咬在野黨也有樁腳', note: '信任下降，醜聞熱度上升。' },
        { label: '提告誹謗', note: '花政治資本，自由小降。在野黨的黑資料下降，醜聞熱度小升。' }],
    }),
  },
  courtblock: {
    kicker: '例外狀態違憲', sources: ['遵守判決', '縮小範圍', '拒絕執行'],
    of: () => ({
      title: '大法官宣告例外狀態違憲', scene: 'court', text: '大法官說，例外狀態已經超過必要的範圍，無令狀的羈押違反人身自由，限期解除。警政首長說，現在放人，街上會回到從前。',
      choices: [{ label: '遵守判決', note: '制衡上升、信任小升，軍公教小降。例外狀態解除。' },
        { label: '縮小範圍', note: '花政治資本，制衡小升。例外狀態繼續，羈押的人少三成。' },
        { label: '拒絕執行', note: '制衡大降、自由與信任下降，軍公教小升。例外狀態繼續。' }],
    }),
  },
};
const CRIME_NEWS: Record<string, NewsDef> = {
  captured: { title: '市長落到黑道手上', good: false, scene: 'scandal', text: (n) => `${n || '一個地方'}的新市長是當地幫派的堂主。工程、垃圾清運、砂石場都由他的人包下，那裡的民心一直往下掉。` },
  freed: { title: '黑道退出市政府', good: true, scene: 'vote', text: (n) => `${n || '一個地方'}的黑道勢力退下去了，市政府不再是角頭的辦公室。` },
  deep: { title: '地方政府被黑道滲透', good: false, scene: 'protest', text: (n) => `已經有 ${n} 個地方的市長落到黑道背景的人手上（${CAPTURE_LINE} 個以上就是全國性的危機）。信任與穩定每月都在流失，檢察官的性命也受到威脅。` },
};

const EVENTS: Partial<Record<DlcId, Record<string, EventDef>>> = { diplomacy: DIPLOMACY_EVENTS, arms: ARMS_EVENTS, office: OFFICE_EVENTS, war: WAR_EVENTS, intel: INTEL_EVENTS, rivalry: RIVALRY_EVENTS, culture: CULTURE_EVENTS, local: LOCAL_EVENTS, bank: BANK_EVENTS, energy: ENERGY_EVENTS, census: CENSUS_EVENTS, court: COURT_EVENTS, rebels: REBELS_EVENTS, develop: DEVELOP_EVENTS, crime: CRIME_EVENTS };
const NEWS: Partial<Record<DlcId, Record<string, NewsDef>>> = { diplomacy: DIPLOMACY_NEWS, arms: ARMS_NEWS, office: OFFICE_NEWS, war: WAR_NEWS, intel: INTEL_NEWS, rivalry: RIVALRY_NEWS, culture: CULTURE_NEWS, local: LOCAL_NEWS, bank: BANK_NEWS, energy: ENERGY_NEWS, census: CENSUS_NEWS, court: COURT_NEWS, rebels: REBELS_NEWS, develop: DEVELOP_NEWS, crime: CRIME_NEWS };

/** 事件的小標。 */
export const dlcKicker = (event: DlcEvent) => EVENTS[event.dlc]?.[event.id]?.kicker ?? DLC_NAMES[event.dlc];

export function dlcEventText(state: GameState, event: DlcEvent): EventText {
  const text = EVENTS[event.dlc]?.[event.id];
  return text ? text.of(state, event) : { title: DLC_NAMES[event.dlc], text: '', scene: 'institution', choices: [] };
}

export function dlcNewsText(dlc: DlcId, id: string, name: string): { title: string; text: string; scene: string; good: boolean } {
  const item = NEWS[dlc]?.[id];
  return item ? { title: item.title, good: item.good, scene: item.scene, text: item.text(name) } : { title: DLC_NAMES[dlc], good: true, scene: 'institution', text: '' };
}
export const isDlcNews = (dlc: string, id: string) => Boolean(NEWS[dlc as DlcId] && id in NEWS[dlc as DlcId]!);
export const isDlcEvent = (dlc: string, id: string) => Boolean(EVENTS[dlc as DlcId] && id in EVENTS[dlc as DlcId]!);

const SOURCES: Partial<Record<DlcId, Record<string, string>>> = {
  diplomacy: { sanctions: '遭到經濟制裁', 'our-sanctions': '我國的經濟制裁', embargo: '資源斷供', occupation: '佔領鄰國', 'op-failed': '干涉行動失敗' },
  arms: { budget: '國防預算與軍購', volunteer: '募兵制', draft: '兵役', drones: '無人機產線轉產', cybercom: '網路作戰司令部', cut: '刪減軍費', exaggerated: '威脅評估被證實誇大' },
  war: {
    rally: '開戰的團結效應', cost: '戰費與傷亡', lost: '失去領土', recovered: '收復失土', victory: '戰爭勝利', reparations: '戰敗賠款', glow: '勝利光環', demob: '戰後復員',
    weariness: '厭戰', refugees: '難民潮', revanch: '收復失土運動', occupation: '占領區的反抗', deescalate: '降級', shrink: '縮小戰爭目標',
  },
  intel: { budget: '情報局經費', graft: '情報局反貪調查', domestic: '國內監控', tighten: '加強情報監督', loosen: '放寬情報監督', rewrite: '改寫情報報告' },
  rivalry: {
    'attack-economy': '在野黨打經濟', 'attack-scandal': '在野黨揭弊', 'attack-antiwar': '在野黨反戰', 'attack-culture': '在野黨打文化戰', 'attack-target': '在野黨鎖定你的支持者',
    'attack-issue': '在野黨拉高它的議題', underground: '在野黨轉入地下', fundraise: '黨庫募款', hearing: '國會質詢',
  },
  culture: { identity: '文化認同', works: '文化工程經費', truth: '真相調查', museum: '國家歷史博物館', film: '國際影視補助', media: '公共媒體重整', language: '語言政策' },
  local: {
    left: '失去一個地方', share: '財政分成', demand: '地方的要求', takeover: '中央接管', unrest: '分離運動武裝化',
    ...Object.fromEntries(Object.entries(LOCAL_ACTION_TEXT).map(([id, t]) => [id, t.name])),
  },
  bank: {
    hyper: '惡性通膨', collapse: '匯率崩潰', devalue: '貨幣貶值', exports: '貶值後出口變便宜', exit: '退出貨幣同盟', union: '加入貨幣同盟', peg: '釘住匯率', board: '改成貨幣局',
    indexation: '薪資物價連動', sterilize: '熱錢沖銷', 'union-slump': '貨幣同盟裡的不景氣', controls: '資本管制', 'controls-on': '實施資本管制', 'controls-off': '解除資本管制', fire: '開除央行總裁', press: '施壓降息', print: '印鈔填補赤字',
  },
  energy: {
    build: '興建電廠', renew: '興建再生能源', coal: '興建燃煤電廠', nuclear: '興建核電廠', 'retire-coal': '燃煤電廠除役', 'retire-nuclear': '核電廠除役', 'retire-gas': '燃氣電廠除役',
    'price-up': '電價上漲', 'price-down': '電價下降', blackout: '缺電大停電', 'pledge-met': '減碳承諾達成', 'pledge-missed': '減碳承諾跳票', subsidy: '電價補貼', price: '電價反映成本',
    'carbon-tax': '碳費收入', feedin: '再生能源收購', scrubber: '空污設備', smog: '燃煤空污', chronic: '長期缺電', reliable: '供電穩定', idle: '電廠閒置', meltdown: '核電事故',
    save: '節電宣導', import: '緊急購電',
  },
  census: {
    broke: '年金破產由國庫墊付', workforce: '勞動力的變化', shortage: '企業缺工', nativism: '排外情緒', quotas: '移民配額', spend: '生育補助與移民安置', refugees: '難民安置',
    retire: '延後退休', 'rate-up': '調高年金費率', 'rate-down': '調低年金費率', 'benefit-up': '調高年金給付', 'benefit-down': '調降年金給付',
    'quota-work': '調整工作簽證配額', 'quota-skilled': '調整技術移民配額', 'quota-guest': '調整移工配額', 'quota-refugee': '調整難民配額', 'bonus-up': '增加生育補助', 'bonus-down': '減少生育補助',
  },
  court: {
    paralyzed: '法院癱瘓', lapsed: '判決到期，法律失效', overridden: '國會推翻判決', 'override-failed': '推翻判決失敗', 'nominate-loyal': '提名忠誠的大法官', 'nominate-respected': '提名受敬重的大法官',
    refund: '違憲判決退還稅款與年金', pack: '擴編法院', 'pack-failed': '擴編法院被擋下', retire: '調低大法官退休年齡', accept: '接受判決', defy: '拒絕執行判決', attack: '公開抨擊法院',
  },
  rebels: {
    held: '叛軍占據的國土', splinter: '分裂派系', collapse: '國家崩解', defeated: '打散叛軍', peace: '內戰結束', referendum: '和平協議公投通過', reintegrate: '重返社會計畫',
    ceasefire: '停火', 'talks-failed': '停火提議被拒絕', rescued: '人質營救成功', 'rescue-failed': '人質營救失敗',
    ...Object.fromEntries(Object.entries(REBEL_ACTION_TEXT).map(([id, t]) => [id, t.name])),
  },
  develop: {
    growth: '發展計畫與冠軍企業', heavy: '重化工業計畫', tariff: '關稅保護', concentration: '財閥集中', crash: '財閥連鎖倒閉', bailout: '紓困接下呆帳',
    ...Object.fromEntries(Object.entries(DEVELOP_ACTION_TEXT).map(([id, t]) => [id, t.name])),
  },
  crime: {
    exception: '例外狀態', 'exception-on': '宣布例外狀態', harm: '羈押與執法留下的人權紀錄', crime: '治安', captured: '黑道把持地方政府', 'ties-exposed': '樁腳被檢方查出',
    ...Object.fromEntries(Object.entries(CRIME_ACTION_TEXT).filter(([id]) => id !== 'exception').map(([id, t]) => [id, t.name])),
  },
  office: { upkeep: '秘書室經費', bypass: '秘書室繞道', ...Object.fromEntries(Object.entries(OFFICE_ACTION_TEXT).map(([id, t]) => [id, t.name])) },
};
/** 每個事件的選項 id，順序和 src/engine/dlc/ 的模組相同，用來找來源的名稱。 */
const CHOICE_IDS: Partial<Record<DlcId, Record<string, string[]>>> = {
  diplomacy: {
    summit: ['protest', 'accept', 'turn'], entrap: ['send', 'token', 'refuse'], aidscandal: ['sack', 'back', 'audit'], lie: ['admit', 'deny', 'blame'],
    leak: ['inquiry', 'stonewall'], secondtry: ['again', 'withdraw'], puppet: ['press', 'tolerate'], quagmire: ['surge', 'withdraw', 'proxy'],
    riot: ['aid', 'evacuate'], march: ['repress', 'concede', 'ignore'], cable: ['apologize', 'defend', 'sack'],
  },
  arms: {
    late: ['wait', 'switch', 'native'], memo: ['yield', 'refuse', 'purge'], kickback: ['sack', 'defend', 'prosecutor'], evidence: ['publish', 'secret'],
    general: ['sack', 'tolerate', 'meet'], drill: ['apologize', 'blame', 'cover'],
  },
  war: {
    incident: ['strike', 'blockade', 'protest'], casualties: ['honor', 'hide', 'avenge'], pow: ['inquiry', 'cover', 'light'], allystop: ['comply', 'refuse', 'stall'],
    riot: ['crush', 'concede', 'withdraw'], defy: ['sack', 'tolerate', 'compromise'], victory: ['harsh', 'mild'], terms: ['accept', 'fight'],
    peace: ['treaty', 'truce', 'continue'], mediate: ['accept', 'refuse'], occupy: ['annex', 'puppet'], surge: ['buy', 'decline'], handwrit: ['direct', 'generals'],
  },
  intel: {
    whistle: ['protect', 'prosecute', 'deny'], blunder: ['apologize', 'blame', 'deny'], files: ['raid', 'deal', 'expose'], double: ['turn', 'arrest'],
    deepstate: ['purge', 'oversee', 'accept'], bugged: ['confess', 'cover', 'scapegoat'], expel: ['mass', 'quiet'], tapping: ['apologize', 'deny'],
    concept: ['inquiry', 'deflect'], ultra: ['use', 'protect'], plot: ['arrest', 'warn'], shooter: ['office', 'intel', 'both'], archives: ['open', 'seal'],
  },
  rivalry: {
    ultimatum: ['meet', 'cabinet', 'refuse'], defect: ['buy', 'let'], dossier: ['rebut', 'apologize', 'counter'], primary: ['incumbent', 'open', 'star'], chair: ['welcome', 'poach'],
    donation: ['return', 'keep'], split: ['woo', 'watch'], faction: ['deal', 'let'], newparty: ['adopt', 'ignore'], unity: ['accept', 'refuse'], eastcard: ['play', 'restrain'],
    procurement: ['open', 'defend'], plumbers: ['disband', 'deny'],
  },
  culture: {
    textbook: ['hold', 'soften', 'consult'], exhibit: ['defend', 'revise'], statue: ['move', 'keep', 'park'], kulturkampf: ['pause', 'press'], reckoning: ['repeal', 'keep'],
    football: ['calm', 'stoke'], cyberstatue: ['attribute', 'quiet'], defenseed: ['adopt', 'decline'], textbookwar: ['defend', 'freeze'], festival: ['fund', 'skip'],
  },
  local: {
    demand: ['allow', 'refuse', 'negotiate'], campaign: ['pledge', 'scare', 'neutral'], declare: ['arrest', 'allow', 'ignore'], protest: ['police', 'talk', 'ignore'],
    peace: ['deal', 'refuse'], language: ['grant', 'refuse'], clarity: ['law', 'leave'], schools: ['national', 'bilingual'], surveil: ['approve', 'decline'],
    courted: ['protest', 'ignore'], kingmaker: ['deal', 'refuse'],
  },
  bank: {
    hyper: ['reform', 'board', 'print'], term: ['hawk', 'center', 'dove'], attack: ['defend', 'devalue', 'controls'], shock: ['follow', 'ignore'], bankrun: ['guarantee', 'bailin', 'fail'],
    dollarize: ['allow', 'ban'], critic: ['listen', 'attack'], dividend: ['take', 'leave'], officecall: ['lean', 'stop'], warbonds: ['bonds', 'print'],
    freeze: ['negotiate', 'retaliate', 'absorb'], prices: ['blame', 'freeze', 'subsidy'],
  },
  energy: {
    siting: ['compensate', 'police', 'relocate', 'cancel'], refuse: ['concede', 'override', 'share'], meltdown: ['phaseout', 'inquiry', 'continue'], blockade: ['ration', 'convoy', 'coal'],
    gascut: ['concede', 'switch', 'ration'], fueltax: ['backdown', 'hold', 'rebate'], heat: ['cut', 'buy', 'gamble'], fuelshock: ['absorb', 'pass', 'release'],
    referendum: ['hold', 'refuse'], summit: ['bold', 'modest', 'decline'], smog: ['curb', 'mask', 'filter'], issue: ['debate', 'yield', 'vote'],
  },
  census: {
    bankrupt: ['bailout', 'cut', 'raise'], strike: ['hold', 'withdraw', 'phase'], protest: ['hold', 'floor', 'transition'], report: ['commission', 'publish', 'bury'],
    riot: ['crack', 'pause', 'talk'], party: ['tighten', 'debate', 'ignore'], boat: ['accept', 'third', 'turn'], shortage: ['guest', 'silver', 'automate'],
    integration: ['protect', 'crack', 'ignore'], bonus: ['expand', 'keep', 'double', 'drop'], capital: ['regional', 'housing', 'ignore'], conscripts: ['extend', 'open', 'pay'],
  },
  court: {
    ruling: ['accept', 'amend', 'override', 'attack'], landmark: ['accept', 'override', 'threaten', 'attack'], retire: ['loyal', 'respected', 'wait'], backlash: ['whip', 'concede', 'deal'],
    voided: ['comply', 'appeal', 'emergency'], crisis: ['restore', 'convention', 'decree'], reservists: ['pause', 'punish', 'talks'], aidfreeze: ['restore', 'absorb', 'pivot'],
    decrees: ['comply', 'narrow', 'defy'], warrant: ['comply', 'shop', 'ignore'], curriculum: ['comply', 'revise', 'defy'],
  },
  rebels: {
    offensive: ['counter', 'hold', 'talks'], massacre: ['prosecute', 'cover', 'blame'], kidnap: ['ransom', 'rescue', 'refuse'], violation: ['restrain', 'retaliate', 'monitors'],
    splinter: ['continue', 'pause', 'joint'], deal: ['referendum', 'congress', 'more'], rejected: ['revise', 'renegotiate', 'abandon'], newfront: ['crackdown', 'autonomy', 'ignore'],
    capture: ['trial', 'kill', 'trade'], foreignarms: ['protest', 'expose', 'absorb'], truth: ['commission', 'blanket', 'refuse'], amnestycourt: ['comply', 'amend', 'ignore'],
  },
  develop: {
    crash: ['bailout', 'fail', 'breakup'], overheat: ['cool', 'ignore', 'guarantee'], boom: ['ride', 'save', 'wages'], founder: ['grant', 'refuse', 'trade'],
    strike: ['raise', 'police', 'talks'], offer: ['accept', 'bargain', 'decline'], donation: ['return', 'deny', 'probe'], crony: ['fire', 'keep', 'audit'],
    restrict: ['comply', 'domestic', 'protest'], spy: ['expel', 'turn', 'quiet'], attack: ['reform', 'defend', 'counter'],
  },
  crime: {
    gangwar: ['swat', 'truce', 'wait'], bossarrest: ['trial', 'plea', 'island'], sweepoffer: ['all', 'targeted', 'decline'], buying: ['prosecute', 'deny', 'scapegoat'],
    corrupt: ['purge', 'discipline', 'cover'], prison: ['build', 'parole', 'cram'], prosecutor: ['mobilize', 'special', 'quiet'], killings: ['back', 'probe', 'deny'],
    oldfriend: ['meet', 'refuse', 'cut'], wiretap: ['raid', 'turn', 'bury'], expose: ['apologize', 'counter', 'sue'], courtblock: ['comply', 'narrow', 'defy'],
  },
  office: {
    tablet: ['apologize', 'deny', 'prosecutor'], breakin: ['cover', 'confess'], magazine: ['shred', 'disclose'], bodyguard: ['mild', 'fire'], coat: ['keep', 'resign'],
    leak: ['hunt', 'restore'], rewrite: ['punish', 'protect'], grow: ['purge', 'share', 'shrink'], access: ['pick', 'let'], quota: ['investigate', 'ignore', 'formalize'],
    twotrack: ['minister', 'office', 'split'],
  },
};

/** dlc-… 這類變化來源的名稱。 */
export function dlcSource(source: string): string | null {
  const [, dlc, id, choice] = source.split('-') as [string, DlcId, string, string | undefined];
  const rest = source.split('-').slice(2).join('-');
  const fixed = SOURCES[dlc]?.[rest];
  if (fixed) return fixed;
  if (choice === undefined) return null;
  const index = CHOICE_IDS[dlc]?.[id]?.indexOf(choice) ?? -1;
  return index >= 0 ? EVENTS[dlc]?.[id]?.sources[index] ?? null : null;
}
