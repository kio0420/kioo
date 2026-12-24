// 資料結構。欄位名稱與規格書第 3 章一致。

export type Persona =
  | '上班族'
  | '公務員'
  | '夜市攤商'
  | '學生'
  | '退休'
  | '外籍移工'
  | '家管'
  | '無業'
  | '醫師工程師';

export const PERSONAS: Persona[] = ['上班族', '公務員', '夜市攤商', '學生', '退休', '外籍移工', '家管', '無業', '醫師工程師'];

export type Industry =
  | '餐飲'
  | '零售'
  | '貿易'
  | '營造'
  | '科技'
  | '不動產'
  | '珠寶銀樓'
  | '旅行社'
  | '非營利團體'
  | '境外公司';

export type CompanySize = '微型' | '小' | '中' | '大';
export type RiskRating = '低' | '中' | '高';

export interface Person {
  person_id: string;
  name: string;
  birth_year: number;
  occupation: string;
  persona: Persona;
  income_band: string;
  /** 開戶時申報的月收入（新臺幣元）。 */
  declared_monthly_income: number;
  city: string;
  address_id: string;
  phone_id: string;
  risk_rating: RiskRating;
  /** 雇主（行內法人）；沒有代表在行外公司上班或沒有工作。 */
  employer_id?: string;
}

export interface Company {
  company_id: string;
  name: string;
  industry: Industry;
  size: CompanySize;
  responsible_person: string;
  registered_country: string;
  founded_date: string;
  city: string;
  risk_rating: RiskRating;
}

export type AccountType = '活期儲蓄' | '支票存款' | '外幣' | 'OBU' | '房貸' | '信貸';
export type AccountStatus = '正常' | '靜止戶' | '警示帳戶' | '結清';

export interface Account {
  account_id: string;
  owner_type: 'person' | 'company';
  owner_id: string;
  type: AccountType;
  branch: string;
  open_date: string;
  status: AccountStatus;
  channels: { online: boolean; atm: boolean };
  /** 模擬開始前最後一次交易的日期（新戶為開戶日）。 */
  last_activity_before_start: string;
  /** 期初餘額（模擬開始時，新戶為 0 以外的開戶存入另計）。 */
  opening_balance: number;
  /** 貸款帳戶：模擬開始時的未償本金。 */
  loan_balance?: number;
}

export type Direction = 'IN' | 'OUT';
export type Channel = '臨櫃' | 'ATM' | '網銀' | '行動銀行' | '自動扣款' | 'SWIFT';
export type TxnType =
  | '現金存款'
  | '現金提款'
  | '轉帳'
  | '匯款'
  | '跨境匯款'
  | '刷卡繳款'
  | '貸款還款'
  | '票據'
  | '結匯';

export interface Txn {
  txn_id: string;
  /** epoch 毫秒；輸出檔寫成 +08:00 的 ISO 時間。 */
  ts: number;
  account_id: string;
  direction: Direction;
  amount: number;
  channel: Channel;
  txn_type: TxnType;
  counterparty_account?: string;
  counterparty_ext?: string;
  counterparty_country: string;
  operator_person_id?: string;
  /** 臨櫃交易的分行代號。 */
  branch?: string;
  memo: string;
  invoice_value?: number;
  market_value?: number;
  /** 貿易交易申報的商品類別。 */
  goods_category?: string;
  /** 跨境匯款電文上的對手戶名。 */
  counterparty_name?: string;
}

export interface Country {
  code: string;
  name: string;
  fatf_status: '一般' | '加強監督' | '高風險';
  secrecy_index: number;
  conflict_zone: boolean;
}

export interface WatchlistEntry {
  entry_id: string;
  listed_name: string;
  kind: 'person' | 'company';
}

export interface Instance {
  instance_id: string;
  scenario: string;
  name: string;
  difficulty: number;
  params: Record<string, unknown>;
  /** 涉案帳戶（不含被害人）。 */
  accounts: string[];
  /** 核心帳戶：主嫌、人頭或空殼公司。告警主體擁有其中之一才算「抓到」。 */
  core_accounts: string[];
  roles: Record<string, string>;
  /** 被害人帳戶（詐騙情境），不算涉案。 */
  victims?: string[];
  txn_ids: string[];
  total_amount: number;
  start: string;
  end: string;
}

export interface Decoy {
  decoy_id: string;
  type: string;
  name: string;
  mimics: string[];
  accounts: string[];
  txn_ids: string[];
  start: string;
  end: string;
}

export interface World {
  meta: WorldMeta;
  persons: Person[];
  companies: Company[];
  accounts: Account[];
  countries: Country[];
  watchlist: WatchlistEntry[];
  transactions: Txn[];
}

export interface GroundTruth {
  instances: Instance[];
  decoys: Decoy[];
}

export interface WorldMeta {
  generator: string;
  generator_version: string;
  world_name: string;
  seed: number;
  config_hash: string;
  start: string;
  end: string;
  months: number;
  counts: Record<string, number>;
  notes: string[];
}
