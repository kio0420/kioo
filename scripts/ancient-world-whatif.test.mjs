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

test('1500 年以後的分檔：併進來後年份接得上、範圍到 2025 年', () => {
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
  assert.ok(ids(2020).includes('south_sudan') && ids(2020).includes('serbia_republic') && ids(2025).includes('usa'));
  assert.ok(!ids(2020).includes('serbia_montenegro') && !ids(2010).includes('taliban'));
  // 跨過 1500 年的政權（明朝）在兩個檔裡的疆域接得上
  const ming = all.find((p) => p.id === 'ming');
  assert.ok(C.periodAt(ming, 1500) && C.periodAt(ming, 1501) && C.periodAt(ming, 1600));
});

test('parseTime / fmtTime / addMonths / compareTime', () => {
  assert.deepEqual(C.parseTime('1954 年 7 月'), { year: 1954, month: 7 });
  assert.deepEqual(C.parseTime('西元前 200 年 10 月'), { year: -200, month: 10 });
  assert.deepEqual(C.parseTime('-200 年 10 月'), { year: -200, month: 10 });
  assert.deepEqual(C.parseTime('西元前200年冬十月'), { year: -200, month: 10 });
  assert.deepEqual(C.parseTime('1954'), { year: 1954, month: null });
  assert.equal(C.parseTime('不知道'), null);
  assert.equal(C.fmtTime({ year: 1954, month: 7 }), '西元 1954 年 7 月');
  assert.deepEqual(C.addMonths({ year: 1954, month: 11 }, 3), { year: 1955, month: 2 });
  assert.deepEqual(C.addMonths({ year: -1, month: 11 }, 3), { year: 1, month: 2 }, '沒有 0 年');
  assert.ok(C.compareTime({ year: 1954, month: 5 }, { year: 1954, month: 7 }) < 0);
  assert.equal(C.compareTime({ year: 1954, month: null }, { year: 1954, month: 7 }), 0);
});

test('parseResponse：【時間】與舊紀錄的【年份】', () => {
  const p = C.parseResponse('【時間】1954 年 8 月\n【經過】越盟同意談判。');
  assert.equal(p.year, 1954);
  assert.equal(p.month, 8);
  assert.equal(C.parseResponse(SAMPLE).month, null);
});

// 使用者實際遇到的情況（簡化）：每回合都從「目前的真實局勢是」開始，局勢照抄，沒寫時間
const LOOP = [
  `【年份】1954
【經過】目前的真實局勢是：美國正處於冷戰時期，在東南亞地帶有駐軍。蘇聯擴張勢力範圍，並試圖影響國際事務。
【各方反應】
- 艾森豪：保持和平
【局勢】美國面臨的是冷戰時期，蘇聯正在擴張影響力；法屬印度支那的抗擊與美越關係的緊張是主要威脅；越南地區的軍事部署則為未來國際情勢提供了可能衝突的訊號。這段時期美國在東南亞地帶的行動將左右冷戰後期的走向。
【摘要】冷戰中的印度支那。`,
  `【經過】目前的真實局勢是：美國继续与苏联冷战，在越南地区部署军队。在艾森豪总统的推动下，美國政府开始尝试与越南民族解放军建立联系。
【各方反應】
- 苏联领导人：观望美越关系发展的动态。
【局勢】美國面臨的是冷戰時期與越南民族解放軍的關係，蘇聯在核心地帶擴張影響力；國際社會對越南問題的態度將決定美越外交進展的方向。這段時期美國政府的外交行動可能会影响冷戰後期的走向。
【摘要】美國接觸越南。`,
  `【時間】1954 年 8 月
【經過】國務院派出特使經香港轉往北越，和越盟的代表秘密會面。特使帶去的條件是美國不再增加對法援助，換取越盟承諾不讓中共駐軍。
【各方反應】
- 胡志明：願意談，但要求美國先公開表態支持越南獨立。
- 法國政府：察覺風聲，向華府抗議。
- 中共：派人到河內打聽美國提出了什麼。
【局勢】美法關係出現裂痕，日內瓦會議上法國的立場變得更強硬。越盟內部對要不要信任美國意見分歧，莫斯科開始懷疑河內兩面討好。
【摘要】美國特使秘密見越盟，法國抗議。`,
];

test('checkRound：抓到原地打轉、沒寫時間、簡體字', () => {
  const opening = { decision: null, text: LOOP[0], parsed: C.parseResponse(LOOP[0]) };
  const bad = C.parseResponse(LOOP[1]);
  const codes = C.checkRound([opening], bad, { year: 1954, month: 5 }, false).map((x) => x.code);
  assert.ok(codes.includes('time'), '沒寫時間');
  assert.ok(codes.includes('repeat'), '重複');
  assert.ok(codes.includes('lang'), '簡體字');
  const good = C.parseResponse(LOOP[2]);
  assert.deepEqual(C.checkRound([opening], good, { year: 1954, month: 5 }, false), [], '正常的回合不該被抓');
  // 時間倒退
  const back = C.parseResponse(LOOP[2].replace('1954 年 8 月', '1954 年 2 月'));
  assert.ok(C.checkRound([opening], back, { year: 1954, month: 5 }, false).some((x) => x.code === 'time'));
  // 開場不檢查時間和重複；照格式的範例沒有問題
  assert.deepEqual(C.checkRound([], C.parseResponse(SAMPLE), null, true), []);
  assert.match(C.fixMessage(C.checkRound([opening], bad, { year: 1954, month: 5 }, false), { year: 1954, month: 5 }), /1954 年 5 月往後/);
});

test('簡體字偵測不誤抓繁體', () => {
  const trad = '漢軍被圍七日，糧草將盡。陳平建議以厚禮賄賂閼氏，冒頓單于的精騎埋伏在附近。後來雙方議和，于姓將領率軍回到干城。';
  assert.equal(C.simplifiedCount(trad).n, 0);
  assert.ok(C.simplifiedCount('美國继续与苏联冷战').n >= 4);
});

test('每回合的訊息：大事記、現在的時間、推進多久、繁體', () => {
  const r0 = { decision: null, text: LOOP[0], parsed: C.parseResponse('【時間】1954 年 5 月\n【經過】背景\n【摘要】開場摘要') };
  const r1 = { decision: '接觸胡志明', text: LOOP[2], parsed: C.parseResponse(LOOP[2]) };
  const game = { system: 'SYS', setup: { year: 1954, month: 5, pace: 'season' }, rounds: [r0, r1] };
  const m = C.buildMessages(game, '強化外交接觸', { keepFull: 3 });
  const last = m[m.length - 1].content;
  assert.match(last, /大事記[\s\S]*開場（西元 1954 年 5 月）[\s\S]*開場摘要[\s\S]*第 1 回合（西元 1954 年 8 月），玩家決定「接觸胡志明」/);
  assert.match(last, /玩家目前的狀態|第 2 回合/);
  // 固定推進：由程式算出結束的年月
  assert.match(last, /現在是西元 1954 年 8 月[\s\S]*固定推進到西元 1954 年 11 月，【時間】寫「西元 1954 年 11 月」/);
  // 看決定：不固定，但要往前走
  const auto = C.buildMessages({ ...game, setup: { ...game.setup, pace: 'auto' } }, '強化外交接觸', { keepFull: 3 });
  assert.match(auto[auto.length - 1].content, /要比西元 1954 年 8 月晚，不要停在原地/);
  assert.match(last, /我的決定：強化外交接觸/);
  assert.match(last, /繁體中文/);
  // 開場用起始年月；系統提示詞不再要求每回合寫「目前的真實局勢」
  const sys = C.buildSystemPrompt({ year: 1954, month: 5, countryName: '美國', role: '艾森豪', pace: 'auto' }, {});
  assert.ok(!sys.includes('目前的真實局勢'));
  assert.ok(sys.includes('【時間】'));
  assert.ok(sys.includes('時間只會往前走'));
});

test('真實歷史的時間線與每回合的事件範圍', () => {
  const ev = [
    { year: 1954, title_zh: '奠邊府戰役結束', note: '越盟攻下奠邊府' },
    { year: 1955, title_zh: '萬隆會議' },
    { year: 1956, title_zh: '蘇伊士運河危機' },
  ];
  const dates = [{ year: 1954, title_zh: '奠邊府戰役結束', month: 5 }, { year: 1956, title_zh: '蘇伊士運河危機', month: 10 }];
  const wars = [{ name_zh: '阿爾及利亞戰爭', start: 1954, end: 1962, sides: ['法國', '民族解放陣線'],
    battles: [{ name_zh: '菲利普維爾戰役', year: 1955, month: 8 }, { name_zh: 'Battle of X', year: 1955, month: 9 }] }];
  const tl = C.historyTimeline(ev, dates, wars);
  assert.equal(tl.find((e) => e.title === '奠邊府戰役結束').month, 5);
  assert.ok(tl.some((e) => e.title === '阿爾及利亞戰爭爆發' && /法國 對 民族解放陣線/.test(e.note)));
  assert.ok(!tl.some((e) => e.title === 'Battle of X'), '英文戰役名略過');
  // 和大事記同一件事的戰爭只留大事記
  const tl2 = C.historyTimeline(ev, dates, [{ name_zh: '蘇伊士運河危機（第二次以阿戰爭）', start: 1956, end: 1956 }]);
  assert.equal(tl2.filter((e) => /蘇伊士/.test(e.title)).length, 1);
  // 1954 年 4 月 → 7 月：只有奠邊府
  assert.deepEqual(C.eventsInWindow(tl, { year: 1954, month: 4 }, { year: 1954, month: 7 }).map((e) => e.title), ['奠邊府戰役結束']);
  // 1955 年 6 月 → 1955 年 9 月：菲利普維爾戰役；只有年份的萬隆會議同一年裡不重複給
  assert.deepEqual(C.eventsInWindow(tl, { year: 1955, month: 6 }, { year: 1955, month: 9 }).map((e) => e.title), ['菲利普維爾戰役']);
  // 跨進 1955 年：萬隆會議（只有年份）算進來
  assert.ok(C.eventsInWindow(tl, { year: 1954, month: 11 }, { year: 1955, month: 2 }).some((e) => e.title === '萬隆會議'));
  // 送給模型
  const game = { system: 'S', setup: { year: 1954, month: 4, pace: 'season' }, rounds: [{ decision: null, text: 'x', parsed: C.parseResponse('【時間】1954 年 4 月\n【經過】背景') }] };
  const win = C.turnWindow(game);
  const msg = C.buildMessages(game, '接觸胡志明', { ctx: { history: C.eventsInWindow(tl, win.from, win.to), leaders: ['美國：總統 艾森豪'] } });
  const last = msg[msg.length - 1].content;
  assert.match(last, /真實歷史上這段時間發生的事[\s\S]*西元 1954 年 5 月 奠邊府戰役結束：越盟攻下奠邊府/);
  assert.match(last, /元首與掌權者[\s\S]*美國：總統 艾森豪/);
  // 只有年份的事標出月份不詳
  const yOnly = C.buildMessages({ ...game, setup: { ...game.setup, pace: 'year' } }, 'x', { ctx: { history: [{ year: 1955, month: null, title: '萬隆會議', note: '' }] } });
  assert.match(yOnly[yOnly.length - 1].content, /西元 1955 年（這一年內，月份不詳） 萬隆會議[\s\S]*只有年份的事不一定在這回合發生/);
});

test('時間推進：固定推進由程式決定、看決定時連續兩回合不動就抓出來', () => {
  const at = (t) => ({ decision: 'd', text: '', parsed: C.parseResponse('【時間】' + t + '\n【經過】事情') });
  const base = { system: 'S', setup: { year: 1954, month: 5, pace: 'month' }, rounds: [at('1954 年 5 月')] };
  const win = C.turnWindow(base);
  assert.deepEqual(win.to, { year: 1954, month: 6 });
  assert.ok(win.fixed);
  // 模型寫成 9 月：改成 6 月，並回傳模型原本寫的
  const p = C.parseResponse('【時間】1954 年 9 月\n【經過】事情');
  assert.deepEqual(C.applyTime(p, win), { year: 1954, month: 9 });
  assert.equal(p.month, 6);
  // 寫對了就不用改
  assert.equal(C.applyTime(C.parseResponse('【時間】1954 年 6 月\n【經過】x'), win), null);
  // 固定推進時不檢查時間（沒寫也由程式補）
  assert.ok(!C.checkRound(base.rounds, C.parseResponse('【經過】x'), win.from, false, win).some((x) => x.code === 'time'));
  // 年推進、沒有月份
  assert.deepEqual(C.turnWindow({ setup: { year: -1, pace: 'year' }, rounds: [] }).to, { year: 1, month: null });
  // 看決定：第一次停在原地不抓，連續第二次才抓
  const prev = [at('1954 年 5 月'), at('1954 年 8 月')];
  const now = { year: 1954, month: 8 };
  assert.ok(!C.checkRound(prev, C.parseResponse('【時間】1954 年 8 月\n【經過】新的事'), now, false).some((x) => x.code === 'stall'));
  const prev2 = [at('1954 年 5 月'), at('1954 年 8 月'), at('1954 年 8 月')];
  assert.ok(C.checkRound(prev2, C.parseResponse('【時間】1954 年 8 月\n【經過】新的事'), now, false).some((x) => x.code === 'stall'));
});

test('程式保管的狀態與各方動向', () => {
  const r = (status, reac) => ({ decision: 'd', text: '', parsed: C.parseResponse('【時間】1954 年 5 月\n【經過】x\n【各方反應】\n' + reac + '\n【狀態】\n' + status) });
  const rounds = [
    r('- 國內支持度：60%\n- 與法國關係：良好', '- 蘇聯領導人：觀望美越關係發展的動態\n- 法國：派代表抗議'),
    r('- 國內支持度：55%', '- 蘇聯：觀察美越外交接觸的進展，準備隨時介入\n- 法國：觀望'),
  ];
  const st = C.trackState(rounds);
  const k = (n) => st.status.find((x) => x.k === n);
  assert.equal(k('國內支持度').v, '55%');
  assert.equal(k('與法國關係').v, '良好');
  assert.ok(k('與法國關係').stale, '這回合沒寫的項目沿用並標出');
  const ussr = st.factions.find((f) => /蘇聯/.test(f.name));
  assert.equal(ussr.idleRun, 2, '「蘇聯領導人」和「蘇聯」當成同一方');
  assert.equal(st.factions.find((f) => f.name === '法國').idleRun, 1);
  assert.ok(!C.isIdle('觀察局勢後，派特使前往日內瓦談判'), '有具體行動就不算觀望');
  // 再觀望一次就要求重寫；有具體行動就不抓
  const again = C.parseResponse('【時間】1954 年 8 月\n【經過】新的事\n【各方反應】\n- 蘇聯：繼續觀望');
  assert.ok(C.checkRound(rounds, again, { year: 1954, month: 5 }, false).some((x) => x.code === 'idle'));
  const acts = C.parseResponse('【時間】1954 年 8 月\n【經過】新的事\n【各方反應】\n- 蘇聯：派代表團到河內，承諾提供武器');
  assert.ok(!C.checkRound(rounds, acts, { year: 1954, month: 5 }, false).some((x) => x.code === 'idle'));
  // 送給模型的訊息帶著累積的狀態與動向
  const m = C.buildMessages({ system: 'S', setup: { year: 1954, month: 5 }, rounds }, '下一步', {});
  const last = m[m.length - 1].content;
  assert.match(last, /與法國關係：良好（上回合沒寫，沿用之前的值）/);
  assert.match(last, /各方最近的動向[\s\S]*只是在觀望/);
});
