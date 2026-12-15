import { ANSWER_OPTIONS, ANSWER_OPTIONS_9, DEFINING_THRESHOLD, IDEOLOGY_AXES, MIN_FIGURE_COORDS, MIN_IDEOLOGY_SHARED, MIN_SAMPLE, MISSING_DIFF, MODE_CONFIG } from '../../engine';
import { axes, countries, extraIdeologies, figures, ideologies, parties, poleName, upstreamIdeologies } from '../data';
import { escapeHtml, h, staticHtml } from '../dom';
import { getLang, t } from '../i18n';
import { mountPage } from '../layout';
import { originSection } from '../origin';
import { twBank } from '../tw-data';
import { principles } from './taiwan';
import { POLITY_MIN_SHARED } from '../result-sections';

// Counts shown on this page are computed from the data files, so they never go stale.
const axisCount = (id: string) => ideologies.filter((i) => typeof i.coords[id] === 'number').length;
const axisCountList = () => axes.map((a) => `${axName(a.id)}：${axisCount(a.id)}`).join('；');
const curCountries = () => countries.filter((c) => c.era === 'current').length;
const histCountries = () => countries.length - curCountries();
const partiesByCountry = (sep: string, en = false) => {
  const m = new Map<string, number>();
  for (const p of parties) {
    const c = en ? p.country_en || p.country : p.country;
    m.set(c, (m.get(c) ?? 0) + 1);
  }
  return [...m].map(([c, n]) => `${escapeHtml(c)} ${n}`).join(sep);
};
const partyYears = () => {
  const ys = parties.map((p) => p.asof ?? 0).filter(Boolean);
  return `${Math.min(...ys)}–${Math.max(...ys)}`;
};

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
    ['第一端 &gt; 90%', '第 1 級（最強偏第一端）'], ['&gt; 75% 至 90%', '第 2 級'], [`${50 + thr}% 至 75%`, '第 3 級'],
    [`&gt; ${50 - thr}% 至 &lt; ${50 + thr}%`, '第 4 級（中間）'], [`25% 至 ${50 - thr}%`, '第 5 級'], ['10% 至 &lt; 25%', '第 6 級'], ['&lt; 10%', '第 7 級（最強偏第二端）'],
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
<p>快速版與迷你版會隨機挑 6 軸（一半），把等級 <i>l</i> 換成 9−<i>l</i>。例如在被鏡像的軸上，快速版改抽等級 ${mirrorText('quick')}，迷你版改抽等級 ${mirrorText('mini')}。原因是題組本身並不對稱（例如快速版的等級 2、3、4 都偏第一端，只有 6、8 偏第二端），若每軸都用同一組，抽中的題目會系統性偏向同一端；鏡像讓不對稱隨機分散到不同軸上；計分時再讓兩端各佔一半（見下方公式），抵銷不看內容都回答同意的偏差。抽題與鏡像都由隨機種子決定，因此重新整理頁面可還原同一份題目。</p>

<h2 id="answers">作答值與反向計分</h2>
<table><thead><tr><th>選項</th><th>作答值</th></tr></thead><tbody>${rows}</tbody></table>
<p>偏向第一端的題目，作答值直接計入；偏向第二端的題目，作答值反向（乘以 −1）後計入，使「同意」永遠代表傾向該題所屬的那一端。</p>

<h2 id="formula">公式</h2>
<p class="formula">第一端 ＝ 50% ＋ 50% × 平均 ÷ 2</p>
<p>平均是「第一端題的平均」與「第二端題（反向後）的平均」再取平均，只算已作答的題目；某軸只答到其中一端的題目時，就用那一端的平均。第二端 ＝ 100% − 第一端。全部「非常同意」第一端題、「非常不同意」第二端題則為 100%，全部中立為 50%。兩端題數相同時（例如完整版每端 12 題），結果與直接平均所有題目完全相同。</p>
<p>兩端各佔一半，是為了抵銷「同意傾向」：快速版每軸 5 題（一端 3 題、另一端 2 題），迷你版每軸 3 題（2 比 1）。若直接平均所有題目，一個人不看內容全部回答「同意」，每一軸都會被推向題數較多的那一端（迷你版會得到 67% / 33%）；兩端各佔一半後，全部同意或全部不同意都會得到 50%。跳過的題目不計分。</p>
<h3>範例：68.75% / 31.25%</h3>
<p>某軸共 5 題：3 題平等題你都回答「同意」（各 +1，平均 +1）；2 題市場題你回答「有點不同意」（各 −0.5）。市場題屬第二端，反向後各為 +0.5，平均 +0.5。平均 ＝ (1 + 0.5) ÷ 2 ＝ 0.75，因此第一端（平等）＝ 50% + 50% × 0.75 ÷ 2 ＝ <b>68.75%</b>，第二端（市場）＝ 31.25%。</p>

<h2 id="labels">七級標籤</h2>
<p>每軸依第一端百分比對應七個描述性標籤（由第一端至第二端）：</p>
<table><thead><tr><th>第一端百分比</th><th>標籤</th></tr></thead><tbody>${labelRows}</tbody></table>

<h2 id="defining">定義性觀點</h2>
<p>某軸偏離 50% 達 ${thr} 個百分點以上（即偏向某一端 ≥ ${50 + thr}%），就算作一項「定義性觀點」，並依偏離程度排序。結果頁以 ★ 標示。七級標籤的中間級正好在這個門檻前結束，所以標了 ★ 的軸不會同時顯示「中間」的標籤。</p>
<h3>結果句</h3>
<p>取最強的三項定義性觀點，依其傾向程度加上副詞：≥ 80% 為「強烈」、≥ 63% 為「明確」，其餘為「略為」。若沒有任何定義性觀點，則說明你整體居中。</p>
<h3>類型命名</h3>
<p>取兩條最強的定義性觀點：<b>第二強的形容詞 ＋ 最強的名詞</b>（形容詞與名詞取自各端的命名）。只有一條時只用其名詞；沒有定義性觀點時稱為「中間派」。</p>

<h2 id="ideologies">意識形態配對</h2>
<p>本站收錄 ${ideologies.length} 種意識形態：${upstreamIdeologies.length} 種來自上游 12axes（見來源說明），另外 ${extraIdeologies.length} 種是本專案新增的（例如凱末爾主義、發展型國家、三民主義、法團主義等）。上游資料只有 4 個軸有座標（${IDEOLOGY_AXES.map(axName).join('；')}），這部分保持原樣；其餘 8 軸的座標由本專案編輯群補上，放在獨立檔案（data/ideology-coords-ext.json、data/ideologies-extra.json），載入時才合併，來源一目了然。現在每種意識形態最多有 12 軸的座標，各軸有座標的意識形態數量：${axisCountList()}。</p>
<p>相似度 ＝ 100 − RMS（你與該意識形態在<b>雙方都有數值的軸</b>上差距的均方根），至少要有 ${MIN_IDEOLOGY_SHARED} 軸可比對才會參與，取最高的三項，畫面上會註明依幾軸比對。座標是本專案的編輯估計：每個非空值都附依據說明，沒有明確立場就留空（null），而且<b>不是複製自其他網站</b>；各派別內部立場不一，座標只代表其典型或經典主張的大方向。</p>
<p>與原版的差異：原版 12axes 把意識形態的外交座標拿去跟<b>貿易軸</b>（保護主義／全球化）比較，但這個座標的語意其實是「國際主義程度」，因此本站改為與<b>國際主義 vs 民族主義</b>軸比較。</p>

<h2 id="figures">人物配對</h2>
<p>本站收錄 ${figures.length} 位人物，座標涵蓋 12 軸，皆為編輯群依公開文獻所做的<b>估計值</b>，並非當事人自評。配對時使用全部 12 軸：人物在某軸沒有明確立場（空白）時，該軸差距一律記為 ${MISSING_DIFF} 分；人物至少要有 ${MIN_FIGURE_COORDS} 軸有座標才會參與配對。相似度 ＝ 100 − RMS（12 軸差距的均方根），取最高的三位。</p>

<h2 id="categories">分面向的人物配對</h2>
<p>「最接近的人物」下方另外列出<b>政府體制、外交與軍事、經濟、社會與文化</b>四個面向各自最接近的一位人物。做法與總體配對相近，但每個面向只用該面向的軸（各面向包含哪些軸，以 data/axes.json 的分類為準），而且只比對人物<b>有座標的軸</b>：缺值不會被當成 ${MISSING_DIFF} 分差距，而是直接略過；人物在該面向至少要有 2 軸有座標才會參與。相似度 ＝ 100 − RMS（該面向有座標之軸的差距的均方根）。因為只用 2 至 3 軸，這個結果比總體配對更容易受單一軸影響，請當作「這一塊接近誰」的參考。</p>

<h2 id="polities">國家與政黨配對</h2>
<p>「最接近的國家」「最接近的政黨」用和意識形態相同的公式：相似度 ＝ 100 − RMS（你與對方在<b>對方有數值的軸</b>上差距的均方根），對方至少要有 ${POLITY_MIN_SHARED} 軸有數值才會參與，每組顯示最接近的 5 個，並註明依幾軸比對。展開每一項可以看到各軸的數值與依據說明。畫面只顯示名稱、國家與時期，不放照片。</p>
<ul>
<li><b>國家</b>：收錄 ${countries.length} 筆，其中「現今」${curCountries()} 筆、「歷史」${histCountries()} 筆，在結果頁分成兩個分頁。同一個國家在不同時期立場差很多（例如同一國的戴高樂時期與現今），所以每一筆都標明時期，並視為各自獨立的對象。座標依該國（該時期）的憲政體制、主要法律與政策的大方向估計。</li>
<li><b>政黨</b>：收錄 ${parties.length} 個，只收有公開黨綱或政見文件可查的政黨；各國數量：${partiesByCountry('、')}。每個政黨標明所依據的版本年份（目前為 ${partyYears()} 年）。政黨立場會隨選舉與領導層改變，數值只代表標明的年份。</li>
</ul>
<p>估計方式：由本專案編輯群依公開文件（憲法、黨綱、政見）的大方向，對每一軸估計偏向第一端的百分比，50 表示中立或混合；各陣營、各國採用同一套標準，不因立場不同而放寬或加嚴；沒有明確立場的軸留空，不會被當成 50。每個非空值都附依據說明（只寫大方向與所依據的文件名稱與年份，不引用逐字條文或精確數字）。</p>
<p>限制：這些是<b>編輯估計</b>，不是官方評分，也<b>不是複製自其他網站</b>，可能有誤，也會隨時間過時；一個政黨或國家內部立場並不一致，同一個數字無法涵蓋所有派別；收錄名單有限，沒有出現在名單裡的對象不代表較不重要。請當作「大致像誰」的參考，不要當成對任何政黨或國家的評價。</p>

<h2 id="insights">你的獨特之處與內在張力</h2>
<p>這兩個區塊拿你的分數和本站的意識形態資料庫（目前 ${ideologies.length} 種）做比較，只用到資料庫裡<b>有座標的軸</b>：上游 4 軸加上本專案補的 8 軸，每一軸有座標的意識形態數量見上方「意識形態配對」。</p>
<ul>
<li><b>最少見的立場</b>：每一軸先看你偏向哪一端，再數資料庫裡有幾種意識形態比你「更」偏向同一端，除以該軸有座標的意識形態總數。比例最低的那一軸就是「最少見」。恰好 50% 的軸沒有偏向，不列入。畫面一定同時寫出分母（例如「資料庫 ${ideologies.length} 種中只有 3 種」）。</li>
<li><b>最常見的軸</b>：你的分數與資料庫該軸中位數距離最近的一軸。</li>
<li><b>內在張力</b>：把你「明確偏向」（偏向某一端 ≥ ${50 + DEFINING_THRESHOLD}%，與定義性觀點同一個門檻）的軸兩兩配對，數資料庫裡有幾種意識形態在這兩軸都偏向和你相同的那一端（同樣以 ≥ ${50 + DEFINING_THRESHOLD}% 為準，兩軸都要有座標才算入分母），顯示比例最低的一組，並列出最多 3 種符合的意識形態。</li>
</ul>
<p>限制：某一軸（或某一組兩軸）有座標的意識形態少於 ${MIN_SAMPLE} 種時，樣本太小，該項不顯示；沒有任何一項符合時整個區塊不出現。資料庫是編輯整理的意識形態清單，<b>不是真實人口的分布</b>，「少見」只表示在這份清單裡少見，不代表在社會上少見或不被接受。</p>

<h2 id="compare">與他人對比</h2>
<p>貼上另一個結果連結，頁面只讀取網址 <code>?</code> 後面的查詢字串（<code>m</code>、<code>r</code>，以及 9 點結果的 <code>sc</code>、<code>r7</code>），用和開啟結果頁相同的方式解碼，<b>不會對該網址發出任何請求</b>。整體相似度與其他配對相同：100 − RMS（12 軸差距的均方根）。12 軸逐軸並排顯示兩人的第一端百分比與差距點數，並標出差距最大的 3 軸。若一方是 9 點量表、另一方是 7 點量表，兩種量表不能逐點比較，因此 9 點那一方改用「7 點等價」分數，並在畫面上註明。名字欄位是選填的，只顯示在畫面上，不會儲存，也不會放進任何網址。連結讀不出結果時會顯示錯誤訊息。</p>

<h2 id="card">分享卡圖片與列印</h2>
<p>「下載結果卡」會在你的瀏覽器裡用 canvas 畫出一張 1080×1920 的 PNG，版面是直式海報：背景顏色依你在「平等／市場」與「安全／自由」兩軸的位置決定，內容有類型、12 軸各自偏向的一端與百分比、最接近的 3 個意識形態（第一名附一句說明）、最接近的 3 位人物與 3 個現今國家、以這兩軸畫的政治座標，以及本站網址和一個可以掃描打開這份結果的 QR code（台灣版會加上標示）。QR code 由本站自己的程式產生，不經過任何外部服務。只使用系統字型，不載入任何外部圖片或字型，圖片也不會上傳；太長的文字會自動換行或截斷。「列印／存成 PDF」呼叫瀏覽器的列印功能：選單、按鈕與輸入框不會印出，展開的說明會全部展開，長條與卡片盡量不被分頁切斷。</p>

<h2 id="url">結果網址編碼</h2>
<p>結果頁網址格式為 <code>result.html?m=版本&amp;r=…</code>，其中 <code>r</code> 是 12 個軸（固定順序）的第一端百分比 ×10，各以 2 位 36 進位字元編碼（共 24 字元）。網址本身即包含完整結果。網站沒有自己的後端，不會上傳你的逐題答案；但開啟結果頁時，網址（含各軸分數）會像一般網頁請求一樣送到 GitHub Pages，也會留在瀏覽器的歷史紀錄。進行中的作答只存在你瀏覽器的 localStorage，完成後即清除，7 天沒有繼續也會自動刪除；首頁可以手動刪除。為了提供結果頁的「下載我的作答」，完成測驗時會把你的逐題答案另外存在這台裝置的 localStorage（最多保留最近 5 筆），只在本機使用、不會傳送到任何地方，也不在分享連結裡；可在結果頁按「刪除這台裝置上的作答紀錄」清除。</p>

<h2 id="scale9">9 點量表（Beta）</h2>
<p><b>這是實驗功能。</b>預設的七級量表完全不受影響；只有網址帶 <code>scale=9</code>（例如從首頁或台灣版的「試用 9 點量表（Beta）」進入）才會啟用。它可以和台灣版搭配（<code>quiz.html?mode=full&amp;ed=tw&amp;scale=9</code>）。</p>
<h3>選項與作答值</h3>
<table><thead><tr><th>選項</th><th>作答值</th></tr></thead><tbody>${rows9}</tbody></table>
<p>與七級量表相比，多了兩端的「極度同意／極度不同意」（±3）。題目、反向計分與題組抽樣完全相同。</p>
<h3>主要分數與 7 點等價</h3>
<p class="formula">第一端（主要）＝ 50% ＋ 50% × 平均 ÷ 3</p>
<p class="formula">第一端（7 點等價）＝ 50% ＋ 50% × 平均′ ÷ 2，其中平均′ 是把每題作答值先截斷到 −2…+2（±3 視為 ±2）再計算的平均</p>
<p>平均的算法與七級量表相同（兩端各佔一半）。</p>
<p>兩個分數都顯示，是因為九級量表的結果與七級量表的結果不能直接逐點比較：同樣的態度，在不同刻度下會落在不同位置。「7 點等價」讓你看到若把極度回答當成「非常」回答，結果會是多少，用來判斷是否多半由極端回答所推動。標籤、類型名稱、定義性觀點、意識形態與人物配對一律使用<b>主要的 9 點分數</b>。範例：某軸 3 題第一端題，回答 +3、+3、−1（平均 5 ÷ 3）：主要分數 ＝ 50 + 50 × (5 ÷ 3) ÷ 3 ≈ 77.8%；7 點等價 ＝ 截斷為 +2、+2、−1（平均 1），50 + 50 × 1 ÷ 2 ＝ 75%。</p>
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
<li>意識形態、人物、國家與政黨配對只是座標上的相近程度；這些座標都是編輯估計值，可能有誤，且立場會隨時間改變。</li>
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
<p><b>Mirroring</b>: in Quick and Mini, a random half of the axes (6) swap level <i>l</i> for 9−<i>l</i>, so that the asymmetric question sets do not systematically favour one pole; scoring then weighs each pole half (see the formula). Selection is seeded, so reloading restores the same quiz.</p>
<h2 id="answers">Answer values</h2>
<table><thead><tr><th>Option</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table>
<p>Second-pole statements are reverse-scored (value × −1).</p>
<h2 id="formula">Formula</h2>
<p class="formula">First pole = 50% + 50% × mean ÷ 2</p>
<p>The mean is the average of two averages: the first-pole items' and the second-pole items' (reversed), over answered items only; with only one pole answered on an axis, that pole's average. With equal counts per pole (12 each in Full) this is exactly the plain mean. Each pole weighs half so that agreeing (or disagreeing) with everything regardless of content gives 50%: Quick asks 3 items on one pole and 2 on the other, Mini 2 and 1, and a plain mean would push every axis towards the larger side (67% / 33% in Mini). Skipped questions are not scored.</p>
<p>Example: 3 equality questions answered "Agree" (+1 each, average +1) and 2 market questions answered "Somewhat disagree" (−0.5, reversed to +0.5, average +0.5): mean (1 + 0.5) ÷ 2 = 0.75 → 50 + 50 × 0.75 ÷ 2 = 68.75% / 31.25%.</p>
<h2 id="labels">Labels, defining views, type name</h2>
<p>Seven labels use thresholds on the first-pole %: &gt;90, &gt;75, ≥${50 + DEFINING_THRESHOLD}, between ${50 - DEFINING_THRESHOLD} and ${50 + DEFINING_THRESHOLD} (centre), ≥25, ≥10, &lt;10. The centre band ends where a defining view starts, so an axis marked ★ never reads as centrist. A defining view is an axis at least ${DEFINING_THRESHOLD} points from 50 (≥ ${50 + DEFINING_THRESHOLD}%). The result sentence uses the top three, with "strongly" (≥80%), "clearly" (≥63%) or "slightly". The type name is the second-strongest view's adjective plus the strongest view's noun; with none, "Centrist".</p>
<h2 id="ideologies">Ideology matching</h2>
<p>${ideologies.length} ideologies: ${upstreamIdeologies.length} from the upstream 12axes data (see credits) and ${extraIdeologies.length} added by this project (e.g. Kemalism, developmental state, the Three Principles of the People, corporatism). The upstream data has coordinates on only 4 axes (${IDEOLOGY_AXES.map(axName).join('; ')}) and is kept as is; this project's editorial estimates for the other 8 axes live in separate files (data/ideology-coords-ext.json, data/ideologies-extra.json) and are merged at load time. Ideologies now have up to 12 coordinates; ideologies with a coordinate per axis: ${axisCountList()}.</p>
<p>Similarity = 100 − RMS difference over the axes where <b>both sides have a number</b>; at least ${MIN_IDEOLOGY_SHARED} shared axes are required, the top three are shown, and the page says how many axes were compared. Coordinates are editorial estimates (each non-null value has a stated basis, null = no clear position) and are <b>not copied from any other site</b>; schools within an ideology differ, so a value only reflects its typical or classic position.</p>
<p>Unlike the original, which compared the ideologies' diplomatic coordinate with the trade axis, this site compares it with Internationalist vs Nationalist, which is what the coordinate actually measures.</p>
<h2 id="figures">Figure matching</h2>
<p>${figures.length} figures with editorial estimates on 12 axes. Missing axes count as a ${MISSING_DIFF}-point gap; at least ${MIN_FIGURE_COORDS} axes are required; similarity = 100 − RMS.</p>
<h2 id="categories">Closest figure by area</h2>
<p>Under "Closest figures" the page also lists the closest figure in each of four areas: government, foreign &amp; military, economy, and society &amp; culture. Each area uses only its own axes and only the axes the figure has a coordinate on (a missing coordinate is skipped, not counted as a ${MISSING_DIFF}-point gap); a figure needs at least 2 coordinates in the area. Similarity = 100 − RMS over those axes. With only 2–3 axes a single axis weighs a lot, so treat it as a rough pointer.</p>
<h2 id="polities">Countries and parties</h2>
<p>"Closest countries" and "Closest parties" use the same formula: similarity = 100 − RMS over the axes where the entry has a number; an entry needs at least ${POLITY_MIN_SHARED} such axes, the top 5 are listed, and the number of axes compared is shown. Expanding an entry shows its values and the basis per axis. Only names, country and period are shown, no photos.</p>
<ul>
<li><b>Countries</b>: ${countries.length} entries, ${curCountries()} Current and ${histCountries()} Historical (two tabs on the result page). A country differs a lot between periods, so each entry states its period and is a separate item. Estimated from the constitutional system, main laws and policy direction of that country in that period.</li>
<li><b>Parties</b>: ${parties.length}, only parties with a public platform or policy document; by country: ${partiesByCountry(', ', true)}. Each states the year of the edition used (${partyYears()} now). Parties change with elections and leadership; values describe only the year shown.</li>
</ul>
<p>How estimated: the editors estimate, for each axis, the percentage leaning to the first pole (50 = neutral or mixed) from the general direction of public documents (constitutions, platforms, manifestos), using one standard for every camp and country; axes with no clear position are left blank, not set to 50. Each non-null value cites its basis, kept to the general direction plus the document name and year (no verbatim clauses or precise figures).</p>
<p>Limits: these are <b>editorial estimates</b>, not official scores and <b>not copied from any other site</b>; they may be wrong, go out of date, and cannot cover every faction inside a party or country. The list is limited; absence from it says nothing about importance. Read results as "roughly resembles", not as a judgement of any party or country.</p>
<h2 id="insights">What makes you distinctive, and inner tension</h2>
<p>These blocks compare your scores with the ideology database (${ideologies.length} ideologies now), using only the axes an ideology has a coordinate on: the 4 upstream axes plus the 8 this project added (counts per axis are listed under "Ideology matching").</p>
<ul>
<li><b>Rarest stance</b>: for each axis, the share of database ideologies lying further towards your side than you, among those with a coordinate on that axis. The lowest share is the rarest. An axis at exactly 50% has no side and is skipped. The number of ideologies counted is always shown.</li>
<li><b>Most typical axis</b>: the axis where your score is closest to the database median.</li>
<li><b>Inner tension</b>: all pairs of axes where you clearly lean (≥ ${50 + DEFINING_THRESHOLD}% to one pole, the same threshold as defining views); for each pair, how many ideologies lean the same way as you on both (also ≥ ${50 + DEFINING_THRESHOLD}%, counting only ideologies valued on both). The lowest share is shown with up to 3 matching ideologies.</li>
</ul>
<p>Limits: with fewer than ${MIN_SAMPLE} ideologies on an axis (or pair), that item is not shown; if nothing qualifies the whole block is hidden. The database is an editorial list, <b>not a distribution of real people</b>; "rare" only means rare in this list.</p>
<h2 id="compare">Compare with someone</h2>
<p>Paste another result link. The page reads only the query string after <code>?</code> (<code>m</code>, <code>r</code>, and <code>sc</code>/<code>r7</code> for 9-point results), decodes it as the result page does, and <b>makes no request to that URL</b>. Overall similarity = 100 − RMS of the 12 per-axis differences; the 12 axes are shown side by side with the gap, and the 3 largest gaps are highlighted. If one result is 9-point and the other 7-point, the 9-point side is replaced by its 7-point equivalent (the scales are not comparable point for point) and a note says so. The name is optional, shown on screen only, never stored or put in a URL. Unreadable links show an error.</p>
<h2 id="card">Share card and printing</h2>
<p>"Download result card" draws a 1080×1920 PNG in your browser with a canvas: a portrait poster whose background colour follows your position on the equality/markets and security/freedom axes, with your type, the pole each of the 12 axes leans towards and its percentage, your 3 closest ideologies (the first with a one-line description), your 3 closest figures and 3 closest present-day countries, a compass drawn from those two axes, and the site address with a QR code that opens this result (marked for the Taiwan edition). The QR code is made by the site's own code, with no outside service. It uses system fonts only, loads no external images or fonts, uploads nothing, and wraps or truncates long text. "Print / save as PDF" uses the browser's print dialog: menus, buttons and inputs are left out, collapsed details are expanded, and bars and cards avoid page breaks.</p>
<h2 id="url">Result URL</h2>
<p><code>result.html?m=mode&amp;r=…</code> where <code>r</code> holds 12 scores ×10 in base 36 (2 chars each). There is no backend and your individual answers are never uploaded, but opening a result page sends its URL (with your scores) to GitHub Pages like any page request, and it stays in your browser history. Unfinished answers live only in localStorage: cleared on completion, after 7 days without activity, or with the delete button on the home page. To power the result page's answer download, your finished answers are also kept in localStorage on this device (last 5 only); they are used locally, never sent anywhere, are not in the share link, and can be deleted from the result page.</p>
<h2 id="scale9">9-point scale (Beta)</h2>
<p><b>This is experimental.</b> The default 7-point scale is untouched; the 9-point scale is only used when the URL has <code>scale=9</code> (for example via "Try the 9-point scale (Beta)" on the home or Taiwan page). It combines with the Taiwan edition (<code>quiz.html?mode=full&amp;ed=tw&amp;scale=9</code>).</p>
<table><thead><tr><th>Option</th><th>Value</th></tr></thead><tbody>${rows9}</tbody></table>
<p>Compared with the 7-point scale it adds "Extremely agree / disagree" (±3) at the ends. Questions, reverse scoring and sampling are identical.</p>
<p class="formula">First pole (main) = 50% + 50% × mean ÷ 3</p>
<p class="formula">First pole (7-point equivalent) = 50% + 50% × mean′ ÷ 2, where mean′ clamps every answer to −2…+2 (±3 counts as ±2) first; both means are pole-balanced as on the 7-point scale</p>
<p>Both are shown because results on a 9-point scale are not directly comparable point-for-point with 7-point results. The equivalent shows what the result would be if extreme answers were counted as "strong" ones. Labels, type name, defining views, ideology and figure matching all use the <b>main 9-point score</b>. Example: three first-pole items answered +3, +3, −1 (mean 5 ÷ 3): main = 50 + 50 × (5 ÷ 3) ÷ 3 ≈ 77.8%; equivalent = clamped +2, +2, −1 (mean 1) → 50 + 50 × 1 ÷ 2 = 75%.</p>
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
<li>Figure, ideology, country and party coordinates are editorial estimates and may be wrong or out of date.</li>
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
