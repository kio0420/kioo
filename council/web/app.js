import { $ as q, el, clear, theme, setThemeRoot, n0 } from './util.js';
import { loadIndex, loadDistrict, loadGeo, typeLabel, seatLabel, ROUNDS, CURRENT, setRound, getRound, roundLabel } from './data.js';
import { renderA } from './tabA.js';
import { renderB } from './tabB.js';
import { renderC } from './tabC.js';
import { renderD } from './tabD.js';

const TABS = { A: ['A 候選人', renderA], B: ['B 同選區比較', renderB], C: ['C 政黨', renderC], D: ['D 選區整體', renderD] };
const state = { incIndig: false, party: null, party2: null, sortJ: null, bNo: null };
let IDX, idxRound = null, route, token = 0, ROOT, active = () => true;
const $ = (s) => q(s, ROOT);
// 掛在九合一選舉地圖頁的「議員選區分析」分頁：網址為 #議員/縣市/選區/號次/分頁；歷屆在縣市前加屆次，例 #議員/2022/臺北市/…
const PREFIX = '議員';

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
function parseHash() {
  const p = location.hash.replace(/^#\/?/, '').split('/').map(dec);
  if (p[0] === PREFIX) p.shift();
  let round = CURRENT;
  if (/^\d{4}(-\d{4})?$/.test(p[0] || '')) { const k = p.shift(); if (ROUNDS.some((x) => x.k === k)) round = k; }
  return { round, county: p[0] || '新北市', dist: p[1] || null, cand: p[2] || null, tab: Object.hasOwn(TABS, p[3] ?? '') ? p[3] : 'A' }; // hasOwn: '#…/constructor' must not match
}
const hashOf = (r) => '#' + [PREFIX, ...(r.round && r.round !== CURRENT ? [r.round] : []), r.county, r.dist, r.cand, r.tab].map((x) => encodeURIComponent(x ?? '')).join('/');
function go(patch) { const r = { ...route, ...patch }; location.hash = hashOf(r); }

function showError(msg) {
  const box = $('#error'); box.hidden = false; box.textContent = msg;
}
const clearError = () => { $('#error').hidden = true; };

function fillSelect(sel, opts, val) {
  clear(sel);
  for (const [v, t] of opts) sel.append(el('option', { value: v, selected: v === val }, t));
}

async function render() {
  const my = ++token, stale = () => my !== token;
  clearError();
  const y = window.scrollY;
  const r = parseHash();
  if (r.round !== idxRound) {
    setRound(r.round);
    let ix;
    try { ix = await loadIndex(); } catch (e) { if (stale()) return; showError('無法讀取 ' + roundLabel(r.round) + ' 年的議員資料：' + e.message + '。請重新整理頁面再試一次。'); return; }
    if (stale()) return;
    IDX = ix; idxRound = r.round;
    fillSelect($('#sel-county'), IDX.counties.map((c) => [c.name, c.name]), null);
    const rn = clear($('#roundnote'));
    if (r.round !== CURRENT) {
      rn.append(el('b', null, roundLabel(r.round) + ' 年資料'), '：' + (IDX.note || ''), '資料為中選會選舉資料庫的投開票所明細（取自 ',
        el('a', { href: 'https://github.com/kiang/db.cec.gov.tw', target: '_blank', rel: 'noopener' }, 'kiang/db.cec.gov.tw'),
        ' 整理的開票檔），應選席次與當選結果依中選會公告。村里以 2021 年界線繪製，當年村里名稱或範圍不同而對不到的，地圖上以斜線標示，清單見 data/history/' + r.round + '/unmatched.csv。');
    }
    ROOT.querySelectorAll('.only-cur').forEach((x) => { x.hidden = r.round !== CURRENT; });
  }
  setRound(r.round);
  const cur = r.round === CURRENT;
  const cinfo = IDX.counties.find((c) => c.name === r.county) || IDX.counties.find((c) => c.name === '新北市') || IDX.counties[0];
  let dinfo = cinfo.districts.find((x) => x.id === r.dist);
  if (!dinfo) dinfo = (cur && cinfo.name === '新北市' && cinfo.districts.find((x) => x.id === '第5選舉區')) || cinfo.districts.find((x) => x.type === '一般') || cinfo.districts[0];
  const main = $('#main');
  clear(main); main.append(el('p', { class: 'dim loading' }, '載入中…'));
  try {
    const [d, geo] = await Promise.all([loadDistrict(cinfo.name, dinfo.id), loadGeo(cinfo.name)]);
    if (stale()) return;
    let j = r.cand != null ? d.candByNo.get(String(r.cand)) : undefined;
    if (j === undefined) {
      if (cur && cinfo.name === '新北市' && dinfo.id === '第5選舉區' && d.candByNo.has('6') && r.cand == null) j = d.candByNo.get('6');
      else j = d.cands.map((_, k) => k).sort((a, b) => d.total.votes[b] - d.total.votes[a])[0];
    }
    route = { round: r.round, county: cinfo.name, dist: dinfo.id, cand: String(d.cands[j].no), tab: r.tab };
    const want = hashOf(route);
    if (location.hash !== want) history.replaceState(null, '', want);
    // 控制項
    fillSelect($('#sel-county'), IDX.counties.map((c) => [c.name, c.name]), cinfo.name);
    fillSelect($('#sel-dist'), cinfo.districts.map((x) => [x.id, `${x.id}｜${typeLabel(x.type)}｜${x.seats == null ? '席次未設定' : x.seats + ' 席'}`]), dinfo.id);
    fillSelect($('#sel-cand'), d.cands.map((c) => [String(c.no), `${c.no} 號 ${c.name}　${c.party}`]), route.cand);
    ROOT.querySelectorAll('#tabs button').forEach((b) => { const on = b.dataset.t === route.tab; b.setAttribute('aria-selected', on); b.classList.toggle('on', on); });
    document.title = `${d.cands[j].name}｜${cinfo.name} ${dinfo.id}｜議員選區分析｜${cur ? '2026 九合一選舉地圖' : roundLabel(r.round) + ' 地方選舉地圖'}`;
    const ctx = {
      cinfo, dinfo, d, geo, j, cand: d.cands[j], T: theme(), state, stale,
      setCand: (no) => go({ cand: String(no) }),
      setDistrict: (id) => go({ dist: id, cand: null }),
      rerender: () => render(),
    };
    const cl = clear($('#ctxline'));
    cl.append(`${cinfo.name} ${dinfo.id}（${typeLabel(d.type)}，${seatLabel(d.seats)}；${d.nc} 位候選人，${n0(d.total.valid)} 有效票）`,
      el('a', { class: 'maplink', href: '#' + (cur ? '' : encodeURIComponent(r.round) + '/') + encodeURIComponent(cinfo.name) }, `在全國地圖上看${cinfo.name} →`));
    clear(main);
    const out = TABS[route.tab][1](ctx, main);
    if (out && out.then) await out;
    if (stale()) return;
    window.scrollTo(0, y);
  } catch (e) {
    if (stale()) return;
    console.error(e);
    clear(main);
    showError('載入失敗：' + (e && e.message ? e.message : e) + '。請確認以 http 伺服器開啟完整網站（見 council/README.md），並已執行 build.py 產生 data/。');
  }
}

async function init() {
  $('#sel-county').addEventListener('change', (e) => { location.hash = hashOf({ round: getRound(), county: e.target.value, dist: null, cand: null, tab: route ? route.tab : 'A' }); });
  $('#sel-dist').addEventListener('change', (e) => go({ dist: e.target.value, cand: null }));
  $('#sel-cand').addEventListener('change', (e) => go({ cand: e.target.value }));
  const tb = $('#tabs');
  for (const [k, [label]] of Object.entries(TABS)) tb.append(el('button', { type: 'button', role: 'tab', 'data-t': k, onclick: () => go({ tab: k }) }, label));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (active()) render(); });
  return true;
}

const MARKUP = `
<link rel="stylesheet" href="${new URL('./style.css', import.meta.url).href}">
<div class="top">
  <div class="controls nav">
    <label>縣市<select id="sel-county"></select></label>
    <label>選區<select id="sel-dist"></select></label>
    <label>候選人<select id="sel-cand"></select></label>
  </div>
  <div id="ctxline" class="dim ctxline"></div>
  <nav id="tabs" role="tablist" aria-label="分析面向"></nav>
</div>
<main id="main"><p class="dim loading">載入中…</p></main>
<div id="error" class="errbox" role="alert" hidden></div>
<footer>
  <p id="roundnote"></p>
  <p class="only-cur"><b>資料來源</b>：<a href="https://db.cec.gov.tw/" target="_blank" rel="noopener">中央選舉委員會選舉資料庫</a>（議員、縣市長、公民投票第22案，投開票所層級）。圖資：taiwan-atlas（內政部村里界）2021 年版，與現行村里有出入，無法對應者列於 council/data/unmatched.csv。</p>
  <p><b>授權</b>：村里界圖資取自 <a href="https://github.com/dkaoster/taiwan-atlas" target="_blank" rel="noopener">taiwan-atlas</a>（© 2020 Daniel Kao，MIT 授權），其原始資料為內政部國土測繪中心「<a href="https://data.gov.tw/dataset/7438" target="_blank" rel="noopener">村里界圖（TWD97經緯度）</a>」，依<a href="https://data.gov.tw/license" target="_blank" rel="noopener">政府資料開放授權條款第 1 版</a>使用。選舉資料經本站整理、彙總與對應村里後呈現。</p>
  <p><b>原住民選區</b>：原住民選區（平地／山地）的投開票所與一般選區重疊，其選票只在原住民選區計算；本分頁不把它們併入一般選區的地圖或加總，政黨層級預設僅含一般選區，須勾選「納入原住民選區」才會加入。（全國地圖分頁的議員得票則包含原住民選區。）</p>
  <p><b>推斷的原住民選區</b>：檔案未標明選區類型，本站由「與一般選區共用投開票所」推斷是否為原住民選區，類型含「待確認」者尚未分辨平地或山地，請至 council/config/districts.csv 修正。</p>
  <p class="only-cur"><b>應選席次</b>：檔案不含席次，請在 council/config/districts.csv 的「應選席次」欄填寫後重新執行 <code>python3 -I scripts/build.py raw/source.zip</code>；未填者顯示「席次未設定」，不判定當選／落選。</p>
</footer>`;

/**
 * 把議員選區分析掛到 host 元素（以 shadow DOM 隔開樣式，不影響外層的全國地圖）。
 * isActive：外層頁面目前是否顯示本分頁；不顯示時不因深淺色切換重畫。
 * 回傳 show()：依目前網址（#議員/…）重畫，第一次呼叫時讀取索引。
 */
export function mount(host, { isActive } = {}) {
  ROOT = host.shadowRoot || host.attachShadow({ mode: 'open' });
  ROOT.innerHTML = MARKUP; // 固定字串，不含任何資料
  setThemeRoot(host);
  if (isActive) active = isActive;
  let ready;
  return {
    async show() {
      if (!ready) ready = init();
      if (await ready) render();
    },
  };
}
