import './style.css';
import { content, presets } from './data.ts';
import { challengeSection } from './challenges.ts';
import { compareSection, compareView } from './compare.ts';
import { contextSection, deskSection } from './desk.ts';
import { graphSection } from './graph.ts';
import { decodeHash, encodeHash, setupOf } from './model.ts';
import type { Draft } from './model.ts';
import { playView } from './play.ts';
import { tour } from './tour.ts';
import { h } from './ui.ts';
import type { Field } from '../core/types.ts';

const newSeed = () => 1 + Math.floor(Math.random() * 999_999);
const fromHash = () => decodeHash(content, location.hash, newSeed(), presets.map((p) => p.id));

let draft: Draft = fromHash();
let field: Field = 'system';
let leave: (() => void) | null = null; // 播放中時，用來收掉計時器與 Worker

const app = document.getElementById('app')!;

function render() {
  const focused = document.activeElement?.id;
  const y = scrollY;
  const open = [...app.querySelectorAll('details[open]')].map((d) => d.id);
  app.replaceChildren(
    contextSection(draft, update, () => update({ seed: newSeed(), context: null })),
    deskSection(draft, {
      update,
      field,
      show: (f) => { field = f; render(); },
      start,
    }),
    challengeSection(content, draft, update),
    compareSection(draft, update, startCompare),
    graphSection(draft.constitution));
  for (const id of open) if (id) document.getElementById(id)?.setAttribute('open', '');
  scrollTo(0, y);
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

function update(change: Partial<Draft>) {
  draft = { ...draft, ...change };
  history.replaceState(null, '', encodeHash(content, draft));
  render();
}

function start() {
  history.replaceState(null, '', encodeHash(content, draft));
  const view = playView(draft.seed, setupOf(draft), draft.opening, (change) => {
    leave?.();
    leave = null;
    if (change) {
      field = change.field;
      update({ constitution: { ...draft.constitution, [change.field]: change.option } });
      document.getElementById(`opt-${change.option}`)?.focus();
    } else {
      render();
      scrollTo(0, 0);
      document.getElementById('start')?.focus();
    }
  });
  enter(view);
}

function startCompare() {
  enter(compareView(draft, () => {
    leave?.();
    leave = null;
    render();
    document.getElementById('compare')!.scrollIntoView();
    document.getElementById('compare-start')?.focus({ preventScroll: true });
  }));
}

function enter(view: { node: HTMLElement; stop: () => void }) {
  leave = view.stop;
  app.replaceChildren(view.node);
  scrollTo(0, 0);
  view.node.focus();
}

addEventListener('hashchange', () => {
  leave?.();
  leave = null;
  draft = fromHash();
  render();
});
history.replaceState(null, '', encodeHash(content, draft));
render();
tour(document.querySelector('header')!);
document.body.append(h('footer', {},
  h('p', {}, '這是主張與模型，不是預測。分數、機率和各項數值都是遊戲的設定值，不是研究測出來的。沒有哪一種制度保證成功或失敗。'),
  h('p', { class: 'links' }, ...([['規則書', 'docs/RULES.md'], ['研究來源', 'research/notes.md'], ['和研究不符的地方', 'docs/COMPARE.md'], ['哪些數值會翻轉結論', 'docs/SENSITIVITY.md'], ['設計取捨', 'docs/DECISIONS.md']] as const).map(([name, path]) =>
    h('a', { href: `https://github.com/kio0420/kioo/blob/main/constitution-workshop/${path}`, rel: 'noreferrer' }, name)))));
