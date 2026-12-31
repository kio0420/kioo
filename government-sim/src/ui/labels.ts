import type { Axis, DlcId, GameState, Member, ElectoralId, GroupId, IssueId, Lean, MinisterId, PartyId, PowerId, Regime, RivalId, SectorId, StatId, SystemId, TacticId, Tier, Tone } from '../engine';

export const GROUP_NAMES: Record<GroupId, string> = {
  labor: '勞工', middle: '中產階級', youth: '青年學生', rural: '農村居民', public: '軍公教', business: '企業主',
  military: '軍人', civil: '教師與公務員', elderly: '退休長者', migrant: '新移民', indigenous: '原住民族', faith: '宗教團體',
  smallbiz: '中小企業主', tech: '科技業', medical: '醫護人員', fisher: '漁牧業者',
};
export const SHORT_NAMES: Record<GroupId, string> = {
  labor: '勞工', middle: '中產', youth: '青年', rural: '農村', public: '軍公教', business: '企業',
  military: '軍人', civil: '公教', elderly: '長者', migrant: '新移民', indigenous: '原民', faith: '宗教',
  smallbiz: '中小企業', tech: '科技', medical: '醫護', fisher: '漁牧',
};
/** 各群體最在意的事，來自規格 */
export const GROUP_CARES: Record<GroupId, string> = {
  labor: '薪資、就業、物價', middle: '稅負、房價、法治', youth: '自由、教育、未來機會',
  rural: '補貼、醫療、地方建設', public: '待遇、秩序、國防', business: '稅率、管制、市場穩定',
  military: '國防預算、待遇、軍人尊嚴', civil: '退休金、穩定、行政中立', elderly: '年金、長照、治安', migrant: '居留、工作權、不被歧視',
  indigenous: '土地、自治、文化傳承', faith: '家庭價值、宗教自由、秩序', smallbiz: '稅負、貸款、勞動成本', tech: '人才、網路自由、創新法規',
  medical: '工時、健保給付、醫療資源', fisher: '漁權、補貼、海洋資源',
};
export const PARTY_NAMES: Record<PartyId, string> = {
  ruling: '執政黨', ally: '執政盟友', opposition: '最大在野黨', minor: '在野小黨',
};
let minorName: string | null = null;
/** 新政黨成立後，在野小黨改用新黨名。換局或讀檔時由 main.ts 更新。 */
export const setMinorName = (name: string | null) => { minorName = name; };
export const partyName = (id: PartyId) => (id === 'minor' && minorName) || PARTY_NAMES[id];
/** 不滿的群體自組政黨時的黨名。 */
export const NEW_PARTY_NAMES: Record<GroupId, string> = {
  labor: '勞動陣線', middle: '公民聯盟', youth: '新世代黨', rural: '鄉土黨', public: '秩序同盟', business: '自由經濟黨',
  military: '榮民護國黨', civil: '公教聯盟', elderly: '銀髮黨', migrant: '新住民黨', indigenous: '原民自治黨', faith: '家園價值黨',
  smallbiz: '頭家聯盟', tech: '數位未來黨', medical: '醫護行動黨', fisher: '海洋黨',
};

/** 一個政黨的名字；不滿的群體組成的新政黨用群體的黨名。 */
export const memberName = (m: Member) => (m.founder ? NEW_PARTY_NAMES[m.founder] : m.name);
/** 陣營的名字：有政黨名單時列出陣營裡的政黨，例如「執政黨 民生黨」。 */
export function blocName(parties: GameState['parties'], id: PartyId): string {
  const names = (parties[id].members ?? []).filter((m) => m.seats > 0).map(memberName);
  return names.length > 0 ? `${PARTY_NAMES[id]} ${names.join('、')}` : partyName(id);
}
export const STAT_NAMES: Record<StatId, string> = {
  trust: '政府信任', economy: '經濟', treasury: '國庫', liberty: '公民自由', stability: '社會穩定', checks: '權力制衡',
};
const DEFAULT_POWER_NAMES: Record<PowerId, string> = { north: '北境聯邦', ocean: '大洋聯盟', east: '東陸帝國' };
/** 三大強權的名字。歷史劇本換成當時的國家，換局或讀檔時由 main.ts 呼叫 setPowerNames。 */
export const POWER_NAMES: Record<PowerId, string> = { ...DEFAULT_POWER_NAMES };
export const setPowerNames = (names: Record<PowerId, string> | null) => { Object.assign(POWER_NAMES, names ?? DEFAULT_POWER_NAMES); };
let calendar: { year: number; month: number } | null = null;
/** 歷史劇本用真實年月顯示月份。 */
export const setCalendar = (start: { year: number; month: number } | null) => { calendar = start; };
export const SECTOR_NAMES: Record<SectorId, string> = { farm: '農漁業', factory: '製造業', tech: '科技業', service: '服務業' };
export const SYSTEM_NAMES: Record<SystemId, string> = {
  cabinet: '內閣制', semi: '半總統制（總理總統制）', presparl: '半總統制（總統議會制）', president: '總統制',
  monarchy: '君主立憲內閣制', council: '委員制', consensus: '協和式民主', pmdirect: '直選總理制',
};
export const ELECTORAL_NAMES: Record<ElectoralId, string> = { fptp: '單一選區', pr: '比例代表', parallel: '並立制', mmp: '聯立制', sntv: '單記非讓渡' };
export const ELECTORAL_NOTES: Record<ElectoralId, string> = {
  fptp: '每區只選一人，大黨多拿、小黨幾乎拿不到席次。英國、美國。',
  pr: '依全國得票比例分席，3% 門檻。荷蘭、以色列。',
  parallel: '約三分之二單一選區、三分之一比例代表，兩邊分開算。台灣、日本。',
  mmp: '依政黨得票決定總席次，5% 門檻，結果接近比例代表。德國、紐西蘭。',
  sntv: '一區選多人、每人一票，中型政黨有機會。台灣 2008 年以前。',
};
export const DLC_NAMES: Record<DlcId, string> = {
  diplomacy: '外交強化', war: '對外戰爭', arms: '軍備擴張', culture: '國內文化設計工程', rivalry: '政黨對決', intel: '情報及調查局', office: '總統／總理府秘書室', local: '地方分權', bank: '央行貨幣', energy: '能源轉型', census: '人口移民', court: '司法憲政', rebels: '內戰和平', develop: '發展型國家', crime: '治安黑金',
};
export const TIER_NAMES: Record<Tier, string> = { measure: '行政措施', law: '法案', reform: '重大改革' };
export const TONE_NAMES: Record<Tone, string> = { support: '支持', wait: '觀望', unhappy: '不滿', angry: '憤怒' };

export const SOURCE_NAMES: Record<string, string> = {
  decay: '熱度消退', tax: '稅收', deficit: '國庫赤字', 'public-opinion': '民意影響',
  drift: '自然回落', 'standing-laws': '施行中的法律', 'law-burden': '法規負擔', livelihood: '民生感受', 'mixed-signals': '政策打架', upkeep: '例行支出', promise: '兌現政見',
  inflation: '物價上漲', deflation: '通貨緊縮', rates: '利率', 'rate-change': '干預央行', gap: '貧富差距', interest: '國債利息', downgrade: '信評降為垃圾級',
  'new-system': '改變政體', system: '政體特性', cohabit: '共治磨擦', mayors: '地方市長', midterm: '地方選舉失利', redraw: '選區重劃', 'region-build': '地方建設', 'region-recruit': '拉攏市長',
  'dlc-merge': '跨部會整併', industry: '產業結構', transition: '產業轉型', 'force-vote': '強行表決',
  press: '媒體風向', 'trade-deal': '貿易協定', tariff: '關稅', 'refugee-workers': '難民投入工作', 'press-interview': '獨家專訪', 'press-adverts': '置入預算', 'press-pressure': '約談媒體', trolls: '網軍', duel: '黨主席選舉', 'override-failed': '覆議失敗',
  'code-money': '印鈔機', 'code-chaos': '亂世', 'code-populism': '民粹時代',
  'fiscal-imf': '國際貨幣基金紓困', 'fiscal-imf-terms': '紓困條件的撙節', 'fiscal-restructure': '債務重整', 'fiscal-restructure-shut': '重整後借不到錢',
  'fiscal-privatize': '出售國營事業', 'fiscal-privatize-dividend': '少了國營事業的盈餘', 'fiscal-amnesty': '租稅特赦', 'fiscal-pact': '勞資政社會協議', 'fiscal-pact-terms': '社會協議的成效',
  'code-repudiate': '賴帳', 'code-oil': '油田', 'code-marshall': '馬歇爾計畫', 'code-helicopter': '直升機撒錢',
};

/** scene 是手牌用的插圖，名稱見 art.ts 的 SCENES */
export const TACTIC_TEXT: Record<TacticId, { name: string; note: string; scene: string }> = {
  temple: { name: '廟口開講', note: '在選定的選區擺凳子，直接回答鄉親問題。', scene: 'housing' },
  rally: { name: '造勢晚會', note: '包下體育場，把氣勢一次衝高。', scene: 'protest' },
  festival: { name: '青年音樂節', note: '請樂團站台，順便登記首投族。', scene: 'culture' },
  union: { name: '工會餐敘', note: '和工會幹部談下一屆的勞動政策。', scene: 'labor' },
  street: { name: '老街掃街', note: '一家一家店握手，聽老闆抱怨房租。', scene: 'economy' },
  summit: { name: '產業高峰會', note: '和企業代表閉門談投資，會後捐款進帳。', scene: 'trade' },
  dinner: { name: '募款餐會', note: '一桌一桌敬酒，把競選經費補滿。', scene: 'welfare' },
  online: { name: '網路宣傳', note: '短影音和梗圖同時上線。', scene: 'media' },
  farmers: { name: '農會拜訪', note: '到產銷班坐一個下午，談收購價格。', scene: 'environment' },
  veterans: { name: '眷村茶會', note: '和退休軍警與老師喝茶敘舊。', scene: 'army' },
  debate: { name: '電視辯論', note: '全國直播，一句話可能翻盤，也可能失言。', scene: 'vote' },
  attack: { name: '攻擊廣告', note: '翻出對手的舊帳，小心反噬。', scene: 'surveillance' },
  cleanup: { name: '危機公關', note: '召開記者會，消除投機宣布大選的觀感。', scene: 'institution' },
};
export const RIVAL_TEXT: Record<RivalId, string> = {
  prices: '在野黨帶著菜籃到菜市場，批評物價失控。', housing: '在野黨公布房價十年走勢，矛頭指向政府。',
  campus: '在野黨在各大學開講，主打「換人做做看」。', countryside: '在野黨下鄉三十場，說政府只照顧都市。',
  morale: '退休將領替在野黨站台，批評政府不挺基層。', investors: '在野黨找企業聯名登報，要求穩定的投資環境。',
};
/** 滑桿兩端：[-2 側, +2 側] */
export const ISSUE_TEXT: Record<IssueId, { name: string; ends: [string, string] }> = {
  livelihood: { name: '經濟民生', ends: ['擴大福利', '自由市場'] },
  defense: { name: '國防外交', ends: ['對話和解', '強化國防'] },
  energy: { name: '能源環境', ends: ['加速綠能', '穩定供電'] },
  housing: { name: '居住正義', ends: ['抑制房價', '開發優先'] },
};

const AXIS_ENDS: Record<Axis, [negative: string, positive: string]> = {
  economy: ['重分配', '自由市場'], authority: ['自由', '威權'],
};

/** 政策方向，例如「重分配 3」。沒有傾向時回傳「中性」。 */
export function directionText(lean: Lean): string {
  const parts = (['economy', 'authority'] as const).filter((a) => lean[a] !== 0)
    .map((a) => `${AXIS_ENDS[a][lean[a] < 0 ? 0 : 1]} ${Math.abs(lean[a])}`);
  return parts.join('、') || '中性';
}

/** 全國傾向，例如「略偏自由」。 */
export function leanText(axis: Axis, value: number): string {
  const size = Math.abs(value);
  if (size < 3) return '中間';
  return `${size < 20 ? '略偏' : size < 50 ? '偏' : '極偏'}${AXIS_ENDS[axis][value < 0 ? 0 : 1]}`;
}

export function monthText(month: number): string {
  if (calendar) {
    const n = calendar.month - 1 + month - 1;
    return `${calendar.year + Math.floor(n / 12)} 年 ${(n % 12) + 1} 月`;
  }
  return `第 ${Math.ceil(month / 12)} 年 ${((month - 1) % 12) + 1} 月`;
}

/** 帶正負號，最多一位小數。 */
export function signed(value: number): string {
  const n = Math.round(value * 10) / 10;
  if (n === 0) return '±0';
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

export const MINISTER_NAMES: Record<MinisterId, string> = {
  finance: '財政部長', interior: '內政部長', defense: '國防部長', welfare: '社福部長', education: '教育部長', justice: '司法部長',
};

export const REGIME_NAMES: Record<Regime, string> = { democracy: '自由民主', flawed: '受損的民主', authoritarian: '威權政體' };
