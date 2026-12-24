// 情境圖鑑（規格書 7.1、M10）：每種洗錢手法和干擾案例的說明、看得到的跡象、示意圖、對應的態樣與規則。
// 網頁的圖鑑頁和 docs/ 的文件都從這一份資料產生，測試會檢查 docs/ 是不是最新的。
// 說明只講銀行端看得到的跡象和沙盒怎麼模擬，不寫現實世界的做法細節。

import { DECOY_INFO, SCENARIO_NAMES } from './scenarios.ts';
import type { RuleSet } from './rules.ts';

/** 示意圖：由左到右幾欄，每欄幾個方塊；線從一個方塊連到另一個。 */
export interface Diagram {
  cols: Array<Array<{ id: string; label: string; kind?: 'bad' | 'mule' | 'cash' | 'ext' | 'ok' }>>;
  edges: Array<[string, string, string?]>;
}

export interface AtlasEntry {
  id: string;
  name: string;
  kind: 'scenario' | 'decoy';
  summary: string;
  signs: string[];
  sandbox: string;
  diagram: Diagram;
  /** 干擾案例：長得像哪些手法、怎麼分辨。 */
  mimics?: string[];
  tell?: string;
}

const box = (id: string, label: string, kind?: Diagram['cols'][number][number]['kind']) => ({ id, label, kind });

const SCENARIOS: Omit<AtlasEntry, 'name' | 'kind'>[] = [
  {
    id: 'S01',
    summary: '把一大筆現金拆成好幾筆略低於大額通貨交易門檻（新臺幣 50 萬元）的存款，分散在幾天或幾家分行存入，避開大額申報，之後再轉走。',
    signs: ['短期內多筆金額接近但低於 50 萬的臨櫃現金存款', '同一人在不同分行存款', '存入後不久整筆轉出，和本人的職業、收入不相稱'],
    sandbox: '難度越高，每筆離門檻越遠、筆數越多、拉得越長。',
    diagram: { cols: [[box('c', '現金', 'cash')], [box('d1', '存款 48 萬'), box('d2', '存款 46 萬'), box('d3', '存款 49 萬')], [box('a', '本人帳戶', 'bad')], [box('o', '轉出', 'ext')]], edges: [['c', 'd1'], ['c', 'd2'], ['c', 'd3'], ['d1', 'a'], ['d2', 'a'], ['d3', 'a'], ['a', 'o']] },
  },
  {
    id: 'S02',
    summary: '詐騙或其他犯罪所得先匯進人頭帳戶，帳戶持有人把帳戶交給別人使用，錢進來幾小時內就轉走或被提領。',
    signs: ['多名不相干的人在短時間內匯款進來', '入帳後很快轉出或在 ATM 分多筆提領', '新開戶或平常幾乎沒有往來的帳戶突然很忙'],
    sandbox: '低難度用新開戶的帳戶，高難度改用舊帳戶、拉長停留時間。',
    diagram: { cols: [[box('v1', '被害人 A', 'ok'), box('v2', '被害人 B', 'ok'), box('v3', '被害人 C', 'ok')], [box('m', '人頭帳戶', 'mule')], [box('n', '下一層帳戶', 'bad'), box('atm', 'ATM 提領', 'cash')]], edges: [['v1', 'm'], ['v2', 'm'], ['v3', 'm'], ['m', 'n', '幾小時內'], ['m', 'atm']] },
  },
  {
    id: 'S03',
    summary: '一年以上沒有動靜的靜止戶突然收到大額款項，幾小時到幾天內又轉光，常是帳戶被借用或被買走。',
    signs: ['長期靜止後第一筆就是大額入帳', '入帳後很快轉出', '交易型態和過去完全不同'],
    sandbox: '難度越高，甦醒後的金額越小、停留越久。',
    diagram: { cols: [[box('s', '來源', 'ext')], [box('a', '靜止戶（一年沒動）', 'mule')], [box('o', '轉出', 'ext')]], edges: [['s', 'a', '突然大額'], ['a', 'o', '很快轉光']] },
  },
  {
    id: 'S04',
    summary: '很多來源在短時間內把錢匯給同一個帳戶（扇入），集中之後再一次轉出。來源常常是先存入現金的人頭帳戶。',
    signs: ['同一帳戶在幾天內收到很多不同來源的轉帳', '集中後短時間內大額轉出', '來源帳戶彼此沒有明顯關係'],
    sandbox: '難度越高，來源越接近規則下限、金額越分散。',
    diagram: { cols: [[box('m1', '人頭 1', 'mule'), box('m2', '人頭 2', 'mule'), box('m3', '人頭 3', 'mule'), box('e', '行外帳戶', 'ext')], [box('a', '集中帳戶', 'bad')], [box('o', '一次轉出', 'ext')]], edges: [['m1', 'a'], ['m2', 'a'], ['m3', 'a'], ['e', 'a'], ['a', 'o']] },
  },
  {
    id: 'S05',
    summary: '一個帳戶（或微型空殼公司）收到大額款項後，拆成很多筆轉給很多人（扇出），收到的人再提領現金。',
    signs: ['一筆大額入帳後，短期內轉給很多不同的人', '收款人很快提領現金', '轉出對象和公司業務無關'],
    sandbox: '難度越高，收款人越少、每筆越像正常的付款。',
    diagram: { cols: [[box('s', '大額入帳', 'ext')], [box('a', '空殼公司', 'bad')], [box('m1', '人頭 1', 'mule'), box('m2', '人頭 2', 'mule'), box('m3', '人頭 3', 'mule')], [box('c', '提領現金', 'cash')]], edges: [['s', 'a'], ['a', 'm1'], ['a', 'm2'], ['a', 'm3'], ['m1', 'c'], ['m2', 'c'], ['m3', 'c']] },
  },
  {
    id: 'S06',
    summary: '錢經過好幾層帳戶才離開，每一層停一下、扣掉一點再往下轉，讓來源越來越難追（多層轉帳）。',
    signs: ['同一筆錢在短時間內經過三個以上帳戶', '每一層的金額只比上一層少一點', '最後匯到行外或境外'],
    sandbox: '經過 3 到 8 層；難度越高，層數越多、每層停留越久。',
    diagram: { cols: [[box('s', '來源', 'ext')], [box('a1', '第 1 層', 'mule')], [box('a2', '第 2 層', 'mule')], [box('a3', '第 3 層', 'mule')], [box('o', '境外', 'ext')]], edges: [['s', 'a1'], ['a1', 'a2', '扣一點'], ['a2', 'a3', '扣一點'], ['a3', 'o']] },
  },
  {
    id: 'S07',
    summary: '錢從主嫌轉到空殼公司或境外公司，幾天後又轉回主嫌，看起來像正常的投資或借貸，其實是同一筆錢繞一圈（循環金流）。',
    signs: ['一筆錢轉出去後，不久又有差不多的金額轉回來', '中間經過空殼公司或境外帳戶', '沒有實際的商業往來'],
    sandbox: '一半的案子中間經過同一個境外帳戶；難度越高，回來的金額差越多、時間越長。',
    diagram: { cols: [[box('a', '主嫌', 'bad')], [box('c', '空殼公司', 'mule')], [box('o', '境外帳戶', 'ext')], [box('b', '主嫌（回來）', 'bad')]], edges: [['a', 'c'], ['c', 'o'], ['o', 'b', '轉回來']] },
  },
  {
    id: 'S08',
    summary: '貿易商用發票金額掩護資金移動：貨款的發票價格和市價差很多（高報或低報），或申報的商品和公司營業項目無關。',
    signs: ['跨境貨款的發票金額是市價的好幾倍（或遠低於市價）', '申報商品和產業不符', '交易對手在高風險地區'],
    sandbox: '發票是市價的 1.7 到 5 倍（或反過來低報）；難度越高，偏離越小。',
    diagram: { cols: [[box('t', '貿易商', 'bad')], [box('i', '發票 500 萬（市價 100 萬）', 'mule')], [box('f', '境外買方', 'ext')]], edges: [['t', 'i'], ['i', 'f', '多出來的錢']] },
  },
  {
    id: 'S09',
    summary: '同一個境外公司帳戶（OBU）把錢匯給一群境內居民，這些人再把錢轉給同一個操作人，把境外資金分散帶進來。',
    signs: ['同一個境外來源在短期內匯給好幾位不同的境內客戶', '收款人收到後很快轉給同一個人', '收款人之間沒有明顯關係'],
    sandbox: '一個境外帳戶匯給 4 到 11 位境內居民。',
    diagram: { cols: [[box('o', '境外公司帳戶', 'ext')], [box('p1', '居民 1', 'mule'), box('p2', '居民 2', 'mule'), box('p3', '居民 3', 'mule')], [box('x', '操作人', 'bad')]], edges: [['o', 'p1'], ['o', 'p2'], ['o', 'p3'], ['p1', 'x'], ['p2', 'x'], ['p3', 'x']] },
  },
  {
    id: 'S10',
    summary: '同一位辦理人頻繁替好幾個不同戶名到臨櫃存入大額現金，之後再轉走，常見於有人在背後操控多個帳戶。',
    signs: ['同一位辦理人替不同戶名辦理大額現金', '戶名本人很少親自出現', '存入後很快轉出'],
    sandbox: '一位辦理人替 3 到 5 個戶名存入。',
    diagram: { cols: [[box('x', '辦理人', 'bad')], [box('a1', '戶名 A', 'mule'), box('a2', '戶名 B', 'mule'), box('a3', '戶名 C', 'mule')], [box('o', '轉出', 'ext')]], edges: [['x', 'a1', '臨櫃現金'], ['x', 'a2'], ['x', 'a3'], ['a1', 'o'], ['a2', 'o'], ['a3', 'o']] },
  },
  {
    id: 'S11',
    summary: '很多新客戶登記同一個地址開戶，開戶後很快有一進一出的金流，常是有人集中開立人頭帳戶。',
    signs: ['同一地址短期內出現多位新客戶', '新帳戶開戶後很快有大額進出', '這些客戶彼此沒有家人關係'],
    sandbox: '5 到 8 位新客戶登記同一個既有住戶的地址，地址代號和其他人一樣，不洩漏答案。',
    diagram: { cols: [[box('h', '同一個地址', 'bad')], [box('n1', '新客戶 1', 'mule'), box('n2', '新客戶 2', 'mule'), box('n3', '新客戶 3', 'mule')], [box('o', '一進一出', 'ext')]], edges: [['h', 'n1'], ['h', 'n2'], ['h', 'n3'], ['n1', 'o'], ['n2', 'o'], ['n3', 'o']] },
  },
  {
    id: 'S12',
    summary: '借款人突然一次還掉一大部分貸款，錢卻來自本人以外的第三人，可能是用還款把來源不明的錢變成乾淨的資產。',
    signs: ['一次還款占貸款餘額的一半以上', '還款前不久有第三人轉入大額', '和借款人的收入不相稱'],
    sandbox: '第三人把錢轉給借款人（或直接替他還），一次清償一半以上。',
    diagram: { cols: [[box('x', '第三人', 'ext')], [box('a', '借款人帳戶', 'bad')], [box('l', '房貸／信貸帳戶', 'mule')]], edges: [['x', 'a', '大額轉入'], ['a', 'l', '一次還掉一半']] },
  },
  {
    id: 'S13',
    summary: '從高風險、高保密的國家或地區匯入款項後，很快就臨櫃提領現金，讓錢從境外進來後馬上斷掉線索。',
    signs: ['來自高風險或高保密地區的匯入款', '入帳後短時間內提領現金', '和客戶的職業、往來對象不符'],
    sandbox: '國家都是虛構的，風險依沙盒自己的假名單和保密指數。',
    diagram: { cols: [[box('f', '高風險地區（虛構）', 'ext')], [box('a', '客戶帳戶', 'bad')], [box('c', '臨櫃提領現金', 'cash')]], edges: [['f', 'a'], ['a', 'c', '很快']] },
  },
  {
    id: 'S14',
    summary: '非營利團體收進一批小額捐款後，把錢大額匯往衝突地區，是資恐常見的態樣。',
    signs: ['非營利團體短期內大額匯往衝突地區', '匯出金額遠大於平常的業務', '捐款來源分散、金額小'],
    sandbox: '衝突地區是虛構的國家。',
    diagram: { cols: [[box('d1', '捐款人', 'ok'), box('d2', '捐款人', 'ok'), box('d3', '捐款人', 'ok')], [box('n', '非營利團體', 'bad')], [box('z', '衝突地區（虛構）', 'ext')]], edges: [['d1', 'n'], ['d2', 'n'], ['d3', 'n'], ['n', 'z', '大額匯出']] },
  },
  {
    id: 'S15',
    summary: '跨境匯款的對手名字和制裁名單上的名字一樣或幾乎一樣，可能是名單上的人換了寫法。',
    signs: ['跨境電文上的對手戶名和名單相似度很高', '只差空白、標點或一個字', '交易對手在高風險地區'],
    sandbox: '名單是沙盒自己產生的假名單；低難度只差空白符號，難度 5 換掉一個字。',
    diagram: { cols: [[box('a', '客戶帳戶', 'bad')], [box('w', '對手：名單上的名字（換了寫法）', 'mule')], [box('f', '境外', 'ext')]], edges: [['a', 'w', '跨境匯款'], ['w', 'f']] },
  },
  {
    id: 'S16',
    summary: '一連串金額幾乎一樣、間隔大致固定的現金存款，像是有人照著固定節奏把錢分批存進來。',
    signs: ['連續好幾筆金額差不多的存款', '間隔時間很規律', '和本人平常的收入節奏不同'],
    sandbox: '難度越高，金額差異和間隔變化越大。',
    diagram: { cols: [[box('c', '現金', 'cash')], [box('d1', '19.8 萬'), box('d2', '20.1 萬'), box('d3', '19.9 萬')], [box('a', '本人帳戶', 'bad')]], edges: [['c', 'd1', '每 3 天'], ['c', 'd2'], ['c', 'd3'], ['d1', 'a'], ['d2', 'a'], ['d3', 'a']] },
  },
];

const DECOYS: Omit<AtlasEntry, 'name' | 'kind' | 'mimics'>[] = [
  {
    id: 'D01',
    summary: '賣房子的尾款入帳，幾天後轉去付新房子的頭期款。',
    signs: ['600 到 2,000 萬入帳後幾天內轉出'],
    sandbox: '金額大、進出快，很容易被當成快進快出或靜止戶甦醒。',
    tell: '轉出對象是建商或代書、有買賣契約；客戶平常的收入和資產撐得起。',
    diagram: { cols: [[box('b', '買方', 'ok')], [box('a', '賣房的人', 'ok')], [box('n', '新房的賣方', 'ok')]], edges: [['b', 'a', '尾款'], ['a', 'n', '頭期款']] },
  },
  {
    id: 'D02',
    summary: '週六辦婚禮，週一把收到的紅包現金一次存進去。',
    signs: ['30 到 120 萬臨櫃現金存款'],
    sandbox: '一次存入、金額接近門檻，像分散存款。',
    tell: '只有一次、時間就在週末之後，之後也沒有馬上轉走。',
    diagram: { cols: [[box('c', '紅包現金', 'cash')], [box('a', '新人帳戶', 'ok')]], edges: [['c', 'a', '週一存入']] },
  },
  {
    id: 'D03',
    summary: '年終獎金入帳，春節前分幾次臨櫃提領現金發紅包、辦年貨。',
    signs: ['100 到 300 萬獎金入帳後分次提領'],
    sandbox: '大額入帳加上分次提領，像分散或快進快出。',
    tell: '入帳來自雇主薪轉，時間就在春節前，每年都差不多。',
    diagram: { cols: [[box('e', '雇主', 'ok')], [box('a', '員工帳戶', 'ok')], [box('c', '春節提領', 'cash')]], edges: [['e', 'a', '年終獎金'], ['a', 'c']] },
  },
  {
    id: 'D04',
    summary: '夜市攤商生意好的月份，每天存入比平常多好幾倍的現金。',
    signs: ['一個月每天都有現金存款，金額比平常多'],
    sandbox: '存款規律又多，像金額相近、間隔短或分散存款。',
    tell: '職業本來就是現金生意，存款時間在收攤後的上午，金額有高有低。',
    diagram: { cols: [[box('c', '營業現金', 'cash')], [box('a', '攤商帳戶', 'ok')]], edges: [['c', 'a', '每天存']] },
  },
  {
    id: 'D05',
    summary: '外籍移工把存了一段時間的錢一次匯回母國。',
    signs: ['比平常大的一筆家用匯款'],
    sandbox: '跨境匯款到其他國家，像高風險地區往來。',
    tell: '收款人是平常就在匯的家人，金額和工作年資、薪水相稱。',
    diagram: { cols: [[box('a', '移工帳戶', 'ok')], [box('h', '母國家人', 'ext')]], edges: [['a', 'h', '比平常多']] },
  },
  {
    id: 'D06',
    summary: '微型公司同一天轉年終獎金給十幾位員工。',
    signs: ['同一天轉給很多人'],
    sandbox: '一個帳戶同時轉給很多人，像扇出。',
    tell: '收款人是公司的員工，每年同一個時候，收款人沒有馬上提領。',
    diagram: { cols: [[box('c', '小公司', 'ok')], [box('e1', '員工', 'ok'), box('e2', '員工', 'ok'), box('e3', '員工', 'ok')]], edges: [['c', 'e1'], ['c', 'e2'], ['c', 'e3']] },
  },
  {
    id: 'D07',
    summary: '團購主幾天內收到十幾到三十個人的小額轉帳，再一次付給商家。',
    signs: ['很多人轉小額進來，再一筆轉出'],
    sandbox: '多個來源集中後轉出，像扇入。',
    tell: '金額小又整齊、轉出對象是商家、附言寫著團購。',
    diagram: { cols: [[box('p1', '團購的人', 'ok'), box('p2', '團購的人', 'ok'), box('p3', '團購的人', 'ok')], [box('a', '團購主', 'ok')], [box('s', '商家', 'ok')]], edges: [['p1', 'a'], ['p2', 'a'], ['p3', 'a'], ['a', 's']] },
  },
  {
    id: 'D08',
    summary: '幾位家人在同一段時間開戶，登記的是同一個家的地址。',
    signs: ['同一地址出現幾位新客戶'],
    sandbox: '新客戶都在同一戶，像同地址大量開戶。',
    tell: '他們是同一戶的家人，開戶後的往來是日常生活的金流。',
    diagram: { cols: [[box('h', '家裡的地址', 'ok')], [box('n1', '家人', 'ok'), box('n2', '家人', 'ok')]], edges: [['h', 'n1'], ['h', 'n2']] },
  },
  {
    id: 'D09',
    summary: '跨境匯款的對手和名單上的人同名同姓，但其實是另一個人。',
    signs: ['名字和名單完全一樣'],
    sandbox: '名單比對分數很高，像名單命中。',
    tell: '出生年、國籍、地址和名單上的人不同，交易對手一直是同一位親友。',
    diagram: { cols: [[box('a', '客戶', 'ok')], [box('w', '同名的親友', 'ok')]], edges: [['a', 'w', '跨境匯款']] },
  },
];

export function atlas(): AtlasEntry[] {
  return [
    ...SCENARIOS.map((s) => ({ ...s, kind: 'scenario' as const, name: SCENARIO_NAMES[s.id] ?? s.id })),
    ...DECOYS.map((d) => ({ ...d, kind: 'decoy' as const, name: DECOY_INFO[d.id]?.name ?? d.id, mimics: DECOY_INFO[d.id]?.mimics ?? [] })),
  ];
}

/** 這種手法主要靠哪幾條規則（規則檔裡的 targets），以及它們對應的態樣條文。 */
export function rulesFor(rs: RuleSet, scenario: string): Array<{ id: string; name: string; ref: string; category: string }> {
  return rs.rules.filter((r) => (r.targets ?? []).includes(scenario)).map((r) => ({ id: r.id, name: r.name, ref: r.ref ?? '', category: r.category }));
}

// ------------------------------------------------------------------ 示意圖

const COLORS = {
  bad: ['#fde7e7', '#c62828'],
  mule: ['#fdeedc', '#d9730d'],
  cash: ['#fbf3d2', '#b58a00'],
  ext: ['#eceff3', '#5b6676'],
  ok: ['#e3f3e4', '#2e7d32'],
  none: ['#eef1f6', '#1f5fbf'],
} as const;

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * 畫示意圖。standalone 用固定顏色（給 docs 的 SVG 檔）；否則用 CSS class，跟著網頁的深淺色。
 */
export function diagramSvg(d: Diagram, title: string, standalone = false): string {
  const colW = 200;
  const boxW = 136;
  const boxH = 40;
  const gapY = 18;
  const maxRows = Math.max(...d.cols.map((c) => c.length));
  const H = Math.max(120, maxRows * (boxH + gapY) + 30);
  const W = d.cols.length * colW + 10;
  const pos = new Map<string, { x: number; y: number }>();
  d.cols.forEach((col, i) => {
    const total = col.length * boxH + (col.length - 1) * gapY;
    col.forEach((b, j) => pos.set(b.id, { x: 10 + i * colW, y: (H - total) / 2 + j * (boxH + gapY) }));
  });
  const mid = `ah-${title.split(' ')[0].replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'x'}`;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" class="atlas-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${xmlEsc(title)}示意圖">`];
  out.push(standalone ? `<defs><marker id="${mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#5b6676"/></marker></defs>` : `<defs><marker id="${mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="at-head" d="M0,0 L10,5 L0,10 z"/></marker></defs>`);
  if (standalone) out.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  for (const [a, b, label] of d.edges) {
    const p = pos.get(a);
    const q = pos.get(b);
    if (!p || !q) continue;
    const x0 = p.x + boxW;
    const y0 = p.y + boxH / 2;
    const x1 = q.x - 2;
    const y1 = q.y + boxH / 2;
    const mx = (x0 + x1) / 2;
    out.push(`<path ${standalone ? 'fill="none" stroke="#5b6676" stroke-width="1.6"' : 'class="at-edge"'} d="M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}" marker-end="url(#${mid})"/>`);
    if (label) out.push(`<text ${standalone ? 'fill="#5b6676" font-size="11" stroke="#ffffff" stroke-width="3" paint-order="stroke"' : 'class="at-elabel"'} x="${mx}" y="${(y0 + y1) / 2 - 5}" text-anchor="middle" font-family="sans-serif">${xmlEsc(label)}</text>`);
  }
  for (const col of d.cols) {
    for (const b of col) {
      const p = pos.get(b.id)!;
      const [fill, stroke] = COLORS[b.kind ?? 'none'];
      const lines = b.label.length > 9 ? [b.label.slice(0, 9), b.label.slice(9, 18)] : [b.label];
      out.push(`<g ${standalone ? '' : `class="at-box k-${b.kind ?? 'none'}"`}><rect x="${p.x}" y="${p.y}" width="${boxW}" height="${boxH}" rx="7" ${standalone ? `fill="${fill}" stroke="${stroke}" stroke-width="1.5"` : ''}/>`);
      lines.forEach((l, k) => out.push(`<text ${standalone ? 'fill="#17202c" font-size="12"' : 'class="at-label"'} x="${p.x + boxW / 2}" y="${p.y + boxH / 2 + 4 + (k - (lines.length - 1) / 2) * 14}" text-anchor="middle" font-family="sans-serif">${xmlEsc(l)}</text>`));
      out.push('</g>');
    }
  }
  out.push('</svg>');
  return out.join('');
}

// ------------------------------------------------------------------ docs 文件

export function atlasMarkdown(rs: RuleSet): string {
  const entries = atlas();
  const lines = [
    '# 情境圖鑑',
    '',
    '> 這份文件由 `aml atlas` 從 `core/atlas.ts` 產生，請改程式碼再重新產生，不要直接改這個檔案。',
    '',
    '沙盒裡注入的 16 種洗錢手法和 9 種「看起來可疑但其實合法」的干擾案例。每一種都寫銀行端看得到的跡象、沙盒怎麼模擬，以及主要靠哪些規則抓。全部資料都是虛構的；說明只講沙盒的機制和教科書上的態樣，不是實務操作手冊。',
    '',
    '態樣條文指金管會核備的「銀行防制洗錢及打擊資恐注意事項範本」附錄的疑似洗錢、資恐交易態樣，對照表見 [態樣對照](rules.md)。',
    '',
    '## 洗錢手法',
    '',
  ];
  for (const e of entries.filter((x) => x.kind === 'scenario')) {
    lines.push(`### ${e.id} ${e.name}`, '', `![${e.name}示意圖](img/${e.id}.svg)`, '', e.summary, '', '看得到的跡象：', '', ...e.signs.map((s) => `- ${s}`), '', `沙盒：${e.sandbox}`, '');
    const rules = rulesFor(rs, e.id);
    lines.push(`主要規則：${rules.map((r) => `${r.id} ${r.name}（${r.ref}）`).join('、') || '無'}`, '');
  }
  lines.push('## 干擾案例', '');
  for (const e of entries.filter((x) => x.kind === 'decoy')) {
    lines.push(`### ${e.id} ${e.name}`, '', `![${e.name}示意圖](img/${e.id}.svg)`, '', e.summary, '', `為什麼會被告警：${e.sandbox}（長得像 ${e.mimics!.join('、')}）`, '', `怎麼分辨：${e.tell}`, '');
  }
  return lines.join('\n');
}

export function rulesMarkdown(rs: RuleSet): string {
  const lines = [
    '# 規則與態樣對照',
    '',
    '> 這份文件由 `aml atlas` 從 `rules/default.json` 產生，請改規則檔再重新產生，不要直接改這個檔案。',
    '',
    `預設規則集 ${rs.name}（${rs.version}），共 ${rs.rules.length} 條。「態樣」欄是規則對應的「銀行防制洗錢及打擊資恐注意事項範本」附錄條次；「通用」是沒有直接對應條文的統計規則。`,
    '',
    '| 規則 | 名稱 | 類別 | 態樣 | 權重 | 主要抓的手法 |',
    '|---|---|---|---|---|---|',
  ];
  for (const r of rs.rules) lines.push(`| ${r.id} | ${r.name} | ${r.category} | ${r.ref ?? ''} | ${r.weight} | ${(r.targets ?? []).join('、') || '—'} |`);
  lines.push('', '## 參數', '');
  for (const r of rs.rules) {
    lines.push(`### ${r.id} ${r.name}`, '', r.explain.replace(/\{(\w+)\|?\w*\}/g, '‹$1›'), '', '| 參數 | 預設 | 範圍 | 說明 |', '|---|---|---|---|');
    for (const [k, p] of Object.entries(r.params)) lines.push(`| \`${k}\` | ${p.default} | ${p.min !== undefined ? `${p.min}–${p.max}` : '固定'} | ${p.desc ?? ''} |`);
    lines.push('');
  }
  return lines.join('\n');
}
