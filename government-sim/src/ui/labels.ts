import type { Axis, GroupId, IssueId, Lean, MinisterId, PartyId, PowerId, Regime, RivalId, SectorId, StatId, SystemId, TacticId, Tier, Tone } from '../engine';

export const GROUP_NAMES: Record<GroupId, string> = {
  labor: '勞工', middle: '中產階級', youth: '青年學生', rural: '農村居民', public: '軍公教', business: '企業主',
};
export const SHORT_NAMES: Record<GroupId, string> = {
  labor: '勞工', middle: '中產', youth: '青年', rural: '農村', public: '軍公教', business: '企業',
};
/** 各群體最在意的事，來自規格 */
export const GROUP_CARES: Record<GroupId, string> = {
  labor: '薪資、就業、物價', middle: '稅負、房價、法治', youth: '自由、教育、未來機會',
  rural: '補貼、醫療、地方建設', public: '待遇、秩序、國防', business: '稅率、管制、市場穩定',
};
export const PARTY_NAMES: Record<PartyId, string> = {
  ruling: '執政黨', ally: '執政盟友', opposition: '最大在野黨', minor: '在野小黨',
};
let minorName: string | null = null;
/** 新政黨成立後，在野小黨改用新黨名。換局或讀檔時由 main.ts 更新。 */
export const setMinorName = (name: string | null) => { minorName = name; };
export const partyName = (id: PartyId) => (id === 'minor' && minorName) || PARTY_NAMES[id];
export const STAT_NAMES: Record<StatId, string> = {
  trust: '政府信任', economy: '經濟', treasury: '國庫', liberty: '公民自由', stability: '社會穩定', checks: '權力制衡',
};
export const POWER_NAMES: Record<PowerId, string> = { north: '北境聯邦', ocean: '大洋聯盟', east: '東陸帝國' };
export const SECTOR_NAMES: Record<SectorId, string> = { farm: '農漁業', factory: '製造業', tech: '科技業', service: '服務業' };
export const SYSTEM_NAMES: Record<SystemId, string> = { cabinet: '內閣制', semi: '半總統制', president: '總統制' };
export const TIER_NAMES: Record<Tier, string> = { measure: '行政措施', law: '法案', reform: '重大改革' };
export const TONE_NAMES: Record<Tone, string> = { support: '支持', wait: '觀望', unhappy: '不滿', angry: '憤怒' };

export const SOURCE_NAMES: Record<string, string> = {
  decay: '熱度消退', tax: '稅收', deficit: '國庫赤字', 'public-opinion': '民意影響',
  drift: '自然回落', 'standing-laws': '施行中的法律', 'law-burden': '法規負擔', livelihood: '民生感受', 'mixed-signals': '政策打架', upkeep: '例行支出', promise: '兌現政見',
  inflation: '物價上漲', deflation: '通貨緊縮', rates: '利率', 'rate-change': '干預央行', gap: '貧富差距', interest: '國債利息', downgrade: '信評降為垃圾級',
  'new-system': '改變政體', cohabit: '共治磨擦', mayors: '地方市長', midterm: '地方選舉失利', redraw: '選區重劃', 'region-build': '地方建設', 'region-recruit': '拉攏市長',
  industry: '產業結構', transition: '產業轉型', 'force-vote': '強行表決',
  press: '媒體風向', 'trade-deal': '貿易協定', tariff: '關稅', 'refugee-workers': '難民投入工作', 'press-interview': '獨家專訪', 'press-adverts': '置入預算', 'press-pressure': '約談媒體', trolls: '網軍', duel: '黨主席選舉', 'override-failed': '覆議失敗',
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
