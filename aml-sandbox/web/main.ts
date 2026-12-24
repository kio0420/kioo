// 網頁入口：路由、事件與 worker。畫面由 views.ts 的純函式產生。

import './style.css';
import rulesJson from '../rules/default.json' with { type: 'json' };
import type { RuleSet } from '../core/rules.ts';
import { changedRules, defaultTune, normalizeTune, snap, tunedRuleSet, toYaml, THRESHOLD_RANGE, tunable, WEIGHT_RANGE, type Sweep, type TuneMetrics, type TuneResult, type TuneState } from '../core/tuning.ts';
import { EXAMPLE_PLAN, normalizePlan, RED_RESOURCES, type RedCast, type RedPlan, type RedResult } from '../core/redteam.ts';
import type { Hit } from '../core/rules.ts';
import type { Alert } from '../core/scoring.ts';
import type { Report } from '../core/eval.ts';
import { decidedCount, gameBar, gameView, levelScore, migrateDispositions, redView, type LevelRecord, type RedCtx } from './game.ts';
import { levelById } from './levels.ts';
import { atlasEntryView, atlasView } from './atlas-view.ts';
import { buildModel, type Model } from './model.ts';
import { clampParams, DEFAULT_PARAMS, parseRoute, worldKey, type Computed, type Decision, type Dispositions, type WorldParams } from './state.ts';
import { fmtParam, tuneResultsView, tuneView, sweepView, type HistoryPoint, type SavedVersion, type TuneView } from './tune-view.ts';
import { raw } from './html.ts';
import { aboutView, alertsView, caseView, emptyView, flowViewOf, instanceView, notFoundView, overviewView, reportView, shell, worldView } from './views.ts';

const RULES = rulesJson as unknown as RuleSet;
const RULE_NAMES = Object.fromEntries(RULES.rules.map((r) => [r.id, r.name]));
const app = document.querySelector<HTMLElement>('#app')!;
const PARAMS_KEY = 'aml-sandbox:params';
const ANSWER_KEY = 'aml-sandbox:answer';
const TUNE_KEY = 'aml-sandbox:tune';
const VERSIONS_KEY = 'aml-sandbox:versions';
const LEVELS_KEY = 'aml-sandbox:levels';
const RED_PLAN_KEY = 'aml-sandbox:red-plan';
const RED_TEMPLATES_KEY = 'aml-sandbox:red-templates';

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

// ---- 調校實驗室的狀態 ----
let tune: TuneState = normalizeTune(RULES, load<unknown>(TUNE_KEY, null));
let tuneResult: TuneResult | null = null;
let baseline: TuneMetrics | null = null;
let history: HistoryPoint[] = [];
let sweepRes: Sweep | null = null;
let sweepTarget = 'R08:min_targets';
let tuneBusy = false;
let tuneDirty = false;
let sweepBusy = false;
let tuneSeq = 0;
let pendingLabel = '';
const labels = new Map<number, string>();
const openRules = new Set<string>();
let versions: SavedVersion[] = loadVersions();
let versionName = '我的規則集';

// ---- 套用調過的規則、遊戲模式 ----
let baseComputed: Computed | null = null;
let applied = false;
let applyBusy = false;
let records = load<Record<string, LevelRecord>>(LEVELS_KEY, {});
let finished = false;
let redPlan: RedPlan = normalizePlan(load<unknown>(RED_PLAN_KEY, EXAMPLE_PLAN));
let redCast: RedCast[] | null = null;
let redResult: RedResult | null = null;
let redBusy = false;
let redErrors: string[] = [];
let redTemplateIndex: number | null = null;
type RedTemplate = RedCtx['templates'][number];
let redTemplates: RedTemplate[] = loadTemplates();

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
type WorkerMsg =
  | { type: 'done'; id: number; computed: Computed; tune: TuneResult; baseline: TuneMetrics; cast: RedCast[] }
  | { type: 'applied'; id: number; world: number; hits: Hit[]; alerts: Alert[]; report: Report }
  | { type: 'red'; id: number; world: number; result: RedResult }
  | { type: 'tuned'; id: number; world: number; result: TuneResult }
  | { type: 'swept'; id: number; world: number; sweep: Sweep }
  | { type: 'error'; of?: string; id: number; world?: number; message: string };

worker.addEventListener('message', (e: MessageEvent) => {
  const msg = e.data as WorkerMsg;
  if (msg.type === 'tuned') {
    if (msg.world !== runId) return;
    tuneBusy = false;
    tuneResult = msg.result;
    pushHistory(msg.result, labels.get(msg.id) ?? '');
    labels.delete(msg.id);
    if (tuneDirty) {
      tuneDirty = false;
      sendTune();
    }
    paintTune();
    return;
  }
  if (msg.type === 'swept') {
    if (msg.world !== runId) return;
    sweepBusy = false;
    sweepRes = msg.sweep;
    paintTune(true);
    return;
  }
  if (msg.type === 'applied') {
    if (msg.world !== runId || !baseComputed) return;
    applyBusy = false;
    applied = true;
    const before = model?.alertById ?? new Map();
    model = buildModel({ ...baseComputed, hits: msg.hits, alerts: msg.alerts, report: msg.report, contribution: undefined }, RULE_NAMES);
    disp = migrateDispositions(disp, before, msg.alerts);
    save(worldKey(params), disp);
    render();
    return;
  }
  if (msg.type === 'red') {
    if (msg.world !== runId) return;
    redBusy = false;
    redResult = msg.result;
    if (redTemplateIndex !== null && redTemplates[redTemplateIndex] && !msg.result.errors.length) {
      redTemplates[redTemplateIndex].last = { score: msg.result.score, caught: msg.result.caught.length };
      save(RED_TEMPLATES_KEY, redTemplates);
    }
    redTemplateIndex = null;
    render();
    if (parseRoute(location.hash).page === 'red') document.getElementById('red-result')?.scrollIntoView({ block: 'start' });
    return;
  }
  if (msg.type === 'error' && msg.of && msg.of !== 'run') {
    if (msg.of === 'tune') tuneBusy = false;
    else if (msg.of === 'sweep') sweepBusy = false;
    else if (msg.of === 'apply') applyBusy = false;
    else if (msg.of === 'red') redBusy = false;
    error = `重算失敗：${msg.message}`;
    render();
    return;
  }
  if (msg.id !== runId) return;
  busy = false;
  if (msg.type === 'error') {
    error = `產生失敗：${msg.message}`;
  } else {
    model = buildModel(msg.computed, RULE_NAMES);
    baseComputed = msg.computed;
    applied = false;
    applyBusy = false;
    redCast = msg.cast;
    redResult = null;
    redBusy = false;
    params = msg.computed.params;
    disp = load<Dispositions>(worldKey(params), {});
    finished = load<boolean>(`${worldKey(params)}:done`, false) === true;
    error = null;
    tuneResult = msg.tune;
    baseline = msg.baseline;
    history = [];
    sweepRes = null;
    tuneBusy = false;
    tuneDirty = false;
    sweepBusy = false;
    pushHistory(msg.tune, '建立世界時的設定');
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
  worker.postMessage({ type: 'run', params, tune, id: ++runId });
  render();
}

/** 關卡進行中：答案模式關著。 */
const locked = () => !!levelById(params.level) && !finished;
const showAnswer = () => answer && !locked();

function render(): void {
  const route = parseRoute(location.hash);
  let body;
  if (route.page === 'world') body = worldView(params, model, busy, error);
  else if (route.page === 'game') body = gameView({ current: levelById(params.level), finished, model, disp, records, tuned: applied, busy });
  else if (route.page === 'about') body = aboutView();
  else if (route.page === 'atlas') body = route.id ? (atlasEntryView(RULES, model, route.id) ?? notFoundView('這個情境')) : atlasView(RULES, model);
  else if (!model) body = busy ? worldView(params, null, busy, error) : emptyView();
  else if (route.page === 'overview') body = overviewView(model);
  else if (route.page === 'alerts') body = alertsView(model, route.query, disp, showAnswer());
  else if (route.page === 'report') body = reportView(model, disp);
  else if (route.page === 'tune') body = tuneView(tuneCtx());
  else if (route.page === 'red') body = redView(redCtx());
  else if (route.page === 'case') {
    const a = route.id ? model.alertById.get(route.id) : undefined;
    body = a ? caseView(model, a, disp, { expanded: expandedOf(route.query), answer: showAnswer(), ...flowViewOf(route.query) }) : notFoundView('這筆告警');
  } else {
    const inst = route.id ? model.instanceById.get(route.id) : undefined;
    body = inst ? instanceView(model, inst, expandedOf(route.query), flowViewOf(route.query)) : notFoundView('這個案子');
  }
  const lv = levelById(params.level);
  app.innerHTML = shell(route, body, { answer: showAnswer(), ready: !!model, busy, answerLocked: locked(), bar: model && lv ? gameBar(lv, finished, decidedCount(disp)) : applied ? raw('<p class="game-bar" role="status">告警佇列和成績單目前用的是調校實驗室調過的規則 · <a href="#/tune">回調校實驗室</a></p>') : '' });
  const key = `${route.page}/${route.id ?? ''}`;
  if (key !== lastPage) {
    lastPage = key;
    scrollTo(0, 0);
  }
}

// ------------------------------------------------------------------ 調校實驗室

function loadVersions(): SavedVersion[] {
  const raw = load<unknown>(VERSIONS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is SavedVersion => !!v && typeof v === 'object' && typeof (v as SavedVersion).name === 'string')
    .slice(0, 30)
    .map((v) => ({
      name: String(v.name).slice(0, 40),
      saved_at: String(v.saved_at ?? ''),
      state: normalizeTune(RULES, v.state),
      summary: { recall: num(v.summary?.recall), precision: num(v.summary?.precision), alerts: num(v.summary?.alerts) ?? 0, world: String(v.summary?.world ?? '').slice(0, 60) },
    }));
}
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

function tuneCtx(): TuneView {
  return {
    rules: RULES,
    state: tune,
    changed: new Set(changedRules(RULES, tune)),
    open: openRules,
    result: tuneResult,
    baseline,
    history,
    sweep: sweepRes,
    sweepTarget,
    busy: tuneBusy,
    sweepBusy,
    versions,
    versionName,
    worldLabel: worldLabel(),
    applied,
  };
}

function worldLabel(): string {
  return `${params.preset}・種子 ${params.seed}・${params.months} 個月・${params.instances} 件`;
}

function pushHistory(r: TuneResult, label: string): void {
  const m = r.metrics;
  const last = history[history.length - 1];
  if (last && last.alerts === m.qualifying_alerts && last.recall === m.recall && last.precision === m.precision) return;
  history.push({ recall: m.recall, precision: m.precision, alerts: m.qualifying_alerts, label });
  if (history.length > 200) history.shift();
}

function sendTune(): void {
  tuneBusy = true;
  const id = ++tuneSeq;
  labels.set(id, pendingLabel);
  worker.postMessage({ type: 'tune', state: tune, id, world: runId });
}

/** 調了東西：存起來，請 worker 重算。上一次還沒算完就等它算完再送最新的。 */
function requestTune(label: string): void {
  save(TUNE_KEY, tune);
  pendingLabel = label;
  if (!model || busy) return;
  if (tuneBusy) tuneDirty = true;
  else sendTune();
  paintTune();
}

let tuneTimer: ReturnType<typeof setTimeout> | undefined;
function requestTuneSoon(label: string): void {
  clearTimeout(tuneTimer);
  tuneTimer = setTimeout(() => requestTune(label), 120);
}

/** 只重畫右邊的結果（和規則卡上的命中數），不動左邊的滑桿。 */
function paintTune(withSweep = false): void {
  if (parseRoute(location.hash).page !== 'tune') return;
  const ctx = tuneCtx();
  const box = document.getElementById('tune-results');
  if (box) box.innerHTML = tuneResultsView(ctx).html;
  if (withSweep) {
    const sw = document.getElementById('sweep-results');
    if (sw) sw.innerHTML = sweepView(ctx).html;
  }
  const btn = document.querySelector<HTMLButtonElement>('[data-action="sweep"]');
  if (btn) {
    btn.disabled = sweepBusy || !tuneResult;
    btn.textContent = sweepBusy ? '掃描中…' : '掃描';
  }
  document.querySelectorAll<HTMLElement>('[data-hits]').forEach((el) => {
    const n = tuneResult?.hits_by_rule[el.dataset.hits!];
    el.textContent = n === undefined ? '' : `${n} 筆`;
  });
  const changed = new Set(changedRules(RULES, tune));
  document.querySelectorAll<HTMLElement>('.rule-card').forEach((el) => {
    el.classList.toggle('is-changed', changed.has(el.dataset.rule!));
    el.classList.toggle('is-off', !tune.rules[el.dataset.rule!]?.enabled);
  });
}

function onTuneInput(el: HTMLInputElement): boolean {
  const action = el.getAttribute('data-action');
  const v = Number(el.value);
  const out = (text: string) => {
    const o = document.querySelector(`[data-out="${el.id}"]`);
    if (o) o.textContent = text;
  };
  if (action === 'tune-threshold') {
    tune.threshold = snap(v, THRESHOLD_RANGE);
    out(`${tune.threshold} 分`);
    requestTuneSoon(`門檻 ${tune.threshold}`);
    return true;
  }
  const id = el.dataset.rule ?? '';
  const t = tune.rules[id];
  if (!t) return false;
  if (action === 'tune-weight') {
    t.weight = snap(v, WEIGHT_RANGE);
    out(String(t.weight));
    const lbl = document.querySelector(`[data-weight-label="${id}"]`);
    if (lbl) lbl.textContent = String(t.weight);
    requestTuneSoon(`${id} 權重 ${t.weight}`);
    return true;
  }
  if (action === 'tune-param') {
    const k = el.dataset.param ?? '';
    const spec = RULES.rules.find((r) => r.id === id)?.params[k];
    if (!spec || !tunable(spec)) return false;
    t.params[k] = snap(v, spec);
    out(fmtParam(k, t.params[k]));
    requestTuneSoon(`${id} ${k} = ${t.params[k]}`);
    return true;
  }
  return false;
}

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportRules(format: string, index?: number): void {
  const v = index === undefined ? null : versions[index];
  const state = v ? v.state : tune;
  const name = (v ? v.name : currentVersionName()) || '我的規則集';
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const rs = tunedRuleSet(RULES, state, name, `${RULES.version}-tuned.${stamp}`);
  const file = `aml-rules-${stamp}.${format === 'json' ? 'json' : 'yaml'}`;
  if (format === 'json') download(file, JSON.stringify(rs, null, 2) + '\n', 'application/json');
  else download(file, `# 洗錢偵測沙盒規則集（由調校實驗室匯出）\n${toYaml(rs)}`, 'text/yaml');
}

function currentVersionName(): string {
  const el = document.getElementById('version-name') as HTMLInputElement | null;
  versionName = (el?.value ?? versionName).trim().slice(0, 40);
  return versionName;
}

function tuneClick(action: string, el: Element): boolean {
  if (action === 'tune-reset') {
    tune = defaultTune(RULES);
    render();
    requestTune('回到預設');
  } else if (action === 'tune-clear-history') {
    history = [];
    if (tuneResult) pushHistory(tuneResult, '現在的設定');
    paintTune();
  } else if (action === 'sweep') {
    const sel = document.getElementById('sweep-target') as HTMLSelectElement | null;
    const [rule, param] = (sel?.value ?? '').split(':');
    if (!rule || !param || !model || sweepBusy) return true;
    sweepTarget = `${rule}:${param}`;
    sweepBusy = true;
    worker.postMessage({ type: 'sweep', state: tune, rule, param, id: ++tuneSeq, world: runId });
    paintTune();
  } else if (action === 'sweep-apply') {
    const id = el.getAttribute('data-rule')!;
    const k = el.getAttribute('data-param')!;
    const spec = RULES.rules.find((r) => r.id === id)?.params[k];
    if (!spec || !tunable(spec) || !tune.rules[id]) return true;
    tune.rules[id].enabled = true;
    tune.rules[id].params[k] = snap(Number(el.getAttribute('data-value')), spec);
    if (sweepRes) sweepRes = { ...sweepRes, current: tune.rules[id].params[k] };
    openRules.add(id);
    render();
    requestTune(`${id} ${k} = ${tune.rules[id].params[k]}`);
  } else if (action === 'version-save') {
    const name = currentVersionName() || `版本 ${versions.length + 1}`;
    const m = tuneResult?.metrics;
    versions.unshift({ name, saved_at: new Date().toISOString(), state: structuredClone(tune), summary: { recall: m?.recall ?? null, precision: m?.precision ?? null, alerts: m?.qualifying_alerts ?? 0, world: worldLabel() } });
    versions = versions.slice(0, 30);
    save(VERSIONS_KEY, versions);
    render();
  } else if (action === 'version-load') {
    const v = versions[Number(el.getAttribute('data-index'))];
    if (!v) return true;
    tune = normalizeTune(RULES, structuredClone(v.state));
    versionName = v.name;
    render();
    requestTune(`載入「${v.name}」`);
  } else if (action === 'version-delete') {
    versions.splice(Number(el.getAttribute('data-index')), 1);
    save(VERSIONS_KEY, versions);
    render();
  } else if (action === 'export') {
    const i = el.getAttribute('data-index');
    exportRules(el.getAttribute('data-format') ?? 'yaml', i === null ? undefined : Number(i));
  } else return false;
  return true;
}

// ------------------------------------------------------------------ 遊戲模式

function loadTemplates(): RedTemplate[] {
  const raw0 = load<unknown>(RED_TEMPLATES_KEY, []);
  if (!Array.isArray(raw0)) return [];
  return raw0.slice(0, 30).map((t) => {
    const x = (t && typeof t === 'object' ? t : {}) as Partial<RedTemplate>;
    const plan = normalizePlan(x.plan);
    const last = x.last && typeof x.last.score === 'number' && typeof x.last.caught === 'number' ? { score: x.last.score, caught: x.last.caught } : undefined;
    return { name: String(x.name ?? plan.name).slice(0, 40), saved_at: String(x.saved_at ?? ''), plan, last };
  });
}

function redCtx(): RedCtx {
  return { plan: redPlan, cast: redCast, result: redResult, busy: redBusy, ready: !!model && !busy && params.months >= 3, tuned: changedRules(RULES, tune).length > 0 || tune.threshold !== 50, templates: redTemplates, errors: redErrors };
}

function saveRedPlan(): void {
  save(RED_PLAN_KEY, redPlan);
}

function runRed(): void {
  if (!model || redBusy) return;
  redBusy = true;
  redErrors = [];
  worker.postMessage({ type: 'red', plan: redPlan, state: tune, id: ++tuneSeq, world: runId });
  render();
}

function redName(): string {
  const el = document.getElementById('red-name') as HTMLInputElement | null;
  return (el?.value ?? redPlan.name).trim().slice(0, 40) || '我的金流';
}

function gameClick(action: string, el: Element): void {
  if (action === 'level-start') {
    const lv = levelById(el.getAttribute('data-level') ?? '');
    if (!lv) return;
    save(`${worldKey({ ...params, level: lv.id })}:done`, false);
    save(worldKey({ ...params, level: lv.id }), {});
    run({ ...params, level: lv.id });
    location.hash = '#/game';
  } else if (action === 'level-end') {
    const lv = levelById(params.level);
    if (!lv || !model) return;
    if (!confirm('結束這一關？結束後會揭曉答案，判定就不再算分。')) return;
    finished = true;
    save(`${worldKey(params)}:done`, true);
    const sc = levelScore(model, disp);
    const prev = records[lv.id];
    if (!prev || sc.points > prev.best || sc.stars > prev.stars) records[lv.id] = { best: Math.max(sc.points, prev?.best ?? -Infinity), stars: Math.max(sc.stars, prev?.stars ?? 0), at: new Date().toISOString() };
    save(LEVELS_KEY, records);
    render();
  } else if (action === 'tune-apply') {
    if (!model || applyBusy) return;
    applyBusy = true;
    worker.postMessage({ type: 'apply', state: tune, id: ++tuneSeq, world: runId });
    const b = el as HTMLButtonElement;
    b.disabled = true;
    b.textContent = '套用中…';
  } else if (action === 'tune-unapply') {
    if (!baseComputed) return;
    applied = false;
    const before = model?.alertById ?? new Map();
    model = buildModel(baseComputed, RULE_NAMES);
    disp = migrateDispositions(disp, before, baseComputed.alerts);
    save(worldKey(params), disp);
    render();
  } else if (action === 'red-add') {
    const last = redPlan.steps[redPlan.steps.length - 1];
    redPlan.steps.push(last ? { ...last, day: Math.min(RED_RESOURCES.days, last.day + 1) } : { day: 1, from: 'CASH', to: 'M1', amount: 1_000_000, count: 1, gap_hours: 0 });
    saveRedPlan();
    render();
  } else if (action === 'red-del') {
    redPlan.steps.splice(Number(el.getAttribute('data-i')), 1);
    saveRedPlan();
    render();
  } else if (action === 'red-example') {
    redPlan = normalizePlan(structuredClone(EXAMPLE_PLAN));
    saveRedPlan();
    render();
  } else if (action === 'red-clear') {
    redPlan = { name: '我的金流', steps: [] };
    saveRedPlan();
    render();
  } else if (action === 'red-run') {
    runRed();
  } else if (action === 'red-save') {
    redPlan.name = redName();
    redTemplates.unshift({ name: redPlan.name, saved_at: new Date().toISOString(), plan: structuredClone(redPlan), last: redResult && !redResult.errors.length ? { score: redResult.score, caught: redResult.caught.length } : undefined });
    redTemplates = redTemplates.slice(0, 30);
    save(RED_TEMPLATES_KEY, redTemplates);
    saveRedPlan();
    render();
  } else if (action === 'red-export') {
    redPlan.name = redName();
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    download(`aml-red-${stamp}.json`, JSON.stringify({ kind: 'aml-sandbox-red-plan', version: 1, ...redPlan }, null, 2) + '\n', 'application/json');
  } else if (action === 'red-load' || action === 'red-rerun') {
    const i = Number(el.getAttribute('data-index'));
    const t = redTemplates[i];
    if (!t) return;
    redPlan = normalizePlan(structuredClone(t.plan));
    saveRedPlan();
    if (action === 'red-rerun') {
      redTemplateIndex = i;
      runRed();
    } else render();
  } else if (action === 'red-delete') {
    redTemplates.splice(Number(el.getAttribute('data-index')), 1);
    save(RED_TEMPLATES_KEY, redTemplates);
    render();
  }
}

function onRedEdit(el: HTMLInputElement | HTMLSelectElement): void {
  const i = Number(el.getAttribute('data-i'));
  const f = el.getAttribute('data-field') as keyof RedPlan['steps'][number];
  const s = redPlan.steps[i];
  if (!s || !f) return;
  if (f === 'from' || f === 'to') s[f] = el.value;
  else {
    const v = Number(el.value);
    if (Number.isFinite(v)) s[f] = f === 'gap_hours' ? v : Math.round(v);
  }
  saveRedPlan();
  redResult = null;
  render();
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
  const q = parseRoute(location.hash).query;
  const t = /^T\d{8}$/.test(q.t ?? '') ? `&t=${q.t}` : '';
  location.hash = `${wrap.dataset.expandBase}?x=${cur.join(',')}${t}`;
}

app.addEventListener('click', (e) => {
  const el = (e.target as Element).closest('[data-action]');
  if (!el) return;
  const action = el.getAttribute('data-action');
  if (action === 'decide') {
    const id = el.getAttribute('data-id')!;
    const decision = el.getAttribute('data-decision') as Decision;
    const lv = levelById(params.level);
    if (lv && !finished && !disp[id] && decision !== '觀察' && decidedCount(disp) >= lv.budget) {
      alert(`這一關最多判定 ${lv.budget} 件，已經用完了。可以改掉之前的判定，或到「藍隊關卡」結束這一關。`);
      return;
    }
    if (disp[id]?.decision === decision) delete disp[id];
    else disp[id] = { decision, at: new Date().toISOString() };
    save(worldKey(params), disp);
    render();
  } else if (action === 'expand') {
    expand(el);
  } else if (action) {
    if (!tuneClick(action, el)) gameClick(action, el);
  }
});

app.addEventListener('keydown', (e) => {
  const el = (e.target as Element).closest('[data-action="expand"]');
  if (el && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    expand(el);
  }
});

app.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.type === 'range') onTuneInput(el);
});

// details 的 toggle 事件不會冒泡，所以用捕捉階段記下哪些規則卡是打開的
app.addEventListener(
  'toggle',
  (e) => {
    const el = e.target as HTMLElement;
    const id = el.getAttribute?.('data-rule-details');
    if (!id) return;
    if ((el as HTMLDetailsElement).open) openRules.add(id);
    else openRules.delete(id);
  },
  true,
);

app.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.getAttribute('data-action') === 'red-edit') {
    onRedEdit(el);
    return;
  }
  if (el.getAttribute('data-action') === 'tune-enable') {
    const id = el.dataset.rule ?? '';
    if (tune.rules[id]) {
      tune.rules[id].enabled = el.checked;
      requestTune(`${id} ${el.checked ? '打開' : '關閉'}`);
    }
    return;
  }
  if (el.id === 'sweep-target') {
    sweepTarget = el.value;
    return;
  }
  if (el.id === 'version-name') {
    currentVersionName();
    return;
  }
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
