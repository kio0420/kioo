// 第一次進來的導覽。放在頁首下方，不遮住頁面；看過就記在 localStorage。
import { h } from './ui.ts';

const KEY = 'constitution-workshop:tour';
const STEPS = [
  ['每條都有漏洞', '你要寫 14 條。每個選項都有好處、代價和漏洞。沒有完美的條文。'],
  ['要三派簽字', '五派裡至少三派簽字，憲法才生效。可以給交換條件，或把條文寫模糊。'],
  ['合憲、灰色、違憲', '危機時，合憲的事直接做。灰色的事由法院判。違憲的事要看有沒有人敢出面擋。'],
  ['你只有寫的時候有權力', '按下開始後的 40 年，你不能插手，只能看別人怎麼用你寫的規則。'],
  ['報告怎麼看', '驗屍報告列出相關條文，再換掉一條重跑比較。數字只說明這個模型，不代表單一原因。'],
];

// 瀏覽器可能擋掉 localStorage，擋掉就當作沒看過
const seen = () => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };
const remember = () => { try { localStorage.setItem(KEY, '1'); } catch { /* 下次再顯示一次 */ } };

export function tour(header: Element) {
  let at = 0;
  const box = h('section', {
    class: 'tour', id: 'tour', 'aria-labelledby': 'tour-h',
    onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Escape') close(); },
  });
  const opener = h('button', { type: 'button', id: 'tour-open', 'aria-controls': 'tour', onclick: () => open() }, '怎麼玩');

  function close() {
    remember();
    box.remove();
    opener.focus();
  }
  function show() {
    const [title, body] = STEPS[at];
    const last = at === STEPS.length - 1;
    box.replaceChildren(
      h('p', { class: 'kicker' }, `怎麼玩 ${at + 1}／${STEPS.length}`),
      h('h2', { id: 'tour-h', tabindex: -1 }, title),
      h('p', {}, body),
      h('div', { class: 'row' },
        at > 0 && h('button', { type: 'button', id: 'tour-prev', onclick: () => go(at - 1) }, '上一步'),
        h('button', { type: 'button', id: 'tour-next', class: 'primary', onclick: () => (last ? close() : go(at + 1)) }, last ? '開始寫' : '下一步'),
        !last && h('button', { type: 'button', id: 'tour-skip', onclick: close }, '跳過')));
  }
  function go(to: number) {
    at = to;
    show();
    box.querySelector<HTMLElement>('#tour-next')!.focus();
  }
  function open() {
    at = 0;
    show();
    header.after(box);
    box.querySelector('h2')!.focus();
  }

  header.append(h('div', { class: 'row' }, opener));
  // 第一次自動打開，但不搶焦點
  if (!seen()) {
    show();
    header.after(box);
  }
}
