// 組閣拼圖快照檢查的測試。用虛構資料，不含真實政黨。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, loadContent } from '../tools/validate.mjs';

const FILE = 'content/snapshots/fiction-a.json';

const SOURCES = [
  { id: 'S001', title: '虛構官方名冊', publisher: '虛構國會', url: 'https://example.org/s001', published: '2025-01-10', accessed: '2025-01-12', type: 'official' },
  { id: 'S002', title: '虛構黨聲明', publisher: '虛構黨', url: 'https://example.org/s002', published: null, accessed: '2025-01-12', type: 'party' },
];

// 合法的虛構快照：A、B 同屬 bloc-x，C 與無黨籍獨立；elected 與 sitting 都是 10。
const GOOD = {
  id: 'fiction-a',
  country: 'de',
  title: '虛構國會（測試用）',
  as_of: '2025-03-01',
  status: 'settled',
  last_verified: '2025-03-05',
  seats: { statutory: 10, elected: 10, sitting: 10, basis: 'elected', source_ids: ['S001'] },
  blocs: [
    { id: 'bloc-x', name: '虛構聯盟甲', name_orig: 'Alpha Bloc', abbr: 'AB', play_as: 'one', source_ids: ['S001'] },
  ],
  actors: [
    { id: 'party-a', name: '甲黨', name_orig: 'Party A', abbr: 'A', kind: 'party', bloc: 'bloc-x', elected: 4, sitting: 4, source_ids: ['S001'] },
    { id: 'party-b', name: '乙黨', name_orig: 'Party B', abbr: 'B', kind: 'party', bloc: 'bloc-x', elected: 3, sitting: 3, source_ids: ['S001'] },
    { id: 'party-c', name: '丙黨', name_orig: 'Party C', abbr: 'C', kind: 'party', bloc: null, elected: 2, sitting: 2, source_ids: ['S001'] },
    { id: 'ind-1', name: '無黨籍議員', name_orig: 'Independent', abbr: 'I', kind: 'unaffiliated', bloc: null, elected: 1, sitting: 1, source_ids: ['S001'] },
  ],
  disputes: [
    {
      subject: 'party-c',
      field: 'elected',
      values: [
        { value: 2, source_ids: ['S001'] },
        { value: 3, source_ids: ['S002'] },
      ],
      used: 2,
      reason: '採用官方名冊，理由為測試用',
    },
  ],
  support_counts: [
    { date: '2025-02-15', side: '甲', count: 4, basis: 'declared', note: '虛構的公開表態', source_ids: ['S002'] },
  ],
  rules: {
    majority_base: 'statutory',
    fallback: 'none',
    articles: [
      { instrument: '虛構憲法', article: '第1條', summary: '虛構條文摘要', source_ids: ['S001'] },
    ],
    not_modelled: ['虛構的不計項目'],
  },
  refusals: [
    {
      id: 'R001',
      from: 'party-a',
      to: 'party-c',
      level: 'never_coalition',
      scope: 'national',
      valid_from: '2025-01-01',
      valid_to: null,
      ended_by: null,
      kind: 'party_resolution',
      condition: null,
      issuer: '甲黨全國代表大會',
      summary: '甲黨全國代表大會表示，不與丙黨組成聯合政府',
      excerpt: '虛構原文',
      locator: '第3段',
      source_ids: ['S002'],
    },
  ],
  aftermath: [
    { date: '2025-04-01', summary: '虛構事件', source_ids: ['S002'] },
  ],
  corrections: [],
};

const wrap = (snap, { sources = SOURCES, file = FILE } = {}) => ({
  sources: structuredClone(sources),
  snapshots: [{ file, data: snap }],
});
const msgs = (errs) => errs.map((e) => e.msg).join('\n');

/** 複製 GOOD，改壞後確認至少有一個錯誤，且訊息符合 pattern。 */
function breaks(mutate, pattern, opts) {
  const snap = structuredClone(GOOD);
  mutate(snap);
  const errs = validate(wrap(snap, opts));
  assert.notEqual(errs.length, 0, '應該失敗');
  assert.match(msgs(errs), pattern);
}

test('合法的虛構快照通過', () => {
  assert.deepEqual(validate(wrap(structuredClone(GOOD))), []);
});

test('schema 不過時只回 schema 錯誤，不做後續檢查', () => {
  const snap = structuredClone(GOOD);
  snap.status = 'other';
  snap.seats.elected = 11; // 若後續檢查有跑，會出現席次總和錯誤
  const text = msgs(validate(wrap(snap)));
  assert.match(text, /只能是/);
  assert.doesNotMatch(text, /席次總和錯誤/);
});

test('id 與檔名不符', () => {
  breaks((s) => { s.id = 'fiction-b'; }, /id fiction-b 與檔名 fiction-a 不符/, { file: 'content/snapshots/fiction-a.json' });
});

test('actors 與 blocs 的 id 重複', () => {
  breaks((s) => { s.actors[2].id = 'bloc-x'; }, /actors 與 blocs 的 id 重複：bloc-x/);
});

test('refusals id 重複', () => {
  breaks((s) => { s.refusals.push(structuredClone(s.refusals[0])); }, /refusals id 重複：R001/);
});

test('sources id 重複', () => {
  const errs = validate(wrap(structuredClone(GOOD), { sources: [...SOURCES, SOURCES[0]] }));
  assert.match(msgs(errs), /來源 id 重複：S001/);
});

test('缺來源：席次的 source_ids 不在 sources.json', () => {
  breaks((s) => { s.seats.source_ids = ['S999']; }, /缺來源 S999/);
});

test('缺來源：巢狀的 source_ids（拒絕關係）不在 sources.json', () => {
  breaks((s) => { s.refusals[0].source_ids = ['S998']; }, /缺來源 S998/);
});

test('席次總和錯誤：各黨相加不等於總數', () => {
  breaks((s) => { s.actors[0].elected = 5; }, /席次總和錯誤：seats\.elected 為 10，各黨相加為 11/);
});

test('席次總和錯誤：sitting 總和不等於總數', () => {
  breaks((s) => { s.actors[1].sitting = 2; }, /席次總和錯誤：seats\.sitting 為 10，各黨相加為 9/);
});

test('席次總和錯誤：總數是 null 但某黨有數字', () => {
  breaks((s) => { s.seats.elected = null; }, /席次總和錯誤：seats\.elected 為 null，但 party-a 的 elected 為 4/);
});

test('席次總和錯誤：總數是數字但某黨是 null', () => {
  breaks((s) => { s.actors[0].sitting = null; }, /席次總和錯誤：seats\.sitting 為 10，但 party-a 的 sitting 為 null/);
});

test('席次總和錯誤：總數大於法定席次', () => {
  breaks((s) => { s.seats.statutory = 9; }, /席次總和錯誤：seats\.elected 為 10，大於法定席次 9/);
});

test('席次總和錯誤：basis 指定的欄位是 null', () => {
  breaks((s) => {
    s.seats.elected = null;
    s.actors.forEach((a) => { a.elected = null; });
  }, /席次總和錯誤：basis 為 elected，但 seats\.elected 為 null/);
});

test('日期不存在：as_of 是 2025-02-30', () => {
  breaks((s) => { s.as_of = '2025-02-30'; }, /日期不存在：\$\.as_of = 2025-02-30/);
});

test('日期不存在：巢狀的 valid_from 是非閏年的 2 月 29 日', () => {
  breaks((s) => { s.refusals[0].valid_from = '2025-02-29'; }, /日期不存在：\$\.refusals\[0\]\.valid_from/);
});

test('日期不存在：sources.json 的 published 是 4 月 31 日', () => {
  const sources = structuredClone(SOURCES);
  sources[1].published = '2025-04-31';
  const errs = validate(wrap(structuredClone(GOOD), { sources }));
  assert.match(msgs(errs), /日期不存在：\$\[1\]\.published/);
});

test('last_verified 早於 as_of', () => {
  breaks((s) => { s.last_verified = '2025-02-28'; }, /last_verified 2025-02-28 早於 as_of 2025-03-01/);
});

test('aftermath 日期不晚於 as_of', () => {
  breaks((s) => { s.aftermath[0].date = '2025-03-01'; }, /aftermath\[0\] 日期 2025-03-01 須晚於 as_of/);
});

test('actors 的 bloc 不存在', () => {
  breaks((s) => { s.actors[0].bloc = 'bloc-zzz'; }, /party-a 的 bloc bloc-zzz 不存在/);
});

test('聯盟成員少於兩個', () => {
  breaks((s) => { s.actors[1].bloc = null; }, /聯盟 bloc-x 只有 1 個成員，至少要 2 個/);
});

test('refusals 的 from 不存在', () => {
  breaks((s) => { s.refusals[0].from = 'ghost'; }, /refusals R001：from ghost 不存在/);
});

test('refusals 的 to 不存在', () => {
  breaks((s) => { s.refusals[0].to = 'ghost2'; }, /refusals R001：to ghost2 不存在/);
});

test('refusals 的 from 與 to 相同', () => {
  breaks((s) => { s.refusals[0].to = 'party-a'; }, /refusals R001：from 與 to 相同/);
});

test('refusals 的 from 與 to 是同一聯盟的兩黨', () => {
  breaks((s) => { s.refusals[0].to = 'party-b'; }, /refusals R001：from 與 to 屬於同一聯盟/);
});

test('refusals 的 from 是聯盟、to 是它自己的成員', () => {
  breaks((s) => { s.refusals[0].from = 'bloc-x'; s.refusals[0].to = 'party-a'; }, /refusals R001：from 與 to 屬於同一聯盟/);
});

test('refusals 的 valid_to 早於 valid_from', () => {
  breaks((s) => {
    s.refusals[0].valid_from = '2025-01-01';
    s.refusals[0].valid_to = '2024-12-31';
    s.refusals[0].ended_by = '虛構行動';
  }, /valid_to 2024-12-31 早於 valid_from 2025-01-01/);
});

test('refusals 的 valid_to 有值但 ended_by 為 null', () => {
  breaks((s) => {
    s.refusals[0].valid_to = '2025-02-01';
    s.refusals[0].ended_by = null;
  }, /valid_to 有值但 ended_by 為 null/);
});

test('refusals 的 valid_to 為 null 但 ended_by 有值', () => {
  breaks((s) => { s.refusals[0].ended_by = '虛構行動'; }, /valid_to 為 null 但 ended_by 有值/);
});

test('refusals 的 valid_from 晚於 as_of', () => {
  breaks((s) => { s.refusals[0].valid_from = '2025-03-02'; }, /valid_from 2025-03-02 晚於 as_of 2025-03-01/);
});

test('disputes 的主體不存在', () => {
  breaks((s) => { s.disputes[0].subject = 'ghost'; }, /disputes\[0\] 主體 ghost 不存在/);
});

test('disputes 的採用值不在 values 裡', () => {
  breaks((s) => { s.disputes[0].used = 9; }, /disputes\[0\] 採用值 9 不在 values 裡/);
});

test('disputes 的採用值與主體的欄位值不符', () => {
  breaks((s) => { s.disputes[0].used = 3; }, /disputes\[0\] 採用值 3 與 party-c 的 elected 值 2 不符/);
});

test('禁用詞「目前」「現在」出現在快照文字裡', () => {
  breaks((s) => { s.title = '目前的國會'; }, /含禁用詞「目前」：\$\.title/);
  breaks((s) => { s.rules.articles[0].summary = '現在的條文'; }, /含禁用詞「現在」/);
});

test('原文欄位（excerpt、locator、name_orig）不檢查禁用詞', () => {
  const snap = structuredClone(GOOD);
  snap.refusals[0].excerpt = '目前的原文';
  snap.refusals[0].locator = '現在的段落';
  snap.actors[0].name_orig = '現在';
  assert.deepEqual(validate(wrap(snap)), []);
});

test('actors 的 name 是「其他」', () => {
  breaks((s) => { s.actors[2].name = '其他'; }, /actors\[2\] 的 name 不可是「其他」/);
});

test('正式內容通過檢查', () => {
  assert.deepEqual(validate(loadContent()), []);
});
