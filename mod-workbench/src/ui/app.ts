import { h } from '../../../src/ui/dom';
import type { BaseIndex } from '../games/hoi4/base';
import { buildWorld, type World } from '../games/hoi4/world';
import { newProject, parseProject } from '../model/project';
import type { Project } from '../model/types';
import { validate, type Issue } from '../validate';
import { idbGet, idbSet } from './store';

export type Tab = 'project' | 'map' | 'country' | 'events' | 'focus' | 'text';
export type Tool = 'select' | 'owner' | 'core' | 'move' | 'vp' | 'capital';
export type ViewMode = 'political' | 'cores' | 'states' | 'regions' | 'modified';

/** Shared state of the page. Tabs read it and call edit() to change the project. */
export class App {
  project: Project = newProject();
  base: BaseIndex | null = null;
  world: World = buildWorld(this.project, null);
  issues: Issue[] = [];
  tab: Tab = 'project';
  selStates = new Set<number>();
  selProvince = 0;
  selCountry: string | null = null;
  selEvent: string | null = null;
  eventView: 'form' | 'source' | 'preview' | 'graph' = 'form';
  tool: Tool = 'select';
  viewMode: ViewMode = 'political';
  brushTag: string | null = null;
  addCore = true;
  saved = true;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private saveTimer = 0;
  renderers: { full: () => void; light: () => void; map: () => void } = { full: () => {}, light: () => {}, map: () => {} };

  async restore(): Promise<void> {
    const last = await idbGet<string>('meta', 'lastProject').catch(() => undefined);
    if (!last) return;
    const text = await idbGet<string>('projects', last).catch(() => undefined);
    if (!text) return;
    try { this.project = parseProject(text); } catch { /* keep the blank project */ }
    this.recompute();
  }

  recompute(): void {
    this.world = buildWorld(this.project, this.base);
    this.issues = validate(this.project, this.base, this.world);
  }

  /** Change the project as one undoable step. `fn` may return a message to refuse (nothing changes). */
  edit(label: string, fn: (p: Project) => string | null | void, opts: { render?: 'full' | 'light' | 'none' } = {}): boolean {
    const before = JSON.stringify(this.project);
    const msg = fn(this.project);
    if (typeof msg === 'string') {
      this.project = JSON.parse(before) as Project;
      toast(msg, 'warn');
      return false;
    }
    if (JSON.stringify(this.project) === before) return true;
    this.undoStack.push(before);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    void label;
    this.changed(opts.render ?? 'full');
    return true;
  }

  undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(JSON.stringify(this.project));
    this.project = JSON.parse(s) as Project;
    this.changed('full');
  }

  redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(JSON.stringify(this.project));
    this.project = JSON.parse(s) as Project;
    this.changed('full');
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  /** Replace the whole project (new, opened, sample): not undoable. */
  load(p: Project): void {
    this.project = p;
    this.undoStack = []; this.redoStack = [];
    this.selStates.clear(); this.selCountry = null; this.selEvent = null; this.brushTag = null;
    this.changed('full');
  }

  changed(render: 'full' | 'light' | 'none'): void {
    this.recompute();
    this.saved = false;
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), 400);
    this.renderers.map();
    if (render === 'full') this.renderers.full();
    else if (render === 'light') this.renderers.light();
  }

  async save(): Promise<void> {
    const p = this.project;
    p.updatedAt = new Date().toISOString();
    try {
      await idbSet('projects', p.id, JSON.stringify(p));
      await idbSet('meta', 'lastProject', p.id);
      this.saved = true;
    } catch { this.saved = false; }
    this.renderers.light();
  }

  setBase(b: BaseIndex): void {
    this.base = b;
    if (this.project.baseGame?.fingerprint !== b.fingerprint) {
      const old = this.project.baseGame;
      this.project.baseGame = { version: b.version, fingerprint: b.fingerprint };
      if (old && Object.keys(this.project.states).length) toast(`遊戲資料和專案上次用的不一樣（${old.version} → ${b.version}），請重新檢查州的修改`, 'warn');
    }
    this.changed('full');
  }
}

let toastBox: HTMLElement | null = null;
export function toast(msg: string, kind: 'ok' | 'warn' | 'error' = 'ok'): void {
  if (!toastBox) { toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div', { class: `toast toast-${kind}` }, msg);
  toastBox.append(t);
  setTimeout(() => t.remove(), kind === 'ok' ? 3500 : 7000);
}

export const rgbHex = (c: [number, number, number]) => '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('');
export const hexRgb = (s: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(s.trim());
  return m ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)] : [128, 128, 128];
};

/** Labelled form field. */
export function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const id = control.id || 'f-' + Math.random().toString(36).slice(2, 9);
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, hint ? h('p', { class: 'hint' }, hint) : null);
}

export function input(value: string | number, onChange: (v: string) => void, attrs: Record<string, unknown> = {}): HTMLInputElement {
  const e = h('input', { type: 'text', value: String(value), ...attrs }) as HTMLInputElement;
  e.addEventListener('change', () => onChange(e.value));
  return e;
}

export function select(value: string, options: (string | [string, string])[], onChange: (v: string) => void, attrs: Record<string, unknown> = {}): HTMLSelectElement {
  const e = h('select', attrs, options.map((o) => {
    const [v, l] = typeof o === 'string' ? [o, o] : o;
    return h('option', { value: v, selected: v === value }, l);
  })) as HTMLSelectElement;
  e.addEventListener('change', () => onChange(e.value));
  return e;
}
