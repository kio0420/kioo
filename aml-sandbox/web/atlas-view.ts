// 情境圖鑑頁：#/atlas 是全部手法的目錄，#/atlas/S01 是單一手法的說明頁，最下面是規則與態樣對照。

import { atlas, diagramSvg, rulesFor, type AtlasEntry } from '../core/atlas.ts';
import type { RuleSet } from '../core/rules.ts';
import { html, pct, raw, type Raw } from './html.ts';
import type { Model } from './model.ts';

const ENTRIES = atlas();

function card(e: AtlasEntry, m: Model | null): Raw {
  const rate = e.kind === 'scenario' ? m?.c.report.recall_by_scenario[e.id] : m?.c.report.decoy_false_by_type[e.id];
  const note = rate && rate.total ? (e.kind === 'scenario' ? `這個世界：${rate.total} 件，抓到 ${pct(rate.rate)}` : `這個世界：${rate.total} 件，被告警 ${pct(rate.rate)}`) : '';
  return html`<li class="atlas-card k-${e.kind}"><a href="#/atlas/${e.id}">
  <div class="atlas-fig">${raw(diagramSvg(e.diagram, `${e.id} ${e.name}`))}</div>
  <b>${e.id} ${e.name}</b>
  <p>${e.summary}</p>
  ${note ? html`<p class="muted small">${note}</p>` : ''}
</a></li>`;
}

export function atlasView(rs: RuleSet, m: Model | null): Raw {
  const sc = ENTRIES.filter((e) => e.kind === 'scenario');
  const dc = ENTRIES.filter((e) => e.kind === 'decoy');
  return html`
<section class="card">
  <h1>情境圖鑑</h1>
  <p class="lead">沙盒裡的 ${sc.length} 種洗錢手法和 ${dc.length} 種「看起來可疑但其實合法」的干擾案例：銀行端看得到哪些跡象、沙盒怎麼模擬、主要靠哪些規則抓。點一張卡看完整說明。說明只講教科書上的態樣和沙盒的機制，不是實務操作手冊。</p>
</section>
<h2 class="atlas-h">洗錢手法</h2>
<ul class="atlas-list">${sc.map((e) => card(e, m))}</ul>
<h2 class="atlas-h">干擾案例</h2>
<ul class="atlas-list">${dc.map((e) => card(e, m))}</ul>
${ruleTable(rs)}`;
}

export function atlasEntryView(rs: RuleSet, m: Model | null, id: string): Raw | null {
  const e = ENTRIES.find((x) => x.id === id);
  if (!e) return null;
  const i = ENTRIES.indexOf(e);
  const prev = ENTRIES[i - 1];
  const next = ENTRIES[i + 1];
  const rules = e.kind === 'scenario' ? rulesFor(rs, e.id) : [];
  const insts = m ? m.c.truth.instances.filter((x) => x.scenario === e.id) : [];
  const decoys = m ? m.c.truth.decoys.filter((x) => x.type === e.id) : [];
  const rate = e.kind === 'scenario' ? m?.c.report.recall_by_scenario[e.id] : m?.c.report.decoy_false_by_type[e.id];
  // 這個世界裡，這種手法實際被哪些規則命中過
  const seen = new Map<string, number>();
  if (m && e.kind === 'scenario') for (const x of m.c.report.instances.filter((y) => y.scenario === e.id)) for (const r of x.rules) seen.set(r, (seen.get(r) ?? 0) + 1);
  return html`
<p class="crumbs"><a href="#/atlas">← 情境圖鑑</a></p>
<section class="card">
  <h1>${e.id} ${e.name}${e.kind === 'decoy' ? html` <span class="badge">干擾案例</span>` : ''}</h1>
  <div class="atlas-big">${raw(diagramSvg(e.diagram, `${e.id} ${e.name}`))}</div>
  <p>${e.summary}</p>
  ${e.kind === 'scenario'
    ? html`<h2>看得到的跡象</h2><ul>${e.signs.map((s) => html`<li>${s}</li>`)}</ul>
<h2>沙盒怎麼模擬</h2><p>${e.sandbox}</p>
<h2>主要規則與態樣</h2>${rules.length ? html`<table class="mini"><thead><tr><th>規則</th><th>類別</th><th>態樣條文</th></tr></thead><tbody>${rules.map((r) => html`<tr><td>${r.id} ${r.name}</td><td>${r.category}</td><td>${r.ref}</td></tr>`)}</tbody></table>` : html`<p class="muted">沒有專門的規則。</p>`}`
    : html`<h2>為什麼會被告警</h2><p>${e.sandbox}長得像 ${e.mimics!.map((x) => `${x} ${ENTRIES.find((y) => y.id === x)?.name ?? ''}`).join('、')}。</p>
<h2>怎麼分辨</h2><p>${e.tell}</p>
<h2>看得到的跡象</h2><ul>${e.signs.map((s) => html`<li>${s}</li>`)}</ul>`}
</section>
<section class="card">
  <h2>在目前的世界裡</h2>
  ${!m
    ? html`<p class="muted">還沒有建立世界。<a href="#/world">建立一座</a>之後，這裡會列出這種${e.kind === 'scenario' ? '手法' : '干擾案例'}的實際例子。</p>`
    : e.kind === 'scenario'
      ? insts.length
        ? html`<p>${insts.length} 件，目前的規則抓到 ${pct(rate?.rate ?? null)}。${seen.size ? `實際命中過的規則：${[...seen].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r}（${n} 件）`).join('、')}。` : ''}</p><p class="muted small">點進去是答案頁。</p><ul class="chips">${insts.slice(0, 20).map((x) => html`<li><a class="chip" href="#/instance/${x.instance_id}?v=sankey">${x.instance_id}（難度 ${x.difficulty}）</a></li>`)}</ul>`
        : html`<p class="muted">這個世界沒有注入這種手法。</p>`
      : decoys.length
        ? html`<p>${decoys.length} 件，被規則告警 ${pct(rate?.rate ?? null)}。</p>`
        : html`<p class="muted">這個世界沒有這種干擾案例。</p>`}
</section>
<p class="atlas-nav">${prev ? html`<a href="#/atlas/${prev.id}">← ${prev.id} ${prev.name}</a>` : ''}${next ? html`<a href="#/atlas/${next.id}">${next.id} ${next.name} →</a>` : ''}</p>`;
}

function ruleTable(rs: RuleSet): Raw {
  return html`<section class="card">
  <h2>規則與態樣對照</h2>
  <p class="muted small">「態樣」是金管會核備的「銀行防制洗錢及打擊資恐注意事項範本」附錄的條次；「通用」是沒有直接對應條文的統計規則。</p>
  <div class="table-wrap"><table class="mini"><thead><tr><th>規則</th><th>類別</th><th>態樣</th><th>主要抓的手法</th></tr></thead><tbody>${rs.rules.map((r) => html`<tr><td>${r.id} ${r.name}</td><td>${r.category}</td><td>${r.ref ?? ''}</td><td>${(r.targets ?? []).map((t, i) => html`${i ? '、' : ''}<a href="#/atlas/${t}">${t}</a>`)}</td></tr>`)}</tbody></table></div>
</section>`;
}
