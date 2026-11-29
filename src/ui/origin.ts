import { axes, CATEGORIES, poleName } from './data';
import { h } from './dom';
import { getLang, t } from './i18n';

/** 「名稱由來」section. Category and axis counts are derived from data/axes.json. */
export function originSection(full: boolean): HTMLElement {
  const zh = getLang() === 'zh';
  const groups = CATEGORIES.map((c) => ({ c, list: axes.filter((a) => a.category === c) }));
  const summary = groups.map((g) => zh ? `${t('cat_' + g.c)}（${g.list.length} 軸）` : `${t('cat_' + g.c)} (${g.list.length})`)
    .join(zh ? '、' : ', ');
  const sec = h('section', { class: full ? 'origin origin-full' : 'card origin', id: 'origin', 'aria-labelledby': 'origin-h' },
    h('h2', { id: 'origin-h' }, t('originTitle')));
  if (zh) {
    sec.append(
      h('p', null, h('b', null, '十二向度'), `：把政治觀點拆成 ${axes.length} 個「向度」（軸），每個向度有兩端，分屬 ${groups.length} 大類：${summary}。`),
      h('p', null, h('b', null, '政治光譜自省'), '：測驗的目的是讓你反思自己在各個光譜上大致落在哪裡，而不是替你貼標籤或做診斷。'));
  } else {
    sec.append(
      h('p', null, h('b', null, 'Twelve Dimensions'), `: political views are split into ${axes.length} dimensions (axes), each with two poles, grouped into ${groups.length} categories: ${summary}.`),
      h('p', null, h('b', null, 'Political self-reflection'), ': the quiz helps you reflect on roughly where you sit on each spectrum. It is not a label or a diagnosis.'));
  }
  if (full) {
    sec.append(
      h('p', null, zh
        ? '「向度」強調政治觀點不是單一的左右一條線：同一個人可以在經濟上偏向市場、在社會議題上偏向傳統，或是在其他組合之間。每個向度分別計算，因此結果是 12 個百分比，而不是一個總分。'
        : 'The word "dimension" reflects that political views are not a single left–right line: a person can lean toward markets on the economy and toward tradition on social questions, or any other combination. Each axis is scored separately, so the result is 12 percentages rather than one total score.'),
      h('ul', { class: 'origin-cats' }, groups.map((g) => h('li', null,
        h('b', null, `${t('cat_' + g.c)}${zh ? `（${g.list.length} 軸）` : ` (${g.list.length})`}`),
        zh ? '：' : ': ',
        g.list.map((a) => `${poleName(a.first)} ⟷ ${poleName(a.second)}`).join(zh ? '；' : '; ')))),
      h('p', null, zh
        ? '「自省」指的是自我檢視：百分比只表示你在這些陳述上的傾向，兩端不是好壞之分，也不代表你「是」某一種人。限制與注意事項見下方「限制聲明」。'
        : '"Self-reflection" means looking at your own views: a percentage only shows your leaning on these statements. The two poles are not good or bad, and the result does not say what kind of person you "are". See the limitations section below.'));
  }
  return sec;
}
