import { ANSWER_OPTIONS, ANSWER_OPTIONS_9, DEFINING_THRESHOLD, IDEOLOGY_AXES, MIN_FIGURE_COORDS, MISSING_DIFF, MODE_CONFIG } from '../../engine';
import { axes, figures, ideologies, poleName } from '../data';
import { escapeHtml, h, staticHtml } from '../dom';
import { getLang, t } from '../i18n';
import { mountPage } from '../layout';
import { originSection } from '../origin';
import { twBank } from '../tw-data';
import { principles } from './taiwan';

const lv = (m: 'full' | 'quick' | 'mini') => MODE_CONFIG[m].levels;
const lvText = (m: 'quick' | 'mini') => lv(m)!.join('、');
const mirrorText = (m: 'quick' | 'mini') => lv(m)!.map((l) => 9 - l).sort((a, b) => a - b).join('、');
const perAxis = (m: 'quick' | 'mini') => lv(m)!.length;
// Pole names come from data/axes.json (merged from translation files), so they are escaped
// before going into the staticHtml templates below.
const axName = (id: string) => {
  const a = axes.find((x) => x.id === id)!;
  return escapeHtml(`${poleName(a.first)} / ${poleName(a.second)}`);
};

function zhHtml(): string {
  const thr = DEFINING_THRESHOLD;
  const rows9 = ANSWER_OPTIONS_9.map((o) => `<tr><td>${o.zh}</td><td>${o.value > 0 ? '+' : o.value < 0 ? '−' : ''}${Math.abs(o.value)}</td></tr>`).join('');
  const rows = ANSWER_OPTIONS.map((o) => `<tr><td>${o.zh}</td><td>${o.value > 0 ? '+' : ''}${o.value}</td></tr>`).join('');
  const labelRows = [
    ['第一端 &gt; 90%', '第 1 級（最強偏第一端）'], ['&gt; 75% 至 90%', '第 2 級'], ['&gt; 60% 至 75%', '第 3 級'],
    ['40% 至 60%', '第 4 級（中間）'], ['25% 至 &lt; 40%', '第 5 級'], ['10% 至 &lt; 25%', '第 6 級'], ['&lt; 10%', '第 7 級（最強偏第二端）'],
  ].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  return `
<h2 id="structure">題庫結構</h2>
<p>題庫共 12 軸 × 8 級 × 每級 3 題 ＝ 288 題。每一軸有兩端（第一端與第二端）；等級 1–4 的題目偏向第一端（1 為最強烈、4 為溫和），等級 5–8 偏向第二端（5 為溫和、8 為最強烈）。每題是一句陳述，你以七級量表表達同意程度。</p>

<h2 id="modes">三種版本</h2>
<ul>
<li><b>完整版</b>：全部 288 題，隨機排序，每軸 24 題。</li>
<li><b>快速版</b>：每軸從等級 ${lvText('quick')} 各抽 1 題（每軸 ${perAxis('quick')} 題，共 ${perAxis('quick') * 12} 題）。這組等級源自原版 12axes 快速版的抽題方式（索引 1、2、3、5、7，即等級 2、3、4、6、8）。</li>
<li><b>迷你版</b>：每軸從等級 ${lvText('mini')} 各抽 1 題（每軸 ${perAxis('mini')} 題，共 ${perAxis('mini') * 12} 題）。它是快速版的子集：同一端的強烈＋溫和題、另一端中等題，兼顧兩端與強弱。</li>
</ul>
<h3 id="mirror">鏡像</h3>
<p>快速版與迷你版會隨機挑 6 軸（一半），把等級 <i>l</i> 換成 9−<i>l</i>。例如在被鏡像的軸上，快速版改抽等級 ${mirrorText('quick')}，迷你版改抽等級 ${mirrorText('mini')}。原因是題組本身並不對稱（例如快速版的等級 2、3、4 都偏第一端，只有 6、8 偏第二端），若每軸都用同一組，抽中的題目會系統性偏向同一端；鏡像讓不對稱隨機分散到不同軸上。抽題與鏡像都由隨機種子決定，因此重新整理頁面可還原同一份題目。</p>

<h2 id="answers">作答值與反向計分</h2>
<table><thead><tr><th>選項</th><th>作答值</th></tr></thead><tbody>${rows}</tbody></table>
<p>偏向第一端的題目，作答值直接計入；偏向第二端的題目，作答值反向（乘以 −1）後計入，使「同意」永遠代表傾向該題所屬的那一端。</p>

<h2 id="formula">公式</h2>
<p class="formula">第一端 ＝ 50% ＋ 50% × 總和 ÷ (2 × 題數)</p>
<p>其中總和為該軸所有已作答題目（反向後）作答值之和，題數為該軸已作答題數；第二端 ＝ 100% − 第一端。全部「非常同意」第一端題則為 100%，全部中立為 50%。</p>
<h3>範例：70% / 30%</h3>
<p>某軸共 5 題：3 題平等題你都回答「同意」（各 +1，共 +3）；2 題市場題你回答「有點不同意」（各 −0.5）。市場題屬第二端，反向後各為 +0.5，共 +1。總和 ＝ 3 + 1 ＝ 4，題數 ＝ 5，因此第一端（平等）＝ 50% + 50% × 4 ÷ 10 ＝ <b>70%</b>，第二端（市場）＝ 30%。</p>

<h2 id="labels">七級標籤</h2>
<p>每軸依第一端百分比對應七個描述性標籤（由第一端至第二端）：</p>
<table><thead><tr><th>第一端百分比</th><th>標籤</th></tr></thead><tbody>${labelRows}</tbody></table>

<h2 id="defining">定義性觀點</h2>
<p>某軸偏離 50% 達 ${thr} 個百分點以上（即偏向某一端 ≥ ${50 + thr}%），就算作一項「定義性觀點」，並依偏離程度排序。結果頁以 ★ 標示。</p>
<h3>結果句</h3>
<p>取最強的三項定義性觀點，依其傾向程度加上副詞：≥ 80% 為「強烈」、≥ 63% 為「明確」，其餘為「略為」。若沒有任何定義性觀點，則說明你整體居中。</p>
<h3>類型命名</h3>
<p>取兩條最強的定義性觀點：<b>第二強的形容詞 ＋ 最強的名詞</b>（形容詞與名詞取自各端的命名）。只有一條時只用其名詞；沒有定義性觀點時稱為「中間派」。</p>

<h2 id="ideologies">意識形態配對</h2>
<p>本站收錄 ${ideologies.length} 種意識形態，每種在 4 個軸上有座標：${IDEOLOGY_AXES.map(axName).join('；')}。相似度 ＝ 100 − RMS（你與該意識形態在這 4 軸差距的均方根），取最高的三項。</p>
<p>與原版的差異：原版 12axes 把意識形態的外交座標拿去跟<b>貿易軸</b>（保護主義／全球化）比較，但這個座標的語意其實是「國際主義程度」，因此本站改為與<b>國際主義 vs 民族主義</b>軸比較。</p>

<h2 id="figures">人物配對</h2>
<p>本站收錄 ${figures.length} 位人物，座標涵蓋 12 軸，皆為編輯群依公開文獻所做的<b>估計值</b>，並非當事人自評。配對時使用全部 12 軸：人物在某軸沒有明確立場（空白）時，該軸差距一律記為 ${MISSING_DIFF} 分；人物至少要有 ${MIN_FIGURE_COORDS} 軸有座標才會參與配對。相似度 ＝ 100 − RMS（12 軸差距的均方根），取最高的三位。</p>

<h2 id="url">結果網址編碼</h2>
<p>結果頁網址格式為 <code>result.html?m=版本&amp;r=…</code>，其中 <code>r</code> 是 12 個軸（固定順序）的第一端百分比 ×10，各以 2 位 36 進位字元編碼（共 24 字元）。網址本身即包含完整結果。網站沒有自己的後端，不會上傳你的逐題答案；但開啟結果頁時，網址（含各軸分數）會像一般網頁請求一樣送到 GitHub Pages，也會留在瀏覽器的歷史紀錄。進行中的作答只存在你瀏覽器的 localStorage，完成後即清除，7 天沒有繼續也會自動刪除；首頁可以手動刪除。為了提供結果頁的「下載我的作答」，完成測驗時會把你的逐題答案另外存在這台裝置的 localStorage（最多保留最近 5 筆），只在本機使用、不會傳送到任何地方，也不在分享連結裡；可在結果頁按「刪除這台裝置上的作答紀錄」清除。</p>

<h2 id="scale9">9 點量表（Beta）</h2>
<p><b>這是實驗功能。</b>預設的七級量表完全不受影響；只有網址帶 <code>scale=9</code>（例如從首頁或台灣版的「試用 9 點量表（Beta）」進入）才會啟用。它可以和台灣版搭配（<code>quiz.html?mode=full&amp;ed=tw&amp;scale=9</code>）。</p>
<h3>選項與作答值</h3>
<table><thead><tr><th>選項</th><th>作答值</th></tr></thead><tbody>${rows9}</tbody></table>
<p>與七級量表相比，多了兩端的「極度同意／極度不同意」（±3）。題目、反向計分與題組抽樣完全相同。</p>
<h3>主要分數與 7 點等價</h3>
<p class="formula">第一端（主要）＝ 50% ＋ 50% × 總和 ÷ (3 × 題數)</p>
<p class="formula">第一端（7 點等價）＝ 50% ＋ 50% × 總和′ ÷ (2 × 題數)，其中總和′ 是把每題作答值先截斷到 −2…+2（±3 視為 ±2）再（反向後）加總</p>
<p>兩個分數都顯示，是因為九級量表的結果與七級量表的結果不能直接逐點比較：同樣的態度，在不同刻度下會落在不同位置。「7 點等價」讓你看到若把極度回答當成「非常」回答，結果會是多少，用來判斷是否多半由極端回答所推動。標籤、類型名稱、定義性觀點、意識形態與人物配對一律使用<b>主要的 9 點分數</b>。範例：某軸 3 題第一端題，回答 +3、+3、−1：主要分數 ＝ 50 + 50 × 5 ÷ 9 ≈ 77.8%；7 點等價 ＝ 截斷為 +2、+2、−1，50 + 50 × 3 ÷ 6 ＝ 75%。</p>
<h3>作答風格分析</h3>
<p>九級量表的結果頁多一個「作答風格分析」，包含三個指標：</p>
<ul>
<li><b>極端作答比例</b>：回答 |值| ≥ 2（非常或極度同意／不同意）的題數 ÷ 全部題目數；未作答的題目算作不極端。</li>
<li><b>同意傾向（默許）</b>：所有已作答題目的作答值平均，<b>不</b>做反向計分。正值表示不論題目內容都傾向回答同意；負值表示傾向不同意。</li>
<li><b>同時支持兩端的題組</b>：同一軸上，一題是第一端的強烈題（等級 1–2）、一題是第二端的強烈題（等級 7–8），而你兩題都回答「同意」以上（值 ≥ 1）。結果頁會依軸列出這些題組。迷你版每軸只有 3 題，不含兩端的強烈題，因此不會出現；快速版與完整版才可能。</li>
</ul>
<p>這些只是<b>供自省的提示，不是對你作答有效性或一致性的判定</b>。同時支持兩端可能是因為你對理想與現實有不同看法、題目措辭讓你各取所需，或只是不同題目問到不同層面，並不代表答錯；同意傾向與極端比例也可能反映文化或個人的作答習慣。這些指標沒有經過驗證，整個 9 點量表仍在實驗中，之後可能調整或移除。</p>
<h3>網址與隱私</h3>
<p>9 點結果網址在 <code>m=…&amp;r=…</code> 之外多三個參數：<code>sc=9</code>、<code>r7</code>（7 點等價，編碼同 <code>r</code>）與 <code>st</code>（7 個字元：極端比例 ×1000、同意傾向 +3 後 ×100、一個 12 位元遮罩標示哪些軸有同時支持兩端的題組）。分數是算好後存入網址，所以解碼時只是把 <code>r</code> 當作 9 點主要分數、<code>r7</code> 當作 7 點等價。沒有 <code>sc</code> 的舊網址照舊解讀為七級量表。分享連結只含這些彙總數字；矛盾題組的詳細題目只在作答的那台裝置（有本機作答紀錄時）顯示。9 點量表的進行中作答另存於不同的 localStorage 鍵（結尾 <code>.s9</code>），不會與七級量表互相覆蓋。</p>

<h2 id="limits">限制聲明</h2>
<ul>
<li>這是<b>自我反思工具</b>，不是經過驗證的心理測量工具，沒有信度、效度研究，不應用於診斷、篩選或評價任何人。</li>
<li>題目由英文<b>翻譯</b>而來，原始脈絡為<b>美國政治</b>；部分議題與用語在臺灣或其他社會的意義不同，作答時請以你理解的原意為準。</li>
<li>快速版（每軸 ${perAxis('quick')} 題）與迷你版（每軸 ${perAxis('mini')} 題）題數少，結果<b>波動較大</b>，同一個人重做可能得到不同結果；若想要較穩定的結果請使用完整版。</li>
<li>軸的兩端並非價值判斷上的「好」與「壞」；百分比表示傾向，不代表你「是」某種人。</li>
<li>意識形態與人物配對只是座標上的相近程度；人物座標為編輯估計值，可能有誤，且人物立場會隨時間改變。</li>
</ul>`;
}

function enHtml(): string {
  const rows9 = ANSWER_OPTIONS_9.map((o) => `<tr><td>${o.en}</td><td>${o.value > 0 ? '+' : o.value < 0 ? '−' : ''}${Math.abs(o.value)}</td></tr>`).join('');
  const rows = ANSWER_OPTIONS.map((o) => `<tr><td>${o.en}</td><td>${o.value > 0 ? '+' : ''}${o.value}</td></tr>`).join('');
  return `
<p><i>The full explanation is written in Traditional Chinese; this is a condensed English version.</i></p>
<h2 id="structure">Question bank</h2>
<p>12 axes × 8 levels × 3 questions = 288 statements. Levels 1–4 lean toward the first pole (1 strongest), levels 5–8 toward the second pole (8 strongest).</p>
<h2 id="modes">Modes</h2>
<ul>
<li><b>Full</b>: all 288 questions (24 per axis).</li>
<li><b>Quick</b>: one random question from each of levels ${lvText('quick')} per axis (${perAxis('quick')} per axis, 60 total), derived from the original 12axes short quiz.</li>
<li><b>Mini</b>: one question from each of levels ${lvText('mini')} per axis (${perAxis('mini')} per axis, 36 total), a subset of Quick.</li>
</ul>
<p><b>Mirroring</b>: in Quick and Mini, a random half of the axes (6) swap level <i>l</i> for 9−<i>l</i>, so that the asymmetric question sets do not systematically favour one pole. Selection is seeded, so reloading restores the same quiz.</p>
<h2 id="answers">Answer values</h2>
<table><thead><tr><th>Option</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table>
<p>Second-pole statements are reverse-scored (value × −1).</p>
<h2 id="formula">Formula</h2>
<p class="formula">First pole = 50% + 50% × sum ÷ (2 × number of questions)</p>
<p>Example: 3 equality questions answered "Agree" (+1 each) and 2 market questions answered "Somewhat disagree" (−0.5, reversed to +0.5): sum 4, 5 questions → 50 + 50 × 4 ÷ 10 = 70% / 30%.</p>
<h2 id="labels">Labels, defining views, type name</h2>
<p>Seven labels use thresholds on the first-pole %: &gt;90, &gt;75, &gt;60, 40–60, ≥25, ≥10, &lt;10. A defining view is an axis at least ${DEFINING_THRESHOLD} points from 50 (≥ ${50 + DEFINING_THRESHOLD}%). The result sentence uses the top three, with "strongly" (≥80%), "clearly" (≥63%) or "slightly". The type name is the second-strongest view's adjective plus the strongest view's noun; with none, "Centrist".</p>
<h2 id="ideologies">Ideology matching</h2>
<p>${ideologies.length} ideologies are compared on 4 axes (${IDEOLOGY_AXES.map(axName).join('; ')}); similarity = 100 − RMS difference. Unlike the original, which compared the ideologies' diplomatic coordinate with the trade axis, this site compares it with Internationalist vs Nationalist, which is what the coordinate actually measures.</p>
<h2 id="figures">Figure matching</h2>
<p>${figures.length} figures with editorial estimates on 12 axes. Missing axes count as a ${MISSING_DIFF}-point gap; at least ${MIN_FIGURE_COORDS} axes are required; similarity = 100 − RMS.</p>
<h2 id="url">Result URL</h2>
<p><code>result.html?m=mode&amp;r=…</code> where <code>r</code> holds 12 scores ×10 in base 36 (2 chars each). There is no backend and your individual answers are never uploaded, but opening a result page sends its URL (with your scores) to GitHub Pages like any page request, and it stays in your browser history. Unfinished answers live only in localStorage: cleared on completion, after 7 days without activity, or with the delete button on the home page. To power the result page's answer download, your finished answers are also kept in localStorage on this device (last 5 only); they are used locally, never sent anywhere, are not in the share link, and can be deleted from the result page.</p>
<h2 id="scale9">9-point scale (Beta)</h2>
<p><b>This is experimental.</b> The default 7-point scale is untouched; the 9-point scale is only used when the URL has <code>scale=9</code> (for example via "Try the 9-point scale (Beta)" on the home or Taiwan page). It combines with the Taiwan edition (<code>quiz.html?mode=full&amp;ed=tw&amp;scale=9</code>).</p>
<table><thead><tr><th>Option</th><th>Value</th></tr></thead><tbody>${rows9}</tbody></table>
<p>Compared with the 7-point scale it adds "Extremely agree / disagree" (±3) at the ends. Questions, reverse scoring and sampling are identical.</p>
<p class="formula">First pole (main) = 50% + 50% × sum ÷ (3 × number of questions)</p>
<p class="formula">First pole (7-point equivalent) = 50% + 50% × sum′ ÷ (2 × number of questions), where sum′ clamps every answer to −2…+2 (±3 counts as ±2) before summing</p>
<p>Both are shown because results on a 9-point scale are not directly comparable point-for-point with 7-point results. The equivalent shows what the result would be if extreme answers were counted as "strong" ones. Labels, type name, defining views, ideology and figure matching all use the <b>main 9-point score</b>. Example: three first-pole items answered +3, +3, −1: main = 50 + 50 × 5 ÷ 9 ≈ 77.8%; equivalent = clamped +2, +2, −1 → 50 + 50 × 3 ÷ 6 = 75%.</p>
<h3>Answer-style analysis</h3>
<ul>
<li><b>Extreme-answer ratio</b>: items answered with |value| ≥ 2 ÷ all quiz items (unanswered counts as not extreme).</li>
<li><b>Agreement tendency (acquiescence)</b>: mean of the raw answer values over answered items, <b>not</b> reverse-scored. Positive = a tendency to agree whatever the content.</li>
<li><b>Pairs supporting both ends</b>: on one axis, a strong first-pole item (levels 1–2) and a strong second-pole item (levels 7–8), both answered Agree or higher (value ≥ 1). Mini cannot produce any (no strong items from both ends); Quick and Full can.</li>
</ul>
<p>These are <b>reflective prompts, not judgements about the validity or consistency of your answers</b>. Supporting both ends can reflect different views about ideals and reality, wording that lets you take what you like from each, or items touching different aspects; it is not an error. They are unvalidated and the whole 9-point scale is experimental and may change or be removed.</p>
<p>A 9-point result URL adds <code>sc=9</code>, <code>r7</code> (7-point equivalent, encoded like <code>r</code>) and <code>st</code> (7 characters: extreme ratio ×1000, acquiescence + 3 then ×100, and a 12-bit mask of axes with such pairs) to <code>m=…&amp;r=…</code>. Scores are stored already computed: <code>r</code> is read as the 9-point main score and <code>r7</code> as the 7-point equivalent. Old URLs without <code>sc</code> still read as 7-point. Share links carry only these aggregates; the statements of such pairs are shown only on the device that took the quiz. In-progress 9-point answers use separate localStorage keys (ending <code>.s9</code>).</p>
<h2 id="limits">Limitations</h2>
<ul>
<li>A self-reflection tool, not a validated psychometric instrument.</li>
<li>Questions are translated from English and rooted in US politics.</li>
<li>Quick (${perAxis('quick')}/axis) and Mini (${perAxis('mini')}/axis) results vary more.</li>
<li>Figure coordinates are editorial estimates and may be wrong.</li>
</ul>`;
}

/** 「台灣校正版」 section: principles plus a collapsible before/after list of the calibrated items, by axis. */
function taiwanSection(): HTMLElement {
  const zh = getLang() === 'zh';
  const { changed, unchanged } = twBank.calibration;
  const items = twBank.questions.filter((q) => q.taiwan_calibrated);
  const list = h('div', { class: 'tw-changes' });
  for (const a of axes) {
    const rows = items.filter((q) => q.axis === a.id);
    if (!rows.length) continue;
    list.append(h('h3', { class: 'tw-axis' }, `${poleName(a.first)} / ${poleName(a.second)}`, ` (${rows.length})`),
      h('ul', { class: 'tw-change-list' }, rows.map((q) => h('li', { class: 'tw-change' },
        h('p', { class: 'tw-line tw-old' }, h('span', { class: 'tw-tag' }, t('twOrig')), zh ? q.original_text_zh : q.original_text_en),
        h('p', { class: 'tw-line tw-new' }, h('span', { class: 'tw-tag' }, t('twNew')), zh ? q.text_zh : q.text_en),
        q.calibration_note ? h('p', { class: 'tw-note muted small' }, `${t('twNote')}：`, q.calibration_note) : null))));
  }
  return h('div', { class: 'prose-body tw-section' },
    h('h2', { id: 'taiwan' }, t('twMethodH')),
    h('p', null, t('twCounts', { c: changed, u: unchanged })),
    h('h3', null, t('twPrinciplesH')),
    h('ul', null, principles().map((p) => h('li', null, p))),
    h('p', null, t('twUrlNote')),
    h('details', { class: 'tw-details' },
      h('summary', null, t('twTableSummary', { c: items.length })),
      list));
}

export function render(): void {
  mountPage({
    nav: 'method',
    title: () => t('methodTitle'),
    render(main) {
      const wrap = h('div', { class: 'wrap prose' }, h('h1', null, t('methodTitle')));
      wrap.append(originSection(true));
      wrap.append(staticHtml('div', 'prose-body', getLang() === 'zh' ? zhHtml() : enHtml()));
      wrap.append(taiwanSection());
      main.append(wrap);
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    },
  });
}
