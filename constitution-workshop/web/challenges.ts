// 關卡模式（M5）：四個制憲設計挑戰，全部呼叫 core/ 既有引擎，不改核心規則，也不使用因果詞（因為／導致）。
import type { Context, History } from '../core/api.ts';
import { signatures } from '../core/convention.ts';
import { runHistory } from '../core/history.ts';
import type { Content } from '../core/types.ts';
import type { Draft } from './model.ts';
import { setupOf } from './model.ts';

type Child = Node | string | null | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | EventListener> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}

export interface ChallengeEval {
  passed: boolean;
  checks: { label: string; ok: boolean; detail: string }[];
}

export interface Challenge {
  id: string;
  title: string;
  brief: string;
  goal: string;
  seed: number;
  context: Context;
  evaluate: (content: Content, draft: Draft) => ChallengeEval;
}

const RUNS = 20;

function sampleRuns(content: Content, draft: Draft, seedStart: number): { signedCount: number; runs: History[]; medianLifespan: number } {
  const setup = setupOf(draft);
  const sigs = signatures(content, setup);
  const signedCount = sigs.filter((s) => s.signs).length;
  const runs: History[] = [];
  for (let i = 0; i < RUNS; i++) {
    runs.push(runHistory(content, setup, seedStart + i));
  }
  const sorted = runs.map((r) => r.lifespan).sort((a, b) => a - b);
  const medianLifespan = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return { signedCount, runs, medianLifespan };
}

export const CHALLENGES: Challenge[] = [
  {
    id: 'divided-society',
    title: '關卡一：高分歧社會的制憲妥協',
    brief: '社會分歧大、軍隊力量強、舊體制遺產深。五派立場差距明顯，單靠一方難以湊齊簽字。',
    goal: `至少 3 派願意簽字，且連續 ${RUNS} 局推演中，至少 60% 活過 19 年。`,
    seed: 10421,
    context: { division: 2, army: 2, economy: 1, old_guard: 2 },
    evaluate(content, draft) {
      const { signedCount, runs } = sampleRuns(content, draft, 10421);
      const over19 = runs.filter((r) => r.lifespan >= 19).length;
      const rate = Math.round((over19 / RUNS) * 100);
      const c1 = { label: '至少 3 派簽字', ok: signedCount >= 3, detail: `目前 ${signedCount} 派` };
      const c2 = { label: `活過 19 年達 60%（${RUNS} 局）`, ok: rate >= 60, detail: `${over19}/${RUNS} 局（${rate}%）` };
      return { passed: c1.ok && c2.ok, checks: [c1, c2] };
    },
  },
  {
    id: 'economic-shock',
    title: '關卡二：經濟困頓與緊急權力考驗',
    brief: '經濟基礎弱且軍隊力量偏強，面對危機時，緊急權力與法院制衡會反覆受到測試。',
    goal: `至少 3 派願意簽字，且 ${RUNS} 局推演中，武力奪權不超過 20%。`,
    seed: 20819,
    context: { division: 1, army: 2, economy: 2, old_guard: 1 },
    evaluate(content, draft) {
      const { signedCount, runs } = sampleRuns(content, draft, 20819);
      const coups = runs.filter((r) => r.ended?.cause === 'coup').length;
      const rate = Math.round((coups / RUNS) * 100);
      const c1 = { label: '至少 3 派簽字', ok: signedCount >= 3, detail: `目前 ${signedCount} 派` };
      const c2 = { label: `武力奪權不超過 20%（${RUNS} 局）`, ok: rate <= 20, detail: `${coups}/${RUNS} 局（${rate}%）` };
      return { passed: c1.ok && c2.ok, checks: [c1, c2] };
    },
  },
  {
    id: 'amendment-balance',
    title: '關卡三：修憲彈性與防被推翻的平衡',
    brief: '社會分歧大且舊體制遺產高。修憲過緊或過鬆都會在危機期間呈現不同收場分布。',
    goal: `至少 3 派願意簽字，且 ${RUNS} 局推演中，「另立新憲」收場不超過 25%，中位壽命達 25 年。`,
    seed: 31507,
    context: { division: 2, army: 1, economy: 1, old_guard: 2 },
    evaluate(content, draft) {
      const { signedCount, runs, medianLifespan } = sampleRuns(content, draft, 31507);
      const replaced = runs.filter((r) => r.ended?.cause === 'replaced').length;
      const rate = Math.round((replaced / RUNS) * 100);
      const c1 = { label: '至少 3 派簽字', ok: signedCount >= 3, detail: `目前 ${signedCount} 派` };
      const c2 = { label: `另立新憲不超過 25%（${RUNS} 局）`, ok: rate <= 25, detail: `${replaced}/${RUNS} 局（${rate}%）` };
      const c3 = { label: '中位壽命達 25 年', ok: medianLifespan >= 25, detail: `中位數 ${medianLifespan} 年` };
      return { passed: c1.ok && c2.ok && c3.ok, checks: [c1, c2, c3] };
    },
  },
  {
    id: 'peaceful-longevity',
    title: '關卡四：40 年平穩運作',
    brief: '在中等國情下設計一部兼顧治理效能與權力制衡的憲法，觀察 40 年期滿時的完整收場比例。',
    goal: `至少 3 派願意簽字，且 ${RUNS} 局推演中，至少 50% 活滿 40 年。`,
    seed: 42913,
    context: { division: 1, army: 1, economy: 1, old_guard: 1 },
    evaluate(content, draft) {
      const { signedCount, runs } = sampleRuns(content, draft, 42913);
      const full = runs.filter((r) => r.lifespan >= 40).length;
      const rate = Math.round((full / RUNS) * 100);
      const c1 = { label: '至少 3 派簽字', ok: signedCount >= 3, detail: `目前 ${signedCount} 派` };
      const c2 = { label: `活滿 40 年達 50%（${RUNS} 局）`, ok: rate >= 50, detail: `${full}/${RUNS} 局（${rate}%）` };
      return { passed: c1.ok && c2.ok, checks: [c1, c2] };
    },
  },
];

const results = new Map<string, ChallengeEval>();

export function challengeSection(content: Content, draft: Draft, update: (change: Partial<Draft>) => void): HTMLElement {
  const cards = CHALLENGES.map((ch) => {
    const res = results.get(ch.id);
    const active = JSON.stringify(draft.context) === JSON.stringify(ch.context) && draft.seed === ch.seed;
    const statusEl = res
      ? h('div', { class: res.passed ? 'challenge-res pass' : 'challenge-res fail' },
        h('p', { class: 'challenge-verdict' }, res.passed ? '檢驗結果：通過' : '檢驗結果：尚未達成'),
        h('ul', {}, ...res.checks.map((ck) => h('li', {}, `${ck.ok ? '✓' : '✕'} ${ck.label}（${ck.detail}）`))))
      : null;

    return h('article', { class: active ? 'challenge-card active' : 'challenge-card', id: `challenge-${ch.id}` },
      h('h3', {}, ch.title),
      h('p', { class: 'note' }, ch.brief),
      h('p', { class: 'challenge-goal' }, h('strong', {}, '目標：'), ch.goal),
      h('div', { class: 'row' },
        h('button', {
          type: 'button',
          id: `load-${ch.id}`,
          onclick: () => update({ context: ch.context, seed: ch.seed, opening: 'signed' }),
        }, active ? '已套用國情' : '套用關卡國情'),
        h('button', {
          type: 'button',
          class: 'primary',
          id: `eval-${ch.id}`,
          onclick: () => {
            results.set(ch.id, ch.evaluate(content, draft));
            update({});
          },
        }, '以目前草稿檢驗')),
      statusEl);
  });

  return h('section', { id: 'challenges', 'aria-labelledby': 'challenges-h' },
    h('h2', { id: 'challenges-h' }, '關卡挑戰'),
    h('p', { class: 'note' }, '先套用關卡國情與種子，再到上方修改條文、交換條件或模糊寫法，最後按「以目前草稿檢驗」跑 20 局測試。'),
    h('div', { class: 'challenge-grid' }, ...cards));
}
