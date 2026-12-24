// 藍隊關卡（規格書 9.1）：每一關是一座固定的世界，只放某幾種洗錢手法和干擾案例，判定次數有上限。

export interface Level {
  id: string;
  name: string;
  intro: string;
  goal: string;
  seed: number;
  months: number;
  instances: number;
  difficulty: 'easy' | 'normal' | 'hard';
  decoyRatio: number;
  scenario_mix: Record<string, number>;
  decoy_mix: Record<string, number>;
  /** 這一關最多判定幾件（申報或結案）。 */
  budget: number;
}

const all = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, 1]));

export const LEVELS: Level[] = [
  {
    id: 'L1',
    name: '第 1 關：分散存款',
    intro: '這座銀行裡只有一種洗錢手法：把大筆現金拆成幾筆略低於 50 萬的存款。干擾你的是婚禮紅包、年終獎金這類合法的大額現金。',
    goal: '找出拆單存款的人，別把辦喜事的人申報了。',
    seed: 9101,
    months: 2,
    instances: 6,
    difficulty: 'easy',
    decoyRatio: 2,
    scenario_mix: { S01: 1 },
    decoy_mix: { D02: 1, D03: 1 },
    budget: 15,
  },
  {
    id: 'L2',
    name: '第 2 關：人頭帳戶',
    intro: '多了人頭帳戶：錢進來不到兩天就轉光。賣房子的尾款、團購收款也會讓帳戶看起來快進快出。',
    goal: '分出人頭帳戶和剛好有大筆錢進出的正常人。',
    seed: 9102,
    months: 2,
    instances: 8,
    difficulty: 'easy',
    decoyRatio: 2,
    scenario_mix: { S01: 1, S02: 2 },
    decoy_mix: { D01: 1, D02: 1, D07: 1 },
    budget: 18,
  },
  {
    id: 'L3',
    name: '第 3 關：多層轉帳',
    intro: '錢會經過好幾個帳戶才離開，也有一個帳戶收很多人的錢（扇入）或撒給很多人（扇出）。小公司發年終、團購也長得很像。',
    goal: '用桑基圖追錢，找出整條鏈上的帳戶。',
    seed: 9103,
    months: 3,
    instances: 8,
    difficulty: 'normal',
    decoyRatio: 2,
    scenario_mix: { S04: 1, S05: 1, S06: 2 },
    decoy_mix: { D06: 1, D07: 1, D01: 1 },
    budget: 20,
  },
  {
    id: 'L4',
    name: '第 4 關：貿易與境外',
    intro: '發票金額和市價差很多的貨款、繞境外一圈回來的錢、同一個境外帳戶匯給一群人。移工把存款匯回家、同名同姓的匯款是干擾。',
    goal: '看懂跨境交易，分出真正的貿易洗錢。',
    seed: 9104,
    months: 3,
    instances: 8,
    difficulty: 'normal',
    decoyRatio: 2,
    scenario_mix: { S07: 1, S08: 1, S09: 1, S13: 1 },
    decoy_mix: { D05: 1, D09: 1 },
    budget: 20,
  },
  {
    id: 'L5',
    name: '第 5 關：資恐與名單',
    intro: '非營利團體把小額捐款匯往衝突地區、跨境對手的名字和假制裁名單幾乎一樣、高風險地區匯進來就提現。',
    goal: '名單相似不等於同一個人，看清楚再申報。',
    seed: 9105,
    months: 3,
    instances: 8,
    difficulty: 'normal',
    decoyRatio: 2,
    scenario_mix: { S13: 1, S14: 1, S15: 1 },
    decoy_mix: { D09: 2, D05: 1 },
    budget: 18,
  },
  {
    id: 'L6',
    name: '第 6 關：混合手法',
    intro: '十六種手法全部出現，難度偏高，干擾案例也全部都有。判定次數比案子多一點而已。',
    goal: '把有限的調查時間花在最可疑的案件上。',
    seed: 9106,
    months: 3,
    instances: 16,
    difficulty: 'hard',
    decoyRatio: 3,
    scenario_mix: all(['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16']),
    decoy_mix: all(['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09']),
    budget: 25,
  },
];

export const levelById = (id: string | undefined) => LEVELS.find((l) => l.id === id);
