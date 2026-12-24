import { h } from '../../../src/ui/dom';
import type { Child } from '../../../src/ui/dom';

/** 可以同時打開好幾個的視窗：拖標題移動、拖右下角縮放、拖到左右邊緣貼半邊，位置會記住。 */
export interface WindowSpec { id: string; title: string; width: number; height: number; body: () => Child[] }
interface Place { x: number; y: number; w: number; h: number; open: boolean; max?: boolean }

const KEY = 'kioo.government-sim.beta.windows';
const GAP = 8;

export function createWindows(area: HTMLElement, specs: WindowSpec[], changed: () => void) {
  const places = new Map<string, Place>(read());
  const open = new Map<string, HTMLElement>();
  let depth = 10;

  function read(): [string, Place][] {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Place>;
      return specs.flatMap(({ id }) => {
        const p = stored?.[id];
        return p && [p.x, p.y, p.w, p.h].every(Number.isFinite) ? [[id, { x: p.x, y: p.y, w: p.w, h: p.h, open: p.open === true, max: p.max === true }] as [string, Place]] : [];
      });
    } catch { return []; }
  }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(places))); } catch { /* 只在這次有效 */ } };
  const raise = (win: HTMLElement) => { win.style.zIndex = String(++depth); };

  function lay(id: string): void {
    const [win, p] = [open.get(id), places.get(id)!];
    if (!win) return;
    const [W, H] = [area.clientWidth, area.clientHeight];
    // 換了比較小的螢幕時，標題列也一定要留在看得到的地方。
    const w = p.max ? W - GAP * 2 : Math.min(p.w, W - GAP * 2);
    const tall = p.max ? H - GAP * 2 : Math.min(p.h, H - GAP * 2);
    win.style.width = `${w}px`;
    win.style.height = `${tall}px`;
    win.style.left = `${p.max ? GAP : Math.min(Math.max(GAP, p.x), W - w - GAP)}px`;
    win.style.top = `${p.max ? GAP : Math.min(Math.max(GAP, p.y), H - 60)}px`;
    win.classList.toggle('max', p.max === true);
  }

  function show(id: string): void {
    const spec = specs.find((s) => s.id === id)!;
    if (open.has(id)) { raise(open.get(id)!); return; }
    const n = open.size;
    const p = places.get(id) ?? { x: area.clientWidth - spec.width - 360 - n * 34, y: Math.max(GAP, Math.min(16 + n * 34, area.clientHeight - spec.height - GAP)), w: spec.width, h: spec.height, open: true };
    p.open = true;
    places.set(id, p);
    const title = h('header', { class: 'win-title' }, h('h2', { id: `win-${id}-title` }, spec.title),
      h('button', { type: 'button', class: 'win-button', 'aria-label': '放大或還原', title: '放大或還原', onclick: () => { p.max = !p.max; lay(id); store(); } }, '⛶'),
      h('button', { type: 'button', class: 'win-button', 'aria-label': `關閉${spec.title}`, title: '關閉', onclick: () => hide(id) }, '✕'));
    const grip = h('div', { class: 'win-grip', 'aria-hidden': 'true' });
    const win = h('section', { class: `win w-${id}`, role: 'region', 'aria-labelledby': `win-${id}-title`, tabindex: -1, onpointerdown: () => raise(win) }, title, h('div', { class: 'win-body' }, spec.body()), grip);
    title.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('button')) { p.max = !p.max; lay(id); store(); } });
    drag(title, (dx, dy, from) => { p.max = false; [p.x, p.y] = [from.x + dx, from.y + dy]; }, id, true);
    drag(grip, (dx, dy, from) => { [p.w, p.h] = [Math.max(340, from.w + dx), Math.max(220, from.h + dy)]; }, id, false);
    open.set(id, win);
    area.append(win);
    lay(id);
    raise(win);
    win.focus({ preventScroll: true });
    store();
    changed();
  }

  function drag(handle: HTMLElement, move: (dx: number, dy: number, from: Place) => void, id: string, snaps: boolean): void {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      const box = area.getBoundingClientRect();
      const win = open.get(id)!;
      const p = places.get(id)!;
      const from: Place = p.max && snaps ? { ...p, x: e.clientX - box.left - p.w / 2, y: GAP } : { ...p, x: win.offsetLeft, y: win.offsetTop, w: win.offsetWidth, h: win.offsetHeight };
      handle.setPointerCapture(e.pointerId);
      const go = (m: PointerEvent) => {
        const [dx, dy] = [m.clientX - e.clientX, m.clientY - e.clientY];
        if (Math.hypot(dx, dy) < 3) return;
        move(dx, dy, from);
        lay(id);
      };
      const stop = (m: PointerEvent) => {
        handle.removeEventListener('pointermove', go);
        const side = m.clientX - box.left;
        if (snaps && m.type === 'pointerup' && Math.abs(m.clientX - e.clientX) > 3) {
          const half = area.clientWidth / 2;
          if (side < 16) Object.assign(p, { x: GAP, y: GAP, w: half - GAP * 1.5, h: area.clientHeight - GAP * 2 });
          if (side > area.clientWidth - 16) Object.assign(p, { x: half + GAP / 2, y: GAP, w: half - GAP * 1.5, h: area.clientHeight - GAP * 2 });
          lay(id);
        }
        store();
      };
      handle.addEventListener('pointermove', go);
      handle.addEventListener('pointerup', stop, { once: true });
      handle.addEventListener('pointercancel', stop, { once: true });
    });
  }

  function hide(id: string): void {
    open.get(id)?.remove();
    open.delete(id);
    const p = places.get(id);
    if (p) p.open = false;
    store();
    changed();
  }

  new ResizeObserver(() => { for (const id of open.keys()) lay(id); }).observe(area);
  return {
    show, hide, isOpen: (id: string) => open.has(id),
    toggle: (id: string) => (open.has(id) ? hide(id) : show(id)),
    /** 重畫所有開著的視窗，捲動位置不變。 */
    refresh: () => {
      for (const [id, win] of open) {
        const body = win.querySelector<HTMLElement>('.win-body')!;
        const top = body.scrollTop;
        body.replaceChildren(...h('div', null, specs.find((s) => s.id === id)!.body()).childNodes);
        body.scrollTop = top;
      }
    },
    /** 依上次離開時的樣子打開。 */
    restore: () => { for (const { id } of specs) if (places.get(id)?.open) show(id); },
    closeTop: () => {
      const top = [...open].sort((a, b) => Number(b[1].style.zIndex) - Number(a[1].style.zIndex))[0];
      if (top) hide(top[0]);
      return top !== undefined;
    },
    /** 把開著的視窗排成格子。 */
    tile: () => {
      const cols = Math.ceil(Math.sqrt(open.size));
      const rows = Math.ceil(open.size / cols);
      [...open.keys()].forEach((id, i) => {
        const [w, tall] = [(area.clientWidth - GAP) / cols - GAP, (area.clientHeight - GAP) / rows - GAP];
        Object.assign(places.get(id)!, { x: GAP + (i % cols) * (w + GAP), y: GAP + Math.floor(i / cols) * (tall + GAP), w, h: tall, max: false });
        lay(id);
      });
      store();
    },
  };
}
export type Windows = ReturnType<typeof createWindows>;
