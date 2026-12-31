// 憲法工坊 T03：條文與史料檢查本身的測試。正式條文要全部通過，壞資料要被擋下。
// 史料測試只用下面的假資料，不讀 research/claims.json。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allSign, load } from '../tools/check-factions.mjs';
import { ROOT, loadContent, runChecks, validateClauses, validatePresets, validateResearch } from '../tools/validate.mjs';

const fresh = () => structuredClone(loadContent());
const msgs = (errs) => errs.map((e) => `${e.file} ${e.msg}`).join('\n');
const clauseOf = (c, id) => c.clauses.find(({ data }) => data.id === id).data;
const opt = (c, id, option) => clauseOf(c, id).options.find((o) => o.option === option);

test('正式條文全部通過', () => {
  assert.deepEqual(validateClauses(loadContent()), []);
});

test('loophole、benefit、cost 缺欄位、空字串、只有空白都會失敗', () => {
  for (const k of ['loophole', 'benefit', 'cost']) {
    const missing = fresh();
    delete opt(missing, 'emergency', 'none')[k];
    assert.match(msgs(validateClauses(missing)), new RegExp(`缺少欄位 ${k}`));

    const empty = fresh();
    opt(empty, 'emergency', 'none')[k] = '';
    assert.match(msgs(validateClauses(empty)), /不可為空/);

    const blank = fresh();
    opt(blank, 'emergency', 'none')[k] = '   ';
    assert.match(msgs(validateClauses(blank)), /格式不符/);
  }
});

test('每個選項都要有 traits 與 limits，數值超出範圍會失敗', () => {
  const c = fresh();
  opt(c, 'amend', 'simple').traits.speed = 4;
  assert.match(msgs(validateClauses(c)), /不可大於 3/);

  const d = fresh();
  opt(d, 'amend', 'simple').limits.max_months = 0;
  assert.match(msgs(validateClauses(d)), /不可小於 1/);
});

test('不存在的 actor 會失敗，grants 不可用 any', () => {
  const c = fresh();
  opt(c, 'amend', 'simple').grants[0].actor = 'ghost';
  assert.match(msgs(validateClauses(c)), /actor ghost 不在 catalog.actors/);

  const d = fresh();
  opt(d, 'amend', 'simple').grants[0].actor = 'any';
  assert.match(msgs(validateClauses(d)), /actor any 不在 catalog.actors/);
});

test('不存在的 action 會失敗', () => {
  const c = fresh();
  opt(c, 'amend', 'simple').grants[0].action = 'no_such_action';
  assert.match(msgs(validateClauses(c)), /action no_such_action 不在 catalog.actions/);
});

test('不存在的條件（needs 與 when）、不存在的欄位、不存在的選項都會失敗', () => {
  const needs = fresh();
  opt(needs, 'amend', 'simple').grants[0].needs = ['ghost_condition'];
  assert.match(msgs(validateClauses(needs)), /條件 ghost_condition 不在 catalog.conditions/);

  const when = fresh();
  opt(when, 'noconf', 'simple').vague[0].when = ['ghost_condition'];
  assert.match(msgs(validateClauses(when)), /條件 ghost_condition 不在 catalog.conditions/);

  const notWhen = fresh();
  opt(notWhen, 'dissolve', 'none').bans[0].when = ['not:ghost_condition'];
  assert.match(msgs(validateClauses(notWhen)), /條件 ghost_condition 不在 catalog.conditions/);

  const badOption = fresh();
  opt(badOption, 'noconf', 'simple').vague[0].when = ['system=monarchy'];
  assert.match(msgs(validateClauses(badOption)), /system 沒有選項 monarchy/);

  const badField = fresh();
  opt(badField, 'noconf', 'simple').vague[0].when = ['ghost=presidential'];
  assert.match(msgs(validateClauses(badField)), /欄位 ghost 不存在/);

  const ok = fresh();
  opt(ok, 'noconf', 'simple').vague[0].when = ['not:system=presidential'];
  assert.deepEqual(validateClauses(ok), []);
});

test('action 放錯欄位會失敗', () => {
  const c = fresh();
  opt(c, 'dissolve', 'none').bans[0].action = 'appoint_judges';
  assert.match(msgs(validateClauses(c)), /action appoint_judges 的 field 是 courts，應為 dissolve/);
});

test('baseline 的不存在 action 會失敗', () => {
  const c = fresh();
  c.baseline.data.grants[0].action = 'no_such_action';
  assert.match(msgs(validateClauses(c)), /content\/baseline.json baseline grants\[0\]: action no_such_action/);
});

test('option 的 id 不符或 option 重複會失敗', () => {
  const c = fresh();
  opt(c, 'courts', 'commission').id = 'system';
  assert.match(msgs(validateClauses(c)), /id system 應為 courts/);

  const d = fresh();
  clauseOf(d, 'courts').options[1].option = 'executive';
  assert.match(msgs(validateClauses(d)), /option 重複：executive/);
});

test('選項少於兩個會失敗', () => {
  const c = fresh();
  clauseOf(c, 'amend').options.length = 1;
  assert.match(msgs(validateClauses(c)), /至少 2 項/);
});

// ---- 史料（假資料）

const fakeResearch = () => ({
  sources: [
    { source_id: 'S-001', title: '甲', author: null, published_year: null, source_type: 'other', url: 'https://example.org/a', accessed: '2026-01-01', read: 'abstract', notes: null },
    { source_id: 'S-002', title: '乙', author: '某人', published_year: 2000, source_type: 'academic', url: 'http://example.org/b', accessed: '2026-01-02', read: 'full', notes: null },
  ],
  claims: [
    { claim_id: 'C-001', topic: 'emergency', stance: 'supports', statement: '甲說', source_id: 'S-001', locator: null, excerpt: null, conflicts_with: ['C-002'] },
    { claim_id: 'C-002', topic: 'emergency', stance: 'disputes', statement: '乙說', source_id: 'S-002', locator: 'p.3', excerpt: '短句', conflicts_with: ['C-001'] },
  ],
});

test('假的史料資料通過', () => {
  assert.deepEqual(validateResearch(fakeResearch()), []);
});

test('矛盾關係只寫單向會失敗', () => {
  const d = fakeResearch();
  d.claims[1].conflicts_with = [];
  assert.match(msgs(validateResearch(d)), /C-001 與 C-002 的矛盾關係只有單向/);
});

test('conflicts_with 指向不存在或自己的說法會失敗', () => {
  const missing = fakeResearch();
  missing.claims[0].conflicts_with = ['C-009'];
  assert.match(msgs(validateResearch(missing)), /指向不存在的 C-009/);

  const self = fakeResearch();
  self.claims[0].conflicts_with = ['C-001'];
  assert.match(msgs(validateResearch(self)), /指向自己/);
});

test('excerpt 超過 80 字會失敗，剛好 80 字通過', () => {
  const over = fakeResearch();
  over.claims[0].excerpt = '字'.repeat(81);
  assert.match(msgs(validateResearch(over)), /excerpt 超過 80 字/);

  const exact = fakeResearch();
  exact.claims[0].excerpt = '字'.repeat(80);
  assert.deepEqual(validateResearch(exact), []);
});

test('來源不存在、編號重複、欄位格式錯誤都會失敗', () => {
  const noSource = fakeResearch();
  noSource.claims[0].source_id = 'S-009';
  assert.match(msgs(validateResearch(noSource)), /不在 sources 裡/);

  const dup = fakeResearch();
  dup.claims.push(structuredClone(dup.claims[0]));
  assert.match(msgs(validateResearch(dup)), /重複的 claim_id C-001/);

  const stance = fakeResearch();
  stance.claims[0].stance = 'neutral-ish';
  assert.match(msgs(validateResearch(stance)), /只能是 supports、disputes、qualifies、neutral/);

  const url = fakeResearch();
  url.sources[0].url = 'ftp://example.org/a';
  assert.match(msgs(validateResearch(url)), /格式不符/);
});

test('research/claims.json 不存在時 runChecks 只報這一個錯誤', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cw-t03-'));
  try {
    cpSync(join(ROOT, 'content'), join(dir, 'content'), { recursive: true });
    cpSync(join(ROOT, 'schema'), join(dir, 'schema'), { recursive: true });
    const errs = runChecks(dir);
    assert.equal(errs.length, 1, msgs(errs));
    assert.equal(errs[0].file, 'research/claims.json');
    assert.match(errs[0].msg, /不存在/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('加減值名稱打錯、派系分數指到不存在的選項、國情少一級都會失敗', () => {
  const c = fresh();
  opt(c, 'amend', 'simple').mods.ghost = 1;
  c.factions.factions.military.scores.amend = { ghost: 1 };
  c.contexts.axes.army.levels.pop();
  const m = msgs(validateClauses(c));
  assert.match(m, /mods ghost 不在 catalog.mods/);
  assert.match(m, /military: amend 沒有選項 ghost/);
  assert.match(m, /army: 要剛好三級/);
});

test('T09：沒有任何條文、交換、模糊寫法能讓五派都簽；門檻放低就找得到', () => {
  const [data, options] = load();
  assert.equal(allSign(data, options), false);
  const easy = structuredClone(data);
  for (const f of Object.values(easy.factions)) f.accept -= 1;
  assert.equal(allSign(easy, options), true);
});

test('T14：預設憲法缺欄位、選項不存在、沒寫簡化處都會失敗', () => {
  const { clauses } = loadContent();
  const field = (option) => ({ option, articles: '第 1 條', says: '摘要', url: 'https://example.org/', fit: 'close', simplified: null });
  const good = {
    id: 'x', name: 'X', year: 1900, version: '1900', look: '看點', sources: [{ name: 'a', url: 'https://example.org/', language: 'zh', accessed: '2026-01-01' }],
    context: { division: 1, army: 1, economy: 1, old_guard: 1 }, context_note: '設定', unmodeled: ['某事'], disclaimer: '簡化',
    fields: Object.fromEntries(clauses.map(({ data }) => [data.id, field(data.options[0].option)])),
  };
  const run = (change) => { const d = structuredClone(good); change(d); return msgs(validatePresets([{ file: 'content/presets/x.json', data: d }], clauses)); };
  assert.equal(run(() => {}), '');
  assert.match(run((d) => { delete d.fields.amend; }), /缺少欄位 amend/);
  assert.match(run((d) => { d.fields.amend.option = 'ghost'; }), /amend 沒有選項 ghost/);
  assert.match(run((d) => { d.fields.amend.fit = 'partial'; }), /簡化掉什麼/);
  assert.match(run((d) => { d.fields.amend.articles = ''; }), /不可為空|格式不符/);
});
