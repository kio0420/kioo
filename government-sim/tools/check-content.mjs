#!/usr/bin/env node
// 檢查 content/policies/ 的所有政策卡。有任何錯誤就以非零狀態結束。
// 用法（在 repo 根目錄）：node government-sim/tools/check-content.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const GROUPS = ['labor', 'middle', 'youth', 'rural', 'public', 'business'];
const STATS = ['trust', 'economy', 'treasury', 'liberty', 'stability', 'checks'];
const TONES = ['support', 'wait', 'unhappy', 'angry'];
const LINES_PER_TONE = 10;
const QUOTA = { measure: 27, law: 14, reform: 4 };
const MIN_INCIDENTS = 80;
const AXES = ['economy', 'authority'];
const CATEGORIES = ['economy', 'labor', 'health', 'education', 'security', 'defense', 'environment', 'institution'];
/** 各層級允許的生效月數 */
const MONTHS = { measure: [0, 0], law: [3, 6], reform: [6, 12] };
const LIMITS = { effect: 10, lean: 5, reaction: 3, months: 24 };
const FIELDS = ['id', 'title', 'category', 'tier', 'description', 'implementationMonths', 'effects', 'mainAxis',
  'lean', 'reactions', 'delayed', 'requires', 'excludes', 'quotes'];

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isIntIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** DLC 卡：類別與 id 規則不同，生效月數較短（干涉行動要快），多了 dlc 與 act 欄位。 */
const DLC_IDS = ['diplomacy', 'war', 'arms', 'culture', 'rivalry', 'intel', 'office', 'local', 'bank', 'energy', 'census', 'court', 'rebels', 'develop', 'crime'];
const DLC_CATEGORIES = ['foreign', ...CATEGORIES];
const DLC_MONTHS = { measure: [0, 0], law: [1, 6], reform: [2, 12] };
const ACT_NUMBERS = ['prestige', 'exposure', 'opposition', 'fear', 'unrest', 'hatred', 'insurgency', 'embassy', 'lock', 'relation', 'rivalRelation', 'othersRelation', 'pact', 'prep', 'fleet', 'recognize', 'aid',
  'budget', 'boost', 'readiness', 'loyalty', 'guard', 'industry', 'scare', 'cap', 'size', 'bypass', 'resentment', 'flattery', 'officeExposure', 'authoritarian', 'ambition', 'ledger', 'capital', 'factions', 'stall',
  'tension', 'weariness', 'resistance', 'revanch', 'front', 'foe', 'pride',
  'intelCapacity', 'accuracy', 'intelExposure', 'autonomy', 'politicized', 'files', 'dirt', 'oversight', 'newChief',
  'partyFunds', 'org', 'donors', 'fame', 'dossier', 'allyMood', 'own', 'split',
  'culture', 'force', 'salience', 'cohesion', 'softPower',
  'localIdentity', 'localDemand', 'grievance', 'separatism', 'devolve', 'fiscalShare',
  'independence', 'reserves', 'speculation', 'inflation',
  'powerDemand', 'powerSubsidy', 'fuelPrice', 'standby',
  'fertility', 'pensionFund', 'contribution', 'benefit', 'retireAge', 'integration', 'nativism', 'workforce',
  'courtLegit', 'benchPrestige', 'judgeAge', 'pack', 'unseat', 'sway',
  'rebelStrength', 'rebelGrievance', 'frontControl', 'civilianHarm', 'rebelForeign', 'splinter',
  'champSize', 'champDebt', 'champClout', 'bankExposure', 'planRush',
  'crimeRate', 'gangPower', 'policeCap', 'policeClean', 'gangReach', 'crimeTies', 'crimeHarm', 'prisonCells'];
const ACT_TEXT = {
  power: ['north', 'ocean', 'east', 'best'],
  flag: ['hallstein', 'estrada', 'restraint', 'climate', 'diversified', 'sanction', 'finland', 'broadcast'],
  unflag: ['hallstein', 'estrada', 'restraint', 'climate', 'diversified', 'sanction', 'finland', 'broadcast'],
  op: ['coup', 'landing', 'storm', 'invasion', 'nofly', 'invite'],
  needs: ['occupation', 'regime-changed', 'pact', 'no-pact', 'hallstein', 'puppet'],
  project: ['sub', 'jet', 'shield', 'drones', 'cybercom', 'reserve', 'stealth', 'rivalair', 'coprod', 'g2g', 'fleet'],
  supplier: ['north', 'ocean', 'east', 'best', 'rival'],
  branch: ['army', 'navy', 'air', 'cyber', 'missile'],
  armsFlag: ['conscript', 'volunteer', 'selective', 'audit', 'lobby', 'austerity', 'native', 'fund', 'offset'],
  officeFlag: ['chief', 'nochief', 'personnel', 'directive', 'noBypass', 'squad', 'ghost', 'security', 'nsc', 'stamp', 'special', 'politburo', 'envoys', 'council', 'closed', 'hostage', 'offbooks', 'research'],
  warFlag: ['bonds', 'mobilize', 'censor', 'autonomy', 'pension', 'inquiry', 'rationing', 'martial', 'reconstruct', 'memorial', 'refuge', 'volunteers', 'coalition', 'wall', 'delay'],
  warNeed: ['war', 'peace', 'gained', 'lost'],
  works: ['curriculum', 'museum', 'film', 'truth', 'media'],
  cultureFlag: ['language', 'harshlanguage', 'bookban', 'censor', 'narrative', 'heritage', 'festival', 'pluralism', 'defenseed', 'archives'],
  rivalryFlag: ['publicfund', 'donorcap', 'primary', 'whip', 'quota', 'banned', 'jailed', 'debate', 'transparency', 'membership'],
  issue: ['economy', 'labor', 'health', 'education', 'security', 'defense', 'environment', 'institution', 'foreign'],
  intelFlag: ['expand', 'wiretap', 'realname', 'declassify', 'whistle', 'infra', 'term', 'antiinfil', 'pro', 'split', 'redteam', 'digital', 'informants', 'secret', 'hearing'],
  declare: ['status', 'claim', 'concede', 'regime'],
  localFlag: ['charter', 'equalize', 'bilingual', 'clarity', 'police', 'senate', 'ban', 'dialogue', 'transfer', 'federal'],
  localNeed: ['identity', 'demand', 'autonomy', 'takeover', 'left', 'unrest', 'party'],
  bankFlag: ['charter', 'target', 'deposit', 'tobin', 'discipline', 'indexation', 'swap', 'sterilize', 'constitution', 'supervise'],
  bankNeed: ['peg', 'float', 'printed', 'inflation', 'pressure', 'lowReserves', 'richReserves', 'hyper', 'controls', 'pliant'],
  buildPlant: ['coal', 'gas', 'nuclear', 'hydro', 'renew'],
  retirePlant: ['coal', 'gas', 'nuclear', 'hydro', 'renew'],
  energyFlag: ['feedin', 'carbonTax', 'efficiency', 'safety', 'grid', 'market', 'stockpile', 'phaseout', 'scrubber', 'climate', 'transition'],
  energyNeed: ['short', 'coal', 'nuclear', 'nuclearOk', 'pledge', 'fuelShock', 'subsidy'],
  quotaUp: ['work', 'skilled', 'guest', 'refugee'],
  quotaDown: ['work', 'skilled', 'guest', 'refugee'],
  censusFlag: ['childcare', 'parental', 'housing', 'points', 'integrate', 'guestlaw', 'asylum', 'border', 'silver', 'fundreform', 'unified', 'autoadjust', 'citizenship'],
  censusNeed: ['aging', 'deficit', 'broke', 'shortage', 'refugees', 'guests', 'backlash', 'lowBirth', 'settled'],
  courtFlag: ['threshold', 'term12', 'queue', 'override', 'selection', 'reasonable', 'transparency', 'ethics', 'access', 'budget', 'entrench', 'charter', 'abolish'],
  courtNeed: ['lowLegit', 'quiet', 'vacancy', 'ruling', 'case', 'struck', 'hostile', 'aged', 'attacked', 'packable', 'notDemocracy'],
  courtFill: ['loyal', 'respected'],
  rebelFlag: ['terror', 'martial', 'land', 'militia', 'border', 'amnesty', 'reintegrate', 'party', 'develop', 'joint', 'monitors', 'reparation', 'entrench', 'total', 'autonomy', 'villages', 'truth'],
  rebelNeed: ['front', 'fighting', 'bigFront', 'leader', 'ceasefire', 'peace', 'agreement', 'disarm', 'harm', 'foreign'],
  planStart: ['epz', 'park', 'heavy', 'tariff', 'transfer', 'defense'],
  newChampion: ['factory', 'tech', 'service'],
  developFlag: ['fair', 'donation', 'limit', 'fdi', 'privatize', 'sme', 'reformed'],
  developNeed: ['plan', 'slot', 'champion', 'room', 'chaebol', 'debt', 'exposure', 'tech', 'soe', 'crony', 'partner', 'fragile'],
  crimeFlag: ['emergency', 'hooligan', 'special', 'bar', 'vote', 'oversight', 'courts', 'jobs', 'drugwar', 'harmreduce', 'laundering', 'agency', 'reformed', 'safety', 'prosecutor', 'takeover'],
  crimeNeed: ['crime', 'gangs', 'ties', 'reach', 'dirty', 'exception', 'crowded', 'captured', 'harm', 'noException'],
  mark: ['chief', 'nochief', 'personnel', 'directive', 'noBypass', 'squad', 'ghost', 'security', 'nsc', 'stamp', 'special', 'politburo', 'envoys', 'council', 'closed', 'hostage', 'offbooks', 'research'],
};

/** 回傳錯誤訊息陣列；空陣列代表全部通過。dlc 為 true 時檢查 content/dlc/ 的 DLC 卡。 */
export function checkPolicies(cards, { dlc = false } = {}) {
  if (!Array.isArray(cards)) return ['政策檔必須是陣列'];
  const errors = [];
  const ids = new Set();
  const titles = new Set();

  cards.forEach((card, index) => {
    if (!isObject(card)) { errors.push(`第 ${index + 1} 張：不是物件`); return; }
    const where = isText(card.id) ? card.id : `第 ${index + 1} 張`;
    const expect = (ok, message) => { if (!ok) errors.push(`${where}：${message}`); };

    const onlyKeys = (value, allowed, label) => {
      if (!isObject(value)) { expect(false, `${label} 必須是物件`); return false; }
      for (const key of Object.keys(value)) expect(allowed.includes(key), `${label} 有不認得的欄位 ${key}`);
      return true;
    };
    const numbers = (value, allowed, limit, label) => {
      if (!onlyKeys(value, allowed, label)) return;
      for (const [key, n] of Object.entries(value)) {
        expect(isIntIn(n, -limit, limit), `${label}.${key} 必須是 -${limit} 到 ${limit} 的整數`);
      }
    };
    const outcome = (value, label) => {
      if (!onlyKeys(value, ['effects', 'reactions', 'eventWeight', 'forMonths'], label)) return;
      expect('effects' in value || 'reactions' in value || 'eventWeight' in value, `${label} 沒有任何效果`);
      if ('effects' in value) numbers(value.effects, STATS, LIMITS.effect, `${label}.effects`);
      if ('reactions' in value) numbers(value.reactions, GROUPS, LIMITS.reaction, `${label}.reactions`);
      if ('eventWeight' in value) {
        const weights = isObject(value.eventWeight) ? Object.values(value.eventWeight) : [];
        expect(weights.length > 0 && weights.every((w) => typeof w === 'number' && w > 0 && w <= 5),
          `${label}.eventWeight 必須是大於 0、不超過 5 的倍數`);
      }
      expect(('eventWeight' in value) === ('forMonths' in value), `${label} 的 eventWeight 與 forMonths 必須同時出現`);
      if ('forMonths' in value) expect(isIntIn(value.forMonths, 1, LIMITS.months), `${label}.forMonths 超出範圍`);
    };

    for (const field of FIELDS) expect(field in card, `缺少欄位 ${field}`);
    onlyKeys(card, [...FIELDS, 'scene', 'crisis', 'relief', ...(dlc ? ['dlc', 'act'] : [])], '卡片');
    if (dlc) {
      expect(DLC_IDS.includes(card.dlc), `不認得的 DLC ${card.dlc}`);
      if (onlyKeys(card.act, [...ACT_NUMBERS, ...Object.keys(ACT_TEXT)], 'act')) {
        for (const key of ACT_NUMBERS) if (key in card.act) expect(Number.isInteger(card.act[key]) && Math.abs(card.act[key]) <= 40, `act.${key} 必須是 -40 到 40 的整數`);
        for (const [key, allowed] of Object.entries(ACT_TEXT)) if (key in card.act) expect(allowed.includes(card.act[key]), `act.${key} 不認得：${card.act[key]}`);
      }
    }
    if ('scene' in card) expect(isText(card.scene), 'scene 不能空白');

    expect((dlc ? DLC_CATEGORIES : CATEGORIES).includes(card.category), `不認得的類別 ${card.category}`);
    expect(Object.hasOwn(MONTHS, card.tier), `不認得的層級 ${card.tier}`);
    if (dlc) expect(new RegExp(`^dlc-${card.dlc}-${card.tier}-\\d{3}$`).test(card.id), 'DLC 卡的 id 必須是「dlc-DLC-層級-三位數」');
    else if ('crisis' in card) {
      expect(new RegExp(`^crisis-${card.crisis}-\\d$`).test(card.id), '應變卡的 id 必須是「crisis-危機-編號」');
      expect(card.tier === 'measure' && isIntIn(card.relief, 1, 2), '應變卡必須是措施，relief 是 1 或 2');
    } else expect(new RegExp(`^${card.category}-${card.tier}-\\d{3}$`).test(card.id), 'id 必須是「類別-層級-三位數」');
    expect(!ids.has(card.id), 'id 重複');
    ids.add(card.id);
    expect(isText(card.title), 'title 不能空白');
    expect(!titles.has(card.title), `標題重複：${card.title}`);
    titles.add(card.title);
    expect(isText(card.description), 'description 不能空白');

    if (Object.hasOwn(MONTHS, card.tier)) {
      const [lo, hi] = (dlc ? DLC_MONTHS : MONTHS)[card.tier];
      expect(isIntIn(card.implementationMonths, lo, hi), `implementationMonths 必須在 ${lo} 到 ${hi} 之間`);
    }
    numbers(card.effects, STATS, LIMITS.effect, 'effects');
    numbers(card.reactions, GROUPS, LIMITS.reaction, 'reactions');
    numbers(card.lean, AXES, LIMITS.lean, 'lean');
    if (isObject(card.lean)) {
      for (const axis of AXES) expect(axis in card.lean, `lean 缺少 ${axis}`);
      const moves = AXES.some((axis) => card.lean[axis] !== 0);
      if (card.mainAxis === null) expect(!moves, '有傾向變化時必須指定 mainAxis');
      else expect(AXES.includes(card.mainAxis) && card.lean[card.mainAxis] !== 0, 'mainAxis 必須指向有變化的傾向軸');
    }

    if (Array.isArray(card.delayed)) {
      card.delayed.forEach((d, i) => {
        const label = `delayed[${i}]`;
        if (!onlyKeys(d, ['afterMonths', 'repeatMonths', 'if', 'then', 'else'], label)) return;
        expect(isIntIn(d.afterMonths, 0, LIMITS.months), `${label}.afterMonths 超出範圍`);
        if ('repeatMonths' in d) expect(isIntIn(d.repeatMonths, 1, LIMITS.months), `${label}.repeatMonths 超出範圍`);
        outcome(d.then, `${label}.then`);
        if ('else' in d) {
          expect('if' in d, `${label} 有 else 卻沒有 if`);
          outcome(d.else, `${label}.else`);
        }
        if ('if' in d && onlyKeys(d.if, ['stat', 'gte', 'lt'], `${label}.if`)) {
          expect(STATS.includes(d.if.stat), `${label}.if.stat 不認得`);
          const bounds = ['gte', 'lt'].filter((k) => k in d.if);
          expect(bounds.length > 0 && bounds.every((k) => Number.isFinite(d.if[k])), `${label}.if 需要數字 gte 或 lt`);
        }
      });
    } else expect(false, 'delayed 必須是陣列');

    if (onlyKeys(card.quotes, ['support', 'oppose'], 'quotes')) {
      expect(isText(card.quotes.support) && isText(card.quotes.oppose), 'quotes 需要支持與反對各一句');
    }
  });

  // 引用其他卡片的欄位，等全部 id 收齊才檢查。
  for (const card of cards.filter(isObject)) {
    for (const field of ['requires', 'excludes']) {
      if (!Array.isArray(card[field])) { errors.push(`${card.id}：${field} 必須是陣列`); continue; }
      for (const ref of card[field]) {
        if (!ids.has(ref) || ref === card.id) errors.push(`${card.id}：${field} 指向無效的 ${ref}`);
      }
    }
  }
  return errors;
}

const content = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const readList = (file) => JSON.parse(fs.readFileSync(path.join(content, file), 'utf8'));
/** 危機應變卡，格式和政策卡相同。 */
export const loadCrisisCards = () => readList('crises.json');
export const loadIncidents = () => readList('incidents.json');

/** 檢查突發事件。 */
export function checkIncidents(incidents) {
  const errors = [];
  const ids = new Set();
  for (const x of incidents) {
    const expect = (ok, message) => { if (!ok) errors.push(`事件 ${x.id}：${message}`); };
    expect(/^[a-z]+$/.test(x.id) && !ids.has(x.id), 'id 必須是不重複的小寫英文');
    ids.add(x.id);
    expect(isText(x.title) && isText(x.text) && isText(x.scene), '標題、內文與插圖不能空白');
    expect(Array.isArray(x.choices) && x.choices.length >= 2, '至少要有兩個選項');
    for (const c of x.choices ?? []) {
      const { effects = {}, reactions = {} } = c.outcome ?? {};
      expect(isText(c.label), '選項沒有文字');
      expect(Object.keys(effects).length + Object.keys(reactions).length > 0, `「${c.label}」沒有任何影響`);
      expect(Object.entries(effects).every(([k, n]) => STATS.includes(k) && isIntIn(n, -LIMITS.effect, LIMITS.effect))
        && Object.entries(reactions).every(([k, n]) => GROUPS.includes(k) && isIntIn(n, -LIMITS.reaction, LIMITS.reaction)), `「${c.label}」的數值不正確`);
      expect(c.capital === undefined || isIntIn(c.capital, 1, 5), `「${c.label}」的政治資本不正確`);
    }
  }
  return errors;
}

export const loadVoices = () => readList('voices/standard.json');

/** 通用民意：六個群體、四種語氣，各 LINES_PER_TONE 句，全部不重複。 */
export function checkVoices(voices) {
  const errors = [];
  const seen = new Set();
  for (const group of GROUPS) for (const tone of TONES) {
    const lines = voices[group]?.[tone];
    if (!Array.isArray(lines) || lines.length !== LINES_PER_TONE) errors.push(`民意 ${group}.${tone}：必須有 ${LINES_PER_TONE} 句`);
    for (const line of Array.isArray(lines) ? lines : []) {
      if (!isText(line) || seen.has(line)) errors.push(`民意 ${group}.${tone}：空白或重複：${line}`);
      seen.add(line);
    }
  }
  return errors;
}

/** 題庫完成後的規模：八類各 45 張，27 項措施、14 張法案、4 項改革。 */
export function checkTotals(cards, incidents) {
  const errors = [];
  for (const category of CATEGORIES) for (const [tier, need] of Object.entries(QUOTA)) {
    const count = cards.filter((c) => c.category === category && c.tier === tier).length;
    if (count !== need) errors.push(`${category} 的 ${tier} 有 ${count} 張，應該是 ${need} 張`);
  }
  if (incidents.length < MIN_INCIDENTS) errors.push(`突發事件只有 ${incidents.length} 則，至少要 ${MIN_INCIDENTS} 則`);
  return errors;
}

/** content/dlc/ 的 DLC 卡。 */
export function loadDlcPolicies() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content', 'dlc');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

export function loadPolicies() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content', 'policies');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
    const cards = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!Array.isArray(cards)) throw new Error(`${f} 必須是陣列`);
    return cards;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cards = loadPolicies();
  const crises = loadCrisisCards();
  const incidents = loadIncidents();
  const dlcCards = loadDlcPolicies();
  const errors = [...checkPolicies([...cards, ...crises]), ...checkPolicies(dlcCards, { dlc: true }), ...checkIncidents(incidents), ...checkVoices(loadVoices()), ...checkTotals(cards, incidents)];
  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`檢查通過：政策卡 ${cards.length} 張、危機應變卡 ${crises.length} 張、DLC 卡 ${dlcCards.length} 張、突發事件 ${incidents.length} 則、通用民意 ${GROUPS.length * TONES.length * LINES_PER_TONE} 句`);
  }
}
