// 範例元件的 HTML 原文（頁面上顯示並可複製）。CSS 從 examples.css 依 cssMarker 那一段讀出來顯示，scripts/ui-reference.test.mjs 會檢查每個 marker 都存在。
'use strict';
window.KIT_EXAMPLES = [
  {
    id: 'bus',
    title: '公車到站列',
    note: '綠色是快到了，琥珀色是還要等一下，灰色是末班已過。站名用 sand-11 讓路線號碼最顯眼。',
    html: '<div class="bus-row">\n  <svg class="icon" aria-hidden="true"><use href="icons.svg#bus"></use></svg>\n  <span class="route">307</span>\n  <span class="stop">往 臺北車站</span>\n  <span class="eta soon">3 分</span>\n</div>\n<div class="bus-row">\n  <svg class="icon" aria-hidden="true"><use href="icons.svg#bus"></use></svg>\n  <span class="route">藍 15</span>\n  <span class="stop">往 捷運昆陽站</span>\n  <span class="eta later">18 分</span>\n</div>',
    cssMarker: '/* 公車到站列 */',
  },
  {
    id: 'vote',
    title: '得票長條（範例數字）',
    note: '長條寬度直接用百分比；兩個顏色都取第 9 階，亮度相近，比較時不會有一邊特別搶眼。',
    html: '<div class="vote">\n  <div class="row a">\n    <span>候選人甲</span>\n    <span class="bar"><span class="fill"></span></span>\n    <span class="pct">56%</span>\n  </div>\n  <div class="row b">\n    <span>候選人乙</span>\n    <span class="bar"><span class="fill"></span></span>\n    <span class="pct">44%</span>\n  </div>\n</div>',
    cssMarker: '/* 得票長條 */',
  },
  {
    id: 'tarot',
    title: '塔羅牌卡',
    note: 'plum 漸層加琥珀色圖示，滑過時用 Open Props 的 ease-out-3 曲線浮起；有開「減少動態」的使用者不會動。',
    html: '<div class="tarot">\n  <svg class="icon" aria-hidden="true"><use href="icons.svg#moon-stars"></use></svg>\n  <span class="name">星星</span>\n  <span class="sub">XVII · The Star</span>\n</div>',
    cssMarker: '/* 塔羅牌卡 */',
  },
];
