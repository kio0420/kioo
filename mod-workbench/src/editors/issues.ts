import { h } from '../../../src/ui/dom';
import type { Issue } from '../validate';
import type { App } from '../ui/app';
import { focusState } from './map-tab';

const LEVEL = { error: '錯誤', warning: '警告', info: '提示' };

/** Jump to the object an issue points at. */
export function goTo(app: App, i: Issue): void {
  const t = i.target;
  if (t.kind === 'state' || t.kind === 'province') {
    const id = t.kind === 'state' ? Number(t.id) : app.world.provinceState[Number(t.id)];
    app.tab = 'map';
    app.selStates.clear();
    if (id) app.selStates.add(id);
    app.renderers.full();
    if (id) requestAnimationFrame(() => focusState(app, id));
    return;
  }
  if (t.kind === 'event') { app.tab = 'events'; app.selEvent = String(t.id); app.eventView = t.field === 'source' ? 'source' : 'form'; }
  else if (t.kind === 'country') { app.tab = 'country'; app.selCountry = String(t.id); }
  else if (t.kind === 'string') app.tab = 'text';
  else app.tab = 'project';
  app.renderers.full();
}

export function issueList(app: App, issues: Issue[], after?: () => void): HTMLElement {
  if (!issues.length) return h('p', { class: 'ok' }, '沒有發現問題。');
  return h('ul', { class: 'issues' }, issues.map((i) => h('li', { class: `issue ${i.level}` },
    h('span', { class: 'lvl' }, LEVEL[i.level]), h('code', null, i.code), ' ',
    h('button', { class: 'link', onclick: () => { after?.(); goTo(app, i); } }, i.message),
    i.fix ? h('button', { class: 'small-btn', onclick: () => { after?.(); app.edit(i.fix!.label, (p) => { i.fix!.apply(p); }); } }, i.fix.label) : null)));
}

export function issuesPanel(app: App): HTMLElement {
  const e = app.issues.filter((i) => i.level === 'error').length, w = app.issues.filter((i) => i.level === 'warning').length;
  return h('div', null, h('h2', null, `問題（${e} 錯誤、${w} 警告）`), issueList(app, app.issues));
}
