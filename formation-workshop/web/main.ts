// 編制工坊前端主程式（M1：T08 拼裝桌、T09 短缺時間軸與骨牌、T10 並排比較與分享網址）。
import './style.css';
import {
  CAPS,
  computeFormation,
  type Cap,
  type Formation,
} from '../core/formation.ts';
import {
  simulateFormation,
  type Scenario,
  type SingleSimResult,
} from '../core/sim.ts';
import {
  compareFormations,
  decodeShareHash,
  encodeShareHash,
} from '../core/share.ts';
import {
  COMPONENT_LIST,
  COMPONENT_MAP,
  PRESET_FORMATIONS,
  SCENARIO_MAP,
  SCENARIOS,
} from './data.ts';
import {
  REAL_FORMATION_DOSSIERS,
  SOURCES_MAP,
} from './real-formations.ts';

const CAP_LABELS: Record<Cap, string> = {
  hold: '占領與固守',
  assault: '突擊',
  indirect: '間接火力',
  anti_armor: '反裝甲',
  air_def: '防空與反無人機',
  recon: '偵察',
  engineer: '工兵',
  sustain: '持續力',
  command: '指揮',
};

const BUDGET_REF = 640;

interface AppState {
  tab: 'bench' | 'compare' | 'real';
  counts: Record<string, number>;
  manning: number;
  scenarioId: string;
  seed: number;
  enableBorrow: boolean;
  selectedHour: number;
  compareIds: string[];
  includeDemoBrigade: boolean;
  toast: string;
}

function formationToCounts(f: Formation): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of COMPONENT_LIST) counts[c.id] = 0;
  for (const entry of f.components) {
    counts[entry.component_id] = entry.count.min ?? 0;
  }
  return counts;
}

function buildCustomFormation(counts: Record<string, number>, manning: number): Formation {
  return {
    id: 'custom-bn',
    name: '目前自訂編制',
    echelon: 'battalion',
    basis: 'game',
    status: 'standing',
    year: 2025,
    confidence: 'high',
    manning: { min: manning, max: manning },
    components: Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([component_id, n]) => ({ component_id, count: { min: n, max: n } })),
  };
}

function shortageColor(s: number): string {
  if (s <= 0.01) return '#f1ede1';
  if (s < 0.15) return '#e9d8a6';
  if (s < 0.3) return '#ee9b00';
  if (s < 0.55) return '#ca6702';
  if (s < 0.8) return '#bb3e03';
  return '#8b1e16';
}

function esc(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderRadarSvg(counts: Record<string, number>, scenario: Scenario): string {
  const cx = 135;
  const cy = 128;
  const maxR = 84;
  const n = CAPS.length;
  const point = (idx: number, level: number) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    const r = (level / 5) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const maxLevels: Record<Cap, number> = {
    hold: 0, assault: 0, indirect: 0, anti_armor: 0, air_def: 0,
    recon: 0, engineer: 0, sustain: 0, command: 0,
  };
  for (const [id, qty] of Object.entries(counts)) {
    if (qty <= 0) continue;
    const comp = COMPONENT_MAP.get(id);
    if (!comp) continue;
    for (const cap of CAPS) {
      if (comp.capabilities[cap] > maxLevels[cap]) maxLevels[cap] = comp.capabilities[cap];
    }
  }

  const rings = [1, 2, 3, 4, 5]
    .map((lv) => {
      const pts = CAPS.map((_, i) => point(i, lv).map((v) => v.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="#d4cebe" stroke-width="1"/>`;
    })
    .join('');

  const axes = CAPS.map((cap, i) => {
    const [x, y] = point(i, 5);
    const [lx, ly] = point(i, 6.05);
    return `
      <line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#d4cebe" stroke-width="1"/>
      <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="10" fill="#3a453b">${esc(CAP_LABELS[cap].slice(0, 4))}</text>
    `;
  }).join('');

  const minPoly = CAPS.map((cap, i) => point(i, scenario.min_level[cap]).map((v) => v.toFixed(1)).join(',')).join(' ');
  const formPoly = CAPS.map((cap, i) => point(i, maxLevels[cap]).map((v) => v.toFixed(1)).join(',')).join(' ');

  return `
    <svg viewBox="0 0 270 256" width="260" height="246" role="img" aria-label="九項能力最高等級與情境門檻雷達圖">
      ${rings}
      ${axes}
      <polygon points="${minPoly}" fill="none" stroke="#b5651d" stroke-width="1.5" stroke-dasharray="4 3"/>
      <polygon points="${formPoly}" fill="rgba(76, 105, 61, 0.28)" stroke="#4c693d" stroke-width="2"/>
    </svg>
  `;
}

function renderHeatmap(sim: SingleSimResult, selectedHour: number, interactive: boolean): string {
  const rows = CAPS.map((cap) => {
    let peak = 0;
    const cells = sim.hours
      .map((h) => {
        const s = h.shortage[cap];
        if (s > peak) peak = s;
        const sel = interactive && h.hour === selectedHour ? ' selected' : '';
        const title = `第 ${h.hour} 小時（${h.phase}）${CAP_LABELS[cap]}：供給 ${h.supply[cap].toFixed(1)} / 需求 ${h.demand[cap].toFixed(1)}（短缺 ${Math.round(s * 100)}%）`;
        return `<div class="heat-cell${sel}" data-hour="${h.hour}" title="${esc(title)}" style="background:${shortageColor(s)}"></div>`;
      })
      .join('');
    return `
      <div class="timeline-row">
        <div class="cap-label">${esc(CAP_LABELS[cap])}</div>
        <div class="heat-strip" ${interactive ? 'data-strip="1"' : ''}>${cells}</div>
        <div class="cap-peak">${Math.round(peak * 100)}%</div>
      </div>
    `;
  }).join('');

  return `<div class="timeline-scroll"><div class="timeline-table">${rows}</div></div>`;
}

function renderDominoBox(sim: SingleSimResult): string {
  if (!sim.firstDomino) {
    return `
      <div class="domino-card ok">
        <p class="domino-title">第一張骨牌：72 小時內未觸發（無連續 3 小時短缺 ≥ 30%）</p>
        <p class="domino-item">累計損失約 ${Math.round(sim.totalLoss)} 人，期末指揮效率 E = ${sim.hours[sim.hours.length - 1].commandEfficiency.toFixed(2)}。</p>
      </div>
    `;
  }
  const items = sim.firstDomino.items
    .map(
      (it) =>
        `<p class="domino-item"><strong>${esc(CAP_LABELS[it.capability])}</strong>（短缺 ${Math.round(it.shortage * 100)}%）：${esc(it.reason)}</p>`,
    )
    .join('');
  return `
    <div class="domino-card">
      <p class="domino-title">第一張骨牌：第 ${sim.firstDomino.hour} 小時</p>
      ${items}
    </div>
  `;
}

function initState(): AppState {
  const defaultCounts = formationToCounts(PRESET_FORMATIONS[0]);
  const validCompIds = new Set(COMPONENT_MAP.keys());
  const validScIds = new Set(SCENARIO_MAP.keys());
  const decoded = decodeShareHash(window.location.hash, validCompIds, validScIds);

  const counts = { ...defaultCounts };
  if (decoded) {
    for (const k of Object.keys(counts)) counts[k] = 0;
    for (const [k, v] of Object.entries(decoded.counts)) counts[k] = v;
  }

  return {
    tab: 'bench',
    counts,
    manning: decoded?.manning ?? 1,
    scenarioId: decoded?.scenarioId ?? SCENARIOS[0].id,
    seed: decoded?.seed ?? 1,
    enableBorrow: false,
    selectedHour: 16,
    compareIds: ['custom-bn', PRESET_FORMATIONS[0].id, PRESET_FORMATIONS[1].id],
    includeDemoBrigade: false,
    toast: '',
  };
}

const state = initState();
const root = document.getElementById('app')!;

function syncUrlHash(): void {
  const hash = encodeShareHash({
    counts: state.counts,
    scenarioId: state.scenarioId,
    seed: state.seed,
    manning: state.manning,
  });
  if (hash && window.location.hash !== hash) {
    window.history.replaceState(null, '', hash);
  }
}

function render(): void {
  syncUrlHash();
  const scenario = SCENARIO_MAP.get(state.scenarioId) ?? SCENARIOS[0];
  const customFormation = buildCustomFormation(state.counts, state.manning);
  const calc = computeFormation(customFormation, COMPONENT_MAP);
  const simRes = simulateFormation(customFormation, COMPONENT_MAP, scenario, {
    seed: state.seed,
    enableBorrow: state.enableBorrow,
  });

  const warnings: string[] = [];
  if ((state.counts['g-bn-hq'] ?? 0) === 0) warnings.push('缺少營部連：指揮供給為 0，全營協同效率將降至下限 0.50。');
  if (calc.simulatable && calc.personnel.min === 0) warnings.push('目前編制沒有任何組件，請從左側加入零件。');
  if (calc.simulatable && calc.dismount.min < 120 && calc.personnel.min > 0) {
    warnings.push(`可下車步兵僅 ${calc.dismount.min} 人，在城鎮固守等需要步兵的情境容易快速見底。`);
  }
  const nonHqTypes = Object.entries(state.counts).filter(([id, n]) => n > 0 && id !== 'g-bn-hq').length;
  if (nonHqTypes >= 6) {
    warnings.push(`已混編 ${nonHqTypes} 種非營部組件，成對協調負擔會快速拉高指揮需求。`);
  }

  const benchHtml = `
    <div class="bench-grid">
      <section class="panel" aria-label="零件庫">
        <h2>零件庫 <small>虛構遊戲零件（basis: game）</small></h2>
        <div class="part-list">
          ${COMPONENT_LIST.map((c) => {
            const qty = state.counts[c.id] ?? 0;
            const p = c.personnel?.min ?? 0;
            const crew = c.is_infantry && c.crew
              ? (c.crew.driver?.min ?? 0) + (c.crew.commander?.min ?? 0) + (c.crew.gunner?.min ?? 0)
              : 0;
            const dism = c.is_infantry ? `・下車 ${p - crew}` : '';
            return `
              <div class="part-card">
                <div class="part-meta">
                  <div class="part-name">${esc(c.name)}</div>
                  <div class="part-tags">${p} 人${dism}・負擔 ${c.command_load}・暴露 ${c.exposure}</div>
                </div>
                <div class="stepper">
                  <button class="btn btn-sm" type="button" data-dec="${esc(c.id)}" aria-label="減少 ${esc(c.name)}">−</button>
                  <span class="qty" aria-live="polite">${qty}</span>
                  <button class="btn btn-sm" type="button" data-inc="${esc(c.id)}" aria-label="增加 ${esc(c.name)}">+</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <section class="panel" aria-label="編制樹">
        <h2>目前編制 <small>營級・參考基準 ${BUDGET_REF} 人</small></h2>
        ${
          calc.simulatable
            ? `
              <div style="font-size:0.84rem;display:flex;justify-content:space-between;font-family:var(--mono)">
                <span>總人數：${calc.personnel.min} / ${BUDGET_REF} 人</span>
                <span>${Math.round((calc.personnel.min / BUDGET_REF) * 100)}%</span>
              </div>
              <div class="budget-bar">
                <div class="budget-fill ${calc.personnel.min > BUDGET_REF ? 'over' : ''}" style="width:${Math.min(100, (calc.personnel.min / BUDGET_REF) * 100)}%"></div>
              </div>
            `
            : ''
        }
        <label class="field" style="margin-bottom:10px">
          <span>編現比：</span>
          <input id="manning-range" type="range" min="0.6" max="1" step="0.05" value="${state.manning}" />
          <strong style="font-family:var(--mono)">${Math.round(state.manning * 100)}%</strong>
        </label>
        <div class="part-list">
          ${
            calc.simulatable && calc.lines.length > 0
              ? calc.lines
                  .map(
                    (l) => `
                <div class="part-card">
                  <div class="part-meta">
                    <div class="part-name">${esc(l.name)} × ${l.count.min}</div>
                    <div class="part-tags">現有 ${l.personnel.min} 人${l.is_infantry ? `（可下車 ${l.dismount.min}）` : ''}</div>
                  </div>
                  <button class="btn btn-sm" type="button" data-zero="${esc(l.component_id)}" aria-label="移除 ${esc(l.name)}">移除</button>
                </div>`,
                  )
                  .join('')
              : '<p style="color:var(--muted);font-size:0.88rem">尚未加入任何零件。</p>'
          }
        </div>
        ${warnings.length ? `<ul class="warn-list">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      </section>

      <section class="panel" aria-label="即時摘要與能力雷達">
        <h2>即時摘要 <small>虛線為情境門檻</small></h2>
        <div class="stat-grid">
          <div class="stat-box"><div class="label">總人數</div><div class="val">${calc.simulatable ? calc.personnel.min : '—'}</div></div>
          <div class="stat-box"><div class="label">可下車步兵</div><div class="val">${calc.simulatable ? calc.dismount.min : '—'}</div></div>
          <div class="stat-box"><div class="label">指揮負擔</div><div class="val">${calc.simulatable ? calc.commandLoad.min : '—'}</div></div>
          <div class="stat-box"><div class="label">非營部種類</div><div class="val">${nonHqTypes}</div></div>
        </div>
        <div class="radar-wrap">${renderRadarSvg(state.counts, scenario)}</div>
      </section>
    </div>

    <section class="panel sim-section" aria-label="72 小時短缺模擬">
      <h2>72 小時短缺時間軸 <small>顏色越深代表短缺越嚴重，點選任意小時檢視詳情</small></h2>
      <div class="controls-bar">
        <label class="field">
          <span>情境：</span>
          <select id="scenario-select">
            ${SCENARIOS.map((s) => `<option value="${esc(s.id)}" ${s.id === state.scenarioId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>種子：</span>
          <input id="seed-input" type="number" min="1" max="999999" value="${state.seed}" style="width:88px" />
        </label>
        <label class="field">
          <input id="borrow-toggle" type="checkbox" ${state.enableBorrow ? 'checked' : ''} />
          <span>開啟上級借用（${scenario.borrow.length} 項可借）</span>
        </label>
      </div>
      <p class="terrain-note">${esc(scenario.terrain_note)}</p>
      ${
        simRes.simulatable
          ? (() => {
              const sim = simRes.low;
              const hIdx = Math.min(sim.hours.length - 1, Math.max(0, state.selectedHour - 1));
              const h = sim.hours[hIdx];
              return `
                ${renderDominoBox(sim)}
                ${renderHeatmap(sim, h.hour, true)}
                <div class="hour-inspector">
                  <div class="inspector-stats">
                    <span><strong>第 ${h.hour} 小時（${esc(h.phase)}）</strong></span>
                    <span>可下車步兵：${Math.round(h.dismount)} / ${Math.round(h.infantryRequired)}</span>
                    <span>指揮效率 E：${h.commandEfficiency.toFixed(2)}</span>
                    <span>油／彈／保修：${Math.round(h.pool.fuel)} / ${Math.round(h.pool.ammo)} / ${Math.round(h.pool.maintenance)}</span>
                    <span>累計損失：${Math.round(h.cumulativeLoss)} 人</span>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:8px 14px;font-family:var(--mono);font-size:0.8rem">
                    ${CAPS.map((cap) => `<span>${esc(CAP_LABELS[cap])} ${h.supply[cap].toFixed(1)}/${h.demand[cap].toFixed(1)} (${Math.round(h.shortage[cap] * 100)}%)</span>`).join('')}
                  </div>
                </div>
              `;
            })()
          : `<div class="error-banner">無法模擬：${esc(simRes.reasons.join('、'))}</div>`
      }
    </section>
  `;

  // Tab 2: 並排比較
  const availableFormations: Formation[] = [customFormation, ...PRESET_FORMATIONS];
  const demoBrigade: Formation = {
    ...PRESET_FORMATIONS[0],
    id: 'demo-brigade',
    name: '示範：旅級編制（不同層級）',
    echelon: 'brigade',
  };
  const selectedForCompare: Formation[] = availableFormations.filter((f) => state.compareIds.includes(f.id));
  if (state.includeDemoBrigade) selectedForCompare.push(demoBrigade);

  const cmp = compareFormations(selectedForCompare, COMPONENT_MAP, scenario, {
    seed: state.seed,
    enableBorrow: state.enableBorrow,
  });

  const compareHtml = `
    <section class="panel" aria-label="並排比較設定">
      <h2>並排比較 <small>最多三個同層級編制・同一情境・同一種子・不排名勝負</small></h2>
      <div class="controls-bar">
        <label class="field">
          <span>情境：</span>
          <select id="scenario-select">
            ${SCENARIOS.map((s) => `<option value="${esc(s.id)}" ${s.id === state.scenarioId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>種子：</span>
          <input id="seed-input" type="number" min="1" max="999999" value="${state.seed}" style="width:88px" />
        </label>
        <label class="field">
          <input id="borrow-toggle" type="checkbox" ${state.enableBorrow ? 'checked' : ''} />
          <span>開啟上級借用</span>
        </label>
      </div>
      <div class="actions-row">
        ${availableFormations
          .map(
            (f) => `
          <label class="field">
            <input type="checkbox" data-cmp="${esc(f.id)}" ${state.compareIds.includes(f.id) ? 'checked' : ''} />
            <span>${esc(f.name)}</span>
          </label>`,
          )
          .join('')}
        <label class="field">
          <input type="checkbox" id="demo-brigade-toggle" ${state.includeDemoBrigade ? 'checked' : ''} />
          <span>混入旅級編制（測試層級擋下）</span>
        </label>
      </div>
      ${
        cmp.ok
          ? `<div class="compare-grid">
              ${cmp.entries
                .map(({ formation, result }) => {
                  if (!result.simulatable) {
                    return `<div class="panel"><h3>${esc(formation.name)}</h3><p>只展示、不模擬：${esc(result.reasons.join('、'))}</p></div>`;
                  }
                  const s = result.low;
                  const last = s.hours[s.hours.length - 1];
                  return `
                    <div class="panel">
                      <h3 style="margin:0 0 8px;font-family:var(--serif)">${esc(formation.name)}</h3>
                      <div style="font-family:var(--mono);font-size:0.82rem;margin-bottom:10px">
                        總人數 ${s.initialPersonnel}・下車 ${s.initialDismount}・累計損失 ${Math.round(s.totalLoss)}・期末 E ${last.commandEfficiency.toFixed(2)}
                      </div>
                      ${renderDominoBox(s)}
                      ${renderHeatmap(s, 0, false)}
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : `<div class="error-banner">${esc(cmp.reason)}</div>`
      }
    </section>
  `;

  const realHtml = `
    <section class="panel" aria-label="真實編制與設計理由">
      <h2>真實編制與設計理由 <small>公開來源整理・員額未公開或爭議大者只展示、不模擬</small></h2>
      <p class="terrain-note">以下四組營級編制皆整理自公開官方刊物與具名研究（見 <code>content/sources.json</code>），僅討論編制結構、想解決的問題與付出的代價，不含真實部署位置或勝負比較。</p>
      <div class="compare-grid">
        ${REAL_FORMATION_DOSSIERS.map((d) => {
          const sourcesList = d.sourceIds
            .map((sid) => {
              const s = SOURCES_MAP.get(sid);
              if (!s) return '';
              return `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>（${esc(s.publisher)}，${esc(s.locator)}）</li>`;
            })
            .join('');
          return `
            <article class="panel" style="background:#fffdf9">
              <h3 style="margin:0 0 6px;font-family:var(--serif)">${esc(d.name)}</h3>
              <div style="font-family:var(--mono);font-size:0.78rem;color:var(--muted);margin-bottom:8px">
                ${esc(d.originLabel)}・${d.year} 年・${esc(d.statusLabel)}・可信度 ${esc(d.confidence)}
              </div>
              <p style="font-size:0.82rem;color:var(--warn);font-weight:600;margin:0 0 8px">${esc(d.personnelNote)}</p>
              <p style="font-size:0.86rem;margin:0 0 6px"><strong>公開結構：</strong>${esc(d.structure)}</p>
              <p style="font-size:0.86rem;margin:0 0 6px"><strong>想解決什麼：</strong>${esc(d.designIntent)}</p>
              <p style="font-size:0.86rem;margin:0 0 8px"><strong>付出什麼代價：</strong>${esc(d.designCost)}</p>
              <div style="font-size:0.82rem;color:var(--muted);margin-bottom:6px">
                <strong>爭議與未定案：</strong>
                <ul style="margin:4px 0 0;padding-left:18px">${d.controversies.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
              </div>
              <details style="font-size:0.8rem;color:var(--muted)">
                <summary style="cursor:pointer">公開來源（${d.sourceIds.length} 筆）</summary>
                <ul style="margin:6px 0 0;padding-left:18px">${sourcesList}</ul>
              </details>
            </article>
          `;
        }).join('')}
      </div>
    </section>
  `;

  root.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <h1>編制工坊</h1>
          <p class="sub">人數固定時，每多一種能力，就少一些人做別的事。</p>
        </div>
        <div class="actions-row">
          <button class="btn" type="button" id="load-jia">載入甲營（什麼都帶）</button>
          <button class="btn" type="button" id="load-yi">載入乙營（步兵為主）</button>
          <button class="btn" type="button" id="clear-btn">清空重拼</button>
          <button class="btn btn-primary" type="button" id="share-btn">複製分享網址</button>
          ${state.toast ? `<span class="toast" role="status">${esc(state.toast)}</span>` : ''}
        </div>
      </header>

      <div class="disclaimer" role="note">
        <strong>遊戲等級，非實測。</strong>只使用公開與虛構設計值，不代表真實戰力，不預測任何戰爭勝負，也不提供最強編制排名。
      </div>

      <nav class="tabs" role="tablist" aria-label="主要功能切換">
        <button class="tab" type="button" role="tab" data-tab="bench" aria-selected="${state.tab === 'bench'}">拼裝桌與 72 小時模擬</button>
        <button class="tab" type="button" role="tab" data-tab="compare" aria-selected="${state.tab === 'compare'}">並排比較（最多 3 個）</button>
        <button class="tab" type="button" role="tab" data-tab="real" aria-selected="${state.tab === 'real'}">真實編制與設計理由</button>
      </nav>

      <main>
        ${state.tab === 'bench' ? benchHtml : state.tab === 'compare' ? compareHtml : realHtml}
      </main>
    </div>
  `;

  bindEvents();
}

function bindEvents(): void {
  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tab;
      state.tab = t === 'compare' ? 'compare' : t === 'real' ? 'real' : 'bench';
      state.toast = '';
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-inc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.inc!;
      state.counts[id] = Math.min(20, (state.counts[id] ?? 0) + 1);
      state.toast = '';
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-dec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.dec!;
      state.counts[id] = Math.max(0, (state.counts[id] ?? 0) - 1);
      state.toast = '';
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-zero]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.zero!;
      state.counts[id] = 0;
      state.toast = '';
      render();
    });
  });

  document.getElementById('load-jia')?.addEventListener('click', () => {
    state.counts = formationToCounts(PRESET_FORMATIONS[0]);
    state.manning = 1;
    state.toast = '已載入甲營';
    render();
  });

  document.getElementById('load-yi')?.addEventListener('click', () => {
    state.counts = formationToCounts(PRESET_FORMATIONS[1]);
    state.manning = 1;
    state.toast = '已載入乙營';
    render();
  });

  document.getElementById('clear-btn')?.addEventListener('click', () => {
    for (const c of COMPONENT_LIST) state.counts[c.id] = 0;
    state.counts['g-bn-hq'] = 1;
    state.toast = '已重設（保留營部連）';
    render();
  });

  document.getElementById('share-btn')?.addEventListener('click', async () => {
    syncUrlHash();
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      state.toast = '已複製分享網址';
    } catch {
      state.toast = '網址已更新於網址列';
    }
    render();
  });

  document.getElementById('manning-range')?.addEventListener('input', (e) => {
    state.manning = Number.parseFloat((e.target as HTMLInputElement).value);
    render();
  });

  document.getElementById('scenario-select')?.addEventListener('change', (e) => {
    state.scenarioId = (e.target as HTMLSelectElement).value;
    render();
  });

  document.getElementById('seed-input')?.addEventListener('change', (e) => {
    const n = Number.parseInt((e.target as HTMLInputElement).value, 10);
    if (Number.isInteger(n) && n >= 1) state.seed = n;
    render();
  });

  document.getElementById('borrow-toggle')?.addEventListener('change', (e) => {
    state.enableBorrow = (e.target as HTMLInputElement).checked;
    render();
  });

  root.querySelectorAll<HTMLElement>('[data-strip="1"]').forEach((strip) => {
    strip.addEventListener('click', (e) => {
      const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-hour]');
      if (!cell) return;
      state.selectedHour = Number.parseInt(cell.dataset.hour!, 10);
      render();
    });
  });

  root.querySelectorAll<HTMLInputElement>('[data-cmp]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.cmp!;
      if (cb.checked) {
        if (!state.compareIds.includes(id)) state.compareIds = [...state.compareIds, id];
      } else {
        state.compareIds = state.compareIds.filter((x) => x !== id);
      }
      render();
    });
  });

  document.getElementById('demo-brigade-toggle')?.addEventListener('change', (e) => {
    state.includeDemoBrigade = (e.target as HTMLInputElement).checked;
    render();
  });
}

render();
