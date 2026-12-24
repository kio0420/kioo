import { h } from '../../../src/ui/dom';
import { FALLBACK_GFX, FALLBACK_GFX_2D, FALLBACK_IDEOLOGIES, IDEOLOGY_ZH } from '../games/hoi4/base';
import { tagProblem } from '../games/hoi4/rules';
import { countryName, stateName } from '../games/hoi4/world';
import { newCountry, renameTag, setPopularity, setStr, str } from '../model/project';
import type { Country, FlagTemplate, Ideology, Project } from '../model/types';
import { IDEOLOGIES } from '../model/types';
import { field, hexRgb, input, rgbHex, select, toast, type App } from '../ui/app';
import { focusState } from './map-tab';
import { drawUpload, EMBLEMS, PATTERNS, previews, templatePng } from './flag';

type Sub = 'basic' | 'flag' | 'politics' | 'leaders' | 'names' | 'territory' | 'advanced';
const SUBS: [Sub, string][] = [['basic', '基本'], ['flag', '國旗工坊'], ['politics', '政治'], ['leaders', '領袖'], ['names', '各意識形態名稱'], ['territory', '領土'], ['advanced', '進階']];
let sub: Sub = 'basic';

export function countryTab(app: App): HTMLElement {
  const P = app.project, b = app.base;
  const newOnes = Object.values(P.countries).sort((x, y) => x.tag.localeCompare(y.tag));
  const sel = app.selCountry && (P.countries[app.selCountry] || b?.countries[app.selCountry]) ? app.selCountry : newOnes[0]?.tag ?? null;
  app.selCountry = sel;
  const q = h('input', { type: 'search', placeholder: '搜尋原版國家', 'aria-label': '搜尋原版國家' }) as HTMLInputElement;
  const baseList = h('ul', { class: 'list' });
  const fill = () => {
    const s = q.value.trim().toLowerCase();
    const xs = Object.values(b?.countries ?? {}).filter((c) => !s || c.tag.toLowerCase().includes(s) || countryName(P, b, c.tag).toLowerCase().includes(s)).sort((x, y) => x.tag.localeCompare(y.tag)).slice(0, 200);
    baseList.replaceChildren(...xs.map((c) => h('li', null, h('button', { class: sel === c.tag ? 'on' : '', onclick: () => { app.selCountry = c.tag; app.renderers.full(); } }, h('span', { class: 'tag' }, c.tag), ' ', countryName(P, b, c.tag)))));
  };
  q.addEventListener('input', fill);
  fill();
  const add = h('button', { class: 'primary', onclick: () => {
    const tag = prompt('新國家的代碼（剛好 3 個大寫英文字母或數字，例如 ROC）', '')?.trim().toUpperCase();
    if (!tag) return;
    const why = tagProblem(tag);
    if (why) { toast(why, 'warn'); return; }
    if (P.countries[tag] || b?.countries[tag]) { toast(`代碼 ${tag} 已經有人用了`, 'warn'); return; }
    app.edit('新增國家', (p) => {
      p.countries[tag] = newCountry(tag, [Math.floor(Math.random() * 200) + 30, Math.floor(Math.random() * 200) + 30, Math.floor(Math.random() * 200) + 30]);
      p.flags[tag] = { png: '', template: { pattern: 'h3', colors: ['#2a4d9b', '#ffffff', '#c8102e'], emblem: 'none' } };
    });
    app.selCountry = tag; sub = 'basic';
    app.renderers.full();
  } }, '＋ 新增國家');

  const left = h('aside', { class: 'left' },
    h('h2', null, '新國家'), add,
    h('ul', { class: 'list' }, newOnes.map((c) => h('li', null, h('button', { class: sel === c.tag ? 'on' : '', onclick: () => { app.selCountry = c.tag; app.renderers.full(); } }, h('span', { class: 'swatch', style: `background:${rgbHex(c.colorMap)}` }), h('span', { class: 'tag' }, c.tag), ' ', str(P, c.names.base, 'zh-Hant') || str(P, c.names.base, 'en') || '（未命名）')))),
    b ? h('div', null, h('h2', null, '原版國家'), q, baseList) : h('p', { class: 'muted small' }, '連結遊戲資料後可以看原版國家。'));

  let main: HTMLElement;
  if (!sel) main = h('div', { class: 'empty' }, h('p', null, '還沒有新國家。按「新增國家」開始，或在「專案」分頁開範例專案。'));
  else if (!P.countries[sel]) main = baseCountryView(app, sel);
  else main = editor(app, P.countries[sel]!);
  return h('section', { class: 'country-tab' }, left, h('div', { class: 'center' }, main));
}

function baseCountryView(app: App, tag: string): HTMLElement {
  const b = app.base!, c = b.countries[tag]!, P = app.project;
  const owned = app.world.owners[tag] ?? [];
  return h('div', { class: 'panel' },
    h('h2', null, `${countryName(P, b, tag)}（${tag}）`, h('span', { class: 'badge muted' }, '原版')),
    h('ul', null,
      h('li', null, '地圖顏色 ', c.colorMap ? h('span', { class: 'swatch', style: `background:${rgbHex(c.colorMap)}` }) : '（無）'),
      h('li', null, `首都：州 ${c.capital ?? '—'}${c.capital && app.world.states[c.capital] ? ' ' + stateName(P, b, app.world.states[c.capital]!) : ''}`),
      h('li', null, `目前擁有 ${owned.length} 個州`),
      h('li', null, `國家檔：${c.file}；歷史檔：history/countries/${c.historyFile ?? '—'}`)),
    h('p', { class: 'muted small' }, '第一版只能編輯新國家；原版國家的州歸屬可以在地圖分頁改。修改原版國家的政治、領袖排在之後的版本。'));
}

function editor(app: App, c: Country): HTMLElement {
  const tabs = h('div', { class: 'subtabs', role: 'tablist' }, SUBS.map(([id, label]) => h('button', {
    role: 'tab', 'aria-selected': String(sub === id), class: sub === id ? 'on' : '', 'data-sub': id,
    onclick: () => { sub = id; app.renderers.full(); },
  }, label)));
  const body = { basic, flag, politics, leaders, names, territory, advanced }[sub](app, c);
  return h('div', { class: 'panel country-editor' },
    h('h2', null, h('span', { class: 'swatch', style: `background:${rgbHex(c.colorMap)}` }), ` ${str(app.project, c.names.base, 'zh-Hant') || c.tag}（${c.tag}）`),
    tabs, body);
}

const strField = (app: App, label: string, key: string, lang: 'zh-Hant' | 'en', hint?: string) =>
  field(label, input(str(app.project, key, lang), (v) => app.edit('文字', (p) => setStr(p, key, lang, v.trim()), { render: 'light' })), hint);

function basic(app: App, c: Country): HTMLElement {
  const b = app.base;
  const tagIn = input(c.tag, (v) => {
    const t = v.trim().toUpperCase();
    const why = tagProblem(t);
    if (why) { toast(why, 'warn'); app.renderers.full(); return; }
    if (t !== c.tag && (app.project.countries[t] || b?.countries[t])) { toast(`代碼 ${t} 已經有人用了`, 'warn'); app.renderers.full(); return; }
    app.edit('改代碼', (p) => renameTag(p, c.tag, t));
    app.selCountry = t;
    app.renderers.full();
  }, { maxlength: 3, class: 'tag-input', 'data-field': 'tag' });
  const color = (label: string, v: [number, number, number], set: (p: Project, rgb: [number, number, number]) => void) => {
    const e = h('input', { type: 'color', value: rgbHex(v) }) as HTMLInputElement;
    e.addEventListener('change', () => app.edit(label, (p) => set(p, hexRgb(e.value))));
    return field(label, e);
  };
  const gfx = b?.graphicalCultures ?? FALLBACK_GFX, gfx2 = b?.graphicalCultures2d ?? FALLBACK_GFX_2D;
  return h('div', { class: 'form' },
    field('國家代碼（tag）', tagIn, '剛好 3 個大寫字元。改代碼時名稱、國旗、州歸屬會一起改。'),
    h('div', { class: 'grid2' },
      strField(app, '國名（繁中）', c.names.base, 'zh-Hant'), strField(app, '國名（英文）', c.names.base, 'en'),
      strField(app, '定冠詞國名（繁中）', c.names.def, 'zh-Hant'), strField(app, '定冠詞國名（英文）', c.names.def, 'en', '例如 the Republic of China'),
      strField(app, '形容詞（繁中）', c.names.adj, 'zh-Hant'), strField(app, '形容詞（英文）', c.names.adj, 'en', '例如 Chinese')),
    h('div', { class: 'grid2' },
      color('地圖顏色（color）', c.colorMap, (p, v) => { p.countries[c.tag]!.colorMap = v; }),
      color('介面顏色（color_ui）', c.colorUi, (p, v) => { p.countries[c.tag]!.colorUi = v; })),
    h('div', { class: 'grid2' },
      field('圖像文化（graphical_culture）', select(c.graphicalCulture, gfx, (v) => app.edit('圖像文化', (p) => { p.countries[c.tag]!.graphicalCulture = v; }))),
      field('2D 圖像文化（graphical_culture_2d）', select(c.graphicalCulture2d, gfx2, (v) => app.edit('圖像文化', (p) => { p.countries[c.tag]!.graphicalCulture2d = v; })))),
    h('button', { class: 'danger', onclick: () => {
      if (!confirm(`刪除新國家 ${c.tag}？它的州會還給原本的擁有者。`)) return;
      app.edit('刪除國家', (p) => {
        delete p.countries[c.tag];
        delete p.flags[c.tag];
        for (const [k, s] of Object.entries(p.states)) {
          if (s.owner === c.tag) delete s.owner;
          if (s.cores) s.cores = s.cores.filter((t) => t !== c.tag);
          if (s.claims) s.claims = s.claims.filter((t) => t !== c.tag);
          if (Object.keys(s).filter((x) => x !== 'id' && (s as unknown as Record<string, unknown>)[x] !== undefined).length === 0) delete p.states[Number(k)];
        }
        for (const k of Object.keys(p.strings)) if (k === c.tag || k.startsWith(c.tag + '_')) delete p.strings[k];
      });
      app.selCountry = null;
      app.renderers.full();
    } }, '刪除這個國家'));
}

function flag(app: App, c: Country): HTMLElement {
  const id = c.flagIds.default;
  const f = app.project.flags[id];
  const t: FlagTemplate = f?.template ?? { pattern: 'h3', colors: ['#2a4d9b', '#ffffff', '#c8102e'], emblem: 'none' };
  const prev = h('div', { class: 'flag-preview', 'aria-live': 'polite' });
  if (f) void previews(f).then((urls) => prev.replaceChildren(
    ...urls.map((u, i) => h('figure', null, h('img', { src: u, alt: `國旗 ${['82×52', '41×26', '10×7'][i]}`, class: `flag-${i}` }), h('figcaption', null, ['大 82×52', '中 41×26', '小 10×7'][i]))),
    h('figure', null, h('img', { src: urls[2], alt: '小旗放大', class: 'flag-zoom' }), h('figcaption', null, '小旗放大看')),
  ));
  const setT = (nt: FlagTemplate) => app.edit('國旗', (p) => { p.flags[id] = { png: templatePng(nt), template: nt }; });
  const colorIn = (i: number, label: string) => {
    const e = h('input', { type: 'color', value: t.colors[i] }) as HTMLInputElement;
    e.addEventListener('change', () => { const cs = [...t.colors] as FlagTemplate['colors']; cs[i] = e.value; setT({ ...t, colors: cs }); });
    return field(label, e);
  };
  const up = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' }) as HTMLInputElement;
  up.addEventListener('change', async () => {
    const file = up.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('圖片太大（上限 5 MB）', 'warn'); return; }
    try {
      const cv = await drawUpload(file);
      app.edit('上傳國旗', (p) => { p.flags[id] = { png: cv.toDataURL('image/png'), template: { ...t, pattern: 'upload' } }; });
    } catch { toast('讀不了這張圖片', 'error'); }
  });
  return h('div', { class: 'form' },
    prev,
    h('p', { class: 'small muted' }, '匯出時會產生三種尺寸的 32 位元 TGA：gfx/flags、medium、small。四種意識形態都用這面旗。'),
    field('上傳圖片（會裁成 82×52）', up),
    h('h3', null, '或用版型畫'),
    field('版型', select(t.pattern === 'upload' ? 'h3' : t.pattern, PATTERNS.map((x) => [x.id, x.label] as [string, string]), (v) => setT({ ...t, pattern: v as FlagTemplate['pattern'] }), { 'data-field': 'pattern' })),
    h('div', { class: 'grid3' }, colorIn(0, '顏色 1'), colorIn(1, '顏色 2'), colorIn(2, '顏色 3（徽章）')),
    field('徽章', select(t.emblem, EMBLEMS.map((x) => [x.id, x.label] as [string, string]), (v) => setT({ ...t, emblem: v }))));
}

function politics(app: App, c: Country): HTMLElement {
  const groups = app.base?.ideologies ?? FALLBACK_IDEOLOGIES;
  const sum = IDEOLOGIES.reduce((t, i) => t + c.popularities[i], 0);
  const slider = (i: Ideology) => {
    const r = h('input', { type: 'range', min: 0, max: 100, value: c.popularities[i], 'aria-label': `${IDEOLOGY_ZH[i]}支持度` }) as HTMLInputElement;
    const out = h('output', null, `${c.popularities[i]}%`);
    r.addEventListener('input', () => { out.textContent = `${r.value}%`; });
    r.addEventListener('change', () => app.edit('支持度', (p) => { const cc = p.countries[c.tag]!; cc.popularities = setPopularity(cc.popularities, i, Number(r.value)); }));
    return h('div', { class: 'slider' }, h('span', null, `${IDEOLOGY_ZH[i]}（${i}）`), r, out);
  };
  const upd = (fn: (cc: Country) => void) => app.edit('政治', (p) => fn(p.countries[c.tag]!));
  const n01 = (label: string, v: number, set: (cc: Country, x: number) => void) => field(label, input(Math.round(v * 100), (s) => {
    const x = Number(s);
    if (!Number.isFinite(x) || x < 0 || x > 100) { toast('請輸入 0 到 100', 'warn'); app.renderers.full(); return; }
    upd((cc) => set(cc, x / 100));
  }, { inputmode: 'numeric' }), '0–100（%）');
  const elect = h('input', { type: 'checkbox', checked: c.politics.electionsAllowed }) as HTMLInputElement;
  elect.addEventListener('change', () => upd((cc) => { cc.politics.electionsAllowed = elect.checked; }));
  return h('div', { class: 'form' },
    field('執政意識形態（ruling_party）', select(c.politics.ruling, Object.keys(groups).filter((g) => (IDEOLOGIES as string[]).includes(g)).map((g) => [g, `${IDEOLOGY_ZH[g] ?? g}（${g}）`] as [string, string]), (v) => upd((cc) => { cc.politics.ruling = v as Ideology; }))),
    h('fieldset', null, h('legend', null, `政黨支持度（總和 ${sum}）`), IDEOLOGIES.map(slider), h('p', { class: 'small muted' }, '拖動一個，其他會按比例調整，總和保持 100。')),
    h('div', { class: 'grid2' },
      field('上次選舉（last_election）', input(c.politics.lastElection, (v) => { if (!/^\d{1,4}\.\d{1,2}\.\d{1,2}$/.test(v.trim())) { toast('日期格式是 年.月.日，例如 1932.1.1', 'warn'); app.renderers.full(); return; } upd((cc) => { cc.politics.lastElection = v.trim(); }); })),
      field('選舉間隔（月）', input(c.politics.electionFrequency, (v) => { const x = Number(v); if (!Number.isInteger(x) || x < 1) { toast('請輸入正整數', 'warn'); return; } upd((cc) => { cc.politics.electionFrequency = x; }); }))),
    h('label', { class: 'check' }, elect, ' 允許選舉（elections_allowed）'),
    h('div', { class: 'grid3' },
      n01('穩定度', c.stability, (cc, x) => { cc.stability = x; }),
      n01('戰爭支持度', c.warSupport, (cc, x) => { cc.warSupport = x; }),
      field('研究格數', input(c.researchSlots, (v) => { const x = Number(v); if (!Number.isInteger(x) || x < 0 || x > 10) { toast('請輸入 0 到 10', 'warn'); return; } upd((cc) => { cc.researchSlots = x; }); }))));
}

function leaders(app: App, c: Country): HTMLElement {
  const groups = app.base?.ideologies ?? FALLBACK_IDEOLOGIES;
  const subtypes = Object.entries(groups).flatMap(([g, xs]) => xs.map((x) => [x, `${IDEOLOGY_ZH[g] ?? g} › ${x}`] as [string, string]));
  return h('div', { class: 'form' },
    h('p', { class: 'small muted' }, '領袖寫進 common/characters，第一版用遊戲的通用肖像（自訂肖像排在 M6）。執政意識形態至少要有一位領袖。'),
    c.leaders.map((l, i) => h('fieldset', null, h('legend', null, `領袖 ${i + 1}`),
      h('div', { class: 'grid2' }, strField(app, '姓名（繁中）', l.name, 'zh-Hant'), strField(app, '姓名（英文）', l.name, 'en')),
      field('意識形態子類型（ideology）', select(l.ideology, subtypes, (v) => app.edit('領袖', (p) => { p.countries[c.tag]!.leaders[i]!.ideology = v; }))),
      field('特質（traits，用空格分開，選填）', input(l.traits.join(' '), (v) => app.edit('領袖', (p) => { p.countries[c.tag]!.leaders[i]!.traits = v.split(/\s+/).filter((x) => /^[A-Za-z0-9_]+$/.test(x)); }))),
      h('button', { class: 'danger', onclick: () => app.edit('刪除領袖', (p) => { p.countries[c.tag]!.leaders.splice(i, 1); delete p.strings[l.name]; }) }, '刪除'))),
    h('button', { onclick: () => app.edit('新增領袖', (p) => {
      const cc = p.countries[c.tag]!;
      let n = cc.leaders.length + 1;
      while (cc.leaders.some((x) => x.id === `${c.tag}_leader_${n}`)) n++;
      const sub0 = (groups[cc.politics.ruling] ?? [])[0] ?? subtypes[0]?.[0] ?? 'despotism';
      cc.leaders.push({ id: `${c.tag}_leader_${n}`, name: `${c.tag}_leader_${n}`, ideology: sub0, traits: [] });
    }) }, '＋ 新增領袖'));
}

function names(app: App, c: Country): HTMLElement {
  const row = (i: Ideology) => {
    const n = c.names.byIdeology[i]!, pn = c.partyNames[i]!;
    const cell = (k: string, lang: 'zh-Hant' | 'en', ph: string) => h('td', null, input(str(app.project, k, lang), (v) => app.edit('文字', (p) => setStr(p, k, lang, v.trim()), { render: 'light' }), { placeholder: ph, 'aria-label': `${IDEOLOGY_ZH[i]} ${ph}` }));
    return [
      h('tr', null, h('th', { rowspan: 2 }, IDEOLOGY_ZH[i]), h('td', { class: 'muted small' }, '繁中'), cell(n.name, 'zh-Hant', '國名'), cell(n.def, 'zh-Hant', '定冠詞國名'), cell(n.adj, 'zh-Hant', '形容詞'), cell(pn.short, 'zh-Hant', '政黨簡稱'), cell(pn.long, 'zh-Hant', '政黨全名')),
      h('tr', null, h('td', { class: 'muted small' }, '英文'), cell(n.name, 'en', 'name'), cell(n.def, 'en', 'def'), cell(n.adj, 'en', 'adj'), cell(pn.short, 'en', 'party'), cell(pn.long, 'en', 'party long')),
    ];
  };
  return h('div', { class: 'form' },
    h('p', { class: 'small muted' }, '空白的格子匯出時不寫，遊戲會用「基本」分頁的國名。'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'names' },
      h('thead', null, h('tr', null, h('th', null, '意識形態'), h('th', null, ''), h('th', null, '國名'), h('th', null, '定冠詞國名'), h('th', null, '形容詞'), h('th', null, '政黨簡稱'), h('th', null, '政黨全名'))),
      h('tbody', null, IDEOLOGIES.flatMap(row)))));
}

function territory(app: App, c: Country): HTMLElement {
  const b = app.base, P = app.project;
  const owned = (app.world.owners[c.tag] ?? []).sort((x, y) => x - y);
  const cores = Object.values(app.world.states).filter((s) => s.cores.includes(c.tag)).map((s) => s.id).sort((x, y) => x - y);
  const go = (id: number) => h('button', { class: 'link', onclick: () => { app.tab = 'map'; app.selStates.clear(); app.selStates.add(id); app.renderers.full(); requestAnimationFrame(() => focusState(app, id)); } }, `${id} ${app.world.states[id] ? stateName(P, b, app.world.states[id]!) : ''}`);
  return h('div', { class: 'form' },
    field('首都州', select(String(c.capitalState ?? ''), [['', '（還沒設）'], ...owned.map((id) => [String(id), `${id} ${stateName(P, b, app.world.states[id]!)}`] as [string, string])], (v) => app.edit('首都', (p) => { p.countries[c.tag]!.capitalState = v ? Number(v) : null; })), '只能選它擁有的州。也可以在地圖用「首都」工具點。'),
    h('h3', null, `擁有的州（${owned.length}）`), owned.length ? h('ul', { class: 'inline-list' }, owned.map((id) => h('li', null, go(id)))) : h('p', { class: 'muted' }, '還沒有。到地圖分頁用「歸屬油漆桶」把州交給它。'),
    h('h3', null, `核心州（${cores.length}）`), cores.length ? h('ul', { class: 'inline-list' }, cores.map((id) => h('li', null, go(id)))) : h('p', { class: 'muted' }, '沒有。'),
    h('button', { onclick: () => { app.tab = 'map'; app.brushTag = c.tag; app.tool = 'owner'; app.renderers.full(); } }, `到地圖替 ${c.tag} 畫領土`));
}

function advanced(app: App, c: Country): HTMLElement {
  const ta = (value: string, set: (cc: Country, v: string) => void, label: string) => {
    const e = h('textarea', { rows: 8, spellcheck: 'false', 'aria-label': label }) as HTMLTextAreaElement;
    e.value = value;
    e.addEventListener('change', () => app.edit(label, (p) => set(p.countries[c.tag]!, e.value)));
    return e;
  };
  return h('div', { class: 'form' },
    field('部隊配置（OOB）', select(c.oob, [['minimal', '最小配置：一個步兵師模板、首都放 2 個師'], ['raw', '自己貼原始碼'], ['none', '不要（會有警告）']], (v) => app.edit('OOB', (p) => { p.countries[c.tag]!.oob = v as Country['oob']; }))),
    c.oob === 'raw' ? field(`history/units/${c.tag}_1936.txt 的內容`, ta(c.oobRaw ?? '', (cc, v) => { cc.oobRaw = v; }, 'OOB 原始碼')) : null,
    field('額外歷史腳本（原樣附加到國家歷史檔最後）', ta(c.extraHistory ?? '', (cc, v) => { cc.extraHistory = v; }, '額外歷史腳本'), '例如 add_ideas = ...。工作台不檢查這裡的內容。'),
    h('p', { class: 'small muted' }, `文字代碼：國名 ${c.names.base}、${c.names.def}、${c.names.adj}；領袖 ${c.leaders.map((l) => l.name).join('、') || '—'}`));
}
