// what-if 推演的純邏輯測試（public/ancient-world/whatif-core.js）。
// 執行：node --test scripts/ancient-world-whatif.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = root + 'public/ancient-world/';
// package.json 是 "type": "module"，這個瀏覽器腳本不能直接 require；包成函式在同一個 realm 執行
const mod = { exports: {} };
vm.runInThisContext('(function (module) {' + fs.readFileSync(dir + 'whatif-core.js', 'utf8') + '\n})')(mod);
const C = mod.exports;
const polities = JSON.parse(fs.readFileSync(dir + 'data/polities.json', 'utf8'));
const events = JSON.parse(fs.readFileSync(dir + 'data/events.json', 'utf8'));

test('parseYear', () => {
  assert.equal(C.parseYear('-200'), -200);
  assert.equal(C.parseYear('西元前200年冬'), -200);
  assert.equal(C.parseYear('前 200'), -200);
  assert.equal(C.parseYear('200 BC'), -200);
  assert.equal(C.parseYear('－２００'), -200);
  assert.equal(C.parseYear('西元 25 年'), 25);
  assert.equal(C.parseYear('-200（西元前200年）'), -200);
  assert.equal(C.parseYear(0), null);
  assert.equal(C.parseYear('0'), null);
  assert.equal(C.parseYear('不知道'), null);
  assert.equal(C.parseYear(null), null);
});

test('splitThinking', () => {
  assert.deepEqual(C.splitThinking('<think>想一想</think>\n【年份】-200'), { thinking: '想一想', content: '【年份】-200', pending: false });
  assert.deepEqual(C.splitThinking('想一想</think>答案'), { thinking: '想一想', content: '答案', pending: false });
  assert.equal(C.splitThinking('<think>還在想').pending, true);
  assert.equal(C.splitThinking('<think>還在想').content, '');
  assert.equal(C.splitThinking('沒有思考').content, '沒有思考');
});

const SAMPLE = `【年份】-200
【經過】
冬十月，漢軍前鋒抵達平城。

冒頓單于佯敗北撤。
【各方反應】
- 冒頓單于：調集四十萬騎包圍白登山
- **陳平**：建議以厚禮賄賂閼氏
【局勢】漢軍被圍七日，糧草將盡。
【狀態】
- 兵力：約三十二萬（前鋒被圍）
- 糧草：七日
【選項】
1. 派陳平私下見閼氏
2. **集中精兵突圍**
3. 死守待援
【摘要】劉邦被圍白登，陳平獻計。`;

test('parseResponse：照格式的回覆', () => {
  const p = C.parseResponse(SAMPLE);
  assert.equal(p.ok, true);
  assert.equal(p.year, -200);
  assert.match(p.sections['經過'], /平城[\s\S]*北撤/);
  assert.deepEqual(p.reactions[1], { k: '陳平', v: '建議以厚禮賄賂閼氏' });
  assert.deepEqual(p.status.map((x) => x.k), ['兵力', '糧草']);
  assert.deepEqual(p.options, ['派陳平私下見閼氏', '集中精兵突圍', '死守待援']);
  assert.equal(p.summary, '劉邦被圍白登，陳平獻計。');
});

test('parseResponse：簡體標題、Markdown 標題、冒號', () => {
  const p = C.parseResponse('## 【年份】\n西元前199年\n**【经过】**：和親成立。\n### 【选项】\n1. 休養生息');
  assert.equal(p.year, -199);
  assert.equal(p.sections['經過'], '和親成立。');
  assert.deepEqual(p.options, ['休養生息']);
  assert.equal(p.ok, true);
});

test('parseResponse：沒照格式', () => {
  const p = C.parseResponse('漢軍被圍了。');
  assert.equal(p.ok, false);
  assert.equal(p.year, null);
  assert.deepEqual(p.options, []);
});

test('SSE 串流解析：任意切塊、[DONE]、reasoning', () => {
  const lines = [
    'data: {"choices":[{"delta":{"reasoning_content":"想"}}]}',
    'data: {"choices":[{"delta":{"content":"【年份】"}}]}',
    'data: {"choices":[{"delta":{"content":"-200"},"finish_reason":"stop"}]}',
    ': keep-alive',
    'data: [DONE]',
  ].join('\n\n') + '\n\n';
  for (const size of [1, 3, 7, 1000]) {
    let content = '', reasoning = '', done = false, finish = null;
    const sse = C.createSSEParser((obj, end) => {
      if (end) { done = true; return; }
      const d = C.deltaOf(obj);
      content += d.content; reasoning += d.reasoning; if (d.finish) finish = d.finish;
    });
    for (let i = 0; i < lines.length; i += size) sse.push(lines.slice(i, i + size));
    sse.end();
    assert.equal(content, '【年份】-200');
    assert.equal(reasoning, '想');
    assert.equal(finish, 'stop');
    assert.equal(done, true);
  }
  assert.equal(C.deltaOf({ error: { message: 'No models loaded' } }).error, 'No models loaded');
  assert.equal(C.deltaOf({ choices: [{ message: { content: '整段' } }] }).content, '整段');
});

test('normalizeBase', () => {
  assert.equal(C.normalizeBase('http://localhost:1234'), 'http://localhost:1234/v1');
  assert.equal(C.normalizeBase('localhost:1234/v1/'), 'http://localhost:1234/v1');
  assert.equal(C.normalizeBase('http://127.0.0.1:1234/v1/chat/completions'), 'http://127.0.0.1:1234/v1');
  assert.equal(C.normalizeBase('https://api.example.com/v1'), 'https://api.example.com/v1');
});

test('buildMessages：角色輪流、舊回合換成前情提要', () => {
  const sys = 'SYS';
  const round = (i) => ({ decision: i ? '決定' + i : null, text: `【經過】第${i}回合\n【摘要】摘要${i}`, parsed: C.parseResponse(`【經過】第${i}回合\n【摘要】摘要${i}`) });
  const game = { system: sys, rounds: [] };
  let m = C.buildMessages(game, null, { noThink: true });
  assert.deepEqual(m.map((x) => x.role), ['system', 'user']);
  assert.match(m[1].content, /\/no_think$/);

  game.rounds = [round(0), round(1)];
  m = C.buildMessages(game, '新決定', { keepFull: 3 });
  assert.deepEqual(m.map((x) => x.role), ['system', 'user', 'assistant', 'user', 'assistant', 'user']);
  assert.match(m[3].content, /決定1/);
  assert.match(m[5].content, /新決定/);

  game.rounds = [0, 1, 2, 3, 4, 5].map(round);
  m = C.buildMessages(game, '新決定', { keepFull: 2 });
  const roles = m.map((x) => x.role);
  assert.deepEqual(roles, ['system', 'user', 'assistant', 'user', 'assistant', 'user']);
  assert.match(m[1].content, /前情提要[\s\S]*摘要0[\s\S]*決定1[\s\S]*摘要3[\s\S]*決定4/);
  assert.doesNotMatch(m[1].content, /摘要4/);
  assert.equal(m[2].content, game.rounds[4].text);
  assert.equal(m[4].content, game.rounds[5].text);
});

test('地圖資料：範圍、鄰國、提示詞', () => {
  const cov = C.coverageRange(polities);
  assert.ok(cov.min <= -500 && cov.max >= 500, JSON.stringify(cov));
  const setup = { year: -200, polityId: 'western_han', countryName: '西漢', role: '劉邦', realism: 'balanced' };
  const ref = C.buildReference(polities, events, setup);
  assert.equal(ref.me.p.id, 'western_han');
  assert.ok(ref.near.some((a) => a.p.id === 'xiongnu'), '匈奴應該是鄰國');
  assert.ok(!ref.near.some((a) => a.p.id === 'western_han'));
  assert.ok(ref.past.some((e) => e.year <= -200) && ref.future.every((e) => e.year > -200));
  const sys = C.buildSystemPrompt(setup, ref);
  for (const h of C.SECTIONS) assert.ok(sys.includes('【' + h + '】'), h);
  assert.ok(!/快照|Cliopatria/.test(sys), '地圖資料本身的說明不該交給模型');
  // 沒有選地圖上的政權（自己輸入）也能產生
  const free = C.buildReference(polities, events, { year: 1200, polityId: null });
  assert.equal(free.me, null);
  assert.ok(C.buildSystemPrompt({ year: 1200, countryName: '宋朝', role: '宰相' }, free).includes('宋朝'));
});

test('提示詞：起始月份、政體與元首', () => {
  const setup = { year: 1995, month: 3, polityId: 'japan', countryName: '日本', role: '村山富市（首相）', realism: 'balanced',
    gov: '國家（君主立憲制，議會內閣制）', leaderTitle: '天皇', leaders: [{ name: '明仁', reign: '1989年1月7日～2019年4月30日' }] };
  const sys = C.buildSystemPrompt(setup, {});
  assert.ok(sys.includes('西元 1995 年 3 月'), '起始月份');
  assert.ok(sys.includes('這一年的政體：國家（君主立憲制，議會內閣制）'));
  assert.ok(sys.includes('這一年的天皇：明仁（1989年1月7日～2019年4月30日）'));
  assert.ok(sys.includes('首相'), '提醒元首不一定掌權');
  // 沒有元首資料、沒有月份時不出現這些行
  const bare = C.buildSystemPrompt({ year: 1200, countryName: '宋朝', role: '宰相' }, {});
  assert.ok(!bare.includes('這一年的政體') && !bare.includes(' 月\n'));
});

test('toMarkdown', () => {
  const md = C.toMarkdown({ setup: { year: -200, countryName: '西漢', role: '劉邦' }, rounds: [{ decision: null, text: '開場' }, { decision: '突圍\n快', text: '結果' }] });
  assert.match(md, /^# what-if 推演：西漢，劉邦/);
  assert.match(md, /> 我的決定：突圍\n> 快/);
});

test('1500 年以後的分檔：併進來後年份接得上、範圍到 2000 年', () => {
  const all = JSON.parse(JSON.stringify(polities));
  const before = all.length;
  let added = 0;
  for (const f of C.POLITY_CHUNKS) added += C.mergePolities(all, JSON.parse(fs.readFileSync(dir + f, 'utf8')));
  assert.equal(all.length, before + added);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length, 'id 不該重複');
  for (const p of all) {
    p.periods.forEach((q, j) => {
      assert.ok(q.start <= q.end && q.start >= p.start && q.end <= p.end, p.id + ' periods[' + j + ']');
      if (j) assert.ok(q.start > p.periods[j - 1].end, p.id + ' periods[' + j + '] 順序');
    });
  }
  // 同一份資料再併一次不會多出東西
  assert.equal(C.mergePolities(all, JSON.parse(fs.readFileSync(dir + C.POLITY_CHUNKS[0], 'utf8'))), 0);
  const cov = C.coverageRange(all);
  assert.ok(cov.min <= -500 && cov.max >= 1990, JSON.stringify(cov));
  const ids = (y) => C.activeAt(all, y).map((a) => a.p.id);
  assert.ok(ids(1700).includes('qing') && ids(1700).includes('ottoman'));
  assert.ok(ids(1650).includes('mughal'));
  assert.ok(ids(1990).includes('prc') && ids(1990).includes('usa'));
  // 跨過 1500 年的政權（明朝）在兩個檔裡的疆域接得上
  const ming = all.find((p) => p.id === 'ming');
  assert.ok(C.periodAt(ming, 1500) && C.periodAt(ming, 1501) && C.periodAt(ming, 1600));
});
