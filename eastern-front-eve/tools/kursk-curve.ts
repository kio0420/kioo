// 產生庫斯克交叉曲線圖與逐週數字表。用法見 RERUN；輸出不含時間，重跑逐位元組相同。
import { readFileSync, writeFileSync } from 'node:fs';
import { attack, dayOf, defense, drawParams, EARLIEST_WEEK, ratio, WEEKS } from '../core/kursk/model.ts';

const SEEDS = 1000;
const CASES = [2, 8, 11]; // 5/3、6/14、7/5
const RERUN = 'node eastern-front-eve/tools/kursk-curve.ts';

export type Band = { lo: number; mid: number; hi: number };
export type Curves = { week: number; attack: Band; defense: Band }[];

/** 取法與 kursk.py 相同：排序後直接取位置，不內插。 */
export function band(values: number[]): Band {
  const a = [...values].sort((x, y) => x - y), n = a.length, k = Math.floor(n / 20);
  return { lo: a[k], mid: a[Math.floor(n / 2)], hi: a[n - k] };
}

const date = (day: number): string => {
  const d = new Date(Date.UTC(1943, 6, 5 + day));
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

export function toSvg(curves: Curves): string {
  const L = 72, R = 840, T = 140, B = 500, ATT = '#257de0', DEF = '#f47230', INK = '#191919', SUB = '#666666';
  const first = dayOf(0), last = dayOf(curves.length - 1);
  const top = Math.ceil(Math.max(...curves.flatMap((c) => [c.attack.hi, c.defense.hi])) / 20) * 20;
  const x = (day: number) => +(L + (R - L) * (day - first) / (last - first)).toFixed(1);
  const y = (v: number) => +(B - (B - T) * v / top).toFixed(1);
  const text = (px: number, py: number, s: string, attrs = '', fill = SUB) =>
    `<text x="${px}" y="${py}" fill="${fill}" ${attrs}>${s}</text>`;
  const line = (x1: number, y1: number, x2: number, y2: number, attrs: string) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${attrs}/>`;
  const pts = (key: 'attack' | 'defense', q: keyof Band) => curves.map((c) => `${x(dayOf(c.week))},${y(c[key][q])}`);
  const area = (key: 'attack' | 'defense', color: string) =>
    `<polygon points="${[...pts(key, 'hi'), ...pts(key, 'lo').reverse()].join(' ')}" fill="${color}" fill-opacity="0.1"/>`;
  const median = (key: 'attack' | 'defense', color: string) =>
    `<polyline points="${pts(key, 'mid').join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  const end = curves[curves.length - 1];
  const mark = (day: number, labelY: number, label: string, anchor: 'start' | 'end') => [
    line(x(day), labelY - 12, x(day), B, `stroke="${SUB}" stroke-width="1.5" stroke-dasharray="5 4"`),
    text(x(day) + (anchor === 'end' ? -6 : 6), labelY, label, `text-anchor="${anchor}"`),
  ];
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 560" width="960" height="560" role="img" font-family="system-ui, -apple-system, \'Noto Sans TC\', sans-serif" font-size="13">',
    '<title>每多等一週，攻守各漲多少</title>',
    `<desc>庫斯克 ${date(first)} 至 ${date(last)} 逐週的德軍攻擊力與蘇軍防禦力指數，線是中位數，色帶是 5% 至 95%。7 月 5 日之後是外推。</desc>`,
    '<rect width="960" height="560" fill="#ffffff"/>',
    `<rect x="${x(0)}" y="${T}" width="${+(R - x(0)).toFixed(1)}" height="${B - T}" fill="#f5f5f5"/>`,
    ...Array.from({ length: top / 20 + 1 }, (_, i) => [
      line(L, y(i * 20), R, y(i * 20), 'stroke="#e6e6e6" stroke-width="1"'),
      text(L - 8, y(i * 20) + 4, String(i * 20), 'text-anchor="end"'),
    ]).flat(),
    ...curves.filter((c) => c.week % 2 === 0).map((c) => text(x(dayOf(c.week)), B + 22, date(dayOf(c.week)), 'text-anchor="middle"')),
    text((L + R) / 2, B + 46, '週一日期（1943 年）', 'text-anchor="middle"'),
    text(24, (T + B) / 2, '指數（7 月 5 日蘇軍防禦力的中位數＝100）', `text-anchor="middle" transform="rotate(-90 24 ${(T + B) / 2})"`),
    area('attack', ATT), area('defense', DEF), median('attack', ATT), median('defense', DEF),
    ...mark(dayOf(2), 118, '5/3 最早可進攻', 'start'),
    ...mark(0, 118, '7/5 史實開戰', 'end'),
    ...mark(5, 134, '7/10 西西里登陸', 'start'),
    text(x(5) + 10, B - 12, '7/5 後為外推'),
    text(R + 8, y(end.attack.mid) + 4, '德軍攻擊力', '', INK),
    text(R + 8, y(end.defense.mid) + 4, '蘇軍防禦力', '', INK),
    text(L, 34, '每多等一週，攻守各漲多少', 'font-size="22" font-weight="700"', INK),
    text(L, 58, '攻擊力高於防禦力不代表會贏：兩者是指數，不是勝率，只適合拿來比日期。'),
    line(L, 81, L + 24, 81, `stroke="${ATT}" stroke-width="2" stroke-linecap="round"`), text(L + 32, 86, '德軍攻擊力', '', INK),
    line(L + 130, 81, L + 154, 81, `stroke="${DEF}" stroke-width="2" stroke-linecap="round"`), text(L + 162, 86, '蘇軍防禦力', '', INK),
    text(L + 260, 86, '線是中位數，色帶是 5%–95%（以 7/5 為基準，所以當天收窄，不是沒有誤差）'),
    '</svg>', '',
  ].join('\n');
}

export function toMarkdown(curves: Curves, best: number[], weekly: number[]): string {
  const total = best.reduce((a, b) => a + b, 0);
  const cells = (b: Band) => [b.lo, b.mid, b.hi].map((v) => v.toFixed(1)).join(' | ');
  return [
    '# 庫斯克交叉曲線',
    '',
    `由 \`tools/kursk-curve.ts\` 產生，請勿手改。種子 1 至 ${SEEDS}，公式見 RULES.md 第 2 節。`,
    '指數以 7 月 5 日蘇軍防禦力＝100。7 月 5 日是公式的基準日，所以當天的區間收成一點，不代表那天的數字沒有不確定性。7 月 5 日之後是外推。',
    '攻擊力高於防禦力不代表會贏。',
    '',
    '![每多等一週，攻守各漲多少](kursk-curve.svg)',
    '',
    '## 逐週數字',
    '',
    '| 週 | 週一 | 攻擊力 5% | 攻擊力 50% | 攻擊力 95% | 防禦力 5% | 防禦力 50% | 防禦力 95% |',
    '|---|---|---|---|---|---|---|---|',
    ...curves.map((c) => `| ${c.week} | ${date(dayOf(c.week))} | ${cells(c.attack)} | ${cells(c.defense)} |`),
    '',
    '## 三個日期裡誰的攻防比最高',
    '',
    '| 開戰日 | 週 | 比例 |',
    '|---|---|---|',
    ...CASES.map((w, i) => `| ${date(dayOf(w))} | ${w} | ${(100 * best[i] / total).toFixed(1)}% |`),
    '',
    '## 可進攻的各週，哪一週最有利',
    '',
    '攻防比先扣掉守側翼的固定兵力（RULES 2.1）。最佳週集中在少數幾週，有一部分是因為史料只有四個時間點，中間用直線連接。',
    '',
    '| 週一 | 比例 |',
    '|---|---|',
    ...weekly.flatMap((n, w) => (n ? [`| ${date(dayOf(w))} | ${(100 * n / total).toFixed(1)}% |`] : [])),
    '',
    '## 重跑',
    '',
    '在 repo 根目錄：',
    '',
    '```sh',
    RERUN,
    `${RERUN} --check`,
    '```',
    '',
  ].join('\n');
}

export function build(): { svg: string; md: string } {
  const all = Array.from({ length: SEEDS }, (_, i) => drawParams(i + 1));
  const curves = WEEKS.map((week) => ({
    week,
    attack: band(all.map((p) => attack(dayOf(week), p))),
    defense: band(all.map((p) => defense(dayOf(week), p))),
  }));
  const best = CASES.map(() => 0);
  for (const p of all) {
    const r = CASES.map((w) => ratio(dayOf(w), p));
    best[r.indexOf(Math.max(...r))]++;
  }
  const weekly = WEEKS.map(() => 0);
  for (const p of all) {
    const r = WEEKS.map((w) => (w < EARLIEST_WEEK ? -Infinity : ratio(dayOf(w), p)));
    weekly[r.indexOf(Math.max(...r))]++;
  }
  return { svg: toSvg(curves), md: toMarkdown(curves, best, weekly) };
}

if (process.argv[1] === import.meta.filename) {
  const { svg, md } = build();
  for (const [name, content] of [['kursk-curve.svg', svg], ['KURSK-CURVE.md', md]]) {
    const url = new URL(`../docs/${name}`, import.meta.url);
    if (!process.argv.includes('--check')) writeFileSync(url, content);
    else if (readFileSync(url, 'utf8') !== content) {
      console.error(`docs/${name} 與重新產生的內容不同`);
      process.exitCode = 1;
    }
  }
}
