// 網頁入口：路由、事件與 worker。畫面由 views.ts 的純函式產生。

import './style.css';
import rulesJson from '../rules/default.json' with { type: 'json' };
import type { RuleSet } from '../core/rules.ts';
import { buildModel, type Model } from './model.ts';
import { clampParams, DEFAULT_PARAMS, parseRoute, worldKey, type Computed, type Decision, type Dispositions, type WorldParams } from './state.ts';
import { aboutView, alertsView, caseView, emptyView, instanceView, notFoundView, overviewView, reportView, shell, worldView } from './views.ts';

const RULE_NAMES = Object.fromEntries((rulesJson as unknown as RuleSet).rules.map((r) => [r.id, r.name]));
const app = document.querySelector<HTMLElement>('#app')!;
const PARAMS_KEY = 'aml-sandbox:params';
const ANSWER_KEY = 'aml-sandbox:answer';

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 私密瀏覽等情況存不了就算了 */
  }
}

const savedParams = load<Partial<WorldParams> | null>(PARAMS_KEY, null);
let params: WorldParams = clampParams(savedParams ?? DEFAULT_PARAMS);
let model: Model | null = null;
let busy = false;
let error: string | null = null;
let answer = load<boolean>(ANSWER_KEY, false) === true;
let disp: Dispositions = {};
let lastPage = '';
let runId = 0;

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
worker.addEventListener('message', (e: MessageEvent) => {
  const msg = e.data as { type: 'done'; id: number; computed: Computed } | { type: 'error'; id: number; message: string };
  if (msg.id !== runId) return;
  busy = false;
  if (msg.type === 'error') {
    error = `產生失敗：${msg.message}`;
  } else {
    model = buildModel(msg.computed, RULE_NAMES);
    params = msg.computed.params;
    disp = load<Dispositions>(worldKey(params), {});
    error = null;
  }
  render();
});
worker.addEventListener('error', () => {
  busy = false;
  error = '背景運算無法啟動，請重新整理頁面。';
  render();
});

function run(p: WorldParams): void {
  params = clampParams(p);
  save(PARAMS_KEY, params);
  busy = true;
  error = null;
  worker.postMessage({ type: 'run', params, id: ++runId });
  render();
}

function render(): void {
  const route = parseRoute(location.hash);
  let body;
  if (route.page === 'world') body = worldView(params, model, busy, error);
  else if (route.page === 'about') body = aboutView();
  else if (!model) body = busy ? worldView(params, null, busy, error) : emptyView();
  else if (route.page === 'overview') body = overviewView(model);
  else if (route.page === 'alerts') body = alertsView(model, route.query, disp, answer);
  else if (route.page === 'report') body = reportView(model, disp);
  else if (route.page === 'case') {
    const a = route.id ? model.alertById.get(route.id) : undefined;
    body = a ? caseView(model, a, disp, { expanded: expandedOf(route.query), answer }) : notFoundView('這筆告警');
  } else {
    const inst = route.id ? model.instanceById.get(route.id) : undefined;
    body = inst ? instanceView(model, inst, expandedOf(route.query)) : notFoundView('這個案子');
  }
  app.innerHTML = shell(route, body, { answer, ready: !!model, busy });
  const key = `${route.page}/${route.id ?? ''}`;
  if (key !== lastPage) {
    lastPage = key;
    scrollTo(0, 0);
  }
}

function expandedOf(q: Record<string, string>): string[] {
  return (q.x ?? '').split(',').filter((x) => /^A\d{7}$/.test(x)).slice(0, 12);
}

function expand(el: Element): void {
  const wrap = el.closest<HTMLElement>('.flow-wrap');
  const id = el.getAttribute('data-id');
  if (!wrap || !id) return;
  const cur = (wrap.dataset.expanded ?? '').split(',').filter(Boolean);
  if (!cur.includes(id)) cur.push(id);
  location.hash = `${wrap.dataset.expandBase}?x=${cur.join(',')}`;
}

app.addEventListener('click', (e) => {
  const el = (e.target as Element).closest('[data-action]');
  if (!el) return;
  const action = el.getAttribute('data-action');
  if (action === 'decide') {
    const id = el.getAttribute('data-id')!;
    const decision = el.getAttribute('data-decision') as Decision;
    if (disp[id]?.decision === decision) delete disp[id];
    else disp[id] = { decision, at: new Date().toISOString() };
    save(worldKey(params), disp);
    render();
  } else if (action === 'expand') {
    expand(el);
  }
});

app.addEventListener('keydown', (e) => {
  const el = (e.target as Element).closest('[data-action="expand"]');
  if (el && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    expand(el);
  }
});

app.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.getAttribute('data-action') === 'answer') {
    answer = el.checked;
    save(ANSWER_KEY, answer);
    render();
  }
});

app.addEventListener('submit', (e) => {
  const form = e.target as HTMLFormElement;
  if (form.getAttribute('data-action') !== 'generate') return;
  e.preventDefault();
  const f = new FormData(form);
  run({
    preset: f.get('preset') === 'tiny' ? 'tiny' : 'small',
    seed: Number(f.get('seed')),
    months: Number(f.get('months')),
    instances: Number(f.get('instances')),
    difficulty: String(f.get('difficulty')) as WorldParams['difficulty'],
    decoyRatio: Number(f.get('decoyRatio')),
  });
});

addEventListener('hashchange', render);

// 同一組設定永遠產生同一座銀行，所以重新整理時直接重算上次的世界。
if (savedParams) run(params);
else render();
