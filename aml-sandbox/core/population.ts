// 人物、法人、帳戶、虛構國家與假制裁名單。全部是程式隨機產生的虛構資料。

import { DAY, addMonths, nextBusinessDay, parseDate, startOfDay, twDate } from './calendar.ts';
import type { WorldConfig } from './config.ts';
import { Rng } from './rng.ts';
import type {
  Account,
  AccountType,
  Company,
  CompanySize,
  Country,
  Industry,
  Person,
  Persona,
  RiskRating,
  WatchlistEntry,
} from './types.ts';

export const FICTIONAL = '（虛構）';

const SURNAMES = '陳林黃張李王吳劉蔡楊許鄭謝洪郭邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾彭游詹胡施沈余盧梁趙顏柯翁魏孫戴'.split('');
const GIVEN = '家怡志明淑芬俊傑雅婷冠宇佳穎建宏美玲宗翰欣妤承恩柏翰子涵品妍宇軒詠晴睿哲思妤彥廷芷若浩然書豪惠君麗華國強文彬秀蘭明德'.split('');
const COMPANY_WORDS = '鼎新宏達永豐恆昌福隆嘉興瑞祥富邦金銘泰安聯合大成光遠華信全盛凱旋'.split('');

// 縣市與人口權重（萬人，約略值）。
export const CITIES: Array<[string, number]> = [
  ['新北市', 400], ['臺中市', 285], ['高雄市', 273], ['臺北市', 248], ['桃園市', 230], ['臺南市', 185],
  ['彰化縣', 122], ['屏東縣', 80], ['雲林縣', 66], ['新竹縣', 59], ['苗栗縣', 54], ['嘉義縣', 49],
  ['南投縣', 48], ['宜蘭縣', 45], ['新竹市', 45], ['基隆市', 36], ['花蓮縣', 32], ['嘉義市', 26],
  ['臺東縣', 21], ['金門縣', 14], ['澎湖縣', 11], ['連江縣', 1],
];
const CITY_WEIGHTS = Object.fromEntries(CITIES) as Record<string, number>;

/** 每個縣市的分行代號（人口越多分行越多）。 */
export function branchesOf(city: string): string[] {
  const idx = CITIES.findIndex(([c]) => c === city);
  const n = Math.max(1, Math.min(6, Math.round(CITIES[idx][1] / 60)));
  return Array.from({ length: n }, (_, i) => `B${String(idx + 1).padStart(2, '0')}${i + 1}`);
}

// 職業 → 月收入中位數與離散度（新臺幣元）。
export const INCOME: Record<Persona, { median: number; sigma: number; occupation: string[] }> = {
  上班族: { median: 42000, sigma: 0.35, occupation: ['上班族'] },
  公務員: { median: 55000, sigma: 0.15, occupation: ['公務員'] },
  夜市攤商: { median: 70000, sigma: 0.4, occupation: ['自營攤商'] },
  學生: { median: 12000, sigma: 0.5, occupation: ['學生'] },
  退休: { median: 30000, sigma: 0.4, occupation: ['退休'] },
  外籍移工: { median: 30000, sigma: 0.1, occupation: ['外籍移工'] },
  家管: { median: 0, sigma: 0, occupation: ['家管'] },
  無業: { median: 5000, sigma: 0.6, occupation: ['無業'] },
  醫師工程師: { median: 150000, sigma: 0.35, occupation: ['醫師', '工程師'] },
};

export function incomeBand(monthly: number): string {
  if (monthly < 30000) return '3 萬以下';
  if (monthly < 50000) return '3–5 萬';
  if (monthly < 80000) return '5–8 萬';
  if (monthly < 150000) return '8–15 萬';
  return '15 萬以上';
}

export const COMPANY_PROFILE: Record<CompanySize, { revenue: number; employees: [number, number]; receipts: number }> = {
  微型: { revenue: 400_000, employees: [1, 5], receipts: 12 },
  小: { revenue: 1_800_000, employees: [6, 20], receipts: 25 },
  中: { revenue: 9_000_000, employees: [21, 80], receipts: 50 },
  大: { revenue: 40_000_000, employees: [81, 220], receipts: 90 },
};

export interface Population {
  persons: Person[];
  companies: Company[];
  accounts: Account[];
  countries: Country[];
  watchlist: WatchlistEntry[];
  /** 同戶家人（含自己），用 address_id 分組。 */
  households: Map<string, Person[]>;
  /** 各法人的員工人數（含行外的員工）。 */
  employees: Map<string, number>;
  /** 期間內才開戶的新客戶。 */
  newCustomers: Set<string>;
}

export function personName(rng: Rng): string {
  return rng.pick(SURNAMES) + rng.pick(GIVEN) + rng.pick(GIVEN) + FICTIONAL;
}

export function makeCountries(rng: Rng): Country[] {
  // 代號全部取自 ISO 3166 保留給使用者自訂的 QM–QZ 與 XA–XJ（不含 XK），不會是真實國家。
  const codes = ['QM', 'QN', 'QO', 'QP', 'QQ', 'QR', 'QS', 'QT', 'QU', 'QV', 'QW', 'QX', 'QY', 'QZ', 'XA', 'XB'];
  const names = ['翠嶼國', '北原聯邦', '琥珀共和國', '霧灣群島', '赤沙王國', '藍岬國', '松谷公國', '白礁群島', '金帆國', '銀河灣邦', '雪嶺國', '珊瑚自由邦', '玄海國', '晨曦群島', '暮川共和國', '石港特區'];
  const statuses: Country['fatf_status'][] = ['一般', '一般', '一般', '一般', '一般', '一般', '一般', '一般', '一般', '一般', '加強監督', '加強監督', '加強監督', '高風險', '高風險', '高風險'];
  return codes.map((code, i) => ({
    code,
    name: names[i] + FICTIONAL,
    fatf_status: statuses[i],
    secrecy_index: statuses[i] === '一般' ? rng.int(10, 55) : rng.int(55, 95),
    conflict_zone: i === 13 || i === 14,
  }));
}

export function buildPopulation(config: WorldConfig, seed: number): Population {
  const startMs = parseDate(config.world.start);
  const endMs = parseDate(addMonths(config.world.start, config.world.months));
  const rngP = Rng.sub(seed, 'persons');
  const rngC = Rng.sub(seed, 'companies');
  const rngA = Rng.sub(seed, 'accounts');
  const countries = makeCountries(Rng.sub(seed, 'countries'));

  // ---- 人物：先分戶，同戶同地址、同縣市 ----
  const persons: Person[] = [];
  const households = new Map<string, Person[]>();
  let addr = 0;
  while (persons.length < config.population.persons) {
    const size = Number(rngP.weighted({ 1: 0.3, 2: 0.3, 3: 0.2, 4: 0.15, 5: 0.05 }));
    const addressId = `ADDR${String(++addr).padStart(6, '0')}`;
    const city = rngP.weighted(CITY_WEIGHTS);
    const members: Person[] = [];
    for (let k = 0; k < size && persons.length < config.population.persons; k++) {
      const persona = rngP.weighted(config.population.persona_mix);
      const year = Number(config.world.start.slice(0, 4));
      const age = persona === '學生' ? rngP.int(19, 24) : persona === '退休' ? rngP.int(62, 80) : rngP.int(22, 64);
      const inc = INCOME[persona];
      const income = inc.median === 0 ? 0 : Math.round(rngP.lognormal(inc.median, inc.sigma) / 100) * 100;
      const p: Person = {
        person_id: `P${String(persons.length + 1).padStart(6, '0')}`,
        name: personName(rngP),
        birth_year: year - age,
        occupation: rngP.pick(inc.occupation),
        persona,
        income_band: incomeBand(income),
        declared_monthly_income: income,
        city,
        address_id: addressId,
        phone_id: `PH${String(persons.length + 1).padStart(6, '0')}`,
        risk_rating: '低',
      };
      // 客戶風險等級依規則算：現金密集或跨境需求為中；年輕無業為高。
      p.risk_rating = personRisk(p, year);
      persons.push(p);
      members.push(p);
    }
    households.set(addressId, members);
  }

  // ---- 法人 ----
  const companies: Company[] = [];
  const employees = new Map<string, number>();
  const adults = persons.filter((p) => p.persona !== '學生');
  for (let i = 0; i < config.population.companies; i++) {
    const industry = rngC.weighted(config.population.industry_mix);
    const size = rngC.weighted<CompanySize>({ 微型: 0.45, 小: 0.35, 中: 0.15, 大: 0.05 });
    const offshore = industry === '境外公司';
    const recent = rngC.chance(0.05);
    const founded = recent ? startMs - rngC.int(10, 180) * DAY : startMs - rngC.int(365, 30 * 365) * DAY;
    const suffix: Record<Industry, string> = {
      餐飲: '餐飲', 零售: '商行', 貿易: '貿易', 營造: '營造', 科技: '科技', 不動產: '建設', 珠寶銀樓: '銀樓', 旅行社: '旅行社', 非營利團體: '協會', 境外公司: 'Holdings',
    };
    const word = rngC.pick(COMPANY_WORDS) + rngC.pick(COMPANY_WORDS);
    const name = industry === '非營利團體' ? `社團法人${word}${suffix[industry]}` : offshore ? `${word} ${suffix[industry]} Ltd.` : `${word}${suffix[industry]}有限公司`;
    const c: Company = {
      company_id: `C${String(i + 1).padStart(6, '0')}`,
      name: name + FICTIONAL,
      industry,
      size,
      responsible_person: rngC.pick(adults).person_id,
      registered_country: offshore ? rngC.pick(countries.filter((k) => k.secrecy_index >= 55)).code : 'TW',
      founded_date: twDate(founded),
      city: rngC.weighted(CITY_WEIGHTS),
      risk_rating: offshore ? '高' : ['珠寶銀樓', '不動產', '貿易'].includes(industry) ? '中' : '低',
    };
    companies.push(c);
    const [lo, hi] = COMPANY_PROFILE[size].employees;
    employees.set(c.company_id, rngC.int(lo, hi));
  }

  // 一部分上班族、醫師工程師在行內法人上班（薪轉在行內）。
  const hiring = companies.filter((c) => c.industry !== '境外公司');
  const capacity = new Map(hiring.map((c) => [c.company_id, employees.get(c.company_id)!]));
  for (const p of persons) {
    if ((p.persona === '上班族' || p.persona === '醫師工程師') && rngP.chance(0.3)) {
      const open = hiring.filter((c) => capacity.get(c.company_id)! > 0);
      if (open.length === 0) break;
      const c = rngP.pick(open);
      p.employer_id = c.company_id;
      capacity.set(c.company_id, capacity.get(c.company_id)! - 1);
    }
  }

  // ---- 帳戶 ----
  const accounts: Account[] = [];
  const newCustomers = new Set<string>();
  let accSeq = 0;
  const nextId = () => `A${String(++accSeq).padStart(7, '0')}`;
  const newWindow: [number, number] = [startMs - 45 * DAY, endMs - 10 * DAY];

  const addAccount = (ownerType: Account['owner_type'], ownerId: string, type: AccountType, city: string, open: number, isNew: boolean) => {
    const acc: Account = {
      account_id: nextId(),
      owner_type: ownerType,
      owner_id: ownerId,
      type,
      branch: rngA.pick(branchesOf(city)),
      open_date: twDate(open),
      status: '正常',
      channels: { online: rngA.chance(0.85), atm: ownerType === 'person' },
      last_activity_before_start: twDate(isNew ? open : startMs - rngA.int(1, 20) * DAY),
      opening_balance: 0,
    };
    accounts.push(acc);
    return acc;
  };

  for (const p of persons) {
    const isNew = rngA.chance(config.population.new_account_ratio);
    if (isNew) newCustomers.add(p.person_id);
    const open = isNew ? nextBusinessDay(startOfDay(rngA.int(newWindow[0], newWindow[1]))) : startMs - rngA.int(200, 25 * 365) * DAY;
    addAccount('person', p.person_id, '活期儲蓄', p.city, open, isNew);
    if (rngA.chance(0.5)) addAccount('person', p.person_id, '活期儲蓄', p.city, isNew ? open : startMs - rngA.int(200, 20 * 365) * DAY, isNew);
    if (rngA.chance(0.1)) addAccount('person', p.person_id, p.persona === '醫師工程師' ? '外幣' : '活期儲蓄', p.city, isNew ? open : startMs - rngA.int(200, 15 * 365) * DAY, isNew);
  }
  for (const c of companies) {
    const founded = parseDate(c.founded_date);
    const open = Math.max(founded + rngA.int(1, 20) * DAY, startMs - 20 * 365 * DAY);
    const isNew = open > startMs - 45 * DAY;
    if (c.industry === '境外公司') {
      addAccount('company', c.company_id, 'OBU', c.city, open, isNew);
    } else {
      addAccount('company', c.company_id, '支票存款', c.city, open, isNew);
      if (rngA.chance(0.6)) addAccount('company', c.company_id, '活期儲蓄', c.city, open, isNew);
    }
    if (c.industry === '貿易' || c.industry === '境外公司' || rngA.chance(0.1)) addAccount('company', c.company_id, '外幣', c.city, open, isNew);
  }

  // 貸款：一部分有固定收入的人有房貸或信貸（S12 的大額提前還款從這裡挑）。
  const rngL = Rng.sub(seed, 'loans');
  for (const p of persons) {
    if (newCustomers.has(p.person_id) || !['上班族', '公務員', '醫師工程師', '夜市攤商'].includes(p.persona)) continue;
    const open = startMs - rngL.int(200, 15 * 365) * DAY;
    if (rngL.chance(0.18)) {
      const a = addAccount('person', p.person_id, '房貸', p.city, open, false);
      a.loan_balance = Math.round(rngL.range(1_500_000, 9_000_000) / 1000) * 1000;
      a.channels = { online: false, atm: false };
    } else if (rngL.chance(0.1)) {
      const a = addAccount('person', p.person_id, '信貸', p.city, open, false);
      a.loan_balance = Math.round(rngL.range(100_000, 900_000) / 1000) * 1000;
      a.channels = { online: false, atm: false };
    }
  }

  // 靜止戶：從「不是主要帳戶、不是新戶」的帳戶裡挑，超過一年沒有交易。
  const firstOf = new Set<string>();
  const seen = new Set<string>();
  for (const a of accounts) {
    if (!seen.has(a.owner_id)) {
      seen.add(a.owner_id);
      firstOf.add(a.account_id);
    }
  }
  const candidates = accounts.filter((a) => !firstOf.has(a.account_id) && a.loan_balance === undefined && parseDate(a.open_date) < startMs - 400 * DAY);
  const nDormant = Math.max(1, Math.round(accounts.length * config.population.dormant_ratio));
  for (const a of rngA.sample(candidates, nDormant)) {
    a.status = '靜止戶';
    const last = Math.max(parseDate(a.open_date) + 30 * DAY, startMs - rngA.int(366, 5 * 365) * DAY);
    a.last_activity_before_start = twDate(last);
  }

  // 假制裁名單：挑 0.05%（至少 3 筆）的人物或法人，部分名字做拼寫變化。
  const rngW = Rng.sub(seed, 'watchlist');
  const nList = Math.max(3, Math.round((persons.length + companies.length) * 0.0005));
  const watchlist: WatchlistEntry[] = [];
  for (let i = 0; i < nList; i++) {
    const usePerson = rngW.chance(0.7);
    const base = usePerson ? rngW.pick(persons).name : rngW.pick(companies).name;
    let listed = base.replace(FICTIONAL, '');
    if (rngW.chance(0.4)) {
      const chars = listed.split('');
      const pos = rngW.int(0, chars.length - 1);
      chars[pos] = rngW.pick(GIVEN);
      listed = chars.join('');
    }
    watchlist.push({ entry_id: `W${String(i + 1).padStart(4, '0')}`, listed_name: listed + FICTIONAL, kind: usePerson ? 'person' : 'company' });
  }

  return { persons, companies, accounts, countries, watchlist, households, employees, newCustomers };
}

function personRisk(p: Person, year: number): RiskRating {
  const age = year - p.birth_year;
  if (p.persona === '無業' && age < 40) return '高';
  if (p.persona === '夜市攤商' || p.persona === '外籍移工') return '中';
  return '低';
}
