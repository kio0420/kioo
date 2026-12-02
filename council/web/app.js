import { $, el, clear, theme, n0 } from './util.js';
import { loadIndex, loadDistrict, loadGeo, typeLabel, seatLabel } from './data.js';
import { renderA } from './tabA.js';
import { renderB } from './tabB.js';
import { renderC } from './tabC.js';
import { renderD } from './tabD.js';

const TABS = { A: ['A 候選人', renderA], B: ['B 同選區比較', renderB], C: ['C 政黨', renderC], D: ['D 選區整體', renderD] };
const state = { incIndig: false, party: null, party2: null, sortJ: null, bNo: null };
let IDX, route, token = 0;

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
function parseHash() {
  const p = location.hash.replace(/^#\/?/, '').split('/').map(dec);
  return { county: p[0] || '新北市', dist: p[1] || null, cand: p[2] || null, tab: Object.hasOwn(TABS, p[3] ?? '') ? p[3] : 'A' }; // hasOwn: '#…/constructor' must not match
}
const hashOf = (r) => '#' + [r.county, r.dist, r.cand, r.tab].map((x) => encodeURIComponent(x ?? '')).join('/');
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
  const cinfo = IDX.counties.find((c) => c.name === r.county) || IDX.counties.find((c) => c.name === '新北市') || IDX.counties[0];
  let dinfo = cinfo.districts.find((x) => x.id === r.dist);
  if (!dinfo) dinfo = (cinfo.name === '新北市' && cinfo.districts.find((x) => x.id === '第5選舉區')) || cinfo.districts.find((x) => x.type === '一般') || cinfo.districts[0];
  const main = $('#main');
  clear(main); main.append(el('p', { class: 'dim loading' }, '載入中…'));
  try {
    const [d, geo] = await Promise.all([loadDistrict(cinfo.name, dinfo.id), loadGeo(cinfo.name)]);
    if (stale()) return;
    let j = r.cand != null ? d.candByNo.get(String(r.cand)) : undefined;
    if (j === undefined) {
      if (cinfo.name === '新北市' && dinfo.id === '第5選舉區' && d.candByNo.has('6') && r.cand == null) j = d.candByNo.get('6');
      else j = d.cands.map((_, k) => k).sort((a, b) => d.total.votes[b] - d.total.votes[a])[0];
    }
    route = { county: cinfo.name, dist: dinfo.id, cand: String(d.cands[j].no), tab: r.tab };
    const want = hashOf(route);
    if (location.hash !== want) history.replaceState(null, '', want);
    // 控制項
    fillSelect($('#sel-county'), IDX.counties.map((c) => [c.name, c.name]), cinfo.name);
    fillSelect($('#sel-dist'), cinfo.districts.map((x) => [x.id, `${x.id}｜${typeLabel(x.type)}｜${x.seats == null ? '席次未設定' : x.seats + ' 席'}`]), dinfo.id);
    fillSelect($('#sel-cand'), d.cands.map((c) => [String(c.no), `${c.no} 號 ${c.name}　${c.party}`]), route.cand);
    document.querySelectorAll('#tabs button').forEach((b) => { const on = b.dataset.t === route.tab; b.setAttribute('aria-selected', on); b.classList.toggle('on', on); });
    document.title = `${d.cands[j].name}｜${cinfo.name} ${dinfo.id}｜議員選舉分析`;
    const ctx = {
      cinfo, dinfo, d, geo, j, cand: d.cands[j], T: theme(), state, stale,
      setCand: (no) => go({ cand: String(no) }),
      setDistrict: (id) => go({ dist: id, cand: null }),
      rerender: () => render(),
    };
    $('#ctxline').textContent = `${cinfo.name} ${dinfo.id}（${typeLabel(d.type)}，${seatLabel(d.seats)}；${d.nc} 位候選人，${n0(d.total.valid)} 有效票）`;
    clear(main);
    const out = TABS[route.tab][1](ctx, main);
    if (out && out.then) await out;
    if (stale()) return;
    window.scrollTo(0, y);
  } catch (e) {
    if (stale()) return;
    console.error(e);
    clear(main);
    showError('載入失敗：' + (e && e.message ? e.message : e) + '。請確認以 http 伺服器開啟（cd council && python3 -m http.server 8000），並已執行 build.py 產生 data/。');
  }
}

async function init() {
  try { IDX = await loadIndex(); } catch (e) { showError('無法讀取 data/index.json：' + e.message + '。請以 http 伺服器開啟，且先執行 scripts/build.py。'); return; }
  fillSelect($('#sel-county'), IDX.counties.map((c) => [c.name, c.name]), null);
  $('#sel-county').addEventListener('change', (e) => { location.hash = hashOf({ county: e.target.value, dist: null, cand: null, tab: route ? route.tab : 'A' }); });
  $('#sel-dist').addEventListener('change', (e) => go({ dist: e.target.value, cand: null }));
  $('#sel-cand').addEventListener('change', (e) => go({ cand: e.target.value }));
  const tb = $('#tabs');
  for (const [k, [label]] of Object.entries(TABS)) tb.append(el('button', { type: 'button', role: 'tab', 'data-t': k, onclick: () => go({ tab: k }) }, label));
  window.addEventListener('hashchange', render);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());
  render();
}
init();
